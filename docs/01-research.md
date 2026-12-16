# Research and role breakdown

Prepared December 14, 2026. This is desk research, not interviews or validated pricing/ROI. Sources are linked below. The Brain³ assignment is the governing brief: https://docs.google.com/document/d/1NofuMxNcua23bSVp_6hwDvnzii9GO0qNeyeB8c-O2qM/edit . The uploaded restaurant automation video visually shows a QR entry point, reward capture, conversational menu, ordering and repeated follow-up offers. Audio was not transcribed. Its claims are not treated as validated results.

## 1. Role and problem

**Role:** Guest Retention and Experience Manager at an independent casual-dining restaurant. Not the restaurant general manager, waiter, chef or marketing agency. Their job is to understand guest history, engage guests at relevant moments, help recover poor experiences, coordinate promotions and measure returning visits. Small restaurants may assign these duties to an owner rather than a dedicated employee; that is a target segment hypothesis.

The problem: anonymous walk-in customers, fragmented guest information, manual follow-ups, undifferentiated promotions and inconsistent service recovery. The intended value is less administrative work and more measurable repeat visits, not guaranteed revenue growth.

## 2. Evidence and competitor audit

| Evidence | Implication |
|---|---|
| National Restaurant Association, 2024: 52% of surveyed consumers already participate in restaurant loyalty programs at venues offering them; 96% of loyalty/reward customers see value in them [1]. | Loyalty is an established customer behavior. Make enrollment easy and optional. |
| Association, 2025: over three quarters of restaurant customers report greater willingness to visit a restaurant where they earn points [2]. | A reward can be a reason to return; stated willingness is not proof of incremental revenue. |
| SevenRooms CRM and marketing [3,4] integrate guest history, segmentation, targeted messaging and reputation management. | Use visit, feedback and reward data to make relevant decisions, and prioritize a closed-loop workflow. |
| Toast Guest CRM [5] already centralizes POS, orders and feedback and provides AI insights and lapsed guest features. | AI and retention are not unique alone. Don't compete on POS breadth; demonstrate low-friction QR onboarding and decision-to-action audit. |
| Deloitte's restaurant loyalty analysis [6] describes consumer interest and pressure on margins. | Rewards should be constrained by restaurant-configured cost and measured, not indiscriminately issued. |

**Positioning hypothesis:** a focused, local-first, explainable retention agent for independent restaurants without a large POS/CRM rollout. One operator can control policies, see proposed/actual actions and measure redemptions. Competitive advantage is a proposed product focus, not a verified market gap or claim to be first. Existing vendors could deliver overlapping functionality. Validate willingness to pay with restaurant operators later.

## 3. Role decomposition and dependencies

| Workstream | Input → output | Priority / autonomy |
|---|---|---|
| Guest identification | QR table link → optional enrollment, consent, profile | P0; guest opt-in |
| Initial reward | enrollment + configured offer → single-use reward | P0; deterministic issuance |
| Menu support | verified menu facts + question → relevant item suggestions | P0 narrow; agent answers, staff for allergy uncertainty |
| Visit recording | order + staff completion → verified visit/spend | P0; staff validates actual visit |
| Retention triage | visits, reward expiry, prior contacts, feedback → ranked eligible action | P0; AI chooses among allowed actions |
| Communication | action + template/policy → personalized approved email | P0; automatic only within preapproved limits |
| Service recovery | low rating/complaint → task, draft response, manager review | P0; human handles complaints and compensation |
| Redemption/measurement | reward + completed visit → redemption event and observed repeat visit | P0; staff confirms |
| Reporting | event history → aggregate dashboard and Sheets export | P0; automated calculation |
| Birthdays and points | optional birthday month/day, completed visits → eligible reward/points | P1; after P0 passes |
| Referrals, capacity optimization, POS integration | referral/booking/POS inputs → campaign | P2; excluded from one-day build |

Dependencies: consent before promotion; recorded completed visit before retention eligibility; valid reward before reminder/redemption; negative feedback suppresses marketing until resolved; successful action receipt before counting provider acceptance; only completed visits count for metrics. Never reward or gate public reviews [7].

## 4. Priority and measures

Primary demo: first visit + consent → active reward → completed order → feedback → scheduled evaluation → personalized reminder OR service recovery OR skip → provider receipt → repeat visit + redemption → metrics and Sheet update. Three contrasting guests prove decision branching. Secondary: grounded menu question. P1/P2 are deliberately excluded until acceptance tests pass.

Metrics: repeat-guest share = distinct guests with >=2 completed visits / distinct guests with >=1 completed visit in all recorded history (label period); reward redemption = redeemed / issued for a clearly defined issuance cohort; eligible audience, accepted sends and actions awaiting approval are separate counts; completed order sales, never estimated campaign revenue. Association and competitor research supports the workflow, not causal uplift. A future controlled experiment with holdout would be needed to estimate incremental returns, discount cost, margin and subscription value.

