import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@/server/db/client';
import {
  MENU_HEADER,
  applyMenuImport,
  parseMenuSheet,
  previewMenuImport,
} from '@/server/integrations/menu-import';
import {
  REPORT_HEADER,
  assertReportHasNoPii,
  buildReport,
  reportClearRange,
  reportRange,
  reportToValues,
} from '@/server/integrations/report-export';
import {
  SheetsError,
  accessTokenFor,
  formulaSafe,
  probeSheets,
  readRange,
  sheetsConfigFromEnv,
  writeRange,
} from '@/server/integrations/sheets';
import { enrolGuest, enrolmentSchema } from '@/server/domain/guests';
import { completeOrder, placeOrder, placeOrderSchema } from '@/server/domain/orders';
import { createSession, createTestDb, mutableClock, seedFixture, type Fixture, type TestDb } from './helpers/db';

/**
 * Sheets adapter, against a mocked transport. Nothing here reaches Google.
 * The live path has never run — see docs/BUILD_STATUS.md.
 */

const CONFIG = { credentialsPath: '/nonexistent/key.json', spreadsheetId: 'sheet-123' };
const TOKEN = 'test-token';

function mockFetch(responses: Array<{ status: number; body?: unknown }>) {
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  let index = 0;

  const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
    const next = responses[index++] ?? { status: 500, body: { error: 'no response queued' } };
    calls.push({
      url: String(url),
      method: init?.method ?? 'GET',
      body: init?.body ? JSON.parse(String(init.body)) : null,
    });
    return new Response(next.body === undefined ? null : JSON.stringify(next.body), {
      status: next.status,
      statusText: next.status >= 400 ? 'Error' : 'OK',
    });
  }) as unknown as typeof fetch;

  return { fetcher, calls };
}

const HEADER_ROW = [...MENU_HEADER];
const GOOD_ROW = [
  'bc-bruschetta',
  'Starters',
  'Bruschetta al pomodoro',
  'Grilled sourdough, vine tomatoes.',
  'bread, tomato, basil',
  'VERIFIED',
  '650',
  'true',
  'true',
];

let testDb: TestDb;
let prisma: PrismaClient;
let fixture: Fixture;
const clock = mutableClock('2026-06-15T12:00:00Z');

beforeAll(async () => {
  testDb = await createTestDb();
  prisma = testDb.prisma;
  fixture = await seedFixture(prisma, clock.now());
});

afterAll(async () => {
  await testDb.cleanup();
});

describe('service-account key source', () => {
  const KEY = { client_email: 'svc@example.iam.gserviceaccount.com', private_key: 'not-a-real-key' };

  it('reads the key inline, so a host with no filesystem can still authenticate', async () => {
    // Fails at signing with a bogus key, but only after the document was found
    // and parsed — the file-path error would have come first otherwise.
    await expect(
      accessTokenFor({ credentialsJson: JSON.stringify(KEY), spreadsheetId: 's' }),
    ).rejects.not.toThrow(/Could not read the service-account key file/);
  });

  it('accepts the key base64-encoded, for dashboards that mangle a multi-line paste', async () => {
    const encoded = Buffer.from(JSON.stringify(KEY), 'utf8').toString('base64');
    await expect(accessTokenFor({ credentialsJson: encoded, spreadsheetId: 's' })).rejects.not.toThrow(
      /could not be decoded|not valid JSON/,
    );
  });

  it('reports a missing client_email rather than attempting a signature', async () => {
    await expect(
      accessTokenFor({ credentialsJson: JSON.stringify({ private_key: 'x' }), spreadsheetId: 's' }),
    ).rejects.toThrow(/missing client_email or private_key/);
  });

  it('refuses outright when neither source is configured', async () => {
    await expect(accessTokenFor({ spreadsheetId: 's' })).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
  });

  it('prefers the inline key over a path when both are set', () => {
    const config = sheetsConfigFromEnv({
      GOOGLE_APPLICATION_CREDENTIALS: '/some/key.json',
      GOOGLE_SERVICE_ACCOUNT_JSON: '{"client_email":"a","private_key":"b"}',
      GOOGLE_SHEET_ID: 'sheet-1',
    } as ReturnType<typeof import('@/server/config').getConfig>);

    expect(config?.credentialsJson).toBeDefined();
    expect(config?.credentialsPath).toBeUndefined();
  });

  it('is not configured without a spreadsheet id, whatever the key source', () => {
    expect(
      sheetsConfigFromEnv({
        GOOGLE_SERVICE_ACCOUNT_JSON: '{}',
      } as ReturnType<typeof import('@/server/config').getConfig>),
    ).toBeNull();
  });
});

