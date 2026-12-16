# Visual direction — a restaurant product, not an AI dashboard

The user explicitly wants the interface not to look AI-generated. Design for actual hospitality operators and diners. The video is workflow inspiration, not a UI template: do not copy its dark neon look. Build a polished, calm, useful product with a separate guest visual language and consistent shared primitives. No need for a marketing landing page.

## Brand and system

Working name DineLoop (UI wordmark `dineloop` in medium weight, no sparkle or AI badge). Guest venue `Bella Casa` with editorial restaurant typography. Accent inspired by olive oil, ink and warm paper. Use local/system fonts or bundled open-license fonts; no runtime dependency on Google Fonts. Suggested guest display Georgia or a locally bundled editorial serif, body system sans; staff Inter if locally available or system sans. Use typographic scale 12/13/14/16/20/24/32/40; strong hierarchy, avoid giant headlines in staff app. Normal body line height 1.5.

| Token | Staff/guest intent |
|---|---|
| canvas `#F7F6F2` | warm neutral page |
| surface `#FFFFFF` | forms/table backdrop |
| ink `#222923` | text |
| secondary `#566158` | secondary copy |
| border `#DFE2D9` | quiet separators |
| accent `#315C44` | primary action and active nav |
| accent pale `#E5EEE5` | selected rows or labels |
| guest paper `#F8F3E9` | menu background |
| guest terracotta `#9B4533` | sparse guest accent |
| success `#2C6544` | good |
| warning `#8D521B` | review |
| danger `#A63A32` | negative/failed |

Verify contrast, including badges and disabled text. Use 4/8/12/16/24/32 spacing, 6–10px radius for controls/panels, thin borders instead of shadows (one subtle elevation for overlays). Buttons left-aligned where appropriate, normal capitalization, 40–44px tall, visible focus ring. Consistent currency/date formats. Use small line icons for function only (e.g. menu, calendar, search, arrow), no decorative glyphs. Respect reduced motion. Animation only for real interaction state, 120–180ms transitions.

## Staff shell at desktop

A 216–232px left nav, border, wordmark and restaurant name; short nav grouped by tasks: Overview, Guests, Orders, Feedback, Automation, Menu, Settings. Bottom shows demo/live status and operator. Main area 24–32px padding, max content ~1400px. Compact top line breadcrumbs or section title, actual date/venue context, primary action right. Avoid a large hero and unnecessary top-bar widgets. Mobile staff nav collapses into accessible drawer; tables horizontally scroll with meaningful sticky first column or switch to compact records. No clipped labels.

- Overview: clear heading `Today at Bella Casa`, date and run action. One horizontal metric strip (4 figures with labels, separators, period), not 4 floating gradient cards. Below, two purposeful regions: `Needs attention` queue (complaint, pending approval, provider issue) and `Recent guest activity` event list. Small plain chart only if real data and accessible labels; table/list is enough. Use zero and empty state truthfully.
- Guests: heading + search + filters in single toolbar. Table of name, last visit, visit count, reward, consent and next action. Rows clickable with keyboard equivalent. Use a restrained status label, not a badge on every field. Guest detail: summary and visit timeline; separate reward and communication sections. No PII in general logs.
- Orders: compact table, order detail and Complete button. Clearly distinguish placed/completed/cancelled. Confirm completion, then show visit recorded. Staff redeem reward with a code field and eligible completed order; show actual result.
- Feedback: queue ordered by unresolved issue then date. Rating + comment and guest visit context; manager can draft/review and resolve. Do not use selective public-review prompts. Show neutral empty state.
- Automation: operational inbox, not chat. Header `Guest follow-ups`, status and schedule; explicit `Run check`. Tabs or filters `Needs approval`, `Activity`, `Skipped`. Each row shows guest, action, concise evidence, state and timestamp. Expand a row for message preview, policy check reasons, approve/reject controls and provider receipt. Separate scheduled/manual runs; show mock/fixture clearly, show actual errors. Settings policy editable; no hidden action execution. No animated AI thinking, avatars or magic buttons.
- Menu and settings: editable table and category tabs, simple validation, import preview and report export, integration health with `Not configured`, `Fixture`, `Connected` or `Error`. Do not imply successful connection from key presence alone. Avoid fake OAuth connection buttons.

## Guest journey at mobile (primary design width 390px)

Looks like a real restaurant menu, not a SaaS app. Cream background, editorial venue name, restrained subheading `Table 04 • Dine in`, top order/wallet controls. Category anchors sticky below header; text-first menu sections with readable item name, concise description, price aligned right, compact add button, dietary info only when verified. No image placeholders or emoji food icons. If using photography, local properly licensed authentic images with consistent crop and alt text; not necessary. A small inline `Ask about the menu` entry opens a bottom sheet with grounded menu recommendations. No generic full-page AI chat screen, no fake assistant response. One obvious sticky basket action when nonempty, order total and quantity; do not cover content or accessibility controls.

- Welcome reward: optional small offer strip or contextual sheet, `A little something for your next visit`, clear 14-day terms and `View menu without joining`. Minimal enrollment (first name and email), unchecked separate promotional opt-in, clear value and privacy. No blocking the menu or manipulative countdown.
- Wallet: restrained ticket-like layout using CSS border/divider, reward terms, expiry date, code and states. Not a glowing coupon. Guest sees only own reward.
- Order: simple line items, quantities, subtotal, `Send order to staff`. Confirmation explicitly says it is an order request, not payment. Feedback only after completion; five labeled rating buttons and optional comment. No compulsory review or incentive.

## Copywriting and interaction

