# Plan: `payments` table, a double-entry ledger for the Payment Agreement Logic

## System design

```mermaid
flowchart LR
  Closer["Closer<br/>onboarding form, Payments card"]
  Admin["Admin<br/>verify, reverse, approve schedule"]

  subgraph Portal["Portal Worker (Next.js)"]
    Onb["POST /api/onboarding<br/>stores the submission"]
    Routes["/api/closers/players/[id]/...<br/>payments, verify, reverse, schedule<br/>closers gate: session, role, own rows, rate limit"]
    Rules["lib/payments.ts<br/>28-day rule, balance, status"]
    Ledger["server/payments-ledger.ts<br/>postEntry(): only writer, both lines in one batch"]
  end

  subgraph D1["D1 portal-db"]
    Sub[("onboarding_submissions<br/>answers_json: plan, price, amount paid")]
    Pay[("payments<br/>two balanced lines per entry, append only")]
    Inst[("payment_installments<br/>schedule, Custom needs approval")]
  end

  Backfill["scripts/payments-backfill.ts<br/>dry run first, idempotent"]

  Closer -->|"submit form"| Onb
  Onb -->|"same batch: price + reported payment"| Ledger
  Onb --> Sub
  Closer -->|"Add payment (unverified)"| Routes
  Admin -->|"Verify, Reverse, Approve"| Routes
  Routes --> Rules
  Routes --> Ledger
  Ledger --> Pay
  Routes --> Inst
  Routes -->|"summary, history, schedule"| Closer
  Pay -.->|"verified = bank balance"| Rules
  Backfill -->|"opening entries"| Ledger
```

Money moves in one direction only: the closer reports a payment (unverified), an admin verifies it, and Remaining Balance and Payment Status are derived from the ledger (verified payments only). Nothing is edited or deleted; a mistake is a reversing entry. Nothing is sent to GHL.

Adds a D1 table called `payments` that records every money movement of a sale as two balanced lines (a debit and a credit) sharing an entry id, so that Total Verified Payments, Remaining Balance and Payment Status are derived from the ledger and never typed in. It supports the three payment agreements from the owner's request (Full, Split with the second payment 28 days after the first, Custom with admin approval), a payment history table and an Add payment button on the Closer > Player Detail page (`/closers/<id>`). Builds on `0025`/`0027` (payment fields in the form), `0031`/`0033` (Closer Dashboard and routes) and `0018` (admin-only review). Nothing is sent to GHL.

Status: built and deployed (27 Oct 2026, commit f0205b0; migration 0013 applied to production). The backfill has not been run (dry run only). Steps 1 to 7 and 9 are done; step 8 (dashboard columns) is left as a follow-up. See **As built** at the end for what changed from the plan and what was not checked. Since the deploy: both tables exist in production (0 rows), the routes answer 401 signed out, and the production backfill dry run reports 1 submission to post and 1 skipped (no currency or total price).

## Current state

- **What is stored.** Payment answers live in `onboarding_submissions.answers_json`: `paymentPlan` (`full` / `split` / `custom`), `currency`, `totalPrice`, `amountPaid`, `paymentDate`, `paymentNotes`, plus `paymentChannel` (`src/lib/onboarding.ts`). All optional, decimal strings, one amount and one date: Split and Custom keep "the latest payment only" (`0025`). The receipt file is private in R2 and admin-only (`0026`).
- **No ledger.** There is no payment table, no installment schedule, no verification and no history. The latest migration is `0012` (`0012_closers_hub_not_for_staff.sql`).
- **Balance.** `remainingBalance()` in `src/lib/closers.ts` is total price minus the amount the closer reported, in cents, floored at 0, and undefined unless both are given. `isOutstanding` is "approved and balance above 0". Nothing is verified: `closer-dashboard.tsx` says so under the table.
- **Dashboard and player page.** The dashboard columns Next payment due and Invoice show "Not tracked yet". `closer-player-view.tsx` ends with a "Balance and follow-up" card whose Installment schedule row says "Not tracked yet".
- **Access pattern to copy.** `src/server/closers.ts` gate: same-origin for writes (not cross-site for GET), session (401), active admin or closer who changed the default password (403), per-account rate limit (429, scope `closers`). A closer reads only rows with `submitted_by_user_id` equal to their id; another closer's id answers 404. Errors are generic JSON `{ error }`; logs carry an event name only. Admins only may review (`canView`); only the Player Approver may decide approvals (`canDecide`).
- **Time zone.** `BUSINESS_TIME_ZONE` (production value `Asia/Manila`, no daylight saving) is read with `envValue` (`src/app/(app)/page.tsx`).
- **Existing audit style.** `onboarding_decisions` (migration `0008`) is one row per decision, never updated or deleted, enforced in code. `payments` follows that.

