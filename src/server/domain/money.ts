/**
 * Money is always an integer count of minor units (USD cents). There is no
 * float arithmetic anywhere in the money path, and no total is ever accepted
 * from the browser.
 */

export const MAX_LINE_QUANTITY = 10;
export const MAX_ORDER_LINES = 20;
/** Guard against an absurd order slipping through validation. */
export const MAX_ORDER_TOTAL_MINOR = 1_000_000;

export function assertMinorAmount(value: number, label = 'amount'): number {
  if (!Number.isInteger(value)) throw new Error(`${label} must be an integer number of minor units`);
  if (value < 0) throw new Error(`${label} must not be negative`);
  return value;
}

export function lineTotalMinor(priceMinor: number, quantity: number): number {
  assertMinorAmount(priceMinor, 'priceMinor');
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_LINE_QUANTITY) {
    throw new Error(`quantity must be an integer between 1 and ${MAX_LINE_QUANTITY}`);
  }
  return priceMinor * quantity;
}

export function sumMinor(amounts: readonly number[]): number {
  return amounts.reduce((total, amount) => total + assertMinorAmount(amount), 0);
}

export function formatMinor(minor: number, currency = 'USD'): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(minor / 100);
}
