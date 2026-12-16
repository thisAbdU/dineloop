import { EmptyState } from '@/components/ui';

/** FR01: an invalid table link gets a clear error, not a blank page. */
export default function TableNotFound() {
  return (
    <main className="mx-auto max-w-[560px] px-5 py-16">
      <EmptyState
        title="We could not find that table"
        description="The code may be out of date. Please ask a member of staff for the current one."
      />
    </main>
  );
}
