# Plan: Closer Dashboard (admin and Closer role only)

Builds the **Closer Dashboard** from [Portal Construction](https://docs.google.com/document/d/1m0I15Zif4G3VDHY-NGladEHJVCTADUEoP23UuIm7uWk/edit?tab=t.0), "Portal Update: Closer Registration & Player Onboarding Workflow" §1 (Closer tab and columns) and §6 (Player Tracking tabs). It reuses what exists: the Closer role (`0026`), the onboarding form and its payment fields (`0025`, `0027`), submissions and approvals (`0008`), and `submitted_by_user_id` (`0009`). The staff-side workspace for managing closers is a separate plan (`0024`).

Status: built (26 Oct 2026). See **As built** at the end for what changed from the plan and what was not checked.

**Rule.** The Closer Dashboard is for **admins and users with the Closer role only**. Staff do not get it, even with the Closers hub. A closer sees only the players they submitted; an admin sees every closer's.

## Current state

- A closer has no hubs, lands on `/onboarding`, and sees Onboarding and Settings. `/workspaces` redirects them away. The **Closers** hub exists in `HUBS`, can be given to staff in Hub access, and its Workspaces tile says "Not connected yet".
- Submissions store who sent them (`submitted_by_user_id`, `submitted_by_email`), the status (`pending_review`, `approved`, `changes_requested`, `rejected`), and in `answers_json` the program, currency, total price, payment plan, amount paid, payment date and notes.
- Not stored yet: invoices, commissions. Installment schedule, due dates and verified payments are now tracked by the payments ledger of plan `0037` (built 27 Oct 2026, not deployed): the player page at `/closers/<id>` has the Payments card. The dashboard columns still show the reported figures and "Not tracked yet" until 0037 step 8. Construction §§3–5 and §8 (priorities 2–4) cover the rest; this plan does not build them.

## Steps

1. **Who has access, and where the user is updated (0.5 day).** One rule in `src/lib/hubs.ts`: `canUseCloserDashboard(role)` is true for `admin` and `closer` only. Use it for the page, the API, the sidebar and the Workspaces tile.
   - **Users (invite form, User Details, users table):** show a read-only **Closer Dashboard** line from the role: "Yes, Admin role", "Yes, Closer role", or "No, admin and Closer roles only" for staff. Changing a user's role to or from Closer changes this line at once (role changes already sign the user out and are audited).
   - **Hub access:** remove **Closers** from the staff picker so it cannot be given to staff and then not work. Migration `0012` deletes the `user_hub_access` rows for `closers` (data only, no schema change; those tiles said "Not connected yet"). Admins still list Closers implicitly. Staff who manage closers get the **Closer Management** hub from `0024`.
2. **Enable Closers in Workspaces (0.5 day).** On `/workspaces` the **Closers** tile becomes live with "Enter workspace" to `/closers`, shown to admins and closers only. A closer no longer redirects away from `/workspaces`: they see this one tile. Add a **Closers** sidebar item (admin and closer) and breadcrumbs in `nav.ts`; the closer's menu becomes Closers, Onboarding, Settings. Where a closer lands after sign-in is a choice below.
3. **Closer Dashboard page `/closers` (2 days).** A table of the closer's players, newest first, with the Construction columns that the data supports today.

   | Column | Source now |
   |---|---|
   | Player Name | first and last name from the submission |
   | Program | Single Window / Double Window / VSL |
   | Total Price | `totalPrice` with currency |
   | Amount Paid | `amountPaid` (latest payment as entered, not yet verified) |
   | Remaining Balance | total price minus amount paid, shown only when both are set |
   | Next Payment Due | "Not tracked yet" on the dashboard (the ledger of 0037 has it; the column is 0037 step 8) |
   | Registration Status | Pending Approval / Approved / Changes requested / Rejected (a waiting submission read "Pending" until plan `0039`) |
   | Invoice Status | "Not tracked yet" until invoicing exists |
   | Actions | View Player; Edit and resubmit when changes are requested |

   Tabs from Construction §6: **All Players**, **Pending Approvals**, **Approved Players**, **Outstanding Payments** (approved, remaining balance above zero). **Commissions** is shown disabled with "Soon". Search by name or email; counts on the tabs. Admins also get a **Closer** column and a Closer filter ("All closers" by default). A closer never receives another closer's rows, enforced in the query and not only in the page.
4. **Player view (1 day).** Clicking a name opens a read-only summary: contact details, program, payment plan, price, paid, remaining balance, status and the admin's reason when changes were requested or the submission was rejected, and the receipt link for the closer's own rows. Installment schedule, invoice status and onboarding progress show "Not tracked yet". Changing an approved amount stays admin-only and is out of scope (Construction §6).
5. **Closer edits a returned submission (1 day).** When status is `changes_requested`, the closer can reopen the form with the saved answers and resubmit; it goes back to Pending Approval with the version bumped and a decision-history entry. Rejected and approved rows are read-only. This is the only write the dashboard adds, and it is limited to the closer's own rows.
6. **API and access (0.5 day).** `GET /api/closers/players?tab=&q=&closer=` for admin and closer, same-origin, rate limited, returning only the columns above. Staff, signed-out and default-password users get 403 or 401. The page redirects staff to `/forbidden`.
7. **Tests and checks (1 day).** Unit tests with a fake database: a closer sees only own rows, an admin sees all, staff and signed-out are refused, tab rules and counts, the balance calculation (including missing values and mixed currencies shown per row), edit-and-resubmit only on own `changes_requested` rows, and migration `0012` removing only the `closers` hub rows. Nav tests: closer sees Closers, Onboarding and Settings; staff never see Closers. Check in the browser at desktop and 390 px, light and dark, as admin and as the test closer (Christian P Closer). Update `PLAN_STATUS.md`, the README roles and hubs section, `0024` and `0026`.

**Done when:** an admin sees the Closers tile and dashboard with every closer's players; a closer sees the same page limited to their own players, can follow each submission's approval and reopen a returned one; staff cannot reach the page or API; and User Details states who has Closer Dashboard access.

## To confirm (answered by building to the proposals; say if any should change)

- **Landing page:** keep closers landing on Onboarding (their main job), or land them on the Closer Dashboard with "Add New Player" as the button? Proposed: land on the dashboard, with Onboarding one click away.
- **Removing Closers from the staff hub picker:** this takes the tile away from any staff who have it today. Confirm, or keep the hub and ignore it for access.
- **"Amount Paid" is not verified.** Construction wants verified payments only; until payment verification exists the column shows what the closer entered. Label it "Reported" or hold the column?
- **Association:** "assigned to them" is taken as "submitted by them". If sales can be reassigned between closers, that needs an admin action and its own plan.
- **Commissions** need a commission rule (rate, when it is earned); not planned here.
- **Closer sees the receipt:** the plan lets a closer open the receipt they uploaded. Confirm that is allowed under `0026`, which said closers get a confirmation only.

## As built

- **Access:** `canUseCloserDashboard` and `closerDashboardAccess` in `src/lib/hubs.ts`; `STAFF_HUBS` leaves Closers out of the picker; migration `0012` deletes the `closers` hub rows. Users table has a Closer Dashboard column; User Details and the invite form show the line. The disabled **Requests** sidebar item was bound to the Closers hub, so it is now admin-only.
- **Workspaces and navigation:** Closers tile is live (admin and closer); the closer's menu is Closers, Onboarding, Settings; `/` sends a closer to `/closers` (landing page chosen as proposed).
- **Dashboard and player view:** `src/server/closers.ts`, `src/lib/closers.ts`, `src/components/closer-dashboard.tsx`, `closer-player-view.tsx`, routes under `/api/closers/players`. Pending Approvals includes Changes requested so the closer finds rows that need them. Amount Paid is shown as entered (not verified); the page says so.
- **Correction (step 5):** built as a new submission linked by `resubmitted_from` (migration `0012`), not an in-place edit with a version bump. The original drops out of the dashboard but stays in Player Approvals as Changes requested. The receipt and consent are given again.
- **Receipts:** closers do not get the receipt link (0026 stays as written).
- **Design system:** `Tabs` accept `disabled` and `hint` (used for Commissions).
- **Tests:** 5 new in `tests/closers.test.ts` (own rows only, admin sees all and filters, staff 403, signed-out 401, cross-site 403, tabs, counts, balances, search, correction rules, migration `0012`), plus updated hub, nav and account tests. 159 portal and 42 design-system tests pass; typecheck and lint are clean.
- **Checked in a browser** (local D1, preview tool, DOM readings only): closer lands on `/closers` with the right nav, tabs and rows and no other closer's row; player view and the "Edit and resubmit" link; the correction form opens prefilled, with consent unticked and the saved draft left alone; another closer's player is 404; Workspaces shows the Closers tile; admin sees the Closer column and filter; Users shows the column and User Details the line; no horizontal overflow at 390 px.
- **Not checked:** screenshots (none obtainable), dark mode, a full correction submitted from the browser (the route is tested), and migration `0012` on a copy of production data (the deploy applies it).
- **Update (plan 0037):** the player view's "Balance and follow-up" card was replaced by the Payments card (summary, payment history, installment schedule, Add payment); the installment schedule is no longer "Not tracked yet" there. Invoice status and onboarding progress still are.
- **Update (plan 0050):** the table described here moved to `/closers/players` (My Players, `src/components/closer-players.tsx`); `/closers` is now a dashboard of four counts and the latest registrations.
- **Update (plan 0053):** a closer also has **Player Approvals** (read only, their own submissions, in the Closers group after My Players) to follow a submission through approval and start Edit and resubmit on a returned one; My Players is unchanged, and receipts are still not on the player page (the closer opens their own receipt from Player Approvals).