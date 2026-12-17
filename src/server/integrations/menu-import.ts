import { AppError } from '@/server/http/errors';
import type { PrismaClient } from '@/server/db/client';
import { db } from '@/server/db/client';
import { MAX_ORDER_TOTAL_MINOR } from '@/server/domain/money';
import { MAX_IMPORT_ROWS, MENU_TAB } from './sheets';

/**
 * Menu import from a spreadsheet.
 *
 * Two properties this file guarantees:
 *   - it is all or nothing. A single invalid row blocks the whole import, so a
 *     menu is never half-updated;
 *   - it never deletes. An item absent from the sheet is left alone, because a
 *     missing row is far more likely to be an editing mistake than an
 *     instruction to remove a dish that has order history attached.
 *
 * Cell text is data. It is validated and stored; it is never evaluated, and a
 * cell beginning `=` is just a string that fails validation on the fields where
 * that matters.
 */

export const MENU_HEADER = [
  'external_key',
  'category',
  'name',
  'description',
  'ingredients',
  'allergen_status',
  'price_minor',
  'available',
  'reward_eligible',
] as const;

export const MENU_RANGE = `${MENU_TAB}!A1:I${MAX_IMPORT_ROWS + 1}`;

export interface ImportIssue {
  /** 1-based row in the sheet, counting the header. */
  row: number;
  column: string;
  message: string;
}

export interface ParsedMenuRow {
  externalKey: string;
  category: string;
  name: string;
  description: string;
  ingredients: string;
  allergenStatus: 'VERIFIED' | 'UNKNOWN';
  priceMinor: number;
  available: boolean;
  rewardEligible: boolean;
}

export interface ImportPreview {
  valid: boolean;
  issues: ImportIssue[];
  rows: ParsedMenuRow[];
  /** What would change, computed against current records. */
  changes: Array<{
    externalKey: string;
    name: string;
    kind: 'NEW' | 'UPDATED' | 'UNCHANGED';
    details: string[];
  }>;
  untouched: number;
}

const BOOLEANS: Record<string, boolean> = {
  true: true,
  false: false,
  yes: true,
  no: false,
  y: true,
  n: false,
  '1': true,
  '0': false,
};

function parseBoolean(raw: string): boolean | null {
  return BOOLEANS[raw.trim().toLowerCase()] ?? null;
}

/**
 * Validates the whole sheet before anything is written.
 *
 * Every problem is collected rather than stopping at the first, so an operator
 * fixes one spreadsheet and re-imports once.
 */
