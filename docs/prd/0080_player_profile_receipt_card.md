# Plan: Player profile and plain receipt card

Status: built, not deployed (portal 0.3.27, retro round 1 fixes in). QA browser check of the fixes still to do. Branch `feat/0080-player_profile_receipt_card`.

On the approval detail, payment link and Player 360 pages: the receipt becomes a plain card, and the player card becomes a profile laid out like the Player 360 header, with the same content.
Reverses plan 0079's paper look (seal, perforated edge, outline). Built from `@fxp/design-system`. No API, data, figure or migration change.
Approach below follows the **Decisions**.

## Current state

- **Receipt:** `ReceiptSlip` (`apps/shared/design-system/src/components/receipt-slip.tsx`, styles at the end of `src/styles/review.css`, stories in `src/stories/detail.stories.tsx`, test `tests/receipt-slip.test.tsx`). Required `seal` prop, perforation `mask`, four `drop-shadow`s, 620px cap, and a tint inside a `Card`.
- **Where it shows:**
  - `/pay/<token>`: directly, in `apps/portal/src/app/(auth)/pay/[token]/page.tsx`, a server component.
  - `/approvals/<id>` and Player 360 `/players/<id>` > Payments: inside `PaymentsCard` (`apps/portal/src/components/payments-card.tsx`) variants `review` and `view`, with the seal icon from `SEAL_ICON`.
  - `full` (closer's page) keeps its table. The player's own Home has no Payments tab (plan 0073).
- **Player card today:**
  - Pay page: `ReviewSections` with one "Player" group (Name, Email, WhatsApp) from `payDetails` (`lib/payment-link.ts`), under a "Hi Qa" `page-title` h1 and the instructions.
  - Approval detail (`player-approval-detail.tsx`): `page-title` (back link, reference and submitted line, h1 name), then a status `Card` (badge, GHL line, alerts, payment-link line, buttons), then "Application" `Card` with Player, Program and payment, Payment details and optional Guardian details (`reviewGroups`, `lib/player-approvals.ts`).
  - Player 360 (`player-detail.tsx`): already has `DetailHeader`. `PlayerInformation` (`.player-info` list) is on Overview and beside the receipt on Payments.
- **Profile layout:** `DetailHeader` and `DetailHeaderMeta` (`detail-header.tsx`, `styles/detail.css`): dark rounded band in both themes, 88px initials `Avatar`, fixed h1, meta lines, badges, actions; stacks on narrow screens.
- `ProfileSummary` is a poor fit: a light card with a required role and stats.
- **Pinned tests:** `receipt-slip.test.tsx` (seal, mask, drop-shadow, `.form-card .receipt-slip`), portal `tests/payment-link-ui.test.ts` (passes a seal; `payDetails` markup), `tests/player-detail-ui.test.ts` (`DetailHeader` markup). No e2e spec reads these headings or the seal; `e2e/70` finds cards by `section.form-card` and a heading.

## Scope

In:
- `ReceiptSlip` as a plain card, everywhere it shows.
- Profile on `/pay/<token>` and `/approvals/<id>`.
- `DetailHeader` heading level and contact parts.
- Player 360: receipt only (its header already is the profile).

Out:
- Closer's My Players page (`closer-player-view.tsx`) and the `full` variant.
- Other `ReviewSections` uses (onboarding).
- `PaymentsCard` Summary, Activity history, upload form behaviour, decision and link behaviour.
- Figures, ledger logic, APIs, new player fields.
- Merge and production release.

## Approach

**1. `ReceiptSlip` as a plain card.**
- Renders through the design-system `Card` (`section.form-card receipt-slip`), so it looks like every other card.
- Removes: `seal` prop and markup, `__sheet` and `__paper` wrappers, `mask`, `drop-shadow`s, `--receipt-*` variables, 620px cap, dark-theme sheet rule. `SEAL_ICON` goes from `payments-card.tsx`.
- Keeps: centred title and its rule, label and value text, dashed line, centred total, table semantics and roles, monospace figures, `lines` and `details`, the narrow-width rows.
- The status the seal carried still shows as the Payment status badge in the Summary below, on the two pages that had a status seal. The pay page's seal only said "Receipt".
- Inside another `Card` it goes flat (`.form-card .receipt-slip.form-card`: no border, radius, padding, background or shadow), so Payments stays the one card and no card sits in a card.

**2. `DetailHeader` additions.**
- `titleAs?: "h1" | "h2"`, default `h1`, so Player 360 markup does not change.
- `DetailHeaderContact({ email, phone })` beside `DetailHeaderMeta`: `Icon` plus value per part, an `sr-only` "Email" or "WhatsApp" label, the phone in `Figure`, empty parts left out, long values wrap.
- Add Phosphor `WhatsappLogo` to the `icons.tsx` map as `whatsapp`. `mail` already exists.
- No state, so it still works in the server component.

**3. Pay page.**
- The "Hi Qa" `page-title` h1 and the instructions stay.
- `DetailHeader` follows, `titleAs="h2"`, with the full name as title and one contact line. No badges or actions.
- Below, `DetailColumns`: receipt then **Pay now** on the left, `PayForm` on the right. It stacks in that order on a phone, so the balance reads before the upload.
- With no receipt lines: Pay now and `PayForm` in one column.
- `payDetails` and `PayView.groups` become `payProfile`, returning `{ name, email, whatsapp }`: the same three values, nothing else. Remove `payDetails` if unused.

**4. Approval detail.**
- `page-title` keeps only the back link, as on Player 360.
- `DetailHeader` takes:
  - h1 `applicantName`, falling back to the email when there is no name.
  - Meta line one: reference, submitted time and by whom, "Linked to a GHL contact" when true. The word "Approvals" goes; the back link already says it.
  - Meta line two: contact parts, read from the Player group by a small helper in `lib/player-approvals.ts`.
  - `badges`: the status `StatusBadge`.
- `PlayerApproverStatus` and the load `error` stay directly below the band.
- Status `Card` stays for repeat and info alerts, the payment-link line and the buttons, without `.approval-head`. All action notices (`linkNotice`, `notice`, `stale`) are its last part, so they stay under their button, or where the buttons were when a decision removes them (decision 7). It renders only when it has something to show (for example, not on a fresh load of an approved submission with no link).
- "Application" filters out the Player group at the page. `reviewGroups` and the API do not change, so `closer-player-view` is unaffected.
- `DetailColumns` is unchanged.

**5. Player 360.** Header and `PlayerInformation` unchanged. Only the receipt inside Payments changes, through step 1.

**6. Tests and docs.**
- `receipt-slip.test.tsx`: no seal, no `mask`, no `drop-shadow`, `form-card` class, flat rule, table roles and tokens still pinned.
- New `DetailHeader` cases: `titleAs`, `DetailHeaderContact` with empty parts.
- `payment-link-ui.test.ts`: `payProfile` has only the three values, no internal note, payment method or closer.
- `player-detail-ui.test.ts` passes unchanged, proving Player 360's header did not move.
- New helper test for the Player group values.
- Stories: drop `seal`, add a `DetailHeader` contact story.
- Both READMEs (`ReceiptSlip`, `DetailHeader`, pay page, approvals), `PLAN_STATUS.md`, this plan's **As built**, portal version 0.3.25.

**Before coding:** read the Next.js guide in `node_modules/next/dist/docs/` (`apps/portal/AGENTS.md`). Portal app files import only from `@fxp/design-system`.

## Risks

- **Status seal gone.** On `/approvals/<id>` and Payments the tone and icon go. The Summary badge keeps the same words, so no information is lost. The human asked for a simple card.
- **Dark band on the public pay page.** A larger visual change for players. Status badge and `Figure` colours must read on the band; both are checked in acceptance. The owner chose the dark band everywhere (decision 3).
- **Two names on the pay page.** "Hi Qa" then "Qa Layout Check". Accepted, to keep the greeting and the content.
- **Public data.** `payProfile` must return only name, email and WhatsApp. Pinned by a test.
- **Narrower receipt.** Card padding reduces the slip's inner width, so `lines` may reach the stacked layout (under 480px) sooner. Check Verify stays reachable.
- **Empty status card.** Avoided by the render condition in step 4.
- **Nested `form-card`.** `e2e/70`'s `card()` finds by heading, and no spec asks for "Payment history", so nothing matches twice. The flat rule must beat the dark-theme `.form-card` rule; check in dark.
- **Long values.** A long email in a meta line at 390px: wrap rule, checked in acceptance.
- **Player 360 cannot load locally** (profile comes from GoHighLevel, plan 0079). QA uses a temporary local page or staging, and says which.

## Todo

- [x] `ReceiptSlip` plain card and flat rule; update story and test; remove `SEAL_ICON` and seal props
- [x] `titleAs`, `DetailHeaderContact`, `whatsapp` icon; story and tests
- [x] `payProfile`; pay page layout; `payment-link-ui.test.ts`
- [x] Approval detail profile, helper, status card condition, Player group filter; tests
- [ ] Browser check of the three pages at 1440px and 390px, light and dark
- [x] READMEs, portal 0.3.25, `PLAN_STATUS.md`, **As built**
- [ ] `npx playwright test` before commit; `pnpm run check` before push; QA evidence on the PR

## Acceptance

Receipt, on `/pay/<token>`, `/approvals/<id>` and Player 360 > Payments:

1. The receipt has no round seal at the top, no perforated bottom edge and no drop shadow.
2. On `/pay/<token>` it is a plain card with the same border and corners as other cards. On the other two pages it sits flat in the Payments card, with no border of its own.
3. Text and lines look as before: centred title with a thin rule under it, muted labels and stronger values, a dashed line above the centred total, figures in monospace.
4. Every figure and line reads the same as before this change, including Verify on `/approvals/<id>` for an admin. Player 360 shows no Verify.
5. The Payment status badge still shows in the Summary on `/approvals/<id>` and Player 360 > Payments.

Pay page, `/pay/<token>`:

6. "Hi Qa" and the instructions are still there, and it is the only h1.
7. Below them, a profile band shows initials, full name, email and WhatsApp number.
8. A screen reader announces the "Email" and "WhatsApp" labels.
9. Only those three player values show. No payment method, internal note or closer appears anywhere on the page.
10. Receipt and Pay now are on the left and the upload form on the right at 1440px. At 390px they stack as receipt, Pay now, form, with no sideways scroll, including a long email.
11. Uploading a receipt works as before.
12. An expired or unknown token shows the same message as before.

Approval detail, `/approvals/<id>`:

13. Back to Approvals is above the band.
14. The band shows initials, the name as the only h1, reference, submitted time and by whom, email, WhatsApp and the status badge. "Linked to a GHL contact" shows when linked.
15. A submission with no name shows the email as the title.
16. "Application" no longer lists First name, Last name, Player email or WhatsApp. It still lists Program and payment, Payment details and Guardian details when present.
17. Send payment link, Approve, Request changes and Reject work as before. Their notices, and the refusal when a decision is out of date, appear as the last part of the status card: below the buttons, or where the buttons were when the decision removes them. The card stays until the page is left or reloaded. Only the latest action's notice shows (decision 8).
18. On a fresh load, an approved submission with no link and no alerts shows no empty card. Right after the decision, a card holding only the notice is expected, and it goes on reload.
19. A closer on their own read-only submission sees the profile, the read-only note, no decision buttons and no approver name.

Player 360 and unchanged pages:

20. `/players/<id>` header, tabs and Player Information are unchanged; only the receipt in Payments differs.
21. The closer's player page `/closers/<id>` looks exactly as before: `full` table, its status head, its groups including Player.
22. Onboarding review sections are unchanged.
23. All pages read properly in light and dark, and no request or console error appears.

## As built

6 Nov 2026, portal 0.3.25, no migration. Built as the Approach says. Additions and notes:

- **Small CSS the plan did not name:**
  - `.page-title:has(+.ds-detail-header)` and `.ds-detail-header+.detail-columns` keep one gap around the band. Player 360 is unaffected.
  - `.detail-columns__main>.receipt-slip` has no block margin, because the receipt now opens the left column on the pay page.
  - `.approval-status-card` removes the outer margins of its first and last parts, since the card lost its head row.
  - At 640px and below, contact parts stacked on their own lines. Retro round 1 removed this: see below.
- **Fallback titles:** the name, then the email, then "Player" when both are empty. The plan did not cover the last case.
- **Helpers:** `playerContact`, `applicationGroups` and `showsStatusCard` in `lib/player-approvals.ts`. `payDetails` is removed.
- **Test the plan did not list:** the `slipOf` helper in `tests/payments-card-ui.test.ts` finds the slip by its class, so it now looks for `form-card receipt-slip`.
- **Browser check:** the components were rendered to static pages with the real stylesheets in Chromium at 1440px and 390px, light and dark: no sideways scroll with a long email, and the flat rule beats the dark `.form-card` rule. The real pages are still for QA.
- **Playwright:** `npx playwright test` was not run. Its default address is production, and the specs write PWTest submissions there. This worktree has no local credentials or local server to point it at.

**Retro round 1 (7 Nov 2026, portal 0.3.27).** Version 0.3.26 is skipped: the tag `v0.3.26-staging` is already on the staging branch's combined build, and a staging tag must equal the portal version.

- **Bug 1:** built as the Fix list says. `showsStatusCard` takes `notice`, true while `notice` or `stale` is set. The card's order is `DecisionControls`, `linkNotice`, `stale`, `notice`.
- **Bug 2:** `.ds-detail-header__meta` has a 25px column gap, which is the same space the part's margins and gap made, and a gap exists only between parts on one line. The divider is absolutely positioned in that gap, 13px before its part's text as before. At the start of a line it falls left of the meta line, where a `clip-path` hides it. Only the left is clipped (6px out, so glyph edges are not cut).
- **Player 360 badge:** the gap would have put it 25px from the part before it, so `.ds-detail-header__part:has(+.player-detail__badge)` has -13px on the right, which keeps the 12px on a shared line and the same wrap point. A badge that wraps now starts at the left edge, not 12px in.
- **Removed:** the two `--contact` rules at 640px and the class. A short email and a phone number now share a line on a phone when they fit, with a divider between them. On their own lines they read as on any other width. This changes what QA saw at 390px only when both fit on one line.
- **Browser check of the rule:** the band's markup was rendered with the before and after stylesheets (design system plus portal `globals.css`) in Chromium, light and dark, at 1440, 1024, 800, 700, 640 and 390px. Four cases: Player 360 short, Player 360 long, pay with a long email, approvals. 30 of 48 screenshots are byte-identical, including every short Player 360 case at every width and every case at 1440 and 1024. The other 18 are the cases with a wrapped line. No line starts with a divider or an indent, and there is no sideways scroll. The markup was hand-written from the components, not the real pages; QA checks those.
- **Tests:** the placement and decision 8 test reads the component's source, because no test here has a DOM and `notice` is state set after a click. It pins the code, not the behaviour; QA clicks it. The Bug 2 test reads `detail.css` for the same reason, and cannot see wrapping.

## Retro

### Round 1 (6 Nov 2026, QA at f86fbb8)

The owner chose to fix both bugs before merge, whatever their severity. Staging (part B) found no product bug, but no spec that ran opened the changed pages.

**Bug 1: decision notices above the buttons (minor, criterion 17).**
- **Root cause:** `player-approval-detail.tsx` line 113 renders `notice` at page level, before the status `Card`. Line 112 does the same for `stale`, the refusal shown when a decision hits a 409. Only `linkNotice` (line 127) is inside the card, under the `ActionGroup`. Lines 112 and 113 date from f8f3b3a (22 Oct 2026). f86fbb8 did not move them.
- **Missed by the plan:** step 4 contradicts itself. "The page alerts stay directly below the band" keeps these two alerts above the card, and the next line then says "So notices stay under their button". That is only true of `linkNotice`. Current state did not list which notice sits where, and nobody asked what happens when the buttons go.
- **Missed by the tests:** `approval-ui.test.ts` renders `DecisionControls` alone, and `notice` is state set after a click, so static markup never shows it. `e2e/70` must never click a decision on principle, so no spec can see this. Only the browser check could, and it did.

**Bug 2: divider at the start of a wrapped band line (cosmetic, no criterion).**
- **Root cause:** `styles/detail.css` line 13 lets parts wrap, and line 15 draws the divider as a `::before` of every part after the first. The divider belongs to the following part, so it moves with that part onto the new line, along with its indent. CSS cannot tell which line a part is on. Lines 13 and 15 date from plan 0068. f86fbb8 added lines 27 and 28, which treat one case only: `--contact` parts at 640px and below. So `/pay` with a long email above 640px still shows it, and so does `/approvals` at 390px, whose reference and Submitted parts are not `--contact`.
- **Missed by the plan:** the Long values risk named only a long email at 390px and only sideways scroll. Acceptance has no criterion for dividers.
- **Missed by the code:** the fix in lines 27 and 28 hid the divider for one part type at one width instead of fixing the rule in line 15. As built records that limit ("`DetailHeaderContact` only") but did not treat it as a gap.
- **Missed by the tests:** unit tests read markup and cannot see wrapping. As built records its browser check as sideways scroll and the flat rule, with no check for dividers at any width.

**Decided, Senior Developer's call (decisions 7 and 8):** where the Approve and Reject notices go when the buttons disappear. The Options Advisor found that no human is needed, so this was not put to the owner, who can overrule it at the merge gate.
- The status card stays while the notice shows, and the notice is its last part, after `DecisionControls`. Every action notice then renders in one place, following the `linkNotice` pattern, where a notice alone keeps the card open.
- Approve and Reject remove every button: their statuses cannot send a link. Request changes keeps Send payment link for an admin, so its notice sits under that button.
- Only the latest action's notice shows. This stays in the fix, with two refinements in the Fix list.

**Deviations:** Bug 1's placement predates this PR, and the owner asked for the fix. Bug 2's fix is in a rule Player 360 shares, and criterion 20 says its header is unchanged: it must look identical unless a line wraps.

**Fix list, round 1:**
1. **Bug 1.** `notice` and `stale` move from the page level into the status card, below the `ActionGroup`, with `linkNotice`. `showsStatusCard` also returns true while either shows, so a notice keeps the card open until the page is left or reloaded. A fresh load of a decided submission still shows no empty card (criterion 18). The load `error` (line 111) stays above the card because no button triggers it, and the dialog's `actionError` stays in the dialog. Only the latest action's notice shows (decision 8): a decision that succeeds or gets a 409 clears `linkNotice`, a decision that fails with its error in the dialog leaves it, and opening Send payment link clears `notice` and `stale`. `PaymentLinkButton` needs no change: it already calls `onNotice(null)` when opened. The regression test adds the new flag to the `showsStatusCard` cases in `approval-ui.test.ts`.
2. **Bug 2.** No line in the band starts with a divider or a divider's indent, at any width, on any page. Dividers between parts on the same line and their spacing stay as they are, including the Player 360 badge's 12px margin.

### Round 1 re-check (7 Nov 2026, QA at 5ab1ea5)

QA: 64 pass, 0 fail, no bugs ([report](https://github.com/futxperform/futxperform/pull/29#issuecomment-6689941973)). Both fixes hold. QA noted two things without filing them. This assessment is from git and the code, with no browser run.

**Light theme Player 360 differences against f86fbb8: cause unknown, the fix is unlikely.**
- **What changed:** the only CSS changes are in `detail.css` (the meta line's gap and `clip-path`, `position:relative` on a part, the absolute divider, the removed `--contact` rules) and `globals.css` (the badge's margin). No font, colour token, transition or `data-theme` rule changed, and neither did a dependency or the root layout.
- **Against the fix:**
  - `clip-path` applies to the meta line and its contents. The title and Send Message are outside it, and the other changes do not style them.
  - The same rules are in dark, where the short player at 1440px is byte-identical and light is not. The fix would need an interaction that happens only in light, and the diff has no light-only rule.
  - As built records that the before and after stylesheets gave byte-identical screenshots in light and dark for every short Player 360 case. That render used hand-written markup, and it was not repeated here.
- **Not ruled out:** the diff cannot show how the browser rasterises text, so a layer or antialiasing side effect of `clip-path` stays possible.
- **Capture difference:** this fits the evidence (glyph edges only, on untouched elements too, nothing moved) but is not shown. Repeats covered only the current build, so nothing shows that two runs of f86fbb8 match each other. The report does not say whether both builds ran the same way.
- **Also unexplained:** the three dark cases that differ by at most 2/255.
- **Outcome:** no fix. Height and badge spacing are equal in all 24 cases, the one inspected case (short, 1440px) moved nothing, and no difference is visible by eye. Criterion 20 holds on layout and by eye, not at pixel level in light.

**Player Approver line disappears during a reload: real, but QA named the wrong commit.**
- **Origin:** edd76e9 (23 Oct 2026) added the guard `!loading && !error && <PlayerApproverStatus …>`. 14d1e31 kept that guard and only added `!detail.readOnly && detail.approvers`.
- **Cause:** the first load returns early (`if (loading && !detail)`), so `!loading` matters only on a reload. There it removes the line, and everything below moves up.
- **Wider than decisions, from the code:** the same effect runs on `reload` and `focusRevision`, so a sent payment link and a return to the window or tab should do the same. QA did not check these.
- **Decision 7 does not cause it or add movement:** at f86fbb8 the line was also above `stale`, `notice` and the card (lines 110 to 114), so they moved with it. The cause is the same in both builds.
- **After Approve and Reject:** the notice's move back should be smaller than before. The button row goes (42px plus a 12px gap) as the line returns, so it moves about 11px instead of 65px. This is worked out from QA's measurements, not measured.
- **Not measured:** f86fbb8 was not measured for this, and whether the notice draws the eye more now that it sits under the buttons was not assessed.
- **Outcome:** no fix in this PR. It is minor, no criterion covers it, and it predates plan 0080, so a fix would be outside the plan's scope and is the owner's call.

**Fix list, round 1 re-check:** No fixes needed.

## Decisions

Decisions 1 to 6: owner's answers, 6 Nov 2026, all the recommended option, no free-text feedback. Decisions 7 and 8: retro round 1, the Senior Developer's call under the Decisions rule (no human needed); the owner can overrule them at the merge gate.

| # | Question | Decision | Note |
|---|---|---|---|
| 1 | Approval scope | Identity and status | Title, reference line, status badge and Player rows go in the band; other groups and buttons stay in cards |
| 2 | Labels | Icons, hidden labels | Icon and value, with labels for screen readers only, like Player 360 |
| 3 | Look | Dark band everywhere | The same `DetailHeader` band on all pages, in both themes, with no new variant |
| 4 | Layout | Full width, form beside | Profile across the page; on pay, receipt and Pay now left, upload form right |
| 5 | Player 360 | Receipt only | Header and Player Information stay as they are on both tabs |
| 6 | Nesting | Flat inside | No border of its own; the Payments card is the simple card |
| 7 | Retro round 1: notice placement when a decision removes the buttons | Status card stays while a notice is set; notice is its last part, after `DecisionControls` | Recommended option. One place for every action notice and one new `showsStatusCard` flag, the pattern `linkNotice` already uses. A bare alert means two render paths, staying at page level breaks the alerts-below-buttons rule and criterion 17, and disabled buttons leave dead controls on a decided submission. Cost: a one-alert card until reload; criterion 18 still holds on a fresh load. Senior Developer's call; can be overruled at the merge gate |
| 8 | Retro round 1: only the latest action's notice shows | Stays, with two refinements | `notice` and `linkNotice` now share a spot and both can occur in one visit, so without it an old green notice would sit beside a new one. Nothing is lost: the payment-link line and Activity history keep both facts. Refinements: `stale` is cleared with `notice`, and a decision clears `linkNotice` only on success or 409, so a failure shown in the dialog does not wipe it. Senior Developer's call; can be overruled at the merge gate |

## To confirm

None; all decided.
