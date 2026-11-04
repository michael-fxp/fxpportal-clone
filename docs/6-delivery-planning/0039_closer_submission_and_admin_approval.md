# Plan: Closer submission and admin approval

Covers Construction section 3 (Closer Submission & Admin Approval). Most of the workflow already exists, built for the Player Approvals queue (`0008`, `0018`, `0023`, `0026`, `0031`, `0037`); this plan lists what is already there, closes the gaps (the button wording, the duplicate check, the notification, the dashboard columns, and payment verification at approval) and decides who may approve.

Status: built 27 Oct 2026, deployed 28 Oct 2026 (commit 8612b1b, migration 0014 applied) (see **As built**). Decisions made 27 Oct 2026 (see **Decisions**).

```mermaid
flowchart LR
  Closer["Closer<br/>player and payment details"] -->|"Submit for Admin Approval"| Check{"Checks<br/>required fields, duplicates,<br/>payment calculation"}
  Check -->|"refused"| Closer
  Check -->|"saved: Pending Approval"| Queue[("onboarding_submissions<br/>+ opening ledger entries")]
  Queue -->|"notification"| Admin["Admin / Approver<br/>Approvals dashboard"]
  Admin -->|"review details, agreement,<br/>proof, verify payment"| Decide{"Decision"}
  Decide -->|"Approve"| GHL["GHL contact written<br/>decision recorded: admin + time"]
  Decide -->|"Reject + reason"| Closer
  Decide -->|"Request Changes + reason"| Closer
  Closer -->|"edit and resubmit<br/>(new linked submission)"| Check
```

## Current state (from the code)

_The state before this plan was built; see **As built** at the end for what changed._

| Requirement | Today |
|---|---|
| Closer completes player and payment details | Done: the onboarding form (Closers > Onboarding tab); the button says **Submit** |
| Checks: required fields, payment calculations | Required fields and payment amounts are validated in browser and server; payment calculations derive from the ledger (`0037`) |
| Check: duplicate records | **Missing**: no check against portal records or GHL (listed as a gap in `0035`) |
| Saved as Pending Approval | Done: status `pending_review`, shown as "Pending review" |
| Admin receives a notification | **Partly**: the Player Approvals sidebar badge counts pending; the header bell is a disabled placeholder; no email |
| Approvals section under the admin portal | Done under the name **Player Approvals** (`/player-approvals`, admin only) |
| Dashboard columns | **Partly**: Player name, Email, Program, Submitted, Status, Action. Missing: Program Price, Amount Reported, Payment Agreement, Proof of Payment link |
| Review player, program, agreement, proof | Done on the review page (`/player-approvals/<id>`, receipt viewer, payment details, decision history) |
| Approve, Reject, Request Changes | Done, but **only the Player Approver** (`canDecide`) may decide; other admins view |
| Verify the actual payment | **Missing at approval**: payments can be verified in the Payments card (`0037`), but approval does not look at them |
| Rejected returns to the closer with the reason; changes can be edited and resubmitted | Done: the closer sees the reason on the player page, **Edit and resubmit** opens a corrected, linked submission (`0031`) |
| Record the approving admin and time | Done: `onboarding_decisions` (decision, reason, admin, time), never updated or deleted |

## Design

1. **Button.** Rename **Submit** to **Submit for Admin Approval** (and the loading text "Submitting…"); the confirmation keeps saying the registration is Pending Approval. Status label **Pending review** becomes **Pending Approval** everywhere a person reads it (badge text only; the stored value `pending_review` stays).
2. **Duplicate check on submit.** Before saving, look for the same player email (case-insensitive, plus-alias kept) in `onboarding_submissions` that is pending or approved and not replaced by a correction. A match stops the save with a clear message naming the status and the closer who submitted it (admins also see the link); the closer may not override. A GHL match is not a duplicate (the form already reuses the contact lookup); only portal records block. Same check in the API, not only the form.
3. **Notification.** On every new submission or resubmission, email **everyone who can decide** (all flagged Player Approvers) through Resend, as the invitation email does: player name, program, price, amount reported, closer, and a link to `/player-approvals/<id>`. Sending never blocks the save: a failed email is logged by event name and the badge still counts it. Also turn the disabled header bell into a short list of pending approvals (follow-up step, optional).
4. **Approvals dashboard.** Keep the name **Player Approvals** and the address `/player-approvals` (decided; no rename). Columns: Player name, Program, **Program price**, **Amount reported** (provisional), **Payment agreement** (Full, Split, Custom), **Proof of payment** (View, opens the receipt viewer for admins), Submission date, Status (Pending, Approved, Rejected, plus Changes requested), Action (View, then Approve, Reject, Request Changes on the review page). Tabs and search stay. *Changed by `0042`: Proof of payment is no longer a column; the Action column is one menu with View details and View proof of payment.*
5. **Payment verification at approval.** The review page gets a **Payments** summary with the ledger entries and the Verify action of `0037`, and the Approve dialog states what is verified: "Reported USD 600, verified USD 0". Approving requires the admin to tick **I verified the actual payment (not only the receipt)**, and when no reported payment is verified yet the dialog asks to verify it first or to tick the box to approve without. The ticked box is stored in the decision record. Reject and Request Changes need no verification.
6. **Approval rules.** Approve records the admin and time (already), the Approve dialog says that approval confirms the sale and payment information were reviewed (reword the existing Items), Reject and Request Changes keep the required reason that goes back to the closer on the player page, and every decision stays in the history.
7. **Who decides.** Unchanged (decided): only admins flagged as Player Approver in User Details may Approve, Reject or Request Changes, and any number of admins can be flagged. Other admins can view the queue and the review page, verify payments and see the history. Nothing to build for this item.