describe('transport', () => {
  it('reads a fixed range and never asks the API to evaluate formulas', async () => {
    const { fetcher, calls } = mockFetch([{ status: 200, body: { values: [['a', 'b'], ['c']] } }]);

    const values = await readRange(CONFIG, 'Menu!A1:I3', { token: TOKEN, fetcher });

    expect(values).toEqual([['a', 'b'], ['c']]);
    expect(calls[0]!.url).toContain('UNFORMATTED_VALUE');
    expect(calls[0]!.url).not.toContain('FORMULA');
  });

  it('writes with valueInputOption=RAW, so a formula-looking cell stays text', async () => {
    const { fetcher, calls } = mockFetch([
      { status: 200, body: { updatedCells: 4, updatedRange: 'RetentionReport!A1:B2' } },
    ]);

    const result = await writeRange(CONFIG, 'RetentionReport!A1:B2', [['=SUM(A1)', '1']], {
      token: TOKEN,
      fetcher,
    });

    expect(calls[0]!.method).toBe('PUT');
    expect(calls[0]!.url).toContain('valueInputOption=RAW');
    // USER_ENTERED would evaluate that first cell in someone else's spreadsheet.
    expect(calls[0]!.url).not.toContain('USER_ENTERED');
    expect(result.updatedCells).toBe(4);
  });

  it('maps 403 to a message naming the likely cause', async () => {
    const { fetcher } = mockFetch([{ status: 403, body: { error: { message: 'caller lacks permission' } } }]);

    const error = (await readRange(CONFIG, 'Menu!A1:I2', { token: TOKEN, fetcher }).catch(
      (caught: unknown) => caught,
    )) as SheetsError;

    expect(error.code).toBe('FORBIDDEN');
    expect(error.message).toMatch(/shared with the service account/i);
  });

  it('maps 404 and 429 to typed errors', async () => {
    for (const [status, code] of [
      [404, 'NOT_FOUND'],
      [429, 'RATE_LIMITED'],
      [401, 'AUTH_FAILED'],
    ] as const) {
      const { fetcher } = mockFetch([{ status, body: { error: 'x' } }]);
      await expect(readRange(CONFIG, 'Menu!A1:I2', { token: TOKEN, fetcher })).rejects.toMatchObject({
        code,
      });
    }
  });

  it('treats a missing range as empty rather than erroring', async () => {
    const { fetcher } = mockFetch([{ status: 200, body: {} }]);
    expect(await readRange(CONFIG, 'Menu!A1:I2', { token: TOKEN, fetcher })).toEqual([]);
  });

  it('probes read-only and reports missing tabs', async () => {
    const { fetcher } = mockFetch([
      {
        status: 200,
        body: {
          properties: { title: 'DineLoop test sheet' },
          sheets: [{ properties: { title: 'Menu' } }],
        },
      },
    ]);

    const result = await probeSheets(CONFIG, { token: TOKEN, fetcher });

    expect(result).toMatchObject({ ok: true, title: 'DineLoop test sheet', hasMenuTab: true, hasReportTab: false });
  });

  it('reports a wrong spreadsheet id as a failure, not a success', async () => {
    const { fetcher } = mockFetch([{ status: 404, body: { error: { message: 'not found' } } }]);
    const result = await probeSheets(CONFIG, { token: TOKEN, fetcher });

    expect(result.ok).toBe(false);
  });
});

