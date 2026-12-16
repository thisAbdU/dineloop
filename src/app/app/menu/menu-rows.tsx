'use client';

import { useState } from 'react';
import { Button, StatusLabel, cx } from '@/components/ui';
import { formatMinor } from '@/server/domain/money';
import type { StaffMenuItem } from '@/server/domain/menu';

/**
 * Price and availability, edited in place.
 *
 * The price field is major units for the operator and converted to integer
 * minor units before it is sent; the server validates the integer again.
 */
export function MenuRows({
  items,
  categories,
  currency,
}: {
  items: StaffMenuItem[];
  categories: string[];
  currency: string;
}) {
  const [active, setActive] = useState(categories[0] ?? '');
  const visible = items.filter((item) => item.categoryName === active);

  return (
    <>
      <div role="tablist" aria-label="Menu categories" className="mb-4 flex flex-wrap gap-1">
        {categories.map((category) => (
          <button
            key={category}
            role="tab"
            type="button"
            aria-selected={category === active}
            onClick={() => setActive(category)}
            className={cx(
              'min-h-[40px] rounded-[var(--radius-control)] border px-4 text-base',
              category === active
                ? 'border-accent bg-accent-pale font-medium text-ink'
                : 'border-border bg-surface text-secondary hover:bg-accent-pale',
            )}
          >
            {category}
          </button>
        ))}
      </div>

      <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-border bg-surface">
        <table className="w-full min-w-[720px] border-collapse text-base">
          <thead>
            <tr className="border-b border-border bg-surface text-left text-sm text-secondary">
              {/* Sticky, for the same reason as the guest table. */}
              <th scope="col" className="sticky left-0 z-10 bg-inherit px-5 py-3 font-medium">
                Item
              </th>
              <th scope="col" className="px-5 py-3 font-medium">Price</th>
              <th scope="col" className="px-5 py-3 font-medium">Available</th>
              <th scope="col" className="px-5 py-3 font-medium">Reward eligible</th>
              <th scope="col" className="px-5 py-3 font-medium">Save</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((item) => (
              <MenuRow key={item.id} item={item} currency={currency} />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function MenuRow({ item, currency }: { item: StaffMenuItem; currency: string }) {
  const [price, setPrice] = useState((item.priceMinor / 100).toFixed(2));
  const [available, setAvailable] = useState(item.available);
  const [rewardEligible, setRewardEligible] = useState(item.rewardEligible);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const dirty =
    price !== (item.priceMinor / 100).toFixed(2) ||
    available !== item.available ||
    rewardEligible !== item.rewardEligible;

  async function save() {
    const parsed = Number(price);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setError('Enter a price of zero or more.');
      return;
    }
    // Round rather than truncate so 7.615 does not quietly become 7.61.
    const priceMinor = Math.round(parsed * 100);

    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const response = await fetch('/api/staff/menu', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ menuItemId: item.id, priceMinor, available, rewardEligible }),
      });
      const body = (await response.json().catch(() => null)) as
        | { priceMinor?: number; error?: { message?: string } }
        | null;

      if (!response.ok || typeof body?.priceMinor !== 'number') {
        setError(body?.error?.message ?? 'Could not save that change.');
        return;
      }

      // Show what the server stored, not what was typed.
      setSaved(body.priceMinor);
      setPrice((body.priceMinor / 100).toFixed(2));
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <tr className="border-b border-border bg-surface last:border-b-0">
      <th scope="row" className="sticky left-0 z-10 bg-inherit px-5 py-3 text-left font-normal">
        <span className="font-medium text-ink">{item.name}</span>
        <span className="block text-sm text-secondary">{item.description}</span>
        {error ? (
          <span role="alert" className="mt-1 block text-sm text-danger">
            {error}
          </span>
        ) : null}
        {saved !== null ? (
          <span className="mt-1 block text-sm text-success">
            Saved · now {formatMinor(saved, currency)}
          </span>
        ) : null}
      </th>
      <td className="px-5 py-3">
        <label className="sr-only" htmlFor={`price-${item.id}`}>
          Price for {item.name}
        </label>
        <input
          id={`price-${item.id}`}
          inputMode="decimal"
          value={price}
          onChange={(event) => setPrice(event.target.value)}
          className="min-h-[44px] w-[6.5rem] rounded-[var(--radius-control)] border border-border bg-surface px-3 text-base tabular-nums text-ink"
        />
      </td>
      <td className="px-5 py-3">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={available}
            onChange={(event) => setAvailable(event.target.checked)}
            className="size-5 accent-[var(--color-accent)]"
          />
          <StatusLabel tone={available ? 'good' : 'review'}>{available ? 'Yes' : 'Sold out'}</StatusLabel>
        </label>
      </td>
      <td className="px-5 py-3">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={rewardEligible}
            onChange={(event) => setRewardEligible(event.target.checked)}
            className="size-5 accent-[var(--color-accent)]"
          />
          <span className="text-sm text-secondary">{rewardEligible ? 'Yes' : 'No'}</span>
        </label>
      </td>
      <td className="px-5 py-3">
        <Button onClick={save} disabled={busy || !dirty}>
          {busy ? 'Saving…' : 'Save'}
        </Button>
      </td>
    </tr>
  );
}
