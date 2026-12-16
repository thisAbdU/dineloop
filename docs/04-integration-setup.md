# Provider setup

What a reviewer or operator has to do to take DineLoop from demo mode to a single, tightly bounded live test. Nothing here requires paid billing.

**Verification status, per provider:**

| Provider | Status |
|---|---|
| **Gemini** | **Verified working 2026-12-15.** Real structured-output calls made against a live key, with synthetic data. Four defects found and fixed — see §1. |
| **Resend** | **Not verified.** No account or key has existed in this environment. §2 comes from the provider's documentation (read 2026-12-16), not from a call that happened. |
| **Google Sheets** | **Read path verified 2026-12-16.** A real service-account key minted a token and `probeSheets` read the live spreadsheet `dineLoop` (tabs: Menu, RetentionReport). Import and export writes have still not been exercised. |

Treat the unverified sections as a checklist to follow, not a report of something that worked.

Secrets go in `.env.local`, which is git-ignored. See `.env.example` for the full list with comments.

---

## 1. Gemini (follow-up drafting and the menu assistant)

1. Open Google AI Studio and create an API key. **Do not enable billing** — the free tier is sufficient.
2. Put it in `.env.local`:
   ```
   GEMINI_API_KEY="..."
   GEMINI_MODEL="gemini-3.1-flash-lite"
   ```
3. Verify the adapter directly first: `npm run verify:gemini`. Then open **Follow-ups → Run check** — the run records the model id, and the page names the model instead of "the fixture decider".

Browser tests deliberately run with the key blanked (`playwright.config.ts`), so the suite exercises the fixture decider and never spends quota or goes red because a model is briefly overloaded.

**Verified working 2026-12-15.** Both Gemini paths — the retention decision and the menu assistant — were exercised against the live API with synthetic data. What that took:

| Problem found | Fix |
|---|---|
| SDK defaults to API version **v1**, where most of the catalogue does not exist (`gemini-flash-latest` 404s on v1, resolves on v1beta) | Pinned `apiVersion: 'v1beta'`, matching the documented curl and ListModels |
| `gemini-4-hydrogen` (the phase 00 pick) returned 503 "high demand"; `gemini-flash-latest` and `gemini-3.8-flash` hung past 60s | Default switched to `gemini-3.1-flash-lite`, which responds in 1–3s |
| The model omitted `body` entirely, so every reminder was discarded as `MISSING_DRAFT` | `subject` and `body` are now **required keys** in the response schema, still `nullable` so a SKIP can send null |
| The model returned an 85-character subject; the provider strips `maxLength`, so the schema could not stop it | The caps are stated in the prompt as hard limits, and still enforced in Zod |

**503 "high demand" is normal, and is retried automatically.** The free tier is genuinely flaky: the same model was observed answering in 2.8s, then returning 503, then answering again, inside one hour. The adapter retries a transient failure twice with increasing backoff (600ms, 1800ms) before giving up. A quota refusal (429) is *not* retried — retrying cannot create quota — and neither is a 404 or a schema mismatch, which are bugs that must surface rather than be masked.

If you see a 503 reach you anyway, all three attempts failed. Run `npm run verify:gemini` again a minute later; it usually clears on its own.

**Picking a model.** Availability shifts. If one stays unavailable, list the catalogue:

```bash
curl -s https://generativelanguage.googleapis.com/v1beta/models \
     -H "X-goog-api-key: $GEMINI_API_KEY" | grep '"name"'
```

Then check a candidate end to end — one real call with synthetic data, then the same guards a real run applies:

```bash
npm run verify:gemini                        # uses GEMINI_MODEL
npm run verify:gemini -- gemini-3.8-flash    # try another
```

This is the tool that tells "the model is overloaded" apart from "our contract is wrong".

**Still true, and still a constraint:** free-tier content is used to improve Google's products. That is acceptable here only because the model never sees identity — the snapshot is pseudonymous, raw guest comments never leave the database, and the demo data is synthetic. Do not widen what is sent.

---

## 2. Resend (the one real marketing send)

Start this first — sender/domain verification is the slowest step and can block everything else.

Resend replaced Brevo on 2026-12-16: Brevo never delivered its signup verification mail, so no account could be created and the live path could not be reached at all. See the deviation note in `docs/BUILD_STATUS.md`.

1. Create a Resend account — sign in with GitHub to avoid the email round trip entirely.
2. **Decide the sender** — this is `RESEND_SENDER_EMAIL`. Either:
   - use the shared `onboarding@resend.dev`, which needs no DNS at all; or
   - verify your own domain (Dashboard → **Domains** → Add Domain, then add the DNS records it shows) and use any address at it, e.g. `hello@yourdomain.example`. The mailbox need not exist; only the domain is verified.

   Resend restricts where the shared sender will deliver. If a send is refused, verify a domain.
