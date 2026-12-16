/**
 * Guest visual language: warm paper, editorial serif for the venue, generous
 * measure.
 *
 * The column is capped at a readable width rather than filling the viewport —
 * a menu read at 1440px should still look like a menu, not a spreadsheet with
 * the price a thousand pixels from the dish.
 */
export default function GuestLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-paper text-ink">
      <div className="mx-auto w-full max-w-[680px]">{children}</div>
    </div>
  );
}
