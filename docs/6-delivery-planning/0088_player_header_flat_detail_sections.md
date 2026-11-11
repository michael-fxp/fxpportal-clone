# Plan: Player info header and flat detail sections

Status: built on `feat/0088-player_header_flat_detail_sections`, not deployed (portal 0.3.60 after fix round 1). Waiting on `/fxp-qa`.

Put the player info header (avatar, name, position • age, flag + passport region | pathway, Send Message, edit) back on top of Player Detail, Approval Detail and the payment link page, and remove the boxes inside cards on Approval Detail and the payment link page: content is split by dotted horizontal lines instead.
Why: the owner's mock-up (image 1) and the nested look of the current Approval Review page (image 2).
Branch `feat/0088-player_header_flat_detail_sections`, from `main`. Size medium. No table, API route, D1 lookup or migration. QA: `/fxp-qa` on GPT Sol, low effort.

## Current state

- Commit `65e89ac6` (9 Nov 2026) removed the `DetailHeader` band from all three pages; each now has only `<h1 className="sr-only">`. The removed code is in `git show 65e89ac6` and reusable. Plans 0068 and 0080 built the band.
- Design system (`apps/shared/design-system/src`):
  - `components/detail-header.tsx`: `DetailHeader` (`title`, `titleAs`, `avatar`, `meta`, `badges`, `actions`, `back`), `DetailHeaderMeta`, `DetailHeaderContact`; `styles/detail.css`. Still exported, used only by `stories/detail.stories.tsx` and `tests/detail.test.tsx`.
  - `Avatar` (`components/people.tsx`) shows initials, or a photo with `src`. No photo source exists in the portal.
  - `components/review-sections.tsx`: each section is a bordered box (`.review-section`, `styles/review.css:9`). `components/decision-history.tsx`: each item is a bordered box with a tone edge (`.decision-item`). `components/receipt-slip.tsx`: already flat, dashed total line.
  - No dotted divider component.
  - Icons `edit`, `paper-plane`, `mail`, `whatsapp`, `flag` exist in `components/icons.tsx`.