3. Create an API key with **send** permission (Dashboard → **API Keys** → Create). This is `RESEND_API_KEY`.
4. **Create a dedicated segment containing exactly one contact: your own test mailbox.** Not a production audience, not an imported one.

   This is not a formality. A Resend broadcast is addressed to a *segment*, so every member receives it. The dispatcher reads the segment immediately before sending and refuses outright if it holds anything other than the one allowlisted address.

   In the dashboard: **Segments** → *Create Segment* → name it → the **⋯ More options** menu beside it → **Copy Segment ID**. Then add your mailbox as a contact and assign it to that segment — a new segment is empty, and an empty one is refused with `SEGMENT_EMPTY` before any send call is made.

   Or from a terminal, which is fewer steps and gives you the id directly:
   ```bash
   export RK='re_your_key_here'

   # a. Create the segment. The returned id is RESEND_SEGMENT_ID.
   curl -s -X POST 'https://api.resend.com/segments' \
     -H "Authorization: Bearer $RK" -H 'Content-Type: application/json' \
     -d '{"name":"DineLoop demo — single test mailbox"}'

   # b. Put exactly one contact in it: your own mailbox.
   curl -s -X POST 'https://api.resend.com/contacts' \
     -H "Authorization: Bearer $RK" -H 'Content-Type: application/json' \
     -d '{"email":"your-own-mailbox@example.com","unsubscribed":false,
          "segments":[{"id":"<segment id from a>"}]}'

   # c. Confirm it holds one address, and only one.
   curl -s -H "Authorization: Bearer $RK" \
     'https://api.resend.com/contacts?segment_id=<segment id>&limit=100'
   ```
   Step (c) is the same read that **Check connections** performs, so if it returns your single address the probe will agree. None of these three calls sends anything.
5. Fill in `.env.local`:
   ```
   RESEND_API_KEY="re_..."
   RESEND_SENDER_EMAIL="onboarding@resend.dev"
   RESEND_SEGMENT_ID="78261eea-8f8b-4381-83c6-79fa7120f1cf"
   LIVE_TEST_EMAIL="your-own-mailbox@example.com"
   ```
6. **Settings → Integrations → Check connections.** This is read-only: it lists the segment's contacts and sends nothing. It reports the segment size and whether your test mailbox is in it.
7. To actually send, both switches must be on:
   ```
   DEMO_MODE="live"
   LIVE_SENDING_ENABLED="true"
   ```
   With either off, an approved follow-up is recorded `SIMULATED` and nothing leaves the machine.
8. Approve one follow-up on the Follow-ups page, then **check the inbox yourself**.

**Marketing channel, not transactional.** Promotions go through `POST /broadcasts`, which is Resend's marketing route: segment-addressed, and it carries the provider's own unsubscribe link (the body renders `{{{RESEND_UNSUBSCRIBE_URL}}}`, which Resend substitutes per contact). The transactional `/emails` endpoint is never used for a promotion — that would evade the marketing controls this build exists to respect.

**What the dispatcher refuses, before creating any broadcast:**

| Condition | Code | Outcome |
|---|---|---|
| Recipient is not `LIVE_TEST_EMAIL` | `RECIPIENT_NOT_ALLOWLISTED` | FAILED, no API call made |
| Live sending not enabled | `LIVE_SENDING_DISABLED` | FAILED, no API call made |
| Segment holds more than one contact | `SEGMENT_HAS_EXTRA_RECIPIENTS` | FAILED, after one read |
| Segment is empty | `SEGMENT_EMPTY` | FAILED |
| The single contact is someone else | `SEGMENT_RECIPIENT_MISMATCH` | FAILED |
| Contact unsubscribed, or on the suppression list | `RECIPIENT_SUPPRESSED` | FAILED — suppression is never overridden |

**Reading the result honestly.** The broadcast is created as a draft (`send: false`), its id is stored, and only then is `POST /broadcasts/{id}/send` called. That answers **200** with the broadcast id. That is the provider accepting a request. It is not delivery. The workspace says "Accepted by the provider. Accepted is not the same as delivered — check the test inbox." and the report counts `accepted_promotions` separately from `simulated_promotions`.

**If the send times out**, the broadcast id is already stored (it is recorded before the send) and the action becomes `UNKNOWN`. Nothing retries it automatically. Reconcile in the Resend dashboard using that id before doing anything else.

**Free-tier limits.** Resend's documented quotas, read 2026-12-16: 100 emails/day and 3,000/month on the transactional quota; marketing is unlimited to up to 1,000 contacts. This build sends at most one broadcast, so neither binds.

---

## 3. Google Sheets (menu import and report export)