## 5. Integration feasibility and constraints

- Gemini: free access for selected models; pricing and quotas change and account/region availability matters. Use current supported free model configured by `GEMINI_MODEL`, verify with a small request. Structured output is supported [8,9]. Free-tier content may be used to improve products; no actual guest identity, email, raw sensitive feedback or other confidential data in prompts. Demo uses synthetic fixtures and minimal sanitized context. Never silently switch to paid.
- ~~Brevo~~ **superseded 2026-12-16**: Brevo never delivered its signup verification mail, so no account could be created and the live path was unreachable. The original assessment (free plan advertising up to 300 emails/day [10,11]; marketing vs transactional routing [12]) is kept here as history only; refs 10-12 and 18-20 are no longer load-bearing.
- Resend (replacement): documented quotas read 2026-12-16 are 100 emails/day and 3,000/month transactional, with marketing unlimited to up to 1,000 contacts [21]. Sending without a verified domain is limited to the shared `onboarding@resend.dev` sender. Promotional offers require marketing consent and correct routing, so use the Broadcasts API [22] against a dedicated isolated single-contact segment; verify segment membership [23] and the account suppression list [24] before send. Broadcasts carry the provider's own per-contact unsubscribe link, substituted from `{{{RESEND_UNSUBSCRIBE_URL}}}`; do not use the transactional `/emails` route to evade marketing controls. Live tests only after operator approval.
- Google Sheets: API at no additional charge within quotas [13]. Use service-account access only to an explicitly shared test Sheet or an authorized OAuth flow [14]. Import menu and export aggregate operational reports, not customer PII. No domain-wide delegation.
- Google Cloud free tier: official documentation requires a billing account for the standard Free Tier, and Cloud Scheduler free jobs are per billing account [15,16]. The assignment's no-billing assumption is not safe. Local scheduler is the default; no deployment or billing required. Optional hosting only after explicit approval and verified constraints.
- Claude Code: persistent repo instructions in CLAUDE.md, phase docs loaded per session [17].

## 6. References (retrieved December 14, 2026)

1. National Restaurant Association, *Get with the program: Building loyalty grows business*: https://restaurant.org/education-and-resources/resource-library/get-with-the-program-building-loyalty-grows-business/
2. National Restaurant Association, *3 steps to get customers emotionally invested in your brand*: https://www.restaurant.org/education-and-resources/resource-library/3-steps-to-get-customers-emotionally-invested-in-your-brand/
3. SevenRooms CRM: https://sevenrooms.com/platform/crm/
4. SevenRooms marketing automation: https://sevenrooms.com/platform/marketing-automation/
5. Toast Guest CRM: https://pos.toasttab.com/products/guest-crm
6. Deloitte restaurant loyalty programs: https://www.deloitte.com/us/en/industries/consumer/articles/restaurant-loyalty-program.html
7. Google Maps contribution policy: https://support.google.com/contributionpolicy/answer/7400114
8. Gemini pricing: https://ai.google.dev/gemini-api/docs/pricing
9. Gemini structured outputs: https://ai.google.dev/gemini-api/docs/structured-output
10. Brevo free plan: https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan
11. Brevo marketing platform: https://www.brevo.com/products/marketing-platform/
12. Brevo email types: https://help.brevo.com/hc/en-us/articles/360021196220-What-are-the-differences-between-marketing-transactional-and-automation-emails
13. Sheets API limits: https://developers.google.com/workspace/sheets/api/limits
14. Google credentials: https://developers.google.com/workspace/guides/create-credentials
15. Google Cloud Free Program: https://docs.cloud.google.com/free/docs/free-cloud-features
16. Cloud Scheduler pricing: https://cloud.google.com/scheduler/pricing
17. Anthropic Claude Code project context: https://support.claude.com/en/articles/14553240-give-claude-context-claude-md-and-better-prompts
18. Brevo create campaign: https://developers.brevo.com/reference/create-email-campaign
19. Brevo list members: https://developers.brevo.com/reference/get-contacts-from-list
20. Brevo unsubscribe: https://help.brevo.com/hc/en-us/articles/209553645-Insert-a-custom-unsubscribe-link-in-your-emails
21. Resend account quotas and limits: https://resend.com/docs/knowledge-base/account-quotas-and-limits
22. Resend create broadcast: https://resend.com/docs/api-reference/broadcasts/create-broadcast
23. Resend list contacts: https://resend.com/docs/api-reference/contacts/list-contacts
24. Resend list suppressions: https://resend.com/docs/api-reference/suppressions/list-suppressions

Refs 21-24 were fetched and read on 2026-12-16; the endpoint shapes in the adapter come from those pages. No call has been made against a real key.

Provider account access and actual endpoint calls remain untested. Verify live availability before implementation and record evidence in BUILD_STATUS.