export function parseMenuSheet(values: string[][]): { issues: ImportIssue[]; rows: ParsedMenuRow[] } {
  const issues: ImportIssue[] = [];
  const rows: ParsedMenuRow[] = [];

  if (values.length === 0) {
    issues.push({ row: 1, column: 'sheet', message: 'The sheet is empty.' });
    return { issues, rows };
  }

  const header = (values[0] ?? []).map((cell) => cell.trim().toLowerCase());
  for (const [index, expected] of MENU_HEADER.entries()) {
    if (header[index] !== expected) {
      issues.push({
        row: 1,
        column: expected,
        message: `Expected column ${index + 1} to be "${expected}" but found "${header[index] ?? '(empty)'}".`,
      });
    }
  }
  if (issues.length > 0) return { issues, rows };

  const body = values.slice(1).filter((row) => row.some((cell) => cell.trim().length > 0));

  if (body.length > MAX_IMPORT_ROWS) {
    issues.push({
      row: 1,
      column: 'sheet',
      message: `The sheet has ${body.length} rows; at most ${MAX_IMPORT_ROWS} can be imported at once.`,
    });
    return { issues, rows };
  }

  const seen = new Map<string, number>();

  body.forEach((raw, index) => {
    const rowNumber = index + 2;
    const cell = (column: number) => (raw[column] ?? '').trim();

    const externalKey = cell(0);
    const category = cell(1);
    const name = cell(2);
    const description = cell(3);
    const ingredients = cell(4);
    const allergenRaw = cell(5).toUpperCase();
    const priceRaw = cell(6);
    const availableRaw = cell(7);
    const rewardRaw = cell(8);

    if (externalKey.length === 0) {
      issues.push({ row: rowNumber, column: 'external_key', message: 'A stable key is required.' });
    } else if (!/^[\w.:-]{1,64}$/.test(externalKey)) {
      issues.push({
        row: rowNumber,
        column: 'external_key',
        message: 'Use only letters, digits, dot, colon, underscore or hyphen (max 64).',
      });
    } else {
      const previous = seen.get(externalKey);
      if (previous !== undefined) {
        issues.push({
          row: rowNumber,
          column: 'external_key',
          message: `Duplicate of row ${previous}. Each key must appear once.`,
        });
      }
      seen.set(externalKey, rowNumber);
    }

    if (category.length === 0) {
      issues.push({ row: rowNumber, column: 'category', message: 'A category is required.' });
    }
    if (name.length === 0) {
      issues.push({ row: rowNumber, column: 'name', message: 'A name is required.' });
    }
    if (name.length > 120) {
      issues.push({ row: rowNumber, column: 'name', message: 'Name is longer than 120 characters.' });
    }
    if (description.length > 400) {
      issues.push({ row: rowNumber, column: 'description', message: 'Description is longer than 400 characters.' });
    }

    if (allergenRaw !== 'VERIFIED' && allergenRaw !== 'UNKNOWN') {
      issues.push({
        row: rowNumber,
        column: 'allergen_status',
        message: 'Must be exactly VERIFIED or UNKNOWN.',
      });
    }

    // Integer minor units only: a decimal here is almost always someone typing
    // major units, which would silently price a dish at a hundredth.
    const priceMinor = Number(priceRaw);
    if (priceRaw.length === 0) {
      issues.push({ row: rowNumber, column: 'price_minor', message: 'A price in minor units is required.' });
    } else if (!Number.isInteger(priceMinor)) {
      issues.push({
        row: rowNumber,
        column: 'price_minor',
        message: `"${priceRaw}" is not a whole number of minor units (cents).`,
      });
    } else if (priceMinor < 0 || priceMinor > MAX_ORDER_TOTAL_MINOR) {
      issues.push({ row: rowNumber, column: 'price_minor', message: 'Price is out of range.' });
    }

    const available = parseBoolean(availableRaw);
    if (available === null) {
      issues.push({ row: rowNumber, column: 'available', message: `"${availableRaw}" is not true or false.` });
    }

    const rewardEligible = parseBoolean(rewardRaw);
    if (rewardEligible === null) {
      issues.push({
        row: rowNumber,
        column: 'reward_eligible',
        message: `"${rewardRaw}" is not true or false.`,
      });
    }

    if (
      externalKey &&
      category &&
      name &&
      (allergenRaw === 'VERIFIED' || allergenRaw === 'UNKNOWN') &&
      Number.isInteger(priceMinor) &&
      available !== null &&
      rewardEligible !== null
    ) {
      rows.push({
        externalKey,
        category,
        name,
        description,
        ingredients,
        allergenStatus: allergenRaw,
        priceMinor,
        available,
        rewardEligible,
      });
    }
  });

  return { issues, rows };
}

