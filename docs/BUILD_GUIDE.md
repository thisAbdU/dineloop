> **Historical record.** This is the original Claude Code implementation pack
> README, kept for provenance after the project README was replaced with real
> setup instructions. The `prompts/` directory it refers to is deliberately not
> published — it is local build scaffolding, not part of the product. For
> running the app, see the project [`README.md`](../README.md).

# DineLoop — Claude Code implementation pack

Research and build instructions for the Brain³ Level 1 AI Automation Assignment. Prepared December 14, 2026. Working product name: DineLoop. Fictional demo restaurant: Bella Casa. No implementation or live provider calls have been performed by this pack.

## Start here

1. Extract this archive in your intended repository directory (or copy its contents to the repository root, reconciling an existing CLAUDE.md rather than overwriting it). Never overwrite existing code without reviewing it.
2. Read `docs/01-research.md` and `docs/02-solution-design.md`. Send the solution design to `kidus@brain3.ai` for review/approval **before** building. Do not assume approval. The source assignment requires this and a video, source code and documentation before midnight the next day.
3. Open Claude Code from the repo root (`claude`). Use the launch prompt below. Execute phase 00 to inspect readiness; do not implement until you have approval. Put credentials in `.env.local` / appropriate local env files yourself, never in chat or Git.
4. After approval, execute phases 01–07 in order, one session per phase if desired. Each phase reads the shared specs and previous handoff, tests actual behavior, and updates `docs/BUILD_STATUS.md`. Review diffs before moving forward. Do not proceed past a failed prerequisite. Phases 06 and 07 are mandatory; optional scope is expendable.

## Launch prompt

```text
Read CLAUDE.md, docs/01-research.md, docs/02-solution-design.md, docs/03-design-system.md and docs/BUILD_STATUS.md. Read prompts/00-preflight.md and execute only that phase. Inspect the existing repository first. Do not build until I confirm the design has been approved. Report the plan, missing credentials and any discrepancies; update BUILD_STATUS.md. Do not send emails or use live external accounts without explicit permission.
```

## After approval

```text
The design has been approved. Read CLAUDE.md, docs/02-solution-design.md, docs/03-design-system.md and docs/BUILD_STATUS.md. Execute prompts/01-foundation.md only, meeting its acceptance criteria. Run the actual checks and update BUILD_STATUS.md with commands, results, files changed and remaining blockers. Stop at the phase boundary.
```

Replace `01-foundation.md` with the next filename each session. Start with a fresh session when context gets large; CLAUDE.md persists. Never run with bypassed permission controls. If the repository already has code, request a non-destructive plan; do not scaffold over it.

| Phase | File | Outcome |
|---|---|---|
| 00 | `prompts/00-preflight.md` | Research/design review, provider readiness and build plan |
| 01 | `prompts/01-foundation.md` | Runnable app, schema, security primitives, seed and tests |
| 02 | `prompts/02-guest-journey.md` | QR menu, guest profile, reward, order, feedback |
| 03 | `prompts/03-operator-workspace.md` | Staff operations and actual data views |
| 04 | `prompts/04-retention-agent.md` | Gemini decision engine, policy, queue, scheduler |
| 05 | `prompts/05-integrations.md` | Resend and Google Sheets live adapters and test evidence |
| 06 | `prompts/06-design-and-qa.md` | Responsive polish, safety, regression, accessibility |
| 07 | `prompts/07-submission.md` | Demo rehearsal, docs and submission checklist |

Suggested one-day timebox (not a promise): phases 00/01 1h, 02 1.5h, 03 1h, 04 2h, 05 1.5h, 06 1h, 07 0.5h. If time runs short, cut menu AI extras, charts and P1 before cutting real agent execution, external integrations, or QA. Keep approval and provider provisioning time separate; do credential setup early.

## Non-negotiables

- Real agent decisions and real external API operations must be demonstrated separately from fixtures. A green mocked test does not establish live integration. No paid services or billing enablement without approval.
- Local-first, one restaurant, synthetic customer data only. Provider live tests use only the developer's verified test mailbox and a dedicated test Sheet. Never send campaigns to sample customers.
- The visual direction is an editorial hospitality brand plus a practical restaurant operations workspace, not an AI chat dashboard.
- If a provider blocks access, document the precise failure and keep the app working with a clearly labeled fixture mode. Do not mark the assignment requirement fulfilled unless actually tested.
