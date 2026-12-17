/**
 * Live verification of the Gemini adapter.
 *
 *   npm run verify:gemini                    # uses GEMINI_MODEL
 *   npm run verify:gemini -- gemini-3.8-flash
 *
 * Makes one real structured-output call with an entirely synthetic snapshot —
 * no guest data, no email, no billing — and then runs the same two guards a
 * real run applies. Use it after changing the model, or when a run starts
 * reporting provider errors, to tell "the model is down" apart from "our
 * contract is wrong".
 */
import { loadLocalEnv } from '../src/server/load-env.ts';

loadLocalEnv();

const model = process.argv[2] ?? process.env.GEMINI_MODEL ?? 'gemini-4-hydrogen';
process.env.GEMINI_MODEL = model;

const { resetConfigCache, getConfig } = await import('../src/server/config.ts');
resetConfigCache();
const { geminiDecisionProvider } = await import('../src/server/agent/gemini.ts');
const { checkDraft, assertDecisionIsPermitted } = await import('../src/server/agent/decision.ts');

const config = getConfig();
if (!config.GEMINI_API_KEY) {
  console.error('No GEMINI_API_KEY configured.');
  process.exit(1);
}

console.log(`Model: ${model}`);

// Entirely invented. Nothing here came from the database.
const snapshot = {
  ref: 'guest_synthetic01',
  completedVisits: 1,
  daysSinceLastVisit: 12,
  rewardType: 'FREE_ITEM',
  rewardDaysToExpiry: 2,
  favouriteItem: 'Tagliatelle al ragù',
  ratingBand: 'HIGH' as const,
  openCase: false,
  contactsLast30Days: 0,
  eligibleActions: ['REMIND_REWARD' as const],
};

try {
  const provider = geminiDecisionProvider({ apiKey: config.GEMINI_API_KEY, model });
  const started = Date.now();

  const decision = await provider.decide({
    snapshot,
    offerTerms: 'Complimentary bruschetta with any main course, on your next completed visit.',
    restaurantName: 'Bella Casa',
    locale: 'en',
  });

  console.log(`\nLive call succeeded in ${Date.now() - started}ms.\n`);
  console.log(JSON.stringify(decision, null, 2));

  // The same guards a real run applies.
  assertDecisionIsPermitted(decision, snapshot.eligibleActions);
  const problem = checkDraft(decision);
  console.log(`\nPermitted-action check: PASS`);
  console.log(`Draft check: ${problem ? `REJECTED (${problem.code}: ${problem.message})` : 'PASS'}`);
} catch (error) {
  console.error('\nLive call FAILED.');
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : String(error));
  process.exit(1);
}
