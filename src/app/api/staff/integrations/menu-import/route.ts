import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaff, getDemoRestaurant } from '@/server/auth/guards';
import { AppError, badRequest, toErrorResponse } from '@/server/http/errors';
import { assertSameOrigin, readJson } from '@/server/http/request';
import { MENU_RANGE, applyMenuImport, previewMenuImport } from '@/server/integrations/menu-import';
import { SheetsError, readRange, sheetsConfigFromEnv } from '@/server/integrations/sheets';

const bodySchema = z.object({ mode: z.enum(['preview', 'apply']) });

/**
 * Menu import. Preview first, then an explicit apply.
 *
 * Apply re-reads the sheet and re-validates rather than trusting the preview,
 * so an edit made between the two cannot slip in unvalidated.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireStaff();

    const { mode } = await readJson(request, bodySchema);
    const config = sheetsConfigFromEnv();
    if (!config) {
      throw badRequest('errors.sheets.notConfigured');
    }

    const restaurant = await getDemoRestaurant();
    const values = await readRange(config, MENU_RANGE);

    if (mode === 'preview') {
      const preview = await previewMenuImport(restaurant.id, values);
      return NextResponse.json({
        valid: preview.valid,
        issues: preview.issues,
        rowCount: preview.rows.length,
        changes: preview.changes,
        untouched: preview.untouched,
      });
    }

    const result = await applyMenuImport(restaurant.id, values);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof SheetsError) {
      return toErrorResponse(
        // A provider code and message: reported, not translated.
        new AppError('BAD_REQUEST', 'errors.sheets.provider', {
          params: { code: error.code, message: error.message },
        }),
      );
    }
    return toErrorResponse(error);
  }
}
