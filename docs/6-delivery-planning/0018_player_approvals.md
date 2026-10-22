# Plan: Player Approvals

Review details submitted through the new portal's `/onboarding` form before admitting a player to **Player Portal Management**. Jaden (CEO) makes the approval decision.

1. **Queue.** Add `/player-approvals` to authorized staff navigation with a pending count. Reuse the shared table: player name, email, program, submitted date, status, and View action; search, status filters, and pagination.
2. **Submission records.** Reuse `onboarding_submissions` and its GHL Contact ID. Map existing `received` records to Pending Review; add review status, reviewer, timestamps, reasons, and decision history through an additive migration.
3. **Review details.** Show the submitted answers grouped by form section, including Guardian details where supplied. Staff may inspect permitted records; only Jaden's configured approver account can Approve, Reject, or Request Changes, enforced server-side.
4. **Decisions.** Require reasons for rejection/change requests and confirmation before approval. Keep prior submissions and decisions; corrected submissions return to Pending Review. Protect against duplicate decisions and stale reviews.
5. **Approved handoff.** Approval admits the correct GHL-linked player to Player Portal Management exactly once. Pending/rejected records stay out of its operational lists, even if GHL tags already match. Keep approval separate from program status, payment verification, profile readiness, and opportunity eligibility; do not grant those permissions automatically.
6. **Feedback and checks.** Show pending, approved, changes requested, and rejected views with loading/empty/error states. Confirm how applicants receive decisions and securely submit corrections before implementing that path. Verify CEO-only decisions, private answers, repeat submissions, approval history, and the approved-player handoff in light/dark mode and mobile layouts.

**Done when:** Onboarding submissions enter Player Approvals, Jaden can review and record decisions, and only approved players enter Player Portal Management without bypassing other access gates.

## Before this works in production

Item 1 blocks every production approval. Items 2 to 5 must be done before go-live.

1. **Set `PLAYER_APPROVER_EMAILS` in the encrypted `apps/portal/.env`** (add the line in plain text, `pnpm env:encrypt`, commit the encrypted file). Until it is set, nobody can approve, reject or request changes: every decision is refused (403) and the queue shows a banner. The approver account also needs the Player Management hub, or to be an admin. Nothing was set in the committed `.env` by this work.
2. **Approved players do not appear in Players until the GHL contact type is Customer.** GHL's upsert cannot set the type and the Players tabs filter on Customer, so the `pro_pathway` tag alone is not enough. Decide how the type is set (a GHL workflow, or another route) before go-live (open question 2).
3. **Create the R2 bucket `portal-files`** (and `portal-files-staging` for staging) before the next deploy, as already documented in the portal README. The deploy fails without it. Receipts go there.
4. **Set `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`** in the encrypted `.env`, as already documented. Production refuses every `/onboarding` submission (503) without the secret.
5. **Run one approval against a throwaway GHL contact.** Everything so far ran against a loopback stub; the live account was not touched.

## Revision: submissions go to Player Approvals only (no GHL on submit)

Status: implemented, pending the live-GHL check and the open questions at the end. Supersedes the GHL parts of 0017 (`/onboarding` used to upsert a GHL contact, add the `onboarding_submitted` tag and write a note; it no longer does).

**Goal:** a submitted onboarding form is stored in the portal only and appears in Player Approvals as Pending Review. Nothing is sent to GHL when the form is submitted.

