# DineLoop

A guest retention and experience manager for a single restaurant. A guest scans the QR code on their table, joins, orders, and leaves feedback; staff run the floor from a workspace; and a bounded agent proposes follow-ups that a human approves before anything is sent.

Demo venue: **Bella Casa**, with synthetic guests. Nothing in this repository contains real customer data.

**It does not send email, write to a spreadsheet, or call anything external unless you explicitly turn that on.** Out of the box it runs entirely locally, in demo mode, against a SQLite file.

---

## Requirements

| | |
|---|---|
| Node | **≥ 22.12** (`engines` in `package.json`; built and tested on 22.23) |
| npm | 10+, lockfile committed — use `npm ci` for a reproducible install |
| Database | SQLite, created locally. No server to run. |
| Provider keys | **All optional.** Absent keys make a feature report "Not configured"; the app still runs. |

Native module note: `better-sqlite3` compiles on install, so a clean `npm ci` needs a working toolchain (build-essential / Xcode CLT).

## Quick start

```bash
npm ci
cp .env.example .env.local        # then fill in the three required values below
npm run db:migrate                # creates prisma/dineloop-demo.db
npm run db:seed                   # synthetic venue, menu, guests, rewards
npm run dev                       # http://localhost:3000
```

Three values in `.env.local` have no sensible default and the app will refuse to start without them:

```bash
# 1. Signing secret for unsubscribe tokens
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"

# 2. Staff password — prints the hash to paste into ADMIN_PASSWORD_HASH.
#    The plaintext is never written to disk.
npm run staff:password -- "your-chosen-password"

# 3. DATABASE_URL — already set in .env.example; the filename must contain
#    "demo" or "test", or the seed refuses to run.
```

Every other variable is commented in [`.env.example`](.env.example), which is the authoritative list.

Sign in at `/login` with the password you hashed. The guest side needs no login — it is reached by table URL.

### Seeded guests

`npm run db:seed` prints row counts, the demo reward codes and a one-line note per guest. (Table URLs come from `npm run qr`, which resolves the hashed slugs.) The guests are built to exercise different policy outcomes — one is eligible for a reminder, one has an identical follow-up already queued, one has revoked consent, one has a low rating that suppresses promotion. That spread is what makes a retention run worth watching.

Re-running the seed is idempotent: it has been run twice against a fresh database and produced identical counts.

## Testing on a phone

The QR codes encode `APP_BASE_URL`, so for a real scan it must be an address your phone can reach:

```bash
# .env.local
APP_BASE_URL="http://192.168.1.20:3000"   # your machine's LAN address

npm run dev -- --hostname 0.0.0.0
npm run qr                                 # writes a PNG per table to tmp/qr/
```

Then scan from a phone on the same network. Table slugs are hashed, not sequential, so a guest cannot reach another table's page by counting.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` / `npm start` | Production build and serve |
| `npm run db:migrate` | Apply migrations (dev) |
| `npm run db:deploy` | Apply migrations (non-interactive, for deploys) |
| `npm run db:seed` | Seed synthetic demo data |
| `npm run qr` | Write table QR codes to `tmp/qr/` |
| `npm run worker` | Long-lived scheduler; runs a retention check every `AGENT_INTERVAL_SECONDS` |
| `npm run agent:once` | One retention check from the CLI — same service the Run check button calls |
| `npm run verify:gemini` | One real structured-output call with synthetic data, then the same guards a run applies |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm test` | Vitest unit suite |
| `npm run test:e2e` | Playwright browser suite |

Browser tests run with `GEMINI_API_KEY` blanked (see `playwright.config.ts`), so the suite exercises the deterministic fixture decider and never spends quota or goes red because a model is briefly overloaded.

## Demo, fixture and live

Three distinct things, kept distinct on purpose:

| Mode | How you get it | What happens |
|---|---|---|
| **Demo** (default) | `DEMO_MODE="demo"` | No external side effects at all. Dispatch is recorded as `SIMULATED`. |
| **Fixture decisions** | No `GEMINI_API_KEY` | A deterministic policy-driven decider stands in for the model. The UI names it, rather than claiming a model ran. |
| **Live** | `DEMO_MODE="live"` **and** `LIVE_SENDING_ENABLED="true"` **and** a complete Resend config **and** operator action in the UI | One real send, to one allowlisted address. |

There is no partial live mode. If any part of the Resend configuration is missing, `resolveDispatcher()` returns the fixture — it does not half-send.

Live sending is additionally gated, in order, by: the master switch, an exactly-one-contact segment check, a recipient-match check against `LIVE_TEST_EMAIL`, and a provider suppression check. Each refuses before anything is written. A send timeout is recorded `UNKNOWN` and is never retried, because retrying an ambiguous send is how you mail someone twice.

## Providers

All three are optional, and none requires paid billing. Step-by-step setup, including the failure modes actually hit during the build, is in **[`docs/04-integration-setup.md`](docs/04-integration-setup.md)**.

| Provider | Role | Status |
|---|---|---|
| **Gemini** | Drafts follow-ups; powers the guest menu assistant | Verified working against a live key with synthetic data |
| **Resend** | The one real marketing send, via segment-addressed Broadcasts | Adapter built to documented endpoints; **no live call has been made from this environment** |
| **Google Sheets** | Menu import and retention report export | Adapter built; **not verified live from this environment** |

Settings → Integrations has a **Check connections** button. It is read-only — it sends nothing and writes nothing — and only it may upgrade a provider from "Credentials present" to "Connected". A key existing in the environment is never treated as a working connection.

Gemini is not covered by that button, because the app's only Gemini call is a generation. Verify it with `npm run verify:gemini`, or by running a check on the Follow-ups page.

## What the agent may and may not do

The model returns a **bounded structured proposal**. It never performs a side effect.

Everything that matters is deterministic code the model cannot reach: consent, eligibility, reward rules, cooldown, per-run and per-day budgets, duplicate suppression, approval, idempotency, dispatch and audit. The model cannot supply a recipient, a discount amount, a URL, or an allergy assurance — a proposal naming anything outside the permitted set is rejected before it is persisted.

What the model sees is a pseudonymous snapshot. Raw guest comments never leave the database.

Every proposal is persisted with its reason codes, so a skipped guest records *why* it was skipped. Approval re-runs every check against committed state, so consent revoked between proposal and approval still blocks the send.

## Layout

```
src/app/r/[tableSlug]/        Guest: menu, cart, rewards, feedback
src/app/app/                  Staff workspace: orders, guests, menu, feedback,
                              automation (follow-ups), settings
