# Plan: Read-only Player Approvals for closers

Lets a closer open **Player Approvals** to follow their own submissions through approval: the same queue and review pages the admins use, scoped to the submissions the closer onboarded, with every decision control hidden and refused. It appears in the closer's sidebar, in the Closers group.

Status: built and deployed, 28 Oct 2026 (commit 14d1e31, GitHub run 40657643802: deploy-portal succeeded in 76 s, engine job skipped; checked on production as closer and admin); decisions made (see **Decisions**), deviations in **As built**. Builds on `0018`, `0031`, `0039`, `0042` and `0051`.

```mermaid
flowchart LR
  Closer["Closer"] -->|"sidebar: Closers > Player Approvals"| Queue["/player-approvals<br/>own submissions only"]
  Queue --> Review["/player-approvals/&lt;id&gt;<br/>read only"]
  Queue -->|"Changes requested row"| Resub["Edit and resubmit<br/>/closers/onboarding?from=&lt;id&gt;"]
  Review -. "no Approve, Reject, Request changes,<br/>Verify, Edit price" .-> X["hidden and refused (403)"]
  Admin["Admin / Player Approver"] --> Queue
```

## Current state (from the code)

- The queue (`/player-approvals`), the review page (`/player-approvals/<id>`) and `/api/player-approvals` (list, detail, receipt, decision) are gated by `canView(user)` (active admin); the decision needs `canDecide` (the Player Approver flag) and the receipt `canViewReceipt` (admins). A closer gets 403 (`tests/closer-access.test.ts`, `e2e/10-access.spec.ts`).
- A closer already sees their own players, status and balance in **My Players**, and a rejection or change request with its reason on the player page, with **Edit and resubmit** for a returned submission.
- The queue lists every submission with status tabs, counts and the nine columns of `0039`/`0042`; the review page shows the application, the Payments card (Verify and Edit price are admin-only actions) and the decision history. The layout's pending badge is computed only when `canView` is true.

## Design

1. **Who may look.** A new `canViewApprovals(user)` (active admin, or active closer past the default password) opens the queue pages and the list, detail and receipt API routes. `canView` stays admin-only for everything else (decisions, the pending badge, the user admin), so no other check widens.
2. **Scope.** For a closer every query adds `submitted_by_user_id = <the closer>`: the list, the tab **counts**, the detail, and the receipt. Another closer's submission answers **404**, as the Closer Dashboard API does. The search box and paging work inside that scope. The approver names and the "Player Approver" banner are not sent to a closer.
3. **Read only, enforced twice.** The decision route stays refused for closers (403: only the Player Approver can decide); the review page shows no Approve, Reject or Request changes, and a short note instead: "Read only. The approver decides; the reason appears here." The Payments card (`review` variant) already offers Verify and Edit price to admins only (`0037`, `0049`); a closer sees the figures and the history. A test covers each write route returning 403 for a closer.
4. **What a closer sees on the review page** (decided): everything, read only: the application, the payments and their history, the receipt they uploaded, and the decision history with the approver's reason.
5. **Table** (decided): the same columns as the admin queue (the closer name is not a column there). The Action menu (`0042`) has **View details**, **View proof of payment** (their own receipt) and, on a **Changes requested** row that has not been replaced, **Edit and resubmit** (to `/closers/onboarding?from=<id>`), using the same "not already replaced" rule as My Players.
6. **Sidebar** (decided): **Player Approvals** is a fourth item after My Players in the Closers group for closers as well as admins, with **no pending badge** for closers (the layout passes the count to admins only). Staff do not see it.
7. **Unchanged:** the decision flow, the approver emails, Approved Players (admin only), the dashboard, My Players and every admin permission.
8. **Care points:** every approvals query for a closer must carry the owner filter (list, counts, detail, receipt, and the `waitUntil`-free paths); a closer must not learn another closer's players through counts or search; the page must not call admin-only endpoints (approvers list); the `10-access` spec and `closer-access` test, which expect a 403, change to the new rule.

## Todo