## Design

### Accounts (chart of accounts, per submission, one currency)

| Account | Meaning | Normal side |
|---|---|---|
| `sales` | Program price agreed with the player | credit |
| `receivable` | Price agreed and not yet reported as paid | debit |
| `unverified_receipts` | Reported by a closer, not yet confirmed by an admin (suspense) | debit |
| `bank` | Confirmed (verified) money received | debit |

```mermaid
flowchart LR
  S[sales] -- "price agreed" --> R[receivable]
  R -- "payment reported by closer" --> U[unverified_receipts]
  U -- "verified by admin" --> B[bank]
```

Each arrow is one entry: credit the account on the left, debit the account on the right. A reversal posts the same entry with debit and credit swapped.

### Entries

| Entry type | Debit | Credit | Who | Effect |
|---|---|---|---|---|
| `price` | `receivable` | `sales` | system, at submission | Agreed total price |
| `payment_reported` | `unverified_receipts` | `receivable` | closer (own rows) or admin | Provisional payment; does not change verified totals |
| `payment_verified` | `bank` | `unverified_receipts` | admin | Confirms one reported payment (`related_entry_id`) |
| `reversal` | credit side of the reversed entry | debit side of the reversed entry | closer (own unverified) or admin (any) | Undoes exactly one entry (`related_entry_id`); history stays |

**Derived figures** (sums of `amount_minor` per account, debits minus credits, for one submission):
- Total Program Price = credits on `sales` (net of reversals).
- Total Verified Payments = balance of `bank`.
- Provisional (reported, not verified) = balance of `unverified_receipts`.
- **Remaining Balance = Total Program Price - Total Verified Payments** = `receivable` + `unverified_receipts`. Never shown below 0.

### Table `payments` (one row per line, two rows per entry)

| Column | Notes |
|---|---|
| `id` TEXT PK | uuid |
| `entry_id` TEXT NOT NULL | shared by the two lines of one entry |
| `side` TEXT NOT NULL | CHECK `debit` or `credit` |
| `account` TEXT NOT NULL | CHECK one of the four accounts |
| `amount_minor` INTEGER NOT NULL | CHECK `> 0`; minor units (cents), no floats |
| `currency` TEXT NOT NULL | CHECK `GLOB '[A-Z][A-Z][A-Z]'`; one currency per submission |
| `submission_id` TEXT NOT NULL | REFERENCES `onboarding_submissions(id)` |
| `ghl_contact_id` TEXT | copied when the submission has one; informational, not used for access |
| `entry_type` TEXT NOT NULL | CHECK `price`, `payment_reported`, `payment_verified`, `reversal` |
| `related_entry_id` TEXT | the reported entry (verified) or the reversed entry (reversal); CHECK required for those two types, null for the others |
| `paid_on` TEXT | `YYYY-MM-DD`, the date the player paid; reported and verified entries |
| `method` TEXT, `note` TEXT | payment channel value; note up to 1000 characters (reversal needs a reason) |
| `actor_user_id` TEXT NOT NULL | who posted it (`system:backfill` for the one-off script) |
| `entry_key` TEXT | idempotency key, for example `open-price:<submissionId>` |
| `created_at` TEXT NOT NULL | ISO UTC |

Entry-level fields (`entry_type`, `related_entry_id`, `paid_on`, `method`, `note`, `actor_user_id`, `created_at`) are repeated on both lines, written together and compared in a test; that is the price of one table.

