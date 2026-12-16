# DineLoop — Solution design and high-level SRS

Status: proposal for review, not approved. Role: Guest Retention and Experience Manager in the independent restaurant industry. Product: a small restaurant workspace and mobile guest journey powered by a bounded, proactive agent. Fictional venue: Bella Casa. Currency USD, timezone configurable (default Africa/Addis_Ababa). Read research for rationale and citations.

## Scope and actors
- Guest: browse menu without registration; optionally enroll, consent separately to promotional email, receive first-visit reward, ask menu questions, submit order/feedback, view reward and unsubscribe. Guest identity is scoped to a signed session; do not expose other guest records. No payment or real kitchen integration.
- Staff/owner: authenticate with local configured credentials; manage menu availability, complete orders, redeem rewards, view guest histories, respond to recovery tasks, configure agent policies, approve actions and run/export reports.
- Agent: evaluate eligible guests on a schedule, propose one bounded action per guest per run, draft appropriate content, request approval when necessary, and execute preapproved low-risk actions via providers. Human staff own refunds, exceptional discounts, complaint resolution and actual service.

## Core flows and functional requirements

| ID | Requirement and acceptance condition |
|---|---|
| FR01 | QR per seeded table links to a valid public menu. QR points to configurable app URL and works on mobile via LAN or approved HTTPS; invalid table link has clear error. |
| FR02 | Menu accessible without signup. Optional profile (first name, normalized email, optional birthday month/day only if enabled) and explicit unchecked marketing opt-in. Do not require phone or DOB. Unique email per venue; no existing-account takeover through entering an email. Use signed random session + test identity verification/owner-assisted recovery; don't implement production customer login claims. |
| FR03 | Issue one welcome reward per enrolled guest with 14-day validity, configured reward item and terms (e.g. complimentary bruschetta on next completed visit with qualifying main). Reward is visible in wallet; opaque random code, server validation and no repeat issuance; expiry computed on server. Marketing consent not required for in-app reward; no promotional email without consent. |
| FR04 | Menu question gets a short grounded answer plus matching item IDs; only available items from DB; price/ingredients rendered from trusted records. No invented facts; allergy, cross-contamination or medical questions ask staff to verify. User can add a suggested item after explicit click. |
| FR05 | Cart computes server-authoritative amount from DB; order submits once with idempotency key and immutable item price snapshots. Staff completes an order once, which creates a visit for identified guest and updates observed spend. Anonymous ordering remains possible; do not count anonymous orders in guest retention denominators. No fake payments. |
| FR06 | Guest may submit rating 1–5 and optional comment for own completed order once. Rating <=2 or clearly unresolved complaint suppresses promotion and creates/flags recovery opportunity; manager reviews any draft and closes case manually. No incentives for reviews or rating-based public review solicitation. |
| FR07 | Staff can search guests, see visits, consent, reward status, feedback and action history. Dashboard metrics derived from DB with clear periods. |
| FR08 | Scheduler periodically calls the same run service as manual Run check. Agent evaluates eligible guests, using sanitized features and allowed actions. Store run, selected actions, concise rationale and status, including skipped guests. |
| FR09 | Valid low-risk retention actions may be automatically dispatched only with opt-in, policy enabled, verified recipient, valid reward, cooldown/budget checks and live allowlist. Higher-risk actions are review-only. Revalidate immediately before dispatch. Never send a model-generated recipient, freeform tool or reward amount. |
| FR10 | Staff sees pending/sent/blocked/failed/unknown actions, previews messages, approves/rejects eligible pending actions, and sees provider receipt or error. Approval rechecks all conditions. No retry after ambiguous external result without reconciliation. |
| FR11 | Staff redeems a reward once against a qualifying later completed order for same guest. Atomic conditional update, reject expired, wrong guest, already used, initial visit or invalid order. Observe repeat visits and reward redemptions without attributing causal revenue. |
| FR12 | Resend adapter performs real approved email broadcast send to isolated single-contact segment; live acceptance has provider ID and separate observed receipt if available. Fixture email preview must be labeled. Marketing and operational alert types separate; never use transactional route for offers. |
| FR13 | Sheets adapter imports menu from an explicitly shared Sheet and exports aggregate daily operational/retention rows. Preview/validate entire import before write; no deletion on import, upsert stable external keys. Export deterministic range/snapshot, no guest PII, formula-safe literal values. Display timestamp, row count and error. |
| FR14 | Guest can revoke promotional consent immediately using session or signed revocation token; process provider suppressions before any subsequent send. Consent changes are recorded with source/time. |

P1 only if time: birthday offer if month/day exists, points ledger, additional reward types. P2 deferred: referrals, POS, reservations, payments, delivery, multi-tenant SaaS, real SMS/WhatsApp, production OAuth/customer recovery, sophisticated marketing attribution. No claim to replace all human staff.

## Main architecture