1. Create a Google Cloud project: [console.cloud.google.com](https://console.cloud.google.com) → project picker → **New Project**. **No billing is required** — decline any prompt for it.
2. **Enable the Sheets API**: **Menu → APIs & Services → Library** → "Google Sheets API" → **Enable**. Check the right project is selected.
3. Create a **service account**: **Menu → IAM & Admin → Service Accounts** → **Create service account** → name it → **Done**.

   **Skip the "grant access to project" step — no roles at all.** Project roles grant access to cloud resources and do nothing for a spreadsheet. Access comes only from sharing the file in step 6, which is precisely what leaves this account unable to reach any other document.
4. Create a JSON key: click the service account's **email address** → **Keys** tab → **Add key ▾ → Create new key** → **JSON** → **Create**. It downloads at once, and Google will not let you download it again — losing it means creating a new key.

   Save it **outside this repository**. Google's own guide says to drop it in your working directory; that directory is this repo, so don't.
   ```bash
   mkdir -p ~/.config/dineloop
   mv ~/Downloads/<downloaded-file>.json ~/.config/dineloop/service-account.json
   chmod 600 ~/.config/dineloop/service-account.json

   # The address to share the spreadsheet with, in step 6:
   grep -o '"client_email": *"[^"]*"' ~/.config/dineloop/service-account.json
   ```
   `.gitignore` already excludes `*service-account*.json` and `*credentials*.json`, but keeping the key out of the working tree is the stronger guarantee.
5. Create a spreadsheet with exactly two tabs, named `Menu` and `RetentionReport` — spelling and case are matched exactly. Column templates are in `docs/templates/`:
   - [`Menu.csv`](templates/Menu.csv) — paste as the `Menu` tab's first row and data.
   - [`RetentionReport.csv`](templates/RetentionReport.csv) — the export's header; the app overwrites this tab.
6. **Share the spreadsheet with the service account's `client_email` as Editor.** Untick "Notify people" — a service account has no inbox. This is what grants access; there is no domain-wide delegation and the app can reach no other document.
7. Note the spreadsheet id from its URL (`.../spreadsheets/d/<THIS>/edit`).
8. Fill in `.env.local`. The credentials path must be absolute — the file is read directly from disk:
   ```
   GOOGLE_APPLICATION_CREDENTIALS="/home/you/.config/dineloop/service-account.json"
   GOOGLE_SHEET_ID="1AbC..."
   ```
9. **Settings → Integrations → Check connections** names the spreadsheet and lists its tabs, so a wrong id is obvious immediately.

**Import.** Settings → Menu and reporting → *Preview import* reads `Menu!A1:I501` and validates everything before anything is written.

- The header must match exactly, in order.
- `price_minor` must be a whole number of **minor units** (cents). `6.50` is rejected — it is almost always someone typing major units, which would price a dish at a hundredth.
- `allergen_status` must be exactly `VERIFIED` or `UNKNOWN`.
- Keys must be unique; a duplicate names the earlier row.
- **One invalid row blocks the entire import.** A menu is never half-updated.
- **Nothing is ever deleted.** An item absent from the sheet is left alone — a missing row is far more likely to be an editing mistake than an instruction to remove a dish with order history attached.
- Cell text is data. A cell starting `=` is read as a string and validated like any other; it is never evaluated.

**Export.** *Preview rows* builds one row per business date at the venue timezone and shows exactly what would be written. *Export to the sheet* clears `RetentionReport!A1:J91` and writes the new range, so a shorter report never leaves stale rows underneath, and no other tab is touched.

- Writes use `valueInputOption=RAW`, so a value beginning `=`, `+`, `-` or `@` lands as text rather than becoming a formula in your spreadsheet. Dates are additionally prefixed with `'` for the case where the sheet is later downloaded as CSV and opened in a less careful tool.
- **No names, addresses, comments or reward codes are exported.** The payload is asserted free of them before the write; a violation raises rather than writing.

---

## 4. Turning everything off again

Remove the values from `.env.local`, or simply set:

```
DEMO_MODE="demo"
LIVE_SENDING_ENABLED="false"
```

Every provider path then reports "Not configured" or records `SIMULATED`, and no external call is possible.

---

## 5. Local limitations that still apply

These are properties of a local demo, not of the providers:

- Plain HTTP on localhost or a LAN address. Cookies are `HttpOnly` and `SameSite=Lax` but not `Secure`.
- One staff account from `ADMIN_PASSWORD_HASH`; no user management, reset or MFA.
- The rate limiter is in-process and resets when the server restarts.
- SQLite, single node. The agent lease is a database row and is correct for one machine.

None of this is production-ready. A real deployment needs TLS, hosting, a privacy and legal review of the guest data flows, and a proper account model before any of it touches a real guest.
