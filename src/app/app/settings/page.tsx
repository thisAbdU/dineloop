import { getDemoRestaurant } from '@/server/auth/guards';
import { getConfig, providerReadiness } from '@/server/config';
import { db } from '@/server/db/client';
import { listPolicyAudits, loadPolicy } from '@/server/domain/policy';
import { Panel, StatusLabel } from '@/components/ui';
import { getLocale, getT } from '@/i18n/server';
import { formatWhenWithYear } from '@/i18n/format';
import { LanguageSwitch } from '@/i18n/language-switch';
import { PolicyForm } from './policy-form';
import { TableCodes } from './table-codes';
import { IntegrationsPanel } from './integrations-panel';
import { SheetsPanel } from './sheets-panel';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const [restaurant, locale, t] = await Promise.all([getDemoRestaurant(), getLocale(), getT()]);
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
        <h1 className="text-xl">{t('staff.settings.title')}</h1>
        {/* Timezone and currency are configuration identifiers, not copy: they
            read the same in both interfaces and are never converted. */}
        <p className="mt-1 text-base text-secondary">
          <span dir="auto">{restaurant.name}</span> ·{' '}
          <bdi dir="ltr">{restaurant.timezone}</bdi> · <bdi dir="ltr">{restaurant.currency}</bdi>
        </p>
      </header>

      <div className="flex flex-col gap-5">
        <Panel title={t('staff.settings.mode')}>
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
            <p className="text-base">
              <span className="text-secondary">{t('staff.settings.demoMode')}</span>
              <span className="font-medium text-ink">
                {config.DEMO_MODE === 'live'
                  ? t('staff.nav.mode.live')
                  : t('staff.nav.mode.demo')}
              </span>
            </p>
            <p className="text-base">
              <span className="text-secondary">{t('staff.settings.externalSending')}</span>
              <StatusLabel tone={config.liveSendingAllowed ? 'review' : 'good'}>
                {config.liveSendingAllowed
                  ? t('staff.settings.enabled')
                  : t('staff.settings.disabled')}
              </StatusLabel>
            </p>
          </div>
          <p className="mt-3 max-w-[70ch] text-sm text-secondary">
            {config.liveSendingAllowed
              ? t('staff.settings.live.note')
              : t('staff.settings.demo.note')}
          </p>
        </Panel>

        <Panel title={t('staff.settings.language')}>
          <LanguageSwitch current={locale} label={t('common.language')} />
          <p className="mt-3 max-w-[70ch] text-sm text-secondary">
            {t('staff.settings.language.note')}
          </p>
        </Panel>

        <Panel title={t('staff.settings.policy')}>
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

        <Panel title={t('staff.settings.audits')}>
          {audits.length === 0 ? (
            <p className="text-base text-secondary">{t('staff.settings.audits.empty')}</p>
          ) : (
            <ul className="divide-y divide-border">
              {audits.map((audit) => (
                <li key={audit.id} className="py-3 first:pt-0 last:pb-0">
                  {/* Field names and stored values are the audit record: shown
                      exactly as written, left to right, never translated. */}
                  <bdi dir="ltr" className="block text-base text-ink">
                    {audit.changes
                      .map((change) => `${change.field}: ${change.from} → ${change.to}`)
                      .join(', ')}
                  </bdi>
                  <p className="mt-0.5 text-sm text-secondary">
                    <span dir="auto">{audit.changedBy}</span> ·{' '}
                    {formatWhenWithYear(audit.createdAt, locale)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={t('staff.settings.tables')}>
          <TableCodes tables={tables} baseUrl={config.APP_BASE_URL} />
        </Panel>

        <Panel title={t('staff.settings.integrations')}>
          <IntegrationsPanel readiness={readiness} />
        </Panel>

        <Panel title={t('staff.settings.sheets')}>
          <SheetsPanel configured={readiness.sheets === 'CONFIGURED'} />
        </Panel>
      </div>
    </>
  );
}