src/app/api/guest/            Guest endpoints — session-scoped
src/app/api/staff/            Staff endpoints — all behind requireStaff()
src/app/unsubscribe/[token]/  Consent revocation; GET confirms, POST mutates

src/server/domain/            Business rules: orders, rewards, policy, consent,
                              feedback, metrics, money, dates
src/server/agent/             run.ts (the retention check), decision.ts,
                              executor.ts, gemini.ts, outbox.ts
src/server/integrations/      resend.ts, sheets.ts, menu-import, report-export
src/server/auth/              Session guards
src/server/config.ts          Zod-validated env; server-only, throws if imported
                              from the browser bundle

prisma/schema.prisma          Schema; money is Int minor units, timestamps UTC
scripts/                      worker, agent-once, verify-gemini, qr, staff:password
tests/unit, tests/e2e         Vitest and Playwright
docs/                         Research, solution design, design system,
                              provider setup, build status
```

Conventions the code relies on: **money is an integer in minor units**, never a float. **All timestamps are stored and compared in UTC**; business dates are derived using `APP_TIMEZONE` in code, never by storing local time. Client-sent totals and client-chosen IDs are not trusted — both are re-read server-side.

## Scope

Built: QR table sessions, guest enrolment with explicit consent, menu assistant, ordering with idempotency, order completion and visit recording, feedback with automatic case opening on low ratings, reward issue/expiry/redemption, staff workspace with real metrics, the retention agent with policy engine and approval queue, a local scheduler, unsubscribe, and Resend + Sheets adapters.

Not built, deliberately: payments, POS or delivery integration, multi-restaurant tenancy, staff roles beyond a single operator login, and push notifications.

`docs/BUILD_STATUS.md` carries the full record — what was built per phase, the exact commands run with their results, defects found and fixed, and the honest gaps at each boundary. The FR → surface → service → test matrix is in its section 4.

## Deploying

**This app does not run on Vercel or any serverless platform as written.** Three concrete blockers, none of them a config flag:

1. `better-sqlite3` is a native module writing to a local file. Serverless filesystems are ephemeral — the database would be empty or reset on every invocation.
2. `npm run worker` is a long-lived process holding a database lease. There is nowhere for it to live in a function runtime.
3. `serverExternalPackages` in `next.config.ts` keeps the native driver out of the server bundle, which assumes a real Node process.

To put it on Vercel you would need to: move the datasource to Postgres (schema and domain code are portable; the Prisma adapter and `DATABASE_URL` are not), replace the worker with a Vercel Cron route that calls `runRetentionCheck`, and re-run the migrations against the new database. The `RunBusyError` lease that stops a scheduled tick and a manual run from overlapping would need re-checking under a serverless concurrency model.

What it *does* run on today, unchanged: any host that gives you a persistent filesystem and a real process — a VPS, a container, Fly.io, Railway. Mount a volume for the SQLite file, run `npm run db:deploy` then `npm start`, and run `npm run worker` as a second process.

## Security

Secrets are server-side only; there is no `NEXT_PUBLIC` provider key. `.env.local`, the SQLite database and any service-account JSON are git-ignored and must stay that way. All input is validated with Zod and all authorisation is enforced in server handlers, not in the UI. Credentials are redacted from logs, and no guest identity is sent to a model.
