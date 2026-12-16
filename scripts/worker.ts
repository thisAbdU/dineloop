/**
 * Local scheduled worker.
 *
 * A plain long-lived process against the same database, not a serverless
 * timer: it holds the same database lease a manual run does, so a tick and an
 * operator pressing Run check can never evaluate at once.
 *
 *   npm run worker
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
const intervalMs = config.AGENT_INTERVAL_SECONDS * 1000;

let stopping = false;
let active: Promise<unknown> = Promise.resolve();

function stamp(): string {
  return new Date().toISOString();
}

async function tick() {
  try {
    const provider = await resolveDecisionProvider();
    const dispatcher = await resolveDispatcher();
    const summary = await runRetentionCheck({ trigger: 'SCHEDULED', provider, dispatcher }, { prisma });
    console.log(
      `${stamp()} run ${summary.runId} · ${summary.candidateCount} evaluated · ` +
        `${summary.actionCount} proposed · ${summary.skippedCount} skipped · ${summary.outcome}`,
    );
  } catch (error) {
    if (error instanceof RunBusyError) {
      console.log(`${stamp()} skipped — another run holds the lease`);
      return;
    }
    console.error(`${stamp()} run failed — ${error instanceof Error ? error.message : 'unknown error'}`);
  }
}

console.log(
  `${stamp()} worker starting · every ${config.AGENT_INTERVAL_SECONDS}s · mode ${config.DEMO_MODE} · ` +
    `${config.liveSendingAllowed ? 'LIVE SENDING ENABLED' : 'no external sends'}`,
);

active = tick();
const timer = setInterval(() => {
  if (!stopping) active = tick();
}, intervalMs);

/** Graceful shutdown: stop scheduling, let the current run finish, release cleanly. */
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  console.log(`${stamp()} ${signal} received — finishing the current run`);
  clearInterval(timer);
  await active.catch(() => undefined);
  await prisma.$disconnect();
  console.log(`${stamp()} worker stopped`);
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