**Constraints and indexes** (`migrations/0013_payments.sql`, no triggers, because `tests/portal-db.ts` splits migrations on `;`):
- CHECK on allowed `(entry_type, side, account)` combinations for the three non-reversal types, so a verified line can never post to `sales`.
- UNIQUE `(entry_id, side)`: an entry has at most one debit and one credit line.
- Partial UNIQUE `(related_entry_id, side) WHERE entry_type = 'payment_verified'` and the same for `'reversal'`: a payment is verified once and an entry reversed once (a double click or a race fails with a constraint error, answered 409). A reversed verification is not re-verified; post a new payment.
- UNIQUE `(entry_key, side) WHERE entry_key IS NOT NULL` for idempotent opening entries.
- Indexes `(submission_id, created_at)`, `(entry_id)`, `(related_entry_id)`.
- **Balance across lines.** SQLite cannot check that debits equal credits across rows. One function `postEntry()` is the only writer: it takes one amount and inserts both lines in a single `database.batch` (atomic), so they cannot differ. A reversal copies the amount from the stored entry. Overpayment is refused by a conditional insert (reported total after the new payment must not exceed the price). A ledger check query must return no rows, run in every test and by hand after backfill: `SELECT entry_id FROM payments GROUP BY entry_id HAVING COUNT(*) <> 2 OR COUNT(DISTINCT side) <> 2 OR SUM(CASE side WHEN 'debit' THEN amount_minor ELSE -amount_minor END) <> 0`.
- **Never updated or deleted.** No `UPDATE` or `DELETE` on `payments` exists in `src/`; a test scans the sources for it. The one exception is the e2e cleanup script (see Tests).

### Installments: a small companion table, not entry types

An installment is an expectation (amount and due date), not a money movement, and a custom schedule needs an approval flag. As ledger lines it would need dummy memo accounts and zero-value approval rows, which breaks "every row is a balanced movement". So `payments` stays a pure money ledger and a small `payment_installments` table holds the schedule (same migration):

`id`, `submission_id`, `revision` (a new revision per change), `seq`, `due_date` (`YYYY-MM-DD`), `amount_minor` (> 0), `requires_approval` (0 for Split, 1 for Custom), `created_by_user_id`, `created_at`, `approved_by_user_id`, `approved_at`. UNIQUE `(submission_id, revision, seq)`. Rows are never edited; the only write after insert is stamping the approval once (`WHERE approved_at IS NULL`). The effective schedule is the highest revision that is auto-approved or approved; a newer pending revision shows as "Awaiting approval" and changes nothing until approved. Installments hold the payments **after** the up-front one, so `upfront = price - sum(effective installments)`. Status is not stored on a row; it is derived. If the owner insists on one table, installments become `payments` entries with two memo accounts and a separate zero-value approval row type; not recommended.

### Rules per plan (plan taken from `answers_json.paymentPlan`)

| | Full | Split | Custom |
|---|---|---|---|
| Closer enters | the amount received (expected: the full price) | the initial payment received (amount, date) | the initial payment, then the installments (amounts and due dates) on Player Detail |
| System does | posts `price`, then `payment_reported` | posts `price`, `payment_reported`, then installment 2 = price - initial, due = first payment date + 28 calendar days | posts `price`, `payment_reported`; computes the unscheduled amount (price - up-front - installments) |
| Admin | verifies each reported payment | verifies each reported payment | verifies payments **and approves the schedule** |
| Schedule | none | automatic, no approval | needs approval before it counts |

**Transitions.** A reported payment is `Unverified` (provisional) -> `Verified` (admin) or `Removed` (reversal by its closer or an admin). A verified payment can only be undone by an admin reversal. A custom schedule is `Proposed` -> `Approved` (admin) or replaced by a newer proposal. A closer cannot verify or approve; nobody edits a line.

**The 28-day rule.** First payment date = `paid_on` of the first reported payment of a Split submission, a calendar date as entered. Second payment due date = that date plus 28 days using plain calendar-date arithmetic (UTC date math on `YYYY-MM-DD`, no time of day), for example 2026-01-31 gives 2026-02-28 and 2028-02-05 gives 2028-03-04. "Today" for overdue checks is today's date in `BUSINESS_TIME_ZONE`; a payment due on the 28th day is not overdue until the next day. If the first payment is reversed before verification, the Split installment is recalculated from the new first payment as a new revision.

**Payment Status** (first match wins; V = verified, P = price, uncovered installment = one where `V < upfront + sum(installments due on or before it)`):
1. **Fully Paid**: P is known and V >= P.
2. **Overdue**: an effective installment is uncovered and its due date is before today.
3. **Partially Paid**: 0 < V < P.
4. **Unverified**: V = 0 (nothing reported, or only reported-not-verified payments).