- Portal (`apps/portal/src`):
  - `/players/[id]`: `app/(app)/players/[id]/page.tsx`, `components/player-detail.tsx` (`PlayerDetailView`, also the player's Home `/player` with `audience="player"`). Has position, age, passport country and region, pathway (`lib/player-detail.ts`: `positionLabel`, `pathwayLabel`, `flagEmoji`, `programBadge`).
  - `/approvals/[id]`: `components/player-approval-detail.tsx`. Cards: steps, approver status, status/actions (`approval-status-card`), Application (`ReviewSections`: two boxes), Payment receipt, `PaymentsCard variant="review"` (`ReceiptSlip` + a boxed Summary), Activity history (`DecisionHistory` boxes). Data: onboarding answers only (name, email, WhatsApp, program); `linked` says a GHL contact exists. Closers see it read only (plan 0053).
  - `/pay/[token]` (public, no sign-in): `app/(auth)/pay/[token]/page.tsx`, `components/pay-form.tsx`. Two cards in `DetailColumns`: `ReceiptSlip` and the upload form, Pay now between. `view.profile` (`payProfile`: name, email, WhatsApp only, pinned by test) is still returned by `server/payment-links.ts` but no longer rendered.
  - `ReviewSections` and `PaymentsCard` (`full`) are also used by `components/closer-player-view.tsx`; `ReviewSections` by the onboarding story; `PaymentsCard view` by Player Detail > Payments.
- Tests pinning this markup: portal `tests/{player-detail-ui,approval-ui,payment-link-ui,payments-card-ui,approval-activity}.test.ts`, `e2e/{60-payments,70-approval,75-closer-approval}.spec.ts` (70 finds cards by `section.form-card` + heading); DS `tests/{detail,review,receipt-slip}.test.tsx`.

## Scope

In:
- Header on `/players/[id]`, `/approvals/[id]`, `/pay/[token]` and the player's own Home `/player`.
- DS: `DetailHeader` actions sit next to the name, vertically centred (`styles/detail.css`; decision 1); its test and story checked.
- DS: opt-in flat variants of `ReviewSections` and `DecisionHistory`, a `Divider` (dotted), stories and tests.
- Flat sections on Approval Detail (Application, Payments `review`, Activity history) and the pay page.
- Tests, both READMEs, `PLAN_STATUS.md`, portal version 0.3.59.

Out:
- Messaging and player editing (the two buttons stay not built).
- New player fields, photo upload, migrations, GHL writes.
- Payments and ledger logic, decision rules, payment-link rules.
- The onboarding form and other `ReviewSections` uses; closer My Players (`full`); lists.
- Merge and production release.

## Approach

Follows **Decisions**.

**Header (decisions 1 to 6, 10).** Reuse the `DetailHeader` band from 0068/0080; restore each page's call from `65e89ac6`. Initials `Avatar` on every page with the header, the pay page included. One "position • age" line.

- Decision 1: as in the mock-up, the actions sit right after the name block and are vertically centred, not pushed to the far right and top. CSS only, in `styles/detail.css` (`.ds-detail-header__actions`: today `margin-left:auto; align-self:flex-start`); no new prop. The stacked full-width layout under the narrow breakpoint stays. Only admin Player Detail has actions, so the other pages do not change shape.

| Page | Title | Meta lines | Badge | Actions |
|---|---|---|---|---|
| `/players/[id]` (admin) | player name, `h1` | positions • `Age n`; flag + passport region \| `1-Window`/`2-Window Pathway` | `programBadge` | Send Message, Edit: disabled, "Coming soon" tooltip |
| `/player` (own Home) | same | same | only when in a list | none |
| `/approvals/[id]` | applicant name (or email), `h1` | pathway line from the submission's program; reference \| submitted line \| "Linked to a GHL contact"; email \| WhatsApp (`DetailHeaderContact`) | approval status | none |
| `/pay/[token]` | name (or email), `titleAs="h2"` | email \| WhatsApp | none | none |

- Approval Detail pathway line (decision 2, human): from the onboarding answer the page already has (`PROGRAMS` in `lib/onboarding.ts`): "Single Window" shows "1-Window Pathway", "Double Window" shows "2-Window Pathway", "VSL" has no window and shows the program name "VSL". No program answer: no line. No position, age or passport; no D1 lookup; no API change. Closers see the same line (it is their own submission's program).
- Missing values: "Position and age not recorded", "Passport not recorded" (as in 0068); Approval and pay pages show no placeholder lines.
- Pay page reads `view.profile` only; `payProfile` and its test stay unchanged (decision 3, human): name, email and WhatsApp only, plus initials from the name.
- Each page keeps one `h1`: the header title replaces the sr-only `h1` on Player Detail and Approval Detail; the pay page keeps its sr-only greeting `h1`.
- Header sits first in `.admin-grid`, above the steps card.

**Flat sections (decisions 7, 8, 9).** Outer cards stay; boxes inside them go.

- DS `ReviewSections`: new prop `variant?: "boxed" | "flat"` (default `boxed`, so the onboarding form and closer My Players do not change). `flat`: class `review-sections--flat`; no border, radius or padding on `.review-section`; `border-top: 1px dotted var(--line)` between sections.
- DS `DecisionHistory`: new prop `variant?: "boxed" | "flat"` (default `boxed`). `flat`: no box; the tone stays as the coloured left edge; dotted line between items.
- DS `Divider`: `<hr className="ds-divider ds-divider--dotted">` in `components/surfaces.tsx`, style in `styles/review.css`; for a line between two different blocks in one card. Exported from the DS index.
- `PaymentsCard`: `review` passes `variant="flat"` to the Summary and puts a `Divider` between the receipt and the Summary. `view` and `full` unchanged (decision 8).
- `player-approval-detail.tsx`: Application `ReviewSections variant="flat"`; Activity `DecisionHistory variant="flat"`. Alerts in the status card stay (an `Alert` is a message, not a card), under the buttons where they are today.
- Pay page (decision 9): one card. Order: receipt (`ReceiptSlip`), `Divider`, Pay now, `Divider`, upload form. `PayForm` gets a `bare` prop that drops its own `form-card` class; `ReceiptSlip` is rendered without its own card frame (new `bare` prop if it has one built in). The "link no longer valid" and "receipt received" states are unchanged.

**Tests.**
- DS `tests/review.test.tsx`: flat variants render the modifier class, default markup unchanged; `Divider` is an `hr`. `tests/detail.test.tsx`: check it still passes with the moved actions; update only what the CSS change breaks.
- Portal: update `player-detail-ui`, `approval-ui`, `payment-link-ui`, `payments-card-ui`, `approval-activity` for the header and the flat classes. `approval-ui`: the three pathway lines (1-Window, 2-Window, VSL) and no position, age or passport. `payment-link-ui`: the page markup holds name, email and WhatsApp and nothing else from the answers (program, notes, amounts outside the receipt).
- e2e `60`, `70`, `75`: the cards are still `section.form-card` + heading, so selectors hold; `60` changes for the single pay card.
- Stories: `detail.stories.tsx`: check the story with actions shows them next to the name; add flat stories to the review stories.

**Docs.** Both READMEs (component list, pages), `PLAN_STATUS.md`, portal `package.json` 0.3.59.

## Risks

- **Public page exposure.** The pay page has no sign-in. Mitigation: only `payProfile` reaches it; the test that pins its three keys stays; a markup test checks nothing else is rendered.
- **Closer read-only view.** A closer opens their own submission on `/approvals/[id]`. Mitigation: the header there uses only what the page already returns, the program included (decision 2); no new data for closers.
- **Shared components.** Flat styles could leak to the onboarding form or My Players. Mitigation: opt-in props, default unchanged, tests for both.
- **Reversal of a 2-day-old owner change.** `65e89ac6` removed the band on purpose. Mitigation: decision 1 follows the owner's mock-up (actions next to the name); the owner sees it at the staging gate.
- **Markup tests and e2e.** Many tests pin this markup. Mitigation: outer cards and headings stay; `pnpm run check` and Playwright before the commit.
- **Two disabled buttons read as broken.** Mitigation: "Coming soon" tooltip and `aria-label`; decision 4.
- **Narrow screens.** Header and one-card pay page at 375px. Mitigation: `detail.css` already stacks the band; QA at 375px.
- **Dark mode.** The band is dark in both themes; dotted lines use `var(--line)`. Check both.

## Todo

- [x] Branch `feat/0088-player_header_flat_detail_sections` from `main`
- [x] DS tests first: flat `ReviewSections`, flat `DecisionHistory`, `Divider`
- [x] DS: `DetailHeader` actions next to the name, vertically centred (`detail.css`); check `tests/detail.test.tsx` and `detail.stories.tsx`
- [x] DS: the two `variant` props, `Divider`, CSS, index export, stories
- [x] Portal tests first: header on the three pages, flat classes, pay page exposure
- [x] Restore `DetailHeader` on `player-detail.tsx` (admin and player), `player-approval-detail.tsx`, `pay/[token]/page.tsx`
- [x] Flat variants on Approval Detail and `PaymentsCard` `review`
- [x] Pay page: one card with dividers; `PayForm bare`
- [x] Update e2e `60`, `70`, `75` where needed
- [x] READMEs, `PLAN_STATUS.md`, portal 0.3.59
- [x] `pnpm run check`; Playwright: see **As built**
- [ ] `/fxp-qa` (GPT Sol, low effort), light and dark, desktop and 375px; evidence on the PR

## Acceptance

1. An admin opens `/players/[id]`: a header at the top shows an initials avatar, the player's name, one line "position • Age n", and a line with the flag, the passport region and "1-Window Pathway" or "2-Window Pathway".
2. That header shows a Send Message button and an edit (pencil) button next to the name, vertically centred in the band (not at the far right); both are disabled and show "Coming soon" on hover or focus. They appear on no other page.
3. A player with no position, age or passport shows "Position and age not recorded" and "Passport not recorded", not blank lines.
4. A player opens their own Home `/player`: the same header, with no Send Message or edit button.
5. An admin opens `/approvals/[id]`: the header shows an initials avatar, the applicant's name, a pathway line from the submission's program ("1-Window Pathway", "2-Window Pathway", or "VSL" for the program with no window), the reference and submitted line, the email and WhatsApp number, and the status badge. No position, age or passport, and no buttons in the header.
6. A closer opens their own submission on `/approvals/[id]`: the same header, the page still read only, no decision or Verify button.
7. The payment link page `/pay/<token>` shows the header with an initials avatar and the player's name, email and WhatsApp only. The page source holds no program, pathway, notes, closer name or review detail outside the receipt.
8. A used, expired or unknown payment link still shows only "Link no longer valid", with no header and no name.
9. On `/approvals/[id]` the Application card has no box around "Program and payment" or "Payment details"; a dotted horizontal line separates them.
10. On `/approvals/[id]` the Payments card has no box around Summary; a dotted line separates Payment history from Summary.
11. On `/approvals/[id]` the Activity history items have no box; dotted lines separate them, and each keeps its tone colour.
12. The outer cards (steps, actions, Application, Payment receipt, Payments, Activity history) and their headings are still there, and the alert in the actions card is unchanged.
13. The payment link page shows one card: receipt, dotted line, Pay now (when given), dotted line, upload form. Uploading a receipt still works and ends on "Receipt received".
14. Approve, Request changes, Reject, Verify, Edit price and Send payment link work as before, and their messages show under the buttons.
15. Player Detail > Payments, closer My Players (`/closers/[id]`) and the onboarding form review step look as before (boxes kept).
16. Every page has exactly one `h1`.
17. At 375px wide the header and all three pages have no horizontal scroll; light and dark both read correctly.
18. The portal footer shows 0.3.59.

## To confirm

None; all decided.

## Decisions

Made 11 Nov 2026. 2 and 3 by the human (data exposure); the rest by the Senior Developer from the Options Advisor's options.

| # | Question | Decision | By | Reason |
|---|---|---|---|---|
| 1 | Header look | Same `DetailHeader` band; actions next to the name, vertically centred, as in the mock-up (CSS change in `detail.css`; DS detail test and story checked) | Senior Developer | Matches the owner's mock-up, which matters because the owner removed the old band 2 days ago; CSS only, no new component. |
| 2 | Player fields on Approval Detail | Name, pathway line from the submission's program, reference, contact and status; no position, age or passport. VSL has no window, so it shows the program name. No D1 lookup, no API change | Human | Human answer. |
| 3 | Payment link page content | Name, email and WhatsApp only; `payProfile` and its pinned test stay | Human | Human answer; plan 0080 rule for a public page. |
| 4 | Send Message and Edit | Disabled with "Coming soon", on admin Player Detail only | Senior Developer | As 0068 shipped and as the mock-up shows; the `Soon` helper is in `65e89ac6`; no dead buttons on the public page, the player's Home or the read-only closer view. |
| 5 | Avatar | Initials avatar on all three pages (and `/player`) | Senior Developer | What `Avatar` does today; one header look everywhere; initials come from the name the pay page already shows, so nothing new is exposed. A photo can come later through `src`. |
| 6 | Player's own Home `/player` | Yes, same header, no buttons | Senior Developer | Shares `PlayerDetailView`; as before the removal; least code. |
| 7 | Meaning of "remove nested cards" | Keep the outer cards; remove the boxes inside them; dotted lines between sections; alerts stay | Senior Developer | Fixes the nested look that was reported; outer cards and headings keep the e2e selectors; an alert is a message, not a card. |
| 8 | Where the flat style applies | Approval Detail and the pay page only, as opt-in variants | Senior Developer | What was asked; defaults unchanged, so the onboarding form, closer My Players and Player Detail > Payments cannot regress. |
| 9 | Payment link page layout | One card: receipt, dotted line, Pay now, dotted line, upload form (`PayForm` gets `bare`; e2e `60` changes) | Senior Developer | Same flat pattern as Approval Detail; reads as one task on a phone. |
| 10 | "ST • Age 24" twice in the mock-up | Mock-up slip; show the line once | Senior Developer | A repeated identical line carries no information; as 0068 built it. |

Also kept (Options Advisor note; not in the mock-up): `programBadge` on Player Detail and the approval status badge on Approval Detail.

## As built

11 Nov 2026, branch `feat/0088-player_header_flat_detail_sections` from `origin/main` (`a025f59e`), portal **0.3.59**. No table, API route, D1 lookup, migration or GHL write.

| Part | What was built |
|---|---|
| DS header | `styles/detail.css`: `.ds-detail-header__identity` no longer grows (`flex:0 1 auto`) and `.ds-detail-header__actions` is `align-self:center` with a 10px margin, so the actions follow the name block, vertically centred. Under 640px they still stack full width. No prop change. |
| DS flat variants | `ReviewSections` and `DecisionHistory` take `variant?: "boxed" \| "flat"` (default `boxed`, markup unchanged). Flat adds `review-sections--flat` / `decision-history--flat`: no border, radius or box; a dotted `var(--line)` line between sections and items; a history item keeps its 3px tone edge (the line is drawn in the gap, so the edge keeps square ends). |
| DS `Divider` | `components/surfaces.tsx`: `<hr class="ds-divider ds-divider--dotted">`, style in `styles/review.css`; a divider right after a `ReceiptSlip` drops its top margin (the slip has its own). Exported through the index. |
| Player Detail and `/player` | `player-detail.tsx`: the `DetailHeader` call from before `65e89ac6` is back, with the `Soon` helper. Admin: Send Message and Edit, disabled, "Coming soon". Player: no actions, badge only when in a list. The sr-only `h1` is gone; the title is the `h1`. The plan 0084 "Copied from GHL" row sits under the header. |
| Approval Detail | `player-approval-detail.tsx`: new exported `ApprovalHeader` (so the markup tests can render it), first in `.admin-grid`. Pathway line from `programPathway(groups)` in `lib/player-approvals.ts`, which reads the Program row the page already has. Application `ReviewSections variant="flat"`, Activity `DecisionHistory variant="flat"`. Status card and alerts untouched. |
| `PaymentsCard` | `review` only: `Divider` between the receipt and a flat Summary. `view` and `full` unchanged. |
| Pay page | New `components/pay-view.tsx` (`PayView`): the sr-only greeting `h1`, the header (`titleAs="h2"`, `view.profile` only), then one `Card` (`pay-card`): receipt, `Divider`, Pay now, `Divider`, `PayForm bare`. A missing block takes its line with it. `page.tsx` keeps the invalid and limited states as they were and renders `PayView` for a working link. `PayForm bare` swaps `form-card` for `pay-form`. `payProfile` and its test unchanged. |
| Tests | DS: flat variants, `Divider`, the flat and boxed CSS rules, the actions CSS (170 tests). Portal: `player-detail-ui` (header for admin and player, missing values, badge rule), `approval-ui` (header, three pathway lines, no line without a program, flat wiring, cards kept), `payment-link-ui` (header, exposure outside the receipt, one card and its order), `payments-card-ui` (flat Summary on `review` only). |
| Stories | `onboarding.stories.tsx`: "ReviewSections and DecisionHistory, flat" (with a `Divider`). `detail.stories.tsx` `Header` already has both actions and now shows them next to the name. |
| Docs | Both READMEs, `PLAN_STATUS.md`, this file. |

Differences from the plan:

- `ReceiptSlip` got no `bare` prop: it already goes flat inside another `Card` (`.form-card .receipt-slip.form-card`), which is how the pay card uses it.
- The pay page's markup moved to `PayView` so a test can render the whole page without a database; the plan named `page.tsx` only.
- `approval-activity.test.ts` needed no change: it tests `approvalActivity` (data), not markup.
- Playwright was not run: `apps/portal/playwright.config.ts` targets the production portal by default, is marked run by hand only and writes PWTest submissions; there is no local e2e target. `pnpm run check` passed (portal 727, search engine 71, welcome PDF 32, GHL contact sync 24, design system 170 tests; typecheck and lint clean). The browser check is `/fxp-qa`.
- e2e `60`, `70` and `75` needed no change: `60` has no pay page selector, and `70`/`75` find cards by `section.form-card` and heading and items by `.decision-item`, all kept.
- Fix round 1 (11 Nov 2026, portal **0.3.60**): the Player Detail and `/player` header renders position and age as one `DetailHeaderMeta` part, `ST / RW • Age 22`. With only one of the two it shows that one alone (no bullet); with neither, "Position and age not recorded". The design-system divider is unchanged and still separates the flag and region from the pathway. `player-detail-ui` pins the bullet, the single part and the missing-field cases. Acceptance 18 now reads 0.3.60.

## Retro

**Round 1 (11 Nov 2026, portal 0.3.59; `/fxp-qa` local, GPT Sol low effort, PR #65).** 6 pass, 1 fail, 11 partial or not tested. No critical or major bug; no fix round.

| # | Bug | Severity | Root cause | Why it was missed |
|---|---|---|---|---|
| 1 | Player Detail and `/player` header shows `ST / RW \| Age 22` (thin vertical divider), acceptance 1 says "position • Age n" | Minor (look only) | `player-detail.tsx` renders position and age as two `DetailHeaderMeta` parts; the design system separates parts on a line with a 1px divider (`detail.css`, `.ds-detail-header__part + …::before`). The call was restored from `65e89ac6` as it stood, which is how 0068 shipped. | Plan: it said both "reuse the band from 0068/0080; restore each page's call" and "one position • age line", and did not say the separator must change. Tests: `player-detail-ui` pins the two parts' markup, not the separator. The mock-up was not compared before QA. |

**Fix round 1 (11 Nov 2026, portal 0.3.60): bug 1 fixed** as described below, on the owner's approval; see **As built**. Original note: Fix when the owner asks for it at the staging gate (in scope, portal only): one part with the text `ST / RW • Age 22`; update the `player-detail-ui` assertion. The flag \| pathway line keeps the divider, as in the mock-up.

Not bugs of this change:

- First `GET /players/<id>` 500, SQLite `SQLITE_BUSY_RECOVERY`, the Workers runtime page error: the local D1 file was locked while the dev server started; later loads passed. This change has no table, query, route or migration.
- React "script tag" console error: the theme script in `app/layout.tsx` (`THEME_INIT_SCRIPT`), not touched here; dev mode only.
- Five aborted fetches (`/api/approvals/<id>`, `/api/closers/players/…`): the pages abort their own requests on navigation (`AbortController`, in place before this plan). No fetch was added or changed.
- Light theme not seen: the portal takes its theme from its cookie (`data-theme` in `layout.tsx`), not from the browser's colour-scheme preference that QA switched. QA method, not a product bug.

Plan defect: acceptance 18 names a footer; the portal has none. The version shows on Settings > About and in `/api/health` (plan 0048). Read it as "Settings > About shows 0.3.59".

Criteria QA did not finish, and what covers them:

| # | Gap | Automated tests | Still to see in a browser |
|---|---|---|---|
| 2 | Tooltip on hover or focus | `player-detail-ui`: both buttons disabled inside the tooltip wrap, `aria-label` on Edit; absent for the player. DS `detail`: actions CSS | The tooltip appearing |
| 3 | Missing-field player | `player-detail-ui`: both "not recorded" lines | Nothing needed |
| 5 | 2-Window and VSL | `approval-ui`: all three lines and no line without a program | Nothing needed |
| 7 | Source exposure | `payment-link-ui`: nothing from the answers outside the receipt, token never rendered; `payProfile` pinned to three keys | Nothing needed |
| 8 | Used and expired links | `payment-links` (states); `page.tsx` renders one alert for every state but ready, not changed in behaviour | Nothing needed (unknown token passed) |
| 11 | Line between several items | DS `review`: flat class, tone kept, the CSS rule between items | Two or more items on screen |
| 13 | Pay now; upload | `payment-link-ui`: order, both lines, the no Pay now case, bare form | Pay now on screen; a real upload ending on "Receipt received" (staging) |
| 14 | Decisions and payment actions | `approval-ui`, `payments-card-ui`: buttons, notices under the buttons. Handlers not changed by this plan | The actions on staging |
| 15 | Boxed views unchanged | DS `review`: default markup and boxed CSS unchanged; `payments-card-ui`: `view` and `full` keep the boxed Summary | A look at `/closers/[id]`, Player Detail > Payments, onboarding review |
| 17 | Light theme | DS `detail`: band tokens; lines use `var(--line)` | Light theme, desktop and 375px, with the nav closed |
| 18 | Version | `version`: `APP_VERSION` is `package.json` (0.3.59) | Settings > About |
