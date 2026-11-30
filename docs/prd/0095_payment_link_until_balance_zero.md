# Plan: Keep "Send payment link" until the balance is zero

Status: built, not deployed (branch `feat/0095-payment_link_until_balance_zero`, portal 0.3.87).

Issue #93 (Lark notes, 12 Nov 2026). Today the payment link button shows only in Awaiting payment, Pending Approval and Changes requested. An approved player who still owes money gets no link. The button (and "Resend") should stay while the remaining balance is above zero.

## Current state

- `apps/portal/src/lib/payment-link.ts`: `PAYMENT_LINK_STATUSES` = awaiting_payment, pending_review, changes_requested; `canSendPaymentLink(status)` is status only. `canManagePaymentLink` = admin, or the submitting closer (plan 0067). Token rules: 64 hex, SHA-256 stored, 24 hours, one open link per submission, one wording `PAYMENT_LINK_INVALID` for every dead link.
- `apps/portal/src/server/payment-links.ts`: send guard (409 outside the statuses, refuses a replaced submission); `/pay/<token>` page and upload. Usable link also needs `canSendPaymentLink(status)`. The upload batch (`STATUS_LIST` same three statuses): marks the link used, sets status `pending_review` (version + 1, clears decision fields), prepends the receipt, then posts `linkPaymentEntry` (plan 0079: unpaid balance as a Provisional `payment_reported`, guarded on `status = 'pending_review'` and the new version). Approvers are notified unless it was already pending_review.
- `apps/portal/src/server/closers.ts` (closer player page): `paymentLink.canSend = canManagePaymentLink && canSendPaymentLink(status) && !replaced`; `remaining` from `remainingBalance` in `src/lib/closers.ts` (ledger price when present, else typed price, minus typed `amountPaid`).
- `apps/portal/src/server/player-approvals.ts` (Approval detail, admin only sends): `canSend = !owner && canSendPaymentLink(status) && !replaced`; `ledger = summarize(...)`.
- `apps/portal/src/lib/payments.ts`: `summarize` gives `priceMinor`, `verifiedMinor`, `provisionalMinor`, `remainingMinor = price - verified`, `unreportedMinor = receivable` (price - verified - provisional). `linkEntryMinor` posts nothing while a link entry waits for verification.
- UI: `src/components/payment-link-button.tsx`, `closer-player-view.tsx` (line ~51), `player-approval-detail.tsx` (status card, `showsStatusCard` in `src/lib/player-approvals.ts`).
- Tests: `apps/portal/tests/payment-links.test.ts`, `payment-link-ui.test.ts`, `closers.test.ts`.
- Open PR #96 edits `player-approvals.ts`: small, local change here to keep the conflict easy.

## Scope

In: send rule by balance on the closer player page and Approval detail; send API guard; `/pay/<token>` accepts an approved submission's link; receipt upload for an approved player; tests; README payments line; PLAN_STATUS; portal 0.3.87.
Out: partial-amount links, payment provider integration, reminders or auto-resend, ledger redesign, changing who may send, Player Detail Payments tab (unless Q5 says so).

## Approach

- **One rule, shared.** `canSendPaymentLink({ status, remainingMinor, replaced })` in `lib/payment-link.ts`:
  - status not in the excluded set (Q4; recommended: rejected), not replaced by a correction;
  - balance known (ledger price > 0): send when `remainingMinor > 0` (Q2, Q6);
  - no ledger price (Q3, recommended): fall back to today's status rule.
  - Balance from the ledger `summarize` (one source for both pages and the API), not the typed `amountPaid`. Recommended Q6: `price - verified - provisional` (`unreportedMinor`), so a receipt waiting for review does not invite a second link for the same money; while it waits, the button hides and returns if the admin rejects/reverses that payment.