/** Builds the preview an operator confirms. Reads current state; writes nothing. */
export async function previewMenuImport(
  restaurantId: string,
  values: string[][],
  { prisma = db() }: { prisma?: PrismaClient } = {},
): Promise<ImportPreview> {
  const { issues, rows } = parseMenuSheet(values);

  const existing = await prisma.menuItem.findMany({
    where: { restaurantId },
    select: {
      externalKey: true,
      name: true,
      description: true,
      ingredients: true,
      allergenStatus: true,
      priceMinor: true,
      available: true,
      rewardEligible: true,
    },
  });
  const byKey = new Map(existing.map((item) => [item.externalKey, item]));

  const changes = rows.map((row) => {
    const current = byKey.get(row.externalKey);
    if (!current) {
      return { externalKey: row.externalKey, name: row.name, kind: 'NEW' as const, details: ['New item'] };
    }

    const details: string[] = [];
    if (current.name !== row.name) details.push(`name: ${current.name} → ${row.name}`);
    if (current.priceMinor !== row.priceMinor) {
      details.push(`price: ${current.priceMinor} → ${row.priceMinor}`);
    }
    if (current.available !== row.available) details.push(`available: ${current.available} → ${row.available}`);
    if (current.rewardEligible !== row.rewardEligible) {
      details.push(`reward eligible: ${current.rewardEligible} → ${row.rewardEligible}`);
    }
    if (current.allergenStatus !== row.allergenStatus) {
      details.push(`allergen status: ${current.allergenStatus} → ${row.allergenStatus}`);
    }
    if (current.description !== row.description) details.push('description changed');
    if (current.ingredients !== row.ingredients) details.push('ingredients changed');

    return {
      externalKey: row.externalKey,
      name: row.name,
      kind: details.length === 0 ? ('UNCHANGED' as const) : ('UPDATED' as const),
      details,
    };
  });

  const importedKeys = new Set(rows.map((row) => row.externalKey));

  return {
    valid: issues.length === 0 && rows.length > 0,
    issues,
    rows,
    changes,
    // Items not in the sheet are left exactly as they are.
    untouched: existing.filter((item) => !importedKeys.has(item.externalKey)).length,
  };
}

export interface ImportResult {
  created: number;
  updated: number;
  unchanged: number;
  untouched: number;
}

/**
 * Applies a validated import in one transaction.
 *
 * Re-validates rather than trusting the preview: the sheet is read again by the
 * caller, and a preview that is no longer valid must not be applied.
 */
export async function applyMenuImport(
  restaurantId: string,
  values: string[][],
  { prisma = db() }: { prisma?: PrismaClient } = {},
): Promise<ImportResult> {
  const preview = await previewMenuImport(restaurantId, values, { prisma });
  if (!preview.valid) {
    // A typed error with a key, rather than a plain Error the route has to
    // re-identify by matching on its English prefix.
    throw new AppError(
      'UNPROCESSABLE',
      preview.issues.length > 0 ? 'errors.import.blockedIssues' : 'errors.import.blockedEmpty',
      { params: { count: preview.issues.length } },
    );
  }

  return prisma.$transaction(async (tx) => {
    let created = 0;
    let updated = 0;
    let unchanged = 0;

    // Two lookups that were per-row are done once for the whole sheet. Against
    // a local file this only saved microseconds; against a remote database
    // every statement is a network round trip, and a 12-row sheet was issuing
    // 36 of them sequentially — enough to exceed the transaction timeout.
    const categoryIds = new Map<string, string>();
    for (const name of new Set(preview.rows.map((row) => row.category))) {
      const category = await tx.menuCategory.upsert({
        where: { restaurantId_name: { restaurantId, name } },
        update: {},
        create: { restaurantId, name, sortOrder: 0 },
        select: { id: true },
      });
      categoryIds.set(name, category.id);
    }

    const existingIds = new Map(
      (
        await tx.menuItem.findMany({
          where: { restaurantId, externalKey: { in: preview.rows.map((row) => row.externalKey) } },
          select: { id: true, externalKey: true },
        })
      ).map((item) => [item.externalKey, item.id] as const),
    );

    for (const row of preview.rows) {
      const categoryId = categoryIds.get(row.category)!;
      const existing = existingIds.get(row.externalKey);

      const data = {
        categoryId,
        name: row.name,
        description: row.description,
        ingredients: row.ingredients,
        allergenStatus: row.allergenStatus,
        priceMinor: row.priceMinor,
        available: row.available,
        rewardEligible: row.rewardEligible,
      };

      if (existing) {
        await tx.menuItem.update({ where: { id: existing }, data });
        const change = preview.changes.find((entry) => entry.externalKey === row.externalKey);
        if (change?.kind === 'UNCHANGED') unchanged += 1;
        else updated += 1;
      } else {
        await tx.menuItem.create({ data: { ...data, restaurantId, externalKey: row.externalKey } });
        created += 1;
      }
    }

    return { created, updated, unchanged, untouched: preview.untouched };
  });
}