Full has no due date, so it is never Overdue (Decision 5). A custom schedule that is not yet approved never makes a row Overdue. Next Payment Due = the earliest uncovered effective installment.

**Provisional amount.** On submission, the form's `amountPaid` is posted as `payment_reported` (unverified). Everywhere it is shown, next to a "Provisional" badge: "USD 500 (provisional)". Remaining Balance uses verified only, so right after submission it equals the full price; a muted line adds "USD 700 once reported payments are verified" (price minus reported).

## API and UI

Follows the `closers` gate exactly (same-origin on POST, session 401, active admin or closer 403, rate limit 429, `denied()`/`log()` style, generic errors). New `src/server/payments.ts` plus `payments-runtime.ts` (as `closers-runtime.ts`), pure rules in `src/lib/payments.ts` (minor units, `addDays`, `postingsFor`, `summarize`, `paymentStatus`, `validateSchedule`). Routes under `src/app/api/closers/players/[id]/`:

| Route | Who | Does |
|---|---|---|
| `GET payments` | closer (own rows), admin (all) | summary, history, schedule and what the viewer may do; another closer's id is 404 |
| `POST payments` `{ amount, paidOn, method, note }` | closer (own), admin | posts `payment_reported`; refused for rejected or replaced submissions, wrong currency, overpayment, future date |
| `POST payments/[entryId]/verify` | admin only | posts `payment_verified` |
| `POST payments/[entryId]/reverse` `{ reason }` | closer: own unverified only; admin: any | posts a reversal (a verified payment gets its verification and its report reversed together) |
| `POST schedule` `{ installments[] }` | closer (own), admin | new Custom revision, 1 to 12 rows, each amount > 0, date real, sum <= price |
| `POST schedule/approve` `{ revision }` | admin only | stamps that revision |

Admin-only routes use `canView` (active admin, default password changed) as the check. Opening entries are posted in the same batch that stores a new submission (`POST /api/onboarding`); the request body and the GHL calls do not change.

**Player Detail (`src/components/closer-player-view.tsx`).** The "Balance and follow-up" card becomes a **Payments** card (design-system `Card`, `StatusBadge`, `RecordDataTable`, `Modal`, `ConfirmModal`, `ReasonModal`, `FormField`, `Input`, `Select`, `Button`; Phosphor icons through `<Icon>`, for example `plus`, `check-circle`, `warning`, `receipt`, already in the map; add any other to `icons.tsx`):
- **Summary:** Total price, Verified, Provisional, Remaining balance, Payment status badge (Unverified neutral, Partially Paid warning, Fully Paid success, Overdue danger), Next payment due.
- **Payment history table:** Date paid, Entry (Payment, Verification, Reversal), Amount, Method, Note, Status badge (Provisional / Verified / Reversed), Entered by, Actions (admin: Verify, Reverse; closer: Remove on own provisional rows). Totals row: Reported, Verified, Remaining. A second small table lists the schedule (due date, amount, covered or not, Awaiting approval for a proposed Custom schedule) with Approve for admins.
- **Add payment button** (`<Icon name="plus">`, label "Add payment"): shown when verified is not equal to the total price, the submission is pending or approved (not rejected, not replaced) and the viewer is its closer or an admin. If reported payments already cover the price it is disabled with the hint "Reported payments cover the price and wait for verification". The dialog asks Amount (max = price minus reported), Date paid (default today in the business zone), Method, Receipt or reference note. Saving posts an unverified entry and says so.
- **Dashboard (follow-up step, not step 1):** the columns Amount paid (verified, with the provisional figure), Remaining balance, Next payment due and a Payment status column become real, and Outstanding Payments uses the ledger. Until then the dashboard keeps showing the reported figures, labelled as today.

## Migration and backfill

1. `0013_payments.sql` creates `payments` and `payment_installments` and their indexes. Additive; no existing table changes.
2. **Backfill** is a one-off script (dry run by default, `--yes` to write, same shape as `e2e:cleanup`), run by hand against production only after the owner agrees. For each submission that is not replaced, has a valid currency and total price: post `price` (key `open-price:<id>`, time = `submitted_at`); if `amountPaid` > 0 and <= price, post `payment_reported` (key `open-paid:<id>`, `paid_on` = `paymentDate` or the submission date); for Split, also the 28-day installment. Rows with an amount above the price or no currency are listed and skipped. The keys make it safe to run twice. All backfilled payments stay **unverified**; an admin verifies them in the UI (Decision 6). Print the dry-run due dates for review first.
3. Nothing is written to GHL, and no GHL field, tag or note changes.