## Todo

- [x] **Decided** (below).
- [x] Rename the form button and the status wording; keep the stored value; update tests, the Playwright specs and the README.
- [x] Duplicate check in `src/server/onboarding.ts` (same email, pending or approved, not replaced), form message, API 409; tests for each status, a correction of the same player, and case differences.
- [x] Notification email on submit and resubmit to the chosen recipients; failure never blocks the save; tests with a fake mailer (no real email). **Not via an existing Resend helper: there was none** (see As built); it sends nothing until `RESEND_MAIL_FROM` is set.
- [x] Dashboard columns: add Program price, Amount reported, Payment agreement and Proof of payment (admin-only receipt link); extend the list query and `ApprovalRow`.
- [x] Review page: Payments summary and Verify from `0037`; the Approve dialog shows verified and reported amounts and the "I verified the actual payment" tick; store the tick with the decision (migration `0014`, additive column on `onboarding_decisions`).
- [x] Reword the Approve dialog so it says approval confirms the sale and payment information were reviewed.
- [ ] Optional follow-up: bell list of pending approvals (not built).
- [x] Playwright (plan `0035` style, never approving in production): `apps/portal/e2e/70-approval.spec.ts` (12 tests, skipped as fixme until `E2E_APPROVAL=1`; desktop only; it needs the `PWTest` row of the same run or `E2E_RUN_ID`): the button label, Pending Approval wording, the duplicate refusal (same email and upper-case email, nothing stored), the closer refused at the queue, the dashboard columns and figures, the proof of payment viewer, the Payments summary and agreement on the review page, the approval dialog's payment tick, and Reject needing a reason (the last two skip unless the admin is a flagged Player Approver, and only cancel). Selectors adjusted to the built pages; **not run** (turn it on after the deploy).
- [x] Update `PLAN_STATUS.md`, the README and `0031` and `0035`.

**Done when:** a closer submits with **Submit for Admin Approval** and a duplicate is refused; the approver is emailed and sees the new row with price, amount reported, agreement and proof; the approver verifies the payment, then approves, rejects or requests changes; the closer sees the reason and can resubmit; and every decision shows the admin, time and whether the payment was verified.

## Decisions

| Question | Decision | Why |
|---|---|---|
| Who may approve | Flagged admins (the Player Approver flag), as today | The owner controls the group in User Details; several admins can be flagged; no code change |
| Section name | Keep **Player Approvals**, no rename | No redirect or churn; it already reads as the queue next to Approved Players |
| Who is emailed | Everyone who can decide (all flagged approvers) | No single inbox to depend on; whoever is free can act |
| Payment tick at approval | Required tick "I verified the actual payment"; approving without a verified payment is allowed after the tick; the tick is stored with the decision | Records that someone checked, without letting a bank delay block a registration |
| Duplicates | Block pending and approved submissions only; a rejected player may be registered again (confirmed) | Stops real duplicates; a rejected registration does not lock the player out, and a returned one is corrected through Edit and resubmit |

## To confirm

- Nothing open.

## As built

Built 27 Oct 2026; nothing committed, deployed or run against production. Migration `0014` was applied only to the local D1 (`wrangler d1 migrations apply portal-db-local --local`) and to the in-memory test databases.

**What changed**