1. **Stop the GHL write.** In `src/server/onboarding.ts` remove the GHL upsert, tag and note calls from the submit path, and delete `src/lib/onboarding-ghl.ts` and its `ONBOARDING_FIELD_LABELS` mapping if nothing else uses them. The submit order becomes: store the receipt in R2, then write the D1 row; on a D1 failure delete the stored file. The GHL token is no longer used by this route. Keep the same-origin check, honeypot, rate limit, Turnstile and generic errors.
2. **Make the record self-contained.** `onboarding_submissions` already holds the answers JSON and `files_json`; there is no GHL contact id at this point. Additive migration: make the GHL contact id nullable (rebuild the table if the column is NOT NULL; never edit 0007), add `status` (default `pending_review`), `submitted_at` and the review columns from item 2 above. Backfill: existing rows with a GHL id stay linked and keep their data; map `received` to `pending_review`.
3. **Queue source.** Player Approvals reads only from `onboarding_submissions` (D1), so it works without GHL. Search by name, email and program from the stored answers; duplicates by email show as repeat submissions, not merged.
4. **Receipts.** The receipt stays in private R2; Player Approvals gets an authenticated staff route to view it (admins and the approver; short-lived, no public URL). This also closes the open "staff access to receipts" question from 0017.
5. **GHL moves to approval.** Approval is the only point that can touch GHL: upsert the contact by email (type customer, `pro_pathway` tag so the player lands in Players, Onboarding tab), then store the contact id on the submission. Recommended and still to confirm with the user: do this on approval, not on submit. Until approved, rejected or pending players never exist in GHL, so the "pending/rejected stay out of Players" rule in item 5 above holds by construction.
6. **Applicant feedback.** No GHL notification now. Confirmation panel stays "Details received"; how decisions reach applicants (email through Resend, which is configured, or manual) is still the open question in item 6 above.
7. **Tests and verify.** Update `tests/onboarding*.ts`: submit makes no GHL request (assert fetch is never called), success writes the D1 row and the file, D1 failure removes the file, honeypot/429/403/413/415 unchanged; migration test for the nullable column and backfill. Check the queue shows a fresh submission as Pending Review with GHL unconfigured. Update the README, 0009 and the 0017 notes that mention GHL on submit.

**Done when:** submitting `/onboarding` makes zero GHL calls, the submission shows up in Player Approvals as Pending Review with its receipt viewable by staff, and GHL is only written when a player is approved.

### As built

- **Submit (`/onboarding`):** no GHL request at all (the submit tests assert that no outbound request leaves the process). The receipt is stored in R2 first, then the D1 row is written with status `pending_review`, version 1 and no GHL contact ID; a failed D1 write deletes the receipt. Honeypot, same-origin, rate limit, Turnstile (closed in production without a secret), caps and generic errors are unchanged. The confirmation panel does not mention GHL.
- **Migration `0008_player_approvals.sql` (additive for data, rebuilds the table):** `onboarding_submissions` is copied into a new table with `ghl_contact_id` nullable, `status` (CHECK on the four statuses, default `pending_review`), `submitted_at` (from `created_at`), `updated_at`, `version`, `reviewed_by_user_id`, `decided_at` and `decision_reason` (max 1000). `received` (and any other unknown value) becomes `pending_review`. A CHECK says an approved row has a GHL contact ID. The three indexes are recreated and `status, submitted_at` is added. New table `onboarding_decisions`: one row per decision, with CHECKs that a reason is given for reject and request changes and that an approval carries its GHL contact ID. Migration 0007 is untouched.
- **Queue and details:** `/player-approvals` (sidebar item with the pending count, breadcrumbs, page search) and `/player-approvals/[id]`. APIs under `/api/player-approvals`: list (views, search, paging), details (review sections, repeats, decision history), receipt, decision. Each handler checks same-origin (POST) or not cross-site (GET), the session, the hub, and the approver rule; zod validates bodies; errors are generic.
- **Who can do what:** view = admin or Player Management hub; decide = the account in `PLAYER_APPROVER_EMAILS` (case-insensitive, unset means nobody), who also needs the hub or to be an admin; receipt = admin or the approver. Staff with the hub see that a receipt exists, not the file.
- **Approval path:** load custom fields; upsert the contact by email with the mapped fields and a note; add `pro_pathway`; then one D1 batch records the decision, conditional on status and version. A GHL failure records nothing. An undo deletes a contact this approval created only when the submission is still pending at the version the approver saw and this decision is not recorded (checked again just before the delete). A request that loses a race never deletes anything: another request owns the decision and any contact it wrote. If the D1 batch committed but its response was lost, the decision is recognised by its own row and the approval is reported as done (not undone).
- **Mapping:** the GHL mapping moved from `src/lib/onboarding-ghl.ts` (deleted) to `src/server/onboarding-ghl.ts`, used only by approval. The `onboarding_submitted` tag is no longer used anywhere; approval adds `pro_pathway`.
- **Other:** the GHL failure message says the approval could not be recorded; `deleteContact` was added to `src/server/ghl.ts`; `submissionReference` in `src/lib/onboarding.ts` gives the `FXP-` reference from a submission ID. The review components (`StatusBadge`, `ReviewSections`, `DecisionHistory`) are in the design system with a gallery entry.