## Steps

- [x] 1. `src/lib/payments.ts` (pure rules: minor units, 28-day date math, postings per entry type, summary, status, schedule validation). ~1 day
- [x] 2. `migrations/0013_payments.sql` with the constraints and indexes above; extend `tests/portal-db.ts` expectations only if needed. ~0.5 day
- [x] 3. `src/server/payments.ts`, `payments-runtime.ts` and the six routes, reusing the closers gate (export it from `closers.ts` rather than copy it). ~2 days
- [x] 4. Post opening entries in the `POST /api/onboarding` batch; handle a correction (`resubmitted_from`): reverse the replaced submission's unverified lines and repost on the new one, refuse while the old one has verified lines. ~1 day
- [x] 5. Backfill script with dry run, then the owner's go-ahead before any `--yes`. ~0.5 day
- [x] 6. Payments card, history table, Add payment dialog, verify/reverse/approve dialogs on `/closers/<id>`; use design-system pieces as they are, and add a Storybook story only for a new design-system piece. ~2 days
- [x] 7. Tests (below) and Playwright check (the spec `e2e/60-payments.spec.ts` exists already: turn it on with `E2E_PAYMENTS=1` after the deploy and adjust selectors); update `e2e:cleanup` to delete `PWTest` ledger and installment rows first. ~1.5 days
- [ ] 8. Follow-up: real dashboard columns (Amount paid, Remaining balance, Next payment due, Payment status) and the ledger-based Outstanding tab. ~1 day
- [x] 9. Update `PLAN_STATUS.md`, `0031`'s "not tracked yet" notes, and the README payments section.

## Tests

