import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaff, getDemoRestaurant } from '@/server/auth/guards';
import { db } from '@/server/db/client';
import { AppError, badRequest, toErrorResponse } from '@/server/http/errors';
import { assertSameOrigin, readJson } from '@/server/http/request';
import {
  MAX_REPORT_DAYS,
  assertReportHasNoPii,
  buildReport,
  reportClearRange,
  reportRange,
  reportToValues,
} from '@/server/integrations/report-export';
import { SheetsError, clearRange, sheetsConfigFromEnv, writeRange } from '@/server/integrations/sheets';

const bodySchema = z.object({
  mode: z.enum(['preview', 'export']),
  days: z.number().int().min(1).max(MAX_REPORT_DAYS).default(7),
});

/**
 * Retention report. Preview the exact rows, then export them.
 *
 * The export clears the dedicated tab's range first, so a shorter report never
 * leaves stale rows underneath, and writes only that tab.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireStaff();

    const { mode, days } = await readJson(request, bodySchema);
    const restaurant = await getDemoRestaurant();

    const rows = await buildReport({
      restaurantId: restaurant.id,
      timezone: restaurant.timezone,
      days,
    });
    const values = reportToValues(rows);

    // Asserted before the values can reach a shared spreadsheet.
    assertReportHasNoPii(values);

    if (mode === 'preview') {
      // `values` is exactly what an export would write — same header, same
      // order, same formula-safe strings — so the preview cannot show one
      // thing and the spreadsheet receive another.
      return NextResponse.json({ values, rowCount: rows.length, range: reportRange(rows.length) });
    }

    const config = sheetsConfigFromEnv();
    if (!config) {
      throw badRequest('errors.sheets.notConfigured');
    }

    await clearRange(config, reportClearRange());
    const written = await writeRange(config, reportRange(rows.length), values);

    await db().integrationLog.create({
      data: {
        provider: 'SHEETS',
        operation: 'EXPORT_RETENTION_REPORT',
        status: 'OK',
        mode: 'LIVE',
        receiptMeta: written.updatedRange,
        rowCount: rows.length,
      },
    });

    return NextResponse.json({ ...written, rowCount: rows.length });
  } catch (error) {
    if (error instanceof SheetsError) {
      return toErrorResponse(
        new AppError('BAD_REQUEST', 'errors.sheets.provider', {
          params: { code: error.code, message: error.message },
        }),
      );
    }
    return toErrorResponse(error);
  }
}
