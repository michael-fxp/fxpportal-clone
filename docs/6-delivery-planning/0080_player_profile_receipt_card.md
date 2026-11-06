# Plan: Player profile and plain receipt card

Status: built, not deployed (portal 0.3.25). QA browser check still to do. Branch `feat/0080-player_profile_receipt_card`.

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
- `PlayerApproverStatus` and the page alerts stay directly below the band.
- Status `Card` stays for repeat and info alerts, the payment-link line and the buttons, without `.approval-head`. So notices stay under their button. It renders only when it has something to show (for example, not on an approved submission with no link).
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
17. Send payment link, Approve, Request changes and Reject work as before, and their notices appear below the button.
18. An approved submission with no link and no alerts shows no empty card.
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
  - At 640px and below, contact parts stack on their own lines, so a long email does not leave a divider at the start of a line. This applies to `DetailHeaderContact` only.
- **Fallback titles:** the name, then the email, then "Player" when both are empty. The plan did not cover the last case.
- **Helpers:** `playerContact`, `applicationGroups` and `showsStatusCard` in `lib/player-approvals.ts`. `payDetails` is removed.
- **Test the plan did not list:** the `slipOf` helper in `tests/payments-card-ui.test.ts` finds the slip by its class, so it now looks for `form-card receipt-slip`.
- **Browser check:** the components were rendered to static pages with the real stylesheets in Chromium at 1440px and 390px, light and dark: no sideways scroll with a long email, and the flat rule beats the dark `.form-card` rule. The real pages are still for QA.
- **Playwright:** `npx playwright test` was not run. Its default address is production, and the specs write PWTest submissions there. This worktree has no local credentials or local server to point it at.

## Decisions

Owner's answers, 6 Nov 2026. All are the recommended option. No free-text feedback.

| # | Question | Decision | Note |
|---|---|---|---|
| 1 | Approval scope | Identity and status | Title, reference line, status badge and Player rows go in the band; other groups and buttons stay in cards |
| 2 | Labels | Icons, hidden labels | Icon and value, with labels for screen readers only, like Player 360 |
| 3 | Look | Dark band everywhere | The same `DetailHeader` band on all pages, in both themes, with no new variant |
| 4 | Layout | Full width, form beside | Profile across the page; on pay, receipt and Pay now left, upload form right |
| 5 | Player 360 | Receipt only | Header and Player Information stay as they are on both tabs |
| 6 | Nesting | Flat inside | No border of its own; the Payments card is the simple card |

## To confirm

None; all answered.
