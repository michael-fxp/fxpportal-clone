# Plan: Admin edits the total program price

Lets an admin correct the **total program price** the closer entered, from the Payments card on the Player Approvals review page and on Closer > Player Detail. The change is a ledger correction (reverse the old price, post the new one, with a reason), so who changed it, when and why stays in the payment history.

Status: built and deployed, 28 Oct 2026 (commit 1008cd2, GitHub run 40639760718: deploy-portal succeeded in 74 s, engine job skipped, health ready, portal version 0.2.0); decisions made (see **Decisions**). No migration. See **As built** for what differs from the plan.

```mermaid
flowchart LR
  Admin["Admin: Edit price<br/>new price + reason"] --> Check{"Checks<br/>status, currency, not below<br/>reported, changed"}
  Check -->|"refused"| Admin
  Check -->|"one batch"| Ledger[("payments ledger<br/>reversal of the live price entry<br/>+ new price entry")]
  Ledger --> Sched["split schedule recalculated"]
  Ledger --> Views["Payments card, queue, dashboard, approval"]
```

## Current state (from the code)

- The price is stored twice. The closer's answers (`onboarding_submissions.answers_json`: `totalPrice`, `currency`, `paymentPlan`, `amountPaid`) are the record of what was entered. The ledger (`payments`, plan `0037`) holds a `price` entry (debit receivable, credit sales, key `open-price:<submissionId>`) that fixes the currency and the room for payments. Ledger rows are never updated or deleted; a mistake is undone by a `reversal` entry that needs a reason.
- The ledger can already reverse a price entry (`reverses: "price"`, used when a correction replaces a submission) but refuses it while any reported payment is live (`NOT LIVE_REPORT`), so today a price cannot be changed once a payment is reported. A payment may not exceed the price (`unreportedMinor`), and the Split schedule (`splitScheduleStatements`) is derived from the price.
- The Player Approvals queue and review page already read the price from the ledger (answers as the fallback); the Closer Dashboard list (`src/server/closers.ts`, `TOTAL = json_extract(answers_json, '$.totalPrice')`) and `remainingBalance()` read the answers.
- Admin-only actions in the Payments API follow one pattern: `access(request, deps, id, { admin: true })` (same origin, session, active admin, rate limit) under `/api/closers/players/<id>/payments/...`.

## Design

