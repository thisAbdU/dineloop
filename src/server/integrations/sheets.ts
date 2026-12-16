import { readFileSync } from 'node:fs';
import { JWT } from 'google-auth-library';
import { getConfig } from '@/server/config';

/**
 * Google Sheets adapter.
 *
 * A service account against one explicitly shared spreadsheet, with the single
 * spreadsheets scope and no domain-wide delegation. The key file is read from
 * a path outside the repository and is never logged.
 *
 * Two rules the whole file is built around:
 *   - Imported cell text is untrusted. It is validated, never evaluated, and a
 *     formula is treated as a string.
 *   - Exported values go out with valueInputOption=RAW, so a cell beginning
 *     `=` is written literally rather than becoming a formula in someone
 *     else's spreadsheet.
 */

export const SHEETS_BASE_URL = 'https://sheets.googleapis.com/v4/spreadsheets';
export const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
export const SHEETS_TIMEOUT_MS = 20_000;

export const MENU_TAB = 'Menu';
export const REPORT_TAB = 'RetentionReport';
export const MAX_IMPORT_ROWS = 500;

export type SheetsErrorCode =
  | 'NOT_CONFIGURED'
  | 'AUTH_FAILED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'PROVIDER_ERROR'
  | 'INVALID_RESPONSE';

export class SheetsError extends Error {
  readonly code: SheetsErrorCode;
  readonly status: number | null;

  constructor(code: SheetsErrorCode, message: string, status: number | null = null) {
    super(message);
    this.name = 'SheetsError';
    this.code = code;
    this.status = status;
  }
}

export function redactSheets(text: string): string {
  return text
    .replace(/"private_key"\s*:\s*"[^"]*"/g, '"private_key":"[redacted]"')
    .replace(/-----BEGIN[^-]*-----[\s\S]*?-----END[^-]*-----/g, '[redacted-key]')
    .replace(/ya29\.[A-Za-z0-9._-]+/g, '[redacted-token]')
    .slice(0, 300);
}

/**
 * The key reaches us one of two ways, never both at once.
 *
 * `credentialsPath` is the local default: a file outside the repository, which
 * is how Google's own tooling hands the key over. A serverless deployment has
 * no such file and the key must never be committed to get one, so
 * `credentialsJson` carries the same document inline from the environment.
 */
export interface SheetsConfig {
  credentialsPath?: string;
  credentialsJson?: string;
  spreadsheetId: string;
}

export function sheetsConfigFromEnv(config = getConfig()): SheetsConfig | null {
  const { GOOGLE_APPLICATION_CREDENTIALS, GOOGLE_SERVICE_ACCOUNT_JSON, GOOGLE_SHEET_ID } = config;
  if (!GOOGLE_SHEET_ID) return null;

  // Inline wins: if an operator has set both, the one that works without a
  // filesystem is the safer assumption about where this is running.
  if (GOOGLE_SERVICE_ACCOUNT_JSON) {
    return { credentialsJson: GOOGLE_SERVICE_ACCOUNT_JSON, spreadsheetId: GOOGLE_SHEET_ID };
  }
  if (GOOGLE_APPLICATION_CREDENTIALS) {
    return { credentialsPath: GOOGLE_APPLICATION_CREDENTIALS, spreadsheetId: GOOGLE_SHEET_ID };
  }
  return null;
}

/**
 * Accepts the key document either as raw JSON or base64-encoded. Base64 exists
 * because some dashboards mangle a multi-line paste, and a corrupted
 * `private_key` fails with an opaque signature error rather than a clear one.
 */
function decodeCredentials(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith('{')) return trimmed;
  return Buffer.from(trimmed, 'base64').toString('utf8');
}

/** Mints an access token from the service-account key. Never returns the key. */
export async function accessTokenFor(config: SheetsConfig): Promise<string> {
  let raw: string;
  if (config.credentialsJson) {
    try {
      raw = decodeCredentials(config.credentialsJson);
    } catch {
      throw new SheetsError('AUTH_FAILED', 'The configured service-account key could not be decoded.');
    }
  } else if (config.credentialsPath) {
    try {
      raw = readFileSync(config.credentialsPath, 'utf8');
    } catch {
      throw new SheetsError(
        'AUTH_FAILED',
        'Could not read the service-account key file at the configured path.',
      );
    }
  } else {
    throw new SheetsError('NOT_CONFIGURED', 'No service-account key is configured.');
  }

  let parsed: { client_email?: string; private_key?: string };
  try {
    parsed = JSON.parse(raw) as typeof parsed;
  } catch {
    throw new SheetsError('AUTH_FAILED', 'The service-account key file is not valid JSON.');
  }
  if (!parsed.client_email || !parsed.private_key) {
    throw new SheetsError('AUTH_FAILED', 'The service-account key file is missing client_email or private_key.');
  }

  try {
    const jwt = new JWT({
      email: parsed.client_email,
      key: parsed.private_key,
      scopes: [SHEETS_SCOPE],
    });
    const { access_token: token } = await jwt.authorize();
    if (!token) throw new Error('No access token returned.');
    return token;
  } catch (error) {
    throw new SheetsError('AUTH_FAILED', redactSheets(String(error)));
  }
}

export type Fetcher = typeof fetch;