Next.js App Router full-stack TypeScript. Server components for read-heavy pages, client components for cart/forms/tables as needed; server route handlers for mutations. Prisma/SQLite (single-node local demo, no horizontal writes), Zod schemas; Gemini via supported Google GenAI SDK with configured model. Local persistent worker via `npm run worker`, invokes server-side run service directly against same database; use explicit UTC clock abstraction and database-backed lock/lease. No in-memory setInterval inside a serverless request. CLI `npm run agent:once` and admin Run check both call same service. No external cloud billing required. Use supported package versions; document deviations if existing repo requires another stack.

```text
Guest browser / Staff browser
         | server-authenticated application routes
         v
Next.js UI + application services ---- Prisma / SQLite
         |                                  ^
         |                                  | same run service
         +--- decision service <------ local scheduled worker
         |       | sanitized feature snapshot -> Gemini structured proposal
         |       v
         |  policy gate -> durable action/outbox -> validated dispatch
         |                                  |
         +--- Resend adapter (marketing/alerts), Sheets adapter (import/export)
```

## Data contract (logical; migrations in phase 01)

- Restaurant: id, name, currency, timezone; one demo venue. Table: id, label, public opaque slug.
- Guest: id, restaurantId, name, normalizedEmail (unique per venue), createdAt, optional birthday month/day, session identity or session relation. ConsentEvent: guestId, channel, allowed, source, createdAt. GuestSession: opaque token hash, guestId, expiry, revokedAt; guest/anonymous session cookie HTTP-only, same-site, secure in HTTPS. StaffSession separate. Keep marketing status derived or denormalized transactionally.
- MenuCategory; MenuItem: id, stable externalKey, categoryId, name, description, ingredients text, allergen information explicitly verified/unknown, priceMinor, available, rewardEligible, updatedAt. Price and availability from server.
- Order: id, tableId, guestId nullable, sessionId, status PLACED/COMPLETED/CANCELLED, totalMinor, createdAt, completedAt, idempotencyKey unique in session. OrderLine: orderId, menuItemId, title and priceMinor snapshot, quantity. Visit: unique orderId, guestId, completedAt, spendMinor.
- Reward: guestId, offerKey, codeHash (or opaque high-entropy code protected in database), type, issuedAt, expiresAt, status, redeemedAt, redeemedOrderId unique nullable; unique welcome (guestId,offerKey). Do not count a redemption twice. User-visible code only own session; staff verifies via authenticated endpoint.
- Feedback: guestId/orderId, rating, comment, createdAt, one per order; ServiceCase: feedbackId unique, status OPEN/RESOLVED, summary, createdAt, resolvedAt, resolution note.
- Policy: autoMode default false, reward expiration days default 14, reminderWindowDays 3, cooldownDays 7, maxPromosPerGuest30Days 2, maxPromosPerRun 5, maxPromosPerDay 10, restaurant timezone, approved offer terms, allowlisted test recipients env only. Changes audited.
- AgentRun: id, trigger SCHEDULED/MANUAL, evaluationAt, startedAt, completedAt, outcome, mode, modelId nullable, counts, sanitized error. RunCandidate: runId, guestId, action type, reason codes, rationale, outcome, unique (runId,guestId). AgentAction: id, guestId, runId, type, dedupeKey unique (semantic event, not run ID), status, preview subject/body, rewardId nullable, providerId nullable, providerListId nullable, providerCampaignId nullable, approval metadata, createdAt, dispatchedAt, failure code. IntegrationLog: provider, operation, status, timestamp, sanitized receipt metadata, row count. JobLease: key, owner, expiry. Use typed enums/check constraints as supported.

## Agent contract and policy

Compute eligible candidates server-side and give model only a sanitized snapshot: pseudonymous guest reference; completed visit count; days since last visit; reward type and days to expiry; favorite menu item from order records; rating band (not raw comments unless synthetic and sanitized); open case flag; contact count; eligible actions. Do not include name, email, phone, tokens or raw personal feedback. Insert guest first name and approved terms into trusted templates after model decision; do not expose actual identity to model.

Allowed actions: `REMIND_REWARD`, `RECOVERY_REVIEW`, `SKIP`. Optional `BIRTHDAY_OFFER` after P0. Model outputs schema `{ action: enum, reasonCodes: enum[], rationale: string(max 240), subject: string(max 80)|null, body: string(max 500)|null }`; use a single action per candidate; `SKIP` can be chosen for any guest. Constrain reason codes e.g. REWARD_EXPIRING, SATISFIED_GUEST, LOW_RATING, NO_ELIGIBLE_ACTION, CONTACT_CAP, NO_CONSENT, ACTIVE_CASE, RECENT_VISIT. Render message with trusted greeting, CTA, offer terms, restaurant identity, unsubscribe; reject unsupported claims, links, compensation, sensitive inference and numbers that conflict with approved terms. If unsafe or invalid, block; no automatic sending on failure. Keep rationale brief and evidence-based, not private reasoning. The model has no provider credentials or direct side effects.

