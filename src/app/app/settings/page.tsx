import { getDemoRestaurant } from '@/server/auth/guards';
import { getConfig, providerReadiness } from '@/server/config';
import { db } from '@/server/db/client';
import { listPolicyAudits, loadPolicy } from '@/server/domain/policy';
import { Panel, StatusLabel } from '@/components/ui';
import { PolicyForm } from './policy-form';
import { TableCodes } from './table-codes';
import { IntegrationsPanel } from './integrations-panel';
import { SheetsPanel } from './sheets-panel';

export const dynamic = 'force-dynamic';

const WHEN = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export default async function SettingsPage() {
  const restaurant = await getDemoRestaurant();
  const config = getConfig();

  const [policy, audits, tables] = await Promise.all([
    loadPolicy(restaurant.id),
    listPolicyAudits(restaurant.id),
    db().restaurantTable.findMany({
      where: { restaurantId: restaurant.id },
      orderBy: { label: 'asc' },
      select: { id: true, label: true, slug: true },
    }),
  ]);

  const readiness = providerReadiness(config);

  return (
    <>
      <header className="mb-6">
        <h1 className="text-xl">Settings</h1>
        <p className="mt-1 text-base text-secondary">
          {restaurant.name} · {restaurant.timezone} · {restaurant.currency}
        </p>
      </header>

      <div className="flex flex-col gap-5">
        <Panel title="Mode">
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
            <p className="text-base">
              <span className="text-secondary">Demo mode: </span>
              <span className="font-medium text-ink">{config.DEMO_MODE}</span>
            </p>
            <p className="text-base">
              <span className="text-secondary">External sending: </span>
              <StatusLabel tone={config.liveSendingAllowed ? 'review' : 'good'}>
                {config.liveSendingAllowed ? 'Enabled' : 'Disabled'}
              </StatusLabel>
            </p>
          </div>
          <p className="mt-3 max-w-[70ch] text-sm text-secondary">
            {config.liveSendingAllowed
              ? 'Live sending is on. Messages may leave this machine to the allowlisted test recipient only.'
              : 'No message can leave this machine. Enabling live sending requires both DEMO_MODE=live and LIVE_SENDING_ENABLED=true, and an allowlisted verified test recipient.'}
          </p>
        </Panel>

        <Panel title="Reward and follow-up policy">
          <PolicyForm
            policy={{
              autoMode: policy.autoMode,
              rewardExpirationDays: policy.rewardExpirationDays,
              reminderWindowDays: policy.reminderWindowDays,
              cooldownDays: policy.cooldownDays,
              maxPromosPerGuest30Days: policy.maxPromosPerGuest30Days,
              maxPromosPerRun: policy.maxPromosPerRun,
              maxPromosPerDay: policy.maxPromosPerDay,
              offerTerms: policy.offerTerms,
            }}
          />
        </Panel>

        <Panel title="Recent policy changes">
          {audits.length === 0 ? (
            <p className="text-base text-secondary">No policy change has been recorded yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {audits.map((audit) => (
                <li key={audit.id} className="py-3 first:pt-0 last:pb-0">
                  <p className="text-base text-ink">
                    {audit.changes
                      .map((change) => `${change.field}: ${change.from} → ${change.to}`)
                      .join(', ')}
                  </p>
                  <p className="mt-0.5 text-sm text-secondary">
                    {audit.changedBy} · {WHEN.format(audit.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Table codes">
          <TableCodes tables={tables} baseUrl={config.APP_BASE_URL} />
        </Panel>

        <Panel title="Integrations">
          <IntegrationsPanel readiness={readiness} />
        </Panel>

        <Panel title="Menu and reporting">
          <SheetsPanel configured={readiness.sheets === 'CONFIGURED'} />
        </Panel>
      </div>
    </>
  );
}