- **Callers.** `closers.ts` and `player-approvals.ts` load the ledger they already load and pass `remainingMinor`; `sendPaymentLink` in `payment-links.ts` uses the same rule (409 wording: "Nothing is left to pay on this registration." when the balance is zero, today's wording for an excluded status). `loadPayLink` (`/pay/<token>`) re-checks the rule, so a link sent before the balance hit zero answers with the same invalid wording afterwards.
- **Approved player upload (Q1, recommended: stay approved).** For `approved`, the upload batch marks the link used and prepends the receipt but keeps status `approved` and the version guard, clears nothing (account, activation, decision unchanged). The Provisional entry is posted with a guard on `status = 'approved'` and the new version (version still + 1 so a second batch cannot replay). Admins are notified with the existing approver notice ("Receipt uploaded"), and verify on the Approval detail Payments section as today (plan 0079). Other statuses: unchanged (move to pending_review).
- **Constants.** `STATUS_LIST` in `payment-links.ts` becomes generated from the shared status set; `PAYMENT_LINK_STATUSES` kept as the fallback set.
- **UI.** No new components: `PaymentLinkButton` already shows Send / Resend from `canSend` and the latest state. `showsStatusCard` already shows the card when `canSend`. On approved, the card shows the button under the status (alerts-below-buttons).
- **No migration.** Statuses stay in D1 as they are.
- **Tests:** `canSendPaymentLink` table (each status x balance > 0 / = 0 / no price / replaced / waiting provisional); send API 409 at zero, 200 approved with balance, closer of another player still 404/403, staff refused; `/pay/<token>` invalid once balance is zero (same words); approved upload keeps approved, posts one Provisional entry, account untouched, second use of token invalid; Approval detail and closer page JSON `canSend`; DS markup tests unchanged.
- Docs: README payments line, PLAN_STATUS row, portal 0.3.87.

## Risks

- Approved upload changing account or activation. Mitigation: status not touched for approved; test asserts account row and status unchanged.
- Double payment reported (two links, one balance). Mitigation: one open link per submission (kept); balance counts Provisional (Q6); `linkEntryMinor` posts nothing while one waits.
- Balance from typed `amountPaid` disagreeing with the ledger on old rows. Mitigation: ledger only; no ledger price falls back to status rule (Q3).
- Wider send rule widens who sees `/pay` details (player profile summary). Mitigation: who may send unchanged; same token rules; same invalid wording.
- Conflict with PR #96 on `player-approvals.ts`. Mitigation: one-line change at the `paymentLink` assignment; rebase after #96.

## Todo

- [x] `canSendPaymentLink` balance rule and status sets in `lib/payment-link.ts`.
- [x] Callers: `closers.ts`, `player-approvals.ts`, send guard and `loadPayLink` in `payment-links.ts`.
- [x] Approved upload branch in the `/pay/<token>` batch and `linkPaymentEntry` guard.
- [x] Tests (rule, API, upload, page JSON).
- [x] README, PLAN_STATUS, portal 0.3.87, `pnpm run check`.

## Acceptance

1. Approved player with a remaining balance: the closer who submitted them sees "Send payment link" on their player page; an admin sees it on Approval detail.
2. Sending works as today: the player gets the email, the latest-link state shows "Sent", and the button reads "Resend".
3. When the balance is zero (fully verified), the button is gone on both pages, and a direct send call answers 409 with a clear message.
4. A link sent before the balance reached zero opens to "This link is no longer valid. Ask the Fut x Perform team for a new one." afterwards, same words as an unknown token.
5. An approved player uploads a receipt: the player stays Approved, can still sign in, the receipt is listed first on Approval detail, and the Payments section shows the amount as Provisional for an admin to verify.
6. While that Provisional payment waits, no second link can be sent (button hidden); after the admin verifies it and the balance is zero, it stays hidden; if the admin reverses it, the button returns.
7. Awaiting payment, Pending Approval and Changes requested with no price set behave exactly as today.
8. On Hold (rejected) and replaced registrations show no button even with a balance.
9. Another closer, staff, and the player never see the button; the API refuses them as today.
10. The link still expires after 24 hours, only one link is open at a time, and a used link cannot be used again.

## Decisions

| # | Question | Choice | Reason |
|---|---|---|---|
| 1 | Approved pay | Stay approved, Provisional payment | Human answer (recommended). Account and activation untouched; admin verifies on Payments as in plan 0079. |
| 2 | Send rule | Balance > 0 in allowed statuses; status rule only when no price | Human answer (recommended). One rule from the ledger; zero balance means nothing to ask for. |
| 3 | No price | Fall back to today's status rule | Senior Developer (recommended). Old rows without a ledger price keep today's behaviour (acceptance 7); typed price disagrees with ledger, hiding or always showing changes behaviour nobody asked for. |
| 4 | Excluded | On Hold (rejected) and replaced | Human answer (recommended). |
| 5 | Pages | Closer player page and Approval detail | Human answer (recommended). Matches issue #93; no new sender. |
| 6 | Balance | Price minus verified and Provisional (`unreportedMinor`) | Senior Developer (recommended). Read-only use of `summarize`; plan 0079 entries, `linkEntryMinor` and `remainingMinor` unchanged, so no ledger semantics change. Prevents a second link for money already reported; button returns if the admin reverses the entry. |

## To confirm

None; all decided.

## As built

- `lib/payment-link.ts`: `PAYMENT_LINK_STATUSES` (no-price fallback), `PAYMENT_LINK_BALANCE_STATUSES` (fallback plus approved), `linkBalanceMinor(summary)` (`unreportedMinor`, null with no ledger price), `paymentLinkBlock` / `canSendPaymentLink({ status, remainingMinor, replaced })`, `NOTHING_LEFT_TO_PAY`.
- `closers.ts` and `player-approvals.ts`: one-line change at `canSend`, from the ledger they already load.
- `payment-links.ts`: `loadLinkTarget` adds the balance; `sendLink` answers 409 "Nothing is left to pay on this registration." at zero, today's wording for a status; `usableLink` re-checks the rule, so `/pay/<token>` and the upload treat a link as dead once the balance is zero (same `PAYMENT_LINK_INVALID`). Status lists in SQL are generated from the shared sets.
- Approved upload: link used, receipt prepended, version + 1, status and decision fields untouched; `linkPaymentEntry` takes `nextStatus` and guards on `status = 'approved'` and the new version. Approvers notified as for any non-pending upload.
- Consequence of Q6 for priced rows in Pending Approval: while a link entry waits the button hides and a link made earlier is dead, so a replacement receipt needs the admin to reverse the waiting entry first. Three plan 0079 tests updated to this.
- Tests: rule table in `payment-link-ui.test.ts`; three plan 0095 tests in `payment-links.test.ts` (send and page JSON for approved, upload stays approved, hide while waiting / return on reversal / hidden at zero, dead link at zero, On Hold, replaced, no price). No UI or migration change.

## Retro

### Round 1

QA local 10/10 pass, no bugs; staging 35 passed, 7 failed, 50 skipped, the same 7 old specs as PR #107 (outdated selectors and routes, none touch the payment link).

- Near-miss: Decision 6 changed behaviour outside the issue. In Pending Approval with a price, a waiting Provisional payment now hides the button and kills an earlier link, so three plan 0079 tests had to change. It was caught in As built, not in the plan's Acceptance.
  - Root cause: the balance rule (price minus verified and Provisional) applies to every priced status, and the plan only reasoned about Approved.
  - Carry forward: when a shared rule widens, list each status it touches in Acceptance and flag changed older tests as a behaviour change for the human.
- Criteria 2, 7 (part), 9 and 10 passed via tests only (real mail, staff and other-closer logins not used in the browser); "can still sign in" in criterion 5 was not checked because the QA row had no player account. Carry forward: seed a row with a player account and a second closer for payment QA.
- After a used link the button reads "Resend payment link" (existing label rule); fine, noted for the human.

Fix list: No fixes needed. Minor: none. No deviation from scope.