Precedence and rules (defaults are product decisions, not industry standards):
1. Unresolved complaint/low rating: create a recovery case if missing and propose `RECOVERY_REVIEW` for staff (internal task, no promotional email). Staff owns response. This can happen even without marketing consent. Do not solicit public reviews selectively.
2. For promotional action: consent currently true; verified contact; no open case; at least one completed visit; welcome reward active, unused and within 3 days of expiry; no later completed visit after issuance-triggering first visit (if reward eligible to redeem then no reminder after return); 7-day cooldown from last accepted/unknown promotional attempt; fewer than 2 promotional attempts in preceding 30 days; remaining daily/run budget; no duplicate action for reward reminder; configured allowed mode. If any fails, skip with concrete rule. If all pass, model may select reminder or skip.
3. Before any send: recheck current state/consent/provider suppression/recipient allowlist and budget atomically, claim action via status transition. `autoMode=false` creates pending; `true` executes only validated reminder in explicitly enabled demo live mode. Recovery stays review-only. Simulated executions must use SIMULATED status and not count as real provider acceptance. No auto-issuance of extra discounts. Provider status accepted ≠ delivered ≠ redeemed.
4. Outbox lifecycle: PENDING_APPROVAL → READY → SENDING → ACCEPTED / FAILED / UNKNOWN / BLOCKED / SIMULATED, plus REJECTED. Dedupe by guest + reward + action type (recovery by case). On repeated runs, no duplicate eligible action; on timeout after potential send, UNKNOWN and operator reconciliation. Retain attempt IDs and provider IDs; never blindly retry uncertain sends. Non-live scheduler never sends external messages. Rate limit and lease; handle concurrent manual and scheduled triggers.

## Route map (adapt syntax, preserve responsibilities)

Public `/r/[tableSlug]` menu and basket, `/r/[tableSlug]/rewards`, `/r/[tableSlug]/feedback/[orderId]`; `/unsubscribe/[signedToken]`. Staff `/app` overview, `/app/guests`, `/app/guests/[id]`, `/app/orders`, `/app/feedback`, `/app/automation`, `/app/menu`, `/app/settings`; `/login`. Public menu, join, consent, order, feedback and assistant handlers scoped to sessions. Staff-only endpoints for completing orders, redeeming rewards, policy edits, run/approve/reject, Sheets import/export and demo clock. All mutations use POST/PATCH with origin/CSRF protection, server auth, Zod and transaction where appropriate; no state mutation via public GET (unsubscribe link lands on confirm page). Rate limit public join/menu AI; bound body size/cart quantity. No admin credentials hardcoded in source.

## Non-functional requirements and acceptance

- Accessibility: keyboard navigation, labels, focus states, contrast >= WCAG AA where applicable, touch targets about 44px, responsive at 375/768/1440; no clipping or dead actions.
- Security: role/session authorization server-side, no enumeration, XSS-safe text, CSV/Sheets formula injection protection, secret files ignored, error responses not leaking internals, live test-only allowlist. Signed tokens use strong secrets, secure cookie in HTTPS. Local demo limitations documented. No real PII in seed, screenshots, logs, prompts or external sheets.
- Resilience: provider timeouts and quotas surface errors; fixture mode explicitly selected; failed live call never quietly falls back. No API keys required for local demo. Clock injection deterministic tests, no manipulation of live clock. Worker concurrency lock; durable statuses.
- Acceptance: anonymous browse/order, enrolled guest and one reward, staff completion and feedback, eligible reminder vs negative feedback vs no consent/cooldown, scheduler/manual shared path, no duplicate after rerun, real approved provider send and Sheet import/export if credentials available, repeat visit/redemption, opt-out prevents send, mobile/desktop and clean setup. Live mode is not production ready; provider account checks, privacy/legal review and hosting/security hardening needed before real use.

## Demo data and scenario

Seed Bella Casa, 6 tables, 12 menu items with precise prices, 8–12 synthetic guest records; no deliverable email addresses except explicit developer test mailbox configured separately. Use reserved example domains. Demo time anchored to current seed clock (no hardcoded stale date). Mary: one completed visit 12 days ago, positive rating, consent true, reward expires in 2 days, no contact; should be eligible for reminder. Noah: complaint and low rating, open/created recovery case, no marketing. Lina: opted out; skip. Sam: reminder sent recently; skip. Include expired and redeemed rewards for boundary tests. For live demo attach only a dedicated verified test email to a selected synthetic guest via protected setup; never send to sample addresses. Advance demo clock or seed a qualifying second visit and redeem; demonstrate metrics changing from actual records. If Gemini chooses SKIP for eligible guest, show honest rationale and use a documented alternative scenario; do not hardcode live model output. Record provider response identifiers without exposing PII or secret values.

## Success criteria and scope tradeoffs

A reviewer can see a real decision and executed workflow, one successful real Resend action and real Google Sheets data exchange (if accessible), and real frontend/backend state transitions. The product shows measurable operational outcomes, not fabricated ROI. One-day priority: keep UI lean, 3 actions, 1 reward type, no cloud required. P0 includes menu Q&A but it is secondary to the retention flow. Do not add unused landing, onboarding wizard, multi-tenant abstractions or fancy charts at the expense of core proof. Submit source, this design, implementation notes, and demo/code walkthrough video per assignment after approval.