describe('menu import validation', () => {
  it('accepts a well-formed sheet', () => {
    const { issues, rows } = parseMenuSheet([HEADER_ROW, GOOD_ROW]);

    expect(issues).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ externalKey: 'bc-bruschetta', priceMinor: 650, available: true });
  });

  it('rejects a sheet whose header is wrong, without looking at the rows', () => {
    const { issues, rows } = parseMenuSheet([['key', 'category'], GOOD_ROW]);

    expect(issues.length).toBeGreaterThan(0);
    expect(issues[0]!.row).toBe(1);
    expect(rows).toEqual([]);
  });

  it('rejects an empty sheet', () => {
    expect(parseMenuSheet([]).issues[0]!.message).toMatch(/empty/i);
  });

  it('reports every bad row at once rather than stopping at the first', () => {
    const { issues, rows } = parseMenuSheet([
      HEADER_ROW,
      ['', 'Starters', 'No key', '', '', 'VERIFIED', '650', 'true', 'true'],
      ['k2', '', 'No category', '', '', 'VERIFIED', '650', 'true', 'true'],
      ['k3', 'Starters', '', '', '', 'VERIFIED', '650', 'true', 'true'],
      ['k4', 'Starters', 'Bad status', '', '', 'MAYBE', '650', 'true', 'true'],
      ['k5', 'Starters', 'Decimal price', '', '', 'VERIFIED', '6.50', 'true', 'true'],
      ['k6', 'Starters', 'Bad boolean', '', '', 'VERIFIED', '650', 'perhaps', 'true'],
    ]);

    expect(issues.map((issue) => issue.column)).toEqual(
      expect.arrayContaining(['external_key', 'category', 'name', 'allergen_status', 'price_minor', 'available']),
    );
    // A price in major units is the mistake that would silently mis-price a dish.
    expect(issues.find((issue) => issue.column === 'price_minor')?.message).toMatch(/whole number/i);
    expect(rows).toEqual([]);
  });

  it('rejects duplicate keys and names the earlier row', () => {
    const { issues } = parseMenuSheet([HEADER_ROW, GOOD_ROW, GOOD_ROW]);

    const duplicate = issues.find((issue) => issue.column === 'external_key');
    expect(duplicate?.row).toBe(3);
    expect(duplicate?.message).toMatch(/Duplicate of row 2/);
  });

  it('treats a formula as text and refuses it where it matters', () => {
    const { issues } = parseMenuSheet([
      HEADER_ROW,
      ['=IMPORTXML("x")', 'Starters', 'Injected', '', '', 'VERIFIED', '650', 'true', 'true'],
    ]);

    // Never evaluated — just an invalid key.
    expect(issues.some((issue) => issue.column === 'external_key')).toBe(true);
  });

  it('keeps formula-looking text in a free-text column as plain text', () => {
    const { issues, rows } = parseMenuSheet([
      HEADER_ROW,
      ['k1', 'Starters', 'Soup', '=1+1 looks odd', '', 'VERIFIED', '650', 'true', 'true'],
    ]);

    expect(issues).toEqual([]);
    expect(rows[0]!.description).toBe('=1+1 looks odd');
  });

  it('ignores blank spacer rows', () => {
    const { issues, rows } = parseMenuSheet([HEADER_ROW, ['', '', '', '', '', '', '', '', ''], GOOD_ROW]);

    expect(issues).toEqual([]);
    expect(rows).toHaveLength(1);
  });
});

describe('menu import application', () => {
  it('previews what would change without writing anything', async () => {
    const before = await prisma.menuItem.count({ where: { restaurantId: fixture.restaurantId } });

    const preview = await previewMenuImport(fixture.restaurantId, [HEADER_ROW, GOOD_ROW], { prisma });

    expect(preview.valid).toBe(true);
    expect(preview.changes[0]).toMatchObject({ externalKey: 'bc-bruschetta', kind: 'NEW' });
    // Existing items are reported as untouched, not as deletions.
    expect(preview.untouched).toBe(before);
    expect(await prisma.menuItem.count({ where: { restaurantId: fixture.restaurantId } })).toBe(before);
  });

  it('refuses to apply a sheet with any invalid row', async () => {
    const before = await prisma.menuItem.count({ where: { restaurantId: fixture.restaurantId } });

    await expect(
      applyMenuImport(
        fixture.restaurantId,
        [HEADER_ROW, GOOD_ROW, ['k9', 'Starters', 'Bad', '', '', 'VERIFIED', 'nine', 'true', 'true']],
        { prisma },
      ),
    ).rejects.toMatchObject({ code: 'UNPROCESSABLE', messageKey: 'errors.import.blockedIssues' });

    // All or nothing: the valid row did not sneak in.
    expect(await prisma.menuItem.count({ where: { restaurantId: fixture.restaurantId } })).toBe(before);
  });

  it('creates on first import and upserts by key on the second', async () => {
    const first = await applyMenuImport(fixture.restaurantId, [HEADER_ROW, GOOD_ROW], { prisma });
    expect(first.created).toBe(1);

    const stored = await prisma.menuItem.findUnique({
      where: { restaurantId_externalKey: { restaurantId: fixture.restaurantId, externalKey: 'bc-bruschetta' } },
    });
    expect(stored?.priceMinor).toBe(650);

    // Same key, new price: an update, never a duplicate row.
    const repriced = [...GOOD_ROW];
    repriced[6] = '720';
    const second = await applyMenuImport(fixture.restaurantId, [HEADER_ROW, repriced], { prisma });

    expect(second.created).toBe(0);
    expect(second.updated).toBe(1);
    expect(
      await prisma.menuItem.count({
        where: { restaurantId: fixture.restaurantId, externalKey: 'bc-bruschetta' },
      }),
    ).toBe(1);

    const after = await prisma.menuItem.findUnique({
      where: { restaurantId_externalKey: { restaurantId: fixture.restaurantId, externalKey: 'bc-bruschetta' } },
    });
    expect(after?.priceMinor).toBe(720);
  });

  it('is idempotent: re-importing identical rows changes nothing', async () => {
    const repriced = [...GOOD_ROW];
    repriced[6] = '720';

    const result = await applyMenuImport(fixture.restaurantId, [HEADER_ROW, repriced], { prisma });

    expect(result.created).toBe(0);
    expect(result.updated).toBe(0);
    expect(result.unchanged).toBe(1);
  });

  it('never deletes an item that is absent from the sheet', async () => {
    const existing = await prisma.menuItem.findMany({
      where: { restaurantId: fixture.restaurantId },
      select: { externalKey: true },
    });

    await applyMenuImport(fixture.restaurantId, [HEADER_ROW, GOOD_ROW], { prisma });

    const after = await prisma.menuItem.findMany({
      where: { restaurantId: fixture.restaurantId },
      select: { externalKey: true },
    });
    for (const item of existing) {
      expect(after.map((row) => row.externalKey)).toContain(item.externalKey);
    }
  });
});

