/**
 * One retention check from the CLI.
 *
 * Shares `runRetentionCheck` with the Run check button and the scheduled
 * worker, so what this prints is what the workspace shows.
 *
 *   npm run agent:once
 */
import { loadLocalEnv } from '../src/server/load-env.ts';

loadLocalEnv();

const { createPrismaClient } = await import('../src/server/db/client.ts');
const { getConfig } = await import('../src/server/config.ts');
const { runRetentionCheck, resolveDecisionProvider, resolveDispatcher, RunBusyError } = await import(
  '../src/server/agent/run.ts'
);

const config = getConfig();
const prisma = createPrismaClient(config.DATABASE_URL);

try {
  const provider = await resolveDecisionProvider();
  const dispatcher = await resolveDispatcher();
  console.log(`Decision provider: ${provider.label}`);
  console.log(`Dispatcher: ${dispatcher.label}`);
  if (!config.liveSendingAllowed) console.log('Live sending disabled — dispatch will be SIMULATED.');

  const summary = await runRetentionCheck({ trigger: 'MANUAL', provider, dispatcher }, { prisma });

  console.log(
    `\nRun ${summary.runId}\n` +
      `  trigger ${summary.trigger} · mode ${summary.mode} · model ${summary.modelId ?? 'none'}\n` +
      `  ${summary.candidateCount} evaluated · ${summary.actionCount} proposed · ${summary.skippedCount} skipped\n` +
      `  outcome ${summary.outcome}${summary.error ? ` — ${summary.error}` : ''}`,
  );

  const candidates = await prisma.runCandidate.findMany({
    where: { runId: summary.runId },
    orderBy: { createdAt: 'asc' },
    select: { outcome: true, actionType: true, rationale: true, guest: { select: { name: true } } },
  });
  console.table(
    candidates.map((row) => ({
      guest: row.guest.name,
      outcome: row.outcome,
      action: row.actionType,
      rationale: row.rationale.slice(0, 70),
    })),
  );

  process.exitCode = summary.outcome === 'COMPLETED' ? 0 : 1;
} catch (error) {
  if (error instanceof RunBusyError) {
    console.error('Another retention check is already running. Try again shortly.');
    process.exitCode = 1;
  } else {
    console.error(error instanceof Error ? error.message : 'Retention check failed.');
    process.exitCode = 1;
  }
} finally {
  await prisma.$disconnect();
}