- [x] `lib/player-approvals.ts`: `canViewApprovals`; `server/player-approvals.ts`: owner filter in the list, counts, detail and receipt routes for closers, approvers omitted for closers (+ API tests: own rows only, counts scoped, another closer's id 404, receipt own and others, decision 403, verify and price routes 403, admins unchanged).
- [x] Pages: `/player-approvals` and `/player-approvals/<id>` open for closers; `PlayerApprovalsPage` and the review page hide the approver banner and decision buttons and show the read-only note; the Action menu items per role, with **Edit and resubmit** (+ markup tests).
- [x] `nav.ts`: Player Approvals visible to closers in the Closers group; no badge for them; update `tests/dashboard.test.ts`.
- [x] Update the tests and specs that expected the refusal: `tests/closer-access.test.ts`, `e2e/10-access.spec.ts`, and `e2e/70-approval.spec.ts` (the "closer cannot open the queue" test); add read-only specs: a closer sees the item, only their own rows, no decision buttons (never click a decision; no production writes).
- [x] Look at it in a browser (a temporary harness with the real components, no production) as a closer and as an admin, light and dark, 1440 px and a phone width, with rows in each status.
- [x] Docs: portal README (approvals access), notes in `0018`, `0031` and `0051`, `PLAN_STATUS.md` row. `pnpm run check`; deploy through the normal push.

**Done when:** a closer can open Player Approvals from the Closers group, sees only their own submissions with the right counts, can open the read-only review page and their receipt, can start Edit and resubmit on a returned one, cannot decide, verify or edit a price (403), and another closer's submission answers 404; admins see no change; and the tests, typecheck and lint pass.

## Decisions (made 28 Oct 2026)

| Question | Decision | Why |
|---|---|---|
| How it is provided | The same pages, scoped and read-only | One set of pages to maintain; the API already carries the permission checks |
| Detail | Everything, read only, including payments, their receipt and the decision history | The closer sees what the admin saw and why a decision was made |
| Sidebar | Player Approvals in the Closers group, no pending badge | The badge is the admins' work queue |
| Table | Same columns; Action menu with View details, View proof of payment and Edit and resubmit | Matches the admin queue, adds the closer's next step |

## To confirm

- Nothing open.

## As built (28 Oct 2026)

- **Gate.** `canViewApprovals` in `lib/player-approvals.ts` reuses `canUseCloserDashboard` (active, past the default password, admin or closer). `canViewReceipt` is now `canViewApprovals`; for a closer it is only ever true for their own submission because of the owner filter. `canDecide` and `canView` are unchanged. In `server/player-approvals.ts` `gate` returns an `owner`: undefined for an admin, the account id for anyone else, so any other role that ever passed the gate would start out scoped.
- **Owner filter.** In the list rows, the total, the tab counts, the repeat-count subquery, the detail, the detail's repeats list and the receipt. The decision and the sidebar count stay admin-only paths. Every `SELECT` in the file was checked.
- **Row flag.** `canResubmit` is on the row for closers only (absent for admins, so the admin payload is unchanged): Changes requested and no row with `resubmitted_from` pointing at it.
- **Deviation, approver names.** Besides the approvers list and banner, a closer is also sent no approver name in the decision history (it shows "Approver"), `reviewer` is null, and the GHL "no Parent Email field" check is skipped for them (it only matters to the approval and needs a GHL call). Reading the plan's "approver names are not sent to a closer" literally, and as the Closer Dashboard does. The approver's reason is shown.
- **Deviation, API shape.** The list and detail answers leave out `approvers` and `approverConfigured` for a closer; the detail carries `readOnly: true` for them (the page uses it for the note). The queue page gets `readOnly` as a prop from the server page instead of reading it from the list answer, so there is no flash of the admin subtitle.
- **Review page.** The status card's decision area moved into an exported `DecisionControls` (read-only note for a closer, the explanation for a non-approver admin, the three buttons for the approver) so it is testable as markup. The Payments card's review note now reads "Reported payments stay provisional until an admin verifies them against the actual payment." for non-admins (the original sentence told the reader to verify). Not in the plan.
- **Sidebar.** `nav.ts`: Player Approvals lists the closer role and is no longer `adminOnly`; `buildNav` counts the badge for admins only, so the layout rule is also enforced in the function.
- **Tests.** API (own rows, counts, search, paging, repeat count, another closer's id 404 for detail and receipt with the same body as a missing id, own receipt, decision 403 incl. flagged, verify, price and schedule-approval 403 from the review page, admins and a non-approver admin unchanged), route level through the real Next handlers with a real session (`closer-access.test.ts`), markup (menu items per role, read-only note, no buttons, Payments card for a closer), nav and the gate functions. `e2e/10-access.spec.ts`, `e2e/70-approval.spec.ts` updated; new `e2e/75-closer-approval.spec.ts` (read only, fixme until `E2E_CLOSER_APPROVALS=1`, named so the mobile project skips it). The e2e specs were typechecked and linted, not run.
- **Looked at in a browser** (a temporary Vite page with the real portal shell, queue and review components, a stubbed `fetch`, nothing from production; 1440 px and 390 px; light and dark; closer and admin; rows in each status): the closer's menu is Dashboard, Onboard Player, My Players, Player Approvals, Settings with no badge; the queue has no banner and the tabs show the closer's own counts; the Action menu shows Edit and resubmit only on the returned, not-replaced row; the review page shows the note, the receipt, the Payments card without Verify, Edit price or Add payment, and the decision with "Approver"; the admin sees the banner, the badge, the buttons and Verify as before. Nothing odd that this change caused. Pre-existing: the "Action" header is clipped at the right edge of the table card at 1440 px and the Action menu overlaps the paging row, for admins too. The harness and its files were removed.
- **Not verified:** the real Next server and the deployed Worker (the route handlers are exercised through the real route modules with a real session and local D1, not through `next dev`), the Playwright specs, the receipt image for a closer in a real browser (the harness served a stand-in file).

**Checked on production (28 Oct 2026, read only except one refused write):** a closer's menu has Player Approvals as the fourth item; `/player-approvals` opens for them with the four tabs scoped to their own submissions (3 pending, none else) and no approver banner; the list and detail answers carry no `approvers`; the detail says `canDecide: false, readOnly: true`; a decision POST answers 403 and an unknown id 404; no console errors. The admin's list is unchanged (4 pending, 1 rejected, approvers present).