async function sheetsRequest(
  token: string,
  path: string,
  init: RequestInit & { method: string },
  fetcher: Fetcher,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SHEETS_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetcher(`${SHEETS_BASE_URL}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/json',
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        ...init.headers,
      },
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new SheetsError('TIMEOUT', `No response within ${SHEETS_TIMEOUT_MS}ms`);
    }
    throw new SheetsError('PROVIDER_ERROR', redactSheets(String(error)));
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text().catch(() => '');

  if (!response.ok) {
    const message = redactSheets(text || response.statusText);
    if (response.status === 401) throw new SheetsError('AUTH_FAILED', message, 401);
    if (response.status === 403) {
      throw new SheetsError(
        'FORBIDDEN',
        `${message} — check the spreadsheet is shared with the service account as Editor.`,
        403,
      );
    }
    if (response.status === 404) throw new SheetsError('NOT_FOUND', message, 404);
    if (response.status === 429) throw new SheetsError('RATE_LIMITED', message, 429);
    throw new SheetsError('PROVIDER_ERROR', message, response.status);
  }

  if (text.length === 0) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new SheetsError('INVALID_RESPONSE', 'Sheets returned a body that was not JSON.');
  }
}

/** Reads a fixed A1 range. Values come back as strings; nothing is evaluated. */
export async function readRange(
  config: SheetsConfig,
  range: string,
  { token, fetcher = fetch }: { token?: string; fetcher?: Fetcher } = {},
): Promise<string[][]> {
  const accessToken = token ?? (await accessTokenFor(config));
  const body = await sheetsRequest(
    accessToken,
    // UNFORMATTED_VALUE with FORMULA off: we want what a reader sees, as text.
    `/${encodeURIComponent(config.spreadsheetId)}/values/${encodeURIComponent(range)}?valueRenderOption=UNFORMATTED_VALUE`,
    { method: 'GET' },
    fetcher,
  );

  const values = (body as { values?: unknown })?.values;
  if (values === undefined) return [];
  if (!Array.isArray(values)) throw new SheetsError('INVALID_RESPONSE', 'Range response had no values array.');

  return values.map((row) =>
    Array.isArray(row) ? row.map((cell) => (cell === null || cell === undefined ? '' : String(cell))) : [],
  );
}

/**
 * Writes a fixed range with RAW values.
 *
 * RAW, never USER_ENTERED: a value starting `=`, `+`, `-` or `@` must land in
 * the cell as text rather than being evaluated as a formula by the spreadsheet.
 */
export async function writeRange(
  config: SheetsConfig,
  range: string,
  values: string[][],
  { token, fetcher = fetch }: { token?: string; fetcher?: Fetcher } = {},
): Promise<{ updatedCells: number; updatedRange: string }> {
  const accessToken = token ?? (await accessTokenFor(config));
  const body = await sheetsRequest(
    accessToken,
    `/${encodeURIComponent(config.spreadsheetId)}/values/${encodeURIComponent(range)}?valueInputOption=RAW`,
    { method: 'PUT', body: JSON.stringify({ range, majorDimension: 'ROWS', values }) },
    fetcher,
  );

  const row = body as { updatedCells?: unknown; updatedRange?: unknown };
  return {
    updatedCells: typeof row.updatedCells === 'number' ? row.updatedCells : 0,
    updatedRange: typeof row.updatedRange === 'string' ? row.updatedRange : range,
  };
}

/** Clears a range so an export never leaves stale rows below the new ones. */
export async function clearRange(
  config: SheetsConfig,
  range: string,
  { token, fetcher = fetch }: { token?: string; fetcher?: Fetcher } = {},
): Promise<void> {
  const accessToken = token ?? (await accessTokenFor(config));
  await sheetsRequest(
    accessToken,
    `/${encodeURIComponent(config.spreadsheetId)}/values/${encodeURIComponent(range)}:clear`,
    { method: 'POST', body: JSON.stringify({}) },
    fetcher,
  );
}

export interface SpreadsheetInfo {
  title: string;
  tabs: string[];
}

/** Read-only probe: proves access and that the expected tabs exist. */
export async function describeSpreadsheet(
  config: SheetsConfig,
  { token, fetcher = fetch }: { token?: string; fetcher?: Fetcher } = {},
): Promise<SpreadsheetInfo> {
  const accessToken = token ?? (await accessTokenFor(config));
  const body = await sheetsRequest(
    accessToken,
    `/${encodeURIComponent(config.spreadsheetId)}?fields=properties.title,sheets.properties.title`,
    { method: 'GET' },
    fetcher,
  );

  const row = body as {
    properties?: { title?: unknown };
    sheets?: Array<{ properties?: { title?: unknown } }>;
  };

  return {
    title: typeof row.properties?.title === 'string' ? row.properties.title : 'unknown',
    tabs: (row.sheets ?? [])
      .map((sheet) => sheet.properties?.title)
      .filter((title): title is string => typeof title === 'string'),
  };
}

export async function probeSheets(
  config: SheetsConfig,
  deps: { token?: string; fetcher?: Fetcher } = {},
): Promise<
  | { ok: true; title: string; tabs: string[]; hasMenuTab: boolean; hasReportTab: boolean }
  | { ok: false; code: SheetsErrorCode; message: string }
> {
  try {
    const info = await describeSpreadsheet(config, deps);
    return {
      ok: true,
      title: info.title,
      tabs: info.tabs,
      hasMenuTab: info.tabs.includes(MENU_TAB),
      hasReportTab: info.tabs.includes(REPORT_TAB),
    };
  } catch (error) {
    if (error instanceof SheetsError) return { ok: false, code: error.code, message: error.message };
    return { ok: false, code: 'PROVIDER_ERROR', message: redactSheets(String(error)) };
  }
}

/**
 * Neutralises a value that a spreadsheet would otherwise treat as a formula.
 *
 * Used on export even though RAW already prevents evaluation, because the
 * exported sheet may later be downloaded as CSV and opened in a tool that is
 * less careful than Sheets is.
 */
export function formulaSafe(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}