1. **Storage (no migration).** A new ledger operation posts, in one batch, a reversal of the live price entry (reason = the admin's reason, actor = the admin) and a new `price` entry in the same currency with a fresh key (`price-edit:<submissionId>:<n>`). The closer's answers are **not** rewritten.
2. **Its own guards** (the batch fails whole): the live price entry exists and is not already reversed; the new price is greater than zero, has at most two decimals, differs from the current one, and is **not below the live reported total** (verified or not), so no payment ends up above the price; the currency is unchanged (it is fixed by the price entry); the submission status is **Pending or Changes requested** (decided; not approved, rejected or replaced). The existing `reverses: "price"` guard against live payments is relaxed only for this operation.
3. **Schedule.** A Split schedule is recalculated from the new price in the same batch (as after a payment). A Custom schedule whose effective total exceeds the new price is refused with a message to propose a new schedule first; Full needs nothing.
4. **API.** `POST /api/closers/players/<id>/payments/price` with `{ amount, reason }`, admin only (a closer gets 403 or 404 as today), same-origin, rate limited. 400 for a bad or too low amount, 409 for a status that is not editable or a race (the ledger's unique indexes), 200 with the new payments detail.
5. **UI.** An admin-only **Edit price** button in the Payments card, in the full variant (Player Detail) and the review variant (Player Approvals), shown only while the status allows it. It opens a dialog with the current price, the new price, a required reason (`TextareaField bare`, plan `0047`) and **Save price**; refusals show in the dialog. The payment history labels the pair as "Price corrected" with admin, time and reason.
6. **Everything that reads the price follows the ledger.** The Closer Dashboard list and `remainingBalance()` switch to the live ledger price (answers as the fallback, as the queue does), so the dashboard shows the edited price. The approval's GHL write must use the ledger price: find where the price is read at approval (`onboarding-ghl.ts`) and use the ledger value.
7. **Unchanged:** who can approve, reject or verify; the closer's answers; currency; payments already reported; the receipt. The closer sees the new price and the reason in the payment history on the player page.

## Todo

- [x] Ledger: the price edit operation and guards in `src/server/payments-ledger.ts` (+ tests: debits equal credits, atomic failure, below reported refused, same price refused, a second edit reverses the first, race answers 409).
- [x] Payments service and route: `POST .../payments/price` (+ API tests: admin only, closer refused, status rules, currency, too low, Custom schedule too large, Split schedule recalculated, idempotent double click).
- [x] Read the live ledger price in the Closer Dashboard list and `remainingBalance()`; check the approval's GHL mapping uses it (+ tests).
- [x] `PaymentsCard`: **Edit price** button and dialog (both variants), history label "Price corrected" (+ markup tests).
- [x] Playwright (read only; never confirm a price change in production): the dialog opens for an admin on a pending row, needs a reason, and is cancelled; the closer sees no button. Add to the payments and approval specs (skipped until their flags).
- [x] Look at it in a browser, light and dark, 1440 px and a phone width.
- [x] Docs: portal README (payments API), `0037` note, `PLAN_STATUS.md` row. `pnpm run check`; deploy through the normal push.

**Done when:** an admin can change the price of a pending or changes-requested submission from either Payments card with a reason, the history shows the correction, the schedule, queue, dashboard and approval use the new price, a price below the reported payments is refused, closers cannot do it, and the tests, typecheck and lint pass.

## Decisions (made 28 Oct 2026)

| Question | Decision | Why |
|---|---|---|
| Storage | Ledger: reverse the old price entry and post a new one; answers untouched | Keeps the append-only history with who, when and why; no migration; the closer's entry stays the record of what was entered |
| When | Pending and changes requested | Before approval nothing has gone to GHL yet; after approval the price is fixed |
| Who | Any admin | Same as verifying payments and reversing entries |
| Where | Both Payments cards (review page and Player Detail) | The admin sees the figures where they decide and where they manage the player |

## To confirm

- Nothing open.

## As built

Built 28 Oct 2026 as designed (no migration, answers untouched). Files: `src/lib/payments.ts` (`PRICE_EDIT_STATUSES`, `priceEditKey`, `livePriceEntry`, the "Price corrected" row and `can.editPrice` in `paymentsDetail`), `src/server/payments-ledger.ts` (`NewEntry.priceEdit`, the relaxed guard, `LEDGER_TOTAL`, the shared `LEDGER_*` fragments, `splitScheduleStatements` `guardEntryId`), `src/server/payments.ts` (`editPrice`), `src/app/api/closers/players/[id]/payments/price/route.ts`, `src/server/closers.ts` and `src/lib/closers.ts` (dashboard), `src/components/payments-card.tsx` (button, `EditPriceDialog`, history row), tests in `payments.test.ts`, `payments-api.test.ts`, `player-approvals-api.test.ts` and the new `payments-card-ui.test.ts`, Playwright steps in `60-payments.spec.ts` and `70-approval.spec.ts` (typechecked and linted, not run).

- **The ledger guard.** The reversal of the price carries all the checks (status not decided and not replaced, not already reversed, new price above zero and different, `receivable + new price >= old price`, which is "not below the reported payments", verified or not, and the stored amount and currency); the new price entry goes in only `after` the reversal, so a refusal leaves both out. The new price key is `price-edit:<reversalEntryId>` (not `<submissionId>:<n>`): unique by construction and it is how the history pairs the two entries.
- **GHL.** Approval writes no price to GHL at all (`buildContact` sends names, phone, Parent Email and the tag; a test already asserts no payment answer is sent), so nothing needed changing there and nothing needs the ledger price. The approver email (Resend) is sent at submission, with the answers' price, and is not sent again after an edit.
- **Deviations and additions.**
  - A Split plan whose new price would leave no second payment (price not above the first payment) is refused with 400 while a schedule exists, because a Split schedule cannot be cleared (plan 0037). The same check applies to any schedule that stays: effective or **proposed** Custom installments above the new price are refused (the plan said effective only), so approving a proposal later cannot exceed the price.
  - The Custom-schedule refusal is a 400 (an amount problem), not a 409.
  - The player page and the review page list the closer's answers under "Payment details". After an edit that row reads "Total program price (as entered)" and a "Total program price (current)" row follows, so the sheet does not contradict the Payments card (`reviewGroups` takes the ledger price). Not in the plan.
  - `PaymentsCard` takes an optional `initial` detail (used by the markup tests; the pages do not pass it).
  - The dashboard's Amount paid column and `remainingBalance()` still use the amount the closer typed; only the price follows the ledger.
  - The correction flow now reverses the live price entry (`livePriceEntry`) instead of the first price entry, which is needed once a price has been edited.
- **Known limit.** A closer who corrects a Changes requested application starts from their own answers, so an admin's price edit is not carried into the corrected form: the closer sees the new price and reason in the history and can enter it.
- **Checked.** `pnpm run check` passes (tests: 264 portal). Looked at in Storybook (a temporary story with the real card and a stubbed fetch, since removed), light and dark, 1440 px and 390 px: the card, the review variant, the dialog (empty, below the reported payments, no reason, a 409 refusal), the history after an edit, the closer's view and an approved row without the button; no console errors.
- **Not verified.** Nothing ran against production or the real D1 data. The new SQL (`printf`, `HAVING` in `LEDGER_TOTAL`) ran on the local D1 only. The Playwright steps have not run. The double-click and race paths are covered by the local D1, which serialises writes.