### Decisions made while building

- **Receipts are for admins and the approver only.** The plan says "admins and the approver"; other staff with the hub see the answers but not the file.
- **The approver needs the Player Management hub (or to be an admin)** to open the queue at all. Otherwise a non-hub approver would get a 403 on everything.
- **`submitted_at` repeats `created_at`** for each row, because the plan lists it; `created_at` is kept as it was.
- **Concurrent decisions:** the two statements of the batch carry the same status and version condition, so only one decision is recorded. Two approvals that race can both upsert the same GHL contact (idempotent by email); only one is recorded, and the request that loses deletes nothing, so the winner's contact survives (covered by a race test).
- **Retries:** a retry after a failed D1 write repeats the upsert and the tag (idempotent) and may add a second GHL note. Accepted, because GHL has no idempotent note.

### Open questions

1. **How applicants hear about a decision.** Not built: no email is sent, and "Changes requested" reaches the applicant only if they submit again. Options: email through Resend (configured, not wired to this flow), or the team contacts them by hand.
2. **Contact type (blocks Players visibility; see Before this works in production, item 2).** GHL's upsert has no `type` property, so approval cannot set Customer; the Players tabs filter on Customer, so an approved player may not appear there until the type is set (GHL workflow, or a change to the Players filter). Not verified against live GHL.
3. **Receipt access and audit.** Receipt views are not written to an audit table. Decide whether they should be.
4. **Retention.** How long rejected submissions and their receipts are kept, and how they are deleted, is not decided.
5. **Live GHL.** Approval has only run against a loopback stub. The first approval on a live account needs a throwaway contact, as in 0016.

### Verification (2026-10-22)

- **Checks run from the repo root:** `pnpm typecheck`, `pnpm lint`, `pnpm test` (95 portal tests: the submit API with no GHL request, the approval API (authorisation, reasons, stale versions, duplicate approval, GHL failures and undo, the lost-response case, the queue, the receipt route), the migration (rebuild, backfill, constraints), a race between two approvals, and the existing suites) and `pnpm --filter @fxp/design-system test` (38 tests, including the three review components). `pnpm --filter @fxp/portal db:migrate:local` applied 0008 to the local D1. A production build of a copy compiled with all new routes (`next build --webpack`; the repo's `.next` was not touched).
- **Browser (headless Chrome, verification copy on 127.0.0.1:3100, loopback GHL stub):** queue views and counts, search (including literal `%`), pagination, review sections, guardian details, repeat notice, decision history, receipt (200, inline, private headers), approve (one upsert with mapped fields and no Program Status, the `pro_pathway` tag, one note), reject and request changes (no GHL writes), the 1001-character reason (400), a repeat approval (409, no GHL writes), a stale version (409), a non-approver's read-only view and its 403s, a closer's 403, light and dark, 390 px width, console. First run: 25 of 30 pass. It found two bugs, both fixed and re-checked in the browser: the stale-decision message was cleared when the page reloaded, and the forbidden page said "User administration" on every blocked route. It also found dark-mode error alerts rendering amber (the gold alert rule matched them); fixed in the design system's `theme.css` and checked headlessly on a static page.
- **Seed gap, not a bug:** the seeded changes-requested row had no decision record, so its history was empty; history rendering was confirmed on a row decided through the app.
- **Lost-race fix (after the browser run):** a request that loses the race between two approvals no longer deletes the GHL contact; every undo re-reads the submission and checks that this decision is not recorded before deleting. Two new tests cover the race and the skipped undo; both fail on the previous code (the race test shows the unexpected `DELETE`) and pass now. The browser run above predates this change and was not repeated; the approval success path is covered by the API tests.
- **Not verified:** the live GHL account (every GHL call was to the stub, including the approval); Turnstile with real keys; the deployed R2 bucket; a real phone (390 px was emulated); contrast ratios (checked by eye only); the production Worker through OpenNext.