describe('report export', () => {
  it('produces one deterministic row per day, including days with nothing', async () => {
    const rows = await buildReport(
      { restaurantId: fixture.restaurantId, timezone: 'Africa/Addis_Ababa', days: 3 },
      { prisma, clock },
    );

    expect(rows).toHaveLength(3);
    expect(new Set(rows.map((row) => row.date)).size).toBe(3);

    const again = await buildReport(
      { restaurantId: fixture.restaurantId, timezone: 'Africa/Addis_Ababa', days: 3 },
      { prisma, clock },
    );
    expect(again).toEqual(rows);
  });

  it('counts real activity, and keeps accepted and simulated apart', async () => {
    const session = await createSession(prisma, fixture.restaurantId, clock.now(), 'report');
    const { guestId } = await enrolGuest(
      {
        restaurantId: fixture.restaurantId,
        sessionId: session.id,
        input: enrolmentSchema.parse({ name: 'Reported', email: 'reported@example.com' }),
      },
      { prisma, clock },
    );
    const order = await placeOrder(
      {
        restaurantId: fixture.restaurantId,
        tableId: fixture.tableId,
        sessionId: session.id,
        guestId,
        input: placeOrderSchema.parse({
          lines: [{ menuItemId: fixture.itemIds.main, quantity: 1 }],
          idempotencyKey: 'report-order',
        }),
      },
      { prisma, clock },
    );
    await completeOrder({ orderId: order.id, restaurantId: fixture.restaurantId }, { prisma, clock });

    const run = await prisma.agentRun.create({
      data: { trigger: 'MANUAL', mode: 'FIXTURE', evaluationAt: clock.now(), outcome: 'COMPLETED' },
    });
    await prisma.agentAction.create({
      data: {
        guestId,
        runId: run.id,
        type: 'REMIND_REWARD',
        dedupeKey: 'report-simulated',
        status: 'SIMULATED',
        dispatchedAt: clock.now(),
        createdAt: clock.now(),
      },
    });

    const [today] = await buildReport(
      { restaurantId: fixture.restaurantId, timezone: 'Africa/Addis_Ababa', days: 1 },
      { prisma, clock },
    );

    expect(today!.completedOrders).toBe(1);
    expect(today!.completedSalesMinor).toBe(1680);
    expect(today!.identifiedGuestsWithVisits).toBe(1);
    expect(today!.rewardsIssued).toBe(1);
    // A demo send is never counted as a provider acceptance.
    expect(today!.simulatedPromotions).toBe(1);
    expect(today!.acceptedPromotions).toBe(0);
  });

  it('writes a fixed header and a range sized to the rows', async () => {
    const rows = await buildReport(
      { restaurantId: fixture.restaurantId, timezone: 'Africa/Addis_Ababa', days: 2 },
      { prisma, clock },
    );
    const values = reportToValues(rows);

    expect(values[0]).toEqual([...REPORT_HEADER]);
    expect(values).toHaveLength(3);
    expect(reportRange(2)).toBe('RetentionReport!A1:J3');
    // The clear range is the full tab, so a shorter export leaves no stale rows.
    expect(reportClearRange()).toBe('RetentionReport!A1:J91');
  });

  it('carries no name, address, comment or reward code', async () => {
    const rows = await buildReport(
      { restaurantId: fixture.restaurantId, timezone: 'Africa/Addis_Ababa', days: 7 },
      { prisma, clock },
    );
    const values = reportToValues(rows);

    expect(() => assertReportHasNoPii(values)).not.toThrow();
    const serialised = JSON.stringify(values);
    expect(serialised).not.toContain('Reported');
    expect(serialised).not.toContain('@example.com');
  });

  it('refuses to write values that would carry an address', () => {
    expect(() => assertReportHasNoPii([['date'], ['someone@example.com']])).toThrow(/identifying data/i);
  });

  it('neutralises anything a spreadsheet would treat as a formula', () => {
    expect(formulaSafe('=1+1')).toBe("'=1+1");
    expect(formulaSafe('+44')).toBe("'+44");
    expect(formulaSafe('-5')).toBe("'-5");
    expect(formulaSafe('@handle')).toBe("'@handle");
    expect(formulaSafe('2026-06-15')).toBe('2026-06-15');
    expect(formulaSafe('42')).toBe('42');
  });
});