`tests/payments.test.ts` with the fake D1 (`openPortalDb`) and `tsx --test`:
- Every posted entry has two lines, one per side, equal amounts; the ledger check query returns no rows after each scenario; all four entry types post the right accounts; an invalid account pair is refused by the CHECK.
- A reversal swaps the sides of one entry, cannot be applied twice, and removes the amount from the derived totals.
- Remaining Balance counts verified payments only (reported does not reduce it); overpayment, wrong currency and a future date are refused.
- Payment Status for each of the four values, including Overdue (past due and uncovered), a payment due today (not overdue), a pending Custom schedule (not overdue) and Full (never overdue).
- 28-day rule: across a month boundary (2026-01-31 gives 2026-02-28), a leap year (2028-02-05 gives 2028-03-04) and the year end; "today" taken in `Asia/Manila` near midnight UTC. No daylight-saving case exists in that zone; the date arithmetic does not use time of day, so a DST zone gives the same dates.
- Closer isolation: a closer reads and posts only on own submissions (another's id is 404); staff 403; signed out 401; cross-site 403; rate limit 429.
- Admin-only: a closer cannot verify, approve a schedule or reverse a verified payment; admin can; a verified payment cannot be verified twice.
- A Custom schedule has no effect until approved; a new revision does not replace the approved one until approved; the sum cannot exceed the price.
- Opening entries are created with a new submission and by the backfill, twice in a row without duplicates, and nothing calls GHL (the fake GHL is never invoked).
- A source scan finds no `UPDATE payments` or `DELETE FROM payments` in `src/`.

**Playwright production check (plan 0035 style, run by hand).** Written ahead of the build in `apps/portal/e2e/60-payments.spec.ts` (8 tests, skipped as fixme until `E2E_PAYMENTS=1`; desktop only, since it needs the `PWTest` row of the same run or `E2E_RUN_ID`): summary and provisional figures, history table and totals row, Add payment dialog (validation, cancel), one USD 100 reported payment that stays unverified, a closer refused at verify (403, server-side), signed-out 401, and the admin seeing Verify and Reverse without using them. Sign in as the closer (and the admin), open the player page of a `PWTest` submission and assert: the Payments card and the history table with its columns and a Provisional row for the form's `amountPaid`, the Add payment button visible while verified is not equal to the price, the dialog opening and closing, and one reported payment added as the closer (it stays unverified). The test never clicks Verify, Approve or Reverse. Because the ledger is append-only, `pnpm e2e:cleanup` is extended (after the owner says so) to delete the `PWTest` rows from `payments` and `payment_installments` before the submissions; this is the only place a `payments` row is deleted.

## Done when

- A new submission has a price entry and, if an amount was given, a provisional reported entry; Player Detail shows the history table, the status badge and the totals; the Add payment button appears only when verified is not equal to the price and the viewer may add.
- An admin can verify a payment; Remaining Balance and Payment Status then change from the ledger alone; a closer cannot verify, approve or edit anything.
- Split creates the second installment 28 days after the first payment date; Custom needs admin approval; Overdue follows the definition above.
- The ledger check query returns nothing, the tests pass, typecheck and lint are clean, nothing was sent to GHL, and the backfill (if run) is idempotent.

## Risks

- **Append-only mistakes.** A wrong entry can only be reversed, never fixed; the dialogs confirm the amount before posting, and reversal needs a reason.
- **Balance is enforced in code, not by SQLite.** Only `postEntry()` writes; the CHECKs, UNIQUE indexes, the check query and the source-scan test are the safety net.
- **Dashboard meaning changes.** "Amount paid" and "Remaining balance" will drop to verified figures; every existing row starts unverified, so balances jump up until admins verify. Hence the dashboard is a separate step and the backfill is run with a heads-up to the owner.
- **Corrections.** A submission corrected by a closer is a new submission; moving its ledger is the most intricate case (step 4).
- **Currency.** The form allows 18 currencies, one per submission; there is no conversion. A mixed-currency total is not possible.
- **Reminders.** The schedule is recorded for reminders, but sending reminders is not built here.

## Decisions to confirm

1. **Who verifies and approves.** Recommended: any active admin who has changed the default password (`canView`), the actor is stored on the ledger. Alternative: only the Player Approver (`canDecide`), which is stricter but sends two roles' work to the same person. Also decide if an admin may verify a payment they entered themselves; recommended yes (small team), the actor is visible.
2. **Partial payments and overpayment.** Recommended: partial payments allowed (they give Partially Paid); a reported total above the price is refused rather than stored as credit.
3. **Can a closer reverse their own entry?** Recommended: yes, while it is unverified, with a reason; after verification only an admin can reverse.
4. **Currency and rounding.** Recommended: one currency per submission, fixed by the price entry; integer minor units with 2 decimals for all 18 currencies (as the form accepts); no division anywhere (the Split balance is a subtraction), so there is no rounding. JPY is then stored as 100 x yen; a currency exponent table can come later.
5. **Full plan and Overdue.** Recommended: Full never becomes Overdue because no due date exists. Alternative: add a due date (for example the registration date plus N days) to the form.
6. **Backfilled amounts.** Recommended: leave every reported amount unverified and let admins verify against the receipt. Alternative: bulk-verify approved players' amounts, which treats unchecked figures as confirmed.

## As built

The six decisions were not answered, so the recommended option of each was built: any active admin past the default password verifies and approves, and may verify their own entry; partial payments allowed, overpayment refused; a closer may reverse their own unverified entry (with a reason), after verification only an admin; one currency per submission, integer minor units with 2 decimals; Full is never Overdue; backfilled amounts stay unverified.

- **Files.** `src/lib/payments.ts` (pure rules), `migrations/0013_payments.sql`, `src/server/payments-ledger.ts` (the only writer of `payments`, plus the installment writes, loaders and the opening-entry planner), `src/server/payments.ts` and `payments-runtime.ts` (handlers), six routes under `src/app/api/closers/players/[id]/`, `src/server/payments-backfill.ts` and `scripts/payments-backfill.ts` (`pnpm payments:backfill`), `src/components/payments-card.tsx` (replaces the "Balance and follow-up" card in `closer-player-view.tsx`), `tests/payments.test.ts` and `tests/payments-api.test.ts` (28 tests), the updated `e2e/60-payments.spec.ts` and `scripts/e2e-cleanup.ts`. `closers.ts` now exports its `gate` (and `json`, `denied`, `log`, `ID`) for reuse.
- **Deviations from the plan.**
  - The ledger writer is `payments-ledger.ts`, not inside `payments.ts`, so `onboarding.ts` can post the opening entries without importing the handlers (which import the closers gate, which imports `onboarding.ts`).
  - Adding a payment is allowed on pending and approved registrations only. The plan's route table said "not rejected or replaced", which would also allow Changes requested; the UI sentence ("pending or approved") was followed.
  - `POST payments` also accepts an optional `currency`, refused when it differs from the price's, so "wrong currency" is a real refusal.
  - The payment history uses the plain design-system `DataTable` with a `tfoot` for the totals (Reported, Verified, Remaining), not `RecordDataTable`, which has no footer slot and adds a search bar and paging that a short ledger does not need.
  - A **Propose schedule** dialog (1 to 12 rows) was added to the card, because the plan had the API for a Custom schedule but no way to enter one on the page.
  - A verification and a reversal repeat `paid_on` of the payment they act on (verification) or leave it empty (reversal); the page shows the entry date for a reversal.
  - Opening payments take their `paid_on` from `paymentDate`, else the UTC date of the submission (the plan says "the submission date").
  - A Split schedule cannot be cleared: if the only payment is reversed, the old installment stays until a new payment is posted (a revision cannot be empty). A Custom schedule is not carried to the corrected submission.
  - A payment added after submission is recalculated for Split in the same batch (a new auto-approved revision when the first payment changes), also on reversal.
- **Correction flow.** `POST /api/onboarding` with `from`: the replaced submission's live unverified payments and its price are reversed ("Application corrected and resubmitted."), then the price, the form's amount and the payments added since are posted on the new submission, each repost guarded on its reversal. Refused with 409 (nothing stored, nothing uploaded) when the old submission has a verified payment, or has added payments and the corrected form changes the currency or drops the price. A race that verifies a payment between the check and the batch would drop that payment from the new submission; the window is the length of one request.
- **Amount above the price at submission** is stored with the submission, left out of the ledger and logged as `onboarding_ledger_entry_skipped`; the typed figure stays in the answers.
- **Step 8 (dashboard).** Not built: the columns still show the reported figures as before (Amount paid, Remaining balance) and "Not tracked yet" for Next payment due and Invoice. The ledger has what the columns need; the list query and the Outstanding tab are the follow-up.
- **Tests.** 212 portal tests pass (184 before, 28 new), 49 design-system and 59 engine unchanged; typecheck, lint and `next build` clean. The tests use the local D1 with the network blocked and assert no outbound call.
- **Checked in a browser** (local `next dev` and local D1, DOM readings only, no screenshots, light mode only): as an admin on a Full, a Split and a Custom registration created through the real onboarding route: the Payments card summary, the history table and totals footer, the Add payment dialog (over-limit message, a saved USD 100 payment shown as Provisional), Verify, Reverse with a reason, Propose schedule and Approve schedule; as a closer: Add payment and Remove only, no Verify. The test accounts and rows were deleted from the local database afterwards.
- **Not verified.** Migration 0013 on production data (it runs with the next deploy; it is additive). `pnpm payments:backfill` was run as a local dry run only; its write path (the wrangler-based D1 adapter sending the batch as SQL text) was never run, locally or remotely, and `--yes` has not been run anywhere: it needs the owner's go-ahead, and the dry run against production should be reviewed first. `pnpm e2e:cleanup` with the ledger deletes was not run. `e2e/60-payments.spec.ts` has never run (it is skipped until `E2E_PAYMENTS=1`, to be set after the deploy). No dark mode, 390 px or screenshots. The 429 rate limit is tested with a pre-filled counter.

**Note, plan 0049 (28 Oct 2026).** An admin can now correct the total program price while the application is pending or has changes requested: `POST payments/price` posts a reversal of the live `price` entry and a new `price` entry (key `price-edit:<reversalEntryId>`) in one batch, with a reason. The ledger guard "a price is reversed only once no payment is live" is relaxed for that operation only (`NewEntry.priceEdit`), and replaced by: the new price differs, is above zero and is not below the reported payments. "The price" in this plan now means the latest price entry that no reversal names. The Closer Dashboard list, its Outstanding count and `remainingBalance()` read the ledger price (step 8 stays open for the other dashboard columns). See `0049_admin_edit_program_price.md`.
