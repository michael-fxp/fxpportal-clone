# Plan: Player Approvals

Review details submitted through the new portal's `/onboarding` form before admitting a player to **Player Portal Management**. Jaden (CEO) makes the approval decision.

1. **Queue.** Add `/player-approvals` to authorized staff navigation with a pending count. Reuse the shared table: player name, email, program, submitted date, status, and View action; search, status filters, and pagination.
2. **Submission records.** Reuse `onboarding_submissions` and its GHL Contact ID. Map existing `received` records to Pending Review; add review status, reviewer, timestamps, reasons, and decision history through an additive migration.
3. **Review details.** Show the submitted answers grouped by form section, including Guardian details where supplied. Staff may inspect permitted records; only Jaden's configured approver account can Approve, Reject, or Request Changes, enforced server-side.
4. **Decisions.** Require reasons for rejection/change requests and confirmation before approval. Keep prior submissions and decisions; corrected submissions return to Pending Review. Protect against duplicate decisions and stale reviews.
5. **Approved handoff.** Approval admits the correct GHL-linked player to Player Portal Management exactly once. Pending/rejected records stay out of its operational lists, even if GHL tags already match. Keep approval separate from program status, payment verification, profile readiness, and opportunity eligibility; do not grant those permissions automatically.
6. **Feedback and checks.** Show pending, approved, changes requested, and rejected views with loading/empty/error states. Confirm how applicants receive decisions and securely submit corrections before implementing that path. Verify CEO-only decisions, private answers, repeat submissions, approval history, and the approved-player handoff in light/dark mode and mobile layouts.

**Done when:** Onboarding submissions enter Player Approvals, Jaden can review and record decisions, and only approved players enter Player Portal Management without bypassing other access gates.

## Revision: submissions go to Player Approvals only (no GHL on submit)

Status: planned. Supersedes the GHL parts of 0017 (`/onboarding` currently upserts a GHL contact, adds the `onboarding_submitted` tag and writes a note).

**Goal:** a submitted onboarding form is stored in the portal only and appears in Player Approvals as Pending Review. Nothing is sent to GHL when the form is submitted.

1. **Stop the GHL write.** In `src/server/onboarding.ts` remove the GHL upsert, tag and note calls from the submit path, and delete `src/lib/onboarding-ghl.ts` and its `ONBOARDING_FIELD_LABELS` mapping if nothing else uses them. The submit order becomes: store the receipt in R2, then write the D1 row; on a D1 failure delete the stored file. The GHL token is no longer used by this route. Keep the same-origin check, honeypot, rate limit, Turnstile and generic errors.
2. **Make the record self-contained.** `onboarding_submissions` already holds the answers JSON and `files_json`; there is no GHL contact id at this point. Additive migration: make the GHL contact id nullable (rebuild the table if the column is NOT NULL; never edit 0007), add `status` (default `pending_review`), `submitted_at` and the review columns from item 2 above. Backfill: existing rows with a GHL id stay linked and keep their data; map `received` to `pending_review`.
3. **Queue source.** Player Approvals reads only from `onboarding_submissions` (D1), so it works without GHL. Search by name, email and program from the stored answers; duplicates by email show as repeat submissions, not merged.
4. **Receipts.** The receipt stays in private R2; Player Approvals gets an authenticated staff route to view it (admins and the approver; short-lived, no public URL). This also closes the open "staff access to receipts" question from 0017.
5. **GHL moves to approval.** Approval is the only point that can touch GHL: upsert the contact by email (type customer, `pro_pathway` tag so the player lands in Players, Onboarding tab), then store the contact id on the submission. Recommended and still to confirm with the user: do this on approval, not on submit. Until approved, rejected or pending players never exist in GHL, so the "pending/rejected stay out of Players" rule in item 5 above holds by construction.
6. **Applicant feedback.** No GHL notification now. Confirmation panel stays "Details received"; how decisions reach applicants (email through Resend, which is configured, or manual) is still the open question in item 6 above.
7. **Tests and verify.** Update `tests/onboarding*.ts`: submit makes no GHL request (assert fetch is never called), success writes the D1 row and the file, D1 failure removes the file, honeypot/429/403/413/415 unchanged; migration test for the nullable column and backfill. Check the queue shows a fresh submission as Pending Review with GHL unconfigured. Update the README, 0009 and the 0017 notes that mention GHL on submit.

**Done when:** submitting `/onboarding` makes zero GHL calls, the submission shows up in Player Approvals as Pending Review with its receipt viewable by staff, and GHL is only written when a player is approved.