- **Wording (item 1).** The form button is **Submit for Admin Approval** (**Submitting…** while it works) and the confirmation panel carries the pill "Pending Approval". `approvalStatusLabel` (Player Approvals, the review page) and `REGISTRATION_LABEL` (Closer Dashboard, player page) read "Pending Approval"; `pending_review` is still what is stored. Specs 30 and 40, the stories and the READMEs use the new texts.
- **Duplicate check (item 2).** `findDuplicate` and a conditional insert in `src/server/onboarding.ts`; 409 body `{ error, duplicate: { status, statusLabel, closer, reference?, reviewPath? } }`; the form shows the message and, for admins, a link. Index `idx_onboarding_submissions_email_lower` in migration `0014`. What remains of the race, in the README: only exact lower-cased player emails are compared, existing duplicate rows are untouched, and the loser's receipt delete is best effort.
- **Notification (item 3).** `src/lib/approval-notice.ts` (message, escaping), `src/server/approval-notice.ts` (`notifyApprovers`, `resendMailer`), `src/server/approval-notice-runtime.ts` (settings), wired in `src/app/api/onboarding/route.ts` through `ctx.waitUntil`.
- **Queue (item 4).** The list query adds currency, price, amount reported, payment plan and the receipt's type and size (admins only); the page has the nine columns and opens the receipt in the viewer.
- **Review page and Approve dialog (items 5 and 6).** The Payments section is `PaymentsCard` in a new `review` variant with an `onLoaded` callback that feeds the dialog; `decisionSchema` requires `paymentCheck: true` for an approval; migration `0014` adds `onboarding_decisions.payment_check`; the history shows "Payment verified by approver".
- **Design system.** `ConfirmModal` gets `confirmDisabled`; new `FileViewerModal` (the receipt viewer, moved out of the portal with its CSS); the Approve dialog story and the confirmation story follow the new wording. Design-system tests 51 to 53.

**Deviations from the plan, and why**

1. **There was no Resend helper to reuse.** The plan (and the task) say the invitation email already sends through Resend. It does not: `getAuth` never passes a delivery callback to `createAccountAuth`, so invitation and reset emails answer 503, and `RESEND_API_KEY` sits in the encrypted `.env` unused. I added a small `resendMailer` (Resend's REST API through an injectable `fetch`) instead of wiring account emails. It needs a sender address on a Resend-verified domain, which exists nowhere yet, so there is a new setting `RESEND_MAIL_FROM`; **until it is set no approver email goes out** (each submission logs `approval_email_skipped`). The owner has to choose the sender.
2. **A sent-back submission (changes requested) does not block a new one**, as the Decisions table says (pending and approved only), although the plan's text suggests a returned one is meant to go through Edit and resubmit. A second fresh form for the same player is then possible and shows up as a repeat.
3. **The tick is one nullable `INTEGER`** (`1`); the reported and verified amounts at the time of the decision are not stored, so the history cannot say what was verified then (it shows the ledger as it is now in the Payments section).
4. **The queue's Amount reported and Program price come from the ledger** (with the answers as the fallback), not from the answers alone, so they agree with the review page. The Email column became a second line under the player name, so the columns are the ones the plan lists.
5. **The review page's Payments section has Verify but not Add payment, Reverse or schedule changes** (the `review` variant); those stay on the player page.
6. **Existing test changes beyond renamed texts:** the approve helper of `player-approvals-api.test.ts` now adds `paymentCheck: true` to an approval that does not mention it (an approval without the tick is a 400 by design); the new tests name it explicitly. The duplicate `test.fixme` in `e2e/90-gaps.spec.ts` was removed (the check is built and has its test in `70-approval.spec.ts`).
7. **`PostResult` of the ledger writer is unchanged.** The conditional insert is checked with a read of the new row afterwards, because the existing tests compare the writer's result exactly.
8. The optional bell list is not built.

**Checked:** portal 234 tests (212 plus 22 new: duplicate rules, the race, who is emailed, the email's content and escaping, failures never blocking, deferral, the Resend mailer and settings, the tick required, stored and shown, queue fields and the admin-only proof, migration `0014`, the label, and 4 markup tests of the Approve dialog, the queue columns and the form button), design-system 53; typecheck, lint and `next build` pass. The search engine has 59 tests and 58 pass: `indexer.test.ts` "overlap: a second start while a run is running…" fails because it mixes a fixed clock (10:00Z on 27 Oct) with the real clock in `scheduled(env)`, so it only passes within two hours of 10:00Z; it passes (59 of 59) with the clock held at 10:30Z, and nothing in the engine was touched. Every email test uses a fake mailer or a fake `fetch`; no email was sent and nothing reached GHL, Resend or production.

**Not verified**

- Any real email: Resend was never called, the sender address does not exist yet, and the HTML was not looked at in a mail client.
- The pages in a browser or in Storybook (the queue columns and proof viewer, the Payments section on the review page, the Approve dialog and its disabled button once ticked, the duplicate message with its link). Only markup-level tests of the initial render and the build cover them.
- `e2e/70-approval.spec.ts` and the edited specs 30 and 40 were typechecked and linted, not run; the selectors for the built UI are untested.
- Migration `0014` on production, and the duplicate query's speed on real data (the index is checked with `EXPLAIN QUERY PLAN` on the test database only).
- Whether Cloudflare's `waitUntil` finishes a slow Resend call after the response (the code relies on its documented behaviour).

