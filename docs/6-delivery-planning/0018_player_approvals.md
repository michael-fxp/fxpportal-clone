# Plan: Player Approvals

Review details submitted through the new portal's `/onboarding` form before admitting a player to **Player Portal Management**. Jaden (CEO) makes the approval decision.

1. **Queue.** Add `/player-approvals` to authorized staff navigation with a pending count. Reuse the shared table: player name, email, program, submitted date, status, and View action; search, status filters, and pagination.
2. **Submission records.** Reuse `onboarding_submissions` and its GHL Contact ID. Map existing `received` records to Pending Review; add review status, reviewer, timestamps, reasons, and decision history through an additive migration.
3. **Review details.** Show the submitted answers grouped by form section, including Guardian details where supplied. Staff may inspect permitted records; only Jaden's configured approver account can Approve, Reject, or Request Changes, enforced server-side.
4. **Decisions.** Require reasons for rejection/change requests and confirmation before approval. Keep prior submissions and decisions; corrected submissions return to Pending Review. Protect against duplicate decisions and stale reviews.
5. **Approved handoff.** Approval admits the correct GHL-linked player to Player Portal Management exactly once. Pending/rejected records stay out of its operational lists, even if GHL tags already match. Keep approval separate from program status, payment verification, profile readiness, and opportunity eligibility; do not grant those permissions automatically.
6. **Feedback and checks.** Show pending, approved, changes requested, and rejected views with loading/empty/error states. Confirm how applicants receive decisions and securely submit corrections before implementing that path. Verify CEO-only decisions, private answers, repeat submissions, approval history, and the approved-player handoff in light/dark mode and mobile layouts.

**Done when:** Onboarding submissions enter Player Approvals, Jaden can review and record decisions, and only approved players enter Player Portal Management without bypassing other access gates.