Use hospitality language: `Guests`, `Follow-ups`, `Visits`, `Rewards`, `Needs attention`, `Send reminder`, `Offer expires 16 Dec`. Avoid `AI-powered`, `unlock`, `revolutionize`, `seamless`, `supercharge`, `intelligent insights`, `✨`, `magic`. Do identify the automated nature of menu recommendations and agent actions accurately (e.g. `Menu assistant`, `Automated follow-up`). No misleading human persona. Concrete copy: `3 guests have an unused reward expiring this week.` only if query yields 3. Error: `Could not send. The provider did not confirm acceptance. Review before retrying.`

## Anti-template constraints and visual acceptance

No gradients, glass, glowing blobs, decorative background patterns, purple/blue AI palette, giant rounded pills, oversized cards, 12-card grids, all-centered headings, generic bento layout, hollow dashboards, fake chart data, fake restaurant reviews, excessive animation or random illustrations. Use actual app data. Forms and buttons must work, statuses consistent. Use reusable layout primitives but do not blindly render stock shadcn dashboard templates. Compare 375, 390, 768 and 1440 widths; capture guest menu, wallet, dashboard, guest detail and automation screen; inspect actual screenshot if available, not only JSX. Check text wrapping, fixed bottom CTA, keyboard, focus, contrast, spacing, empty/loading/error, reduced motion. If browser screenshots unavailable, disclose, don't claim visual QA. Aim for an editorial restaurant menu and an understated professional operations console.

---

## Revision — guest visual language (approved 2026-12-15, phase 06)

The operator asked for a bolder, more modern guest journey, referencing a food-ordering app UI kit, and explicitly agreed to relax the rules below **for the guest surfaces only**. The staff workspace is unchanged: it stays the restrained operations console, and the contrast between the two is now deliberate rather than incidental.

The operator's reference (`docs/reference/image.png`, a food-ordering app UI kit) is green-dominant: deep forest green actions, pale mint surfaces, rounded cards, pill controls, bold prices. DineLoop's brand accent is already that green, so tracking the reference and honouring the palette turned out to be the same move.

### What is relaxed, and only on `/r/*` and `/unsubscribe/*`

| Original rule | Revised for guest | Why |
|---|---|---|
| Text-first menu sections, no cards | Menu items are bordered cards, `--radius-guest` 16px | Separation per dish, which is what a diner scans |
| 6–10px radius on controls | `--radius-guest-pill` for buttons and filters; 22px on the sheet | The softer form is the single biggest "modern app" signal |
| Sparse accent use | The brand green `--color-accent` is the guest action colour, with `--color-accent-pale` for tints and `--color-accent-deep` for the pressed state | Matches the operator's reference, which is green-dominant, and keeps the documented brand palette. Terracotta remains reserved but is unused on guest surfaces. |
| Thin borders, no elevation | One soft shadow `--shadow-guest` for the basket bar and bottom sheet | Only for things that genuinely float above the menu |
| Plain text category anchors | Pill filters, horizontally scrollable, scrollbar hidden | Thumb-reachable and conventional |

New tokens live in `globals.css` and are additive — nothing on the staff side references them.

### What is still refused, and why

- **No food photography.** The reference leans heavily on it — hero shots, circular ingredient thumbnails, photo cards. The project has no licensed images, and stock or placeholder shots would be fabricated content, which `CLAUDE.md` forbids independently of visual style. This is the one way the guest surfaces deliberately diverge from the reference; hierarchy comes from typography, colour and form instead.
- **No parsed allergen chips.** The reference uses small tag chips, and the allergen text would be the obvious candidate. It is left as full prose: splitting "Contains gluten, dairy and egg. Fried in shared oil." into chips risks dropping the part that matters most. Accuracy outranks density here.
- **No points or progress UI.** The reference shows a points balance and progress bar; DineLoop has no points ledger (deferred to P1), and rendering one would be a fabricated metric.
- **No gradients, glassmorphism, or purple/blue AI palette.** The one translucency is the sticky category bar (`bg-paper/90` + blur), so content scrolling beneath stays legible — not a glass panel.
- **No sparkle icons, AI badges or persona.** Unchanged.
- **No bento grids or oversized hero cards.** The menu is still a list; the cards are rows, not tiles.
- **No fake metrics or decorative illustration.** Unchanged.

### Guest layout, as built

- **Header**: green eyebrow (`Table 01 · Dine in`, 12px, letterspaced caps), venue name in serif at 40px with tight tracking, a short 48×3px green rule.
- **Offer**: a mint-tinted card, not a dialog. Still never blocks the menu, and "View menu without joining" sits beside the action.
- **Item card**: name, description, verified allergen note and any sold-out notice on the left; price and the add control stacked on the right, so the card is as tall as its text. A sold-out item is struck through and loses its control.
- **Price**: semibold in the brand green, as in the reference — it makes the figure scannable and carries the accent down the page.
- **Add control**: a 44px circular `+` filled in the accent with a white glyph, becoming a pill stepper once the item is in the basket.
- **Basket**: a fully rounded floating bar with the soft shadow, inset from the edges, echoing the reference's pill navigation.
- **Wallet**: a true ticket — mint-tinted head, a dashed perforation with two punched notches, and the code at 32px in mono.
- **Sheet**: 22px top radius with a grab handle on mobile; a bordered panel on desktop.

### Non-negotiables that still hold, and are tested

Nothing above was allowed to cost accessibility. `tests/e2e/accessibility.spec.ts` asserts all of it against the running pages:

- Every text token clears WCAG AA on every background, and white on the solid green accent passes — the same pairing the staff primary button already used.
- Touch targets ≥ 44px; the circular add button is 44px.
- Visible focus ring everywhere; never `outline: none`.
- Full keyboard path through browse → add → review → send.
- `prefers-reduced-motion` clamps every transition; the 150ms colour transitions are within the documented 120–180ms band.
- Zero horizontal body overflow at 375 / 390 / 768 / 1440.

