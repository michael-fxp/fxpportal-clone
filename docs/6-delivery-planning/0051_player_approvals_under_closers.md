# Plan: Player Approvals under the Closers group

Moves the **Player Approvals** item of the admin sidebar into the **Closers** group (the collapsible group of `0050`), after My Players. Only the menu changes: the pages, addresses and API stay where they are.

Status: built and deployed, 28 Oct 2026 (commit 083c0e0, GitHub run 40650057453: deploy-portal succeeded in 77 s, engine job skipped; checked on production as admin and closer); decisions made (see **Decisions**), deviations in **As built**.

```mermaid
flowchart TB
  subgraph Today["Admin sidebar today"]
    D0["Dashboard"]
    subgraph C0["Closers (collapsible)"]
      C0a["Dashboard · Onboard Player · My Players"]
    end
    subgraph M0["main group"]
      M0a["Player Approvals (badge) · Approved Players · Assets …"]
    end
  end
  subgraph Next["After"]
    D1["Dashboard"]
    subgraph C1["Closers (collapsible, badge on the heading while collapsed)"]
      C1a["Dashboard · Onboard Player · My Players · Player Approvals (badge)"]
    end
    subgraph M1["main group"]
      M1a["Approved Players · Assets …"]
    end
  end
  Today --> Next
```

## Current state (from the code)

- `src/lib/nav.ts`: the Closers group (`collapsible: true`, shown collapsible to admins only) holds Dashboard, Onboard Player and My Players. **Player Approvals** (`/player-approvals`, `adminOnly`, badge from `count: "pendingApprovals"`) is the first item of the main group, followed by Approved Players (`0038`), Assets, Requests, Partners and Messages.
- Closers never see Player Approvals (admin only); staff do not either.
- A collapsed `Closers` group hides its items, so a badge on an item inside it would be hidden too.
- The menu already lists the two items consecutively, so the flat order of the links does not change; only their grouping does.

## Design

1. **Menu.** Move the Player Approvals entry from the main group into the Closers group, directly after My Players. It stays `adminOnly` with the same icon, address (`/player-approvals`) and pending badge, so a closer's Closers group is unchanged and the group still indents it for admins.
2. **Approved Players stays top-level** (decided): it becomes the first item of the main group, still directly after Player Approvals in the flat order.
3. **Badge while collapsed** (decided): `SidebarGroup` (design system) shows the total of the numeric badges of its items on the group's toggle only while the group is collapsed; open, the number sits on the Player Approvals item as today. No portal change is needed for it; a group without badges shows nothing.
4. **Current page.** `/player-approvals` and its review pages `/player-approvals/<id>` light up the Player Approvals item (longest-prefix rule of `0050`), which also reopens the group if it was collapsed.
5. **Unchanged:** the page, the review pages, `/api/player-approvals`, the approver emails' links, the dashboard "Pending Approval" card and every permission. The breadcrumb stays Dashboard / Player Approvals. The go-to-page search keeps finding the item by name.
6. **Care points:** the badge shows when the count is above zero and is hidden at zero (as now); the collapsed total must not count text badges such as "Soon" (numbers only); the item must not appear in a closer's or staff's menu.

## Todo

- [x] `nav.ts`: move the entry into the Closers group after My Players; update the header comment.
- [x] `SidebarGroup`: collapsed badge (sum of numeric item badges) and its style (+ markup test: shown while collapsed, hidden when open, ignores text badges, absent without badges). The collapsed state is client state, so the test renders the closed state through a small exported helper.
- [x] `tests/dashboard.test.ts`: the Closers group of an admin holds the four items, Approved Players is in the next group, a closer and staff do not get Player Approvals; the badge tests keep passing.
- [x] `e2e/50-admin.spec.ts` (read only): Player Approvals sits inside the Closers group; collapsing the group shows the pending count on the heading when the count is above zero; the existing "Approved Players directly under Player Approvals" check still holds.
- [x] Look at it in a browser, light and dark, open and collapsed, with a count and with zero.
- [x] Docs: `0038` and `0050` notes, `PLAN_STATUS.md` row. `pnpm run check`; deploy through the normal push (not done yet).

**Done when:** an admin finds Player Approvals under the Closers group after My Players, with its badge on the item (open) or on the heading (collapsed); Approved Players is still the next link; closers and staff see no change; the tests, typecheck and lint pass.

## Decisions (made 28 Oct 2026)

| Question | Decision | Why |
|---|---|---|
| What moves | The sidebar item only; addresses, pages and API unchanged | No broken email links, bookmarks or API clients |
| Approved Players | Stays top-level | It is the result list for the whole portal, not a closers step |
| Badge while collapsed | Pending total on the Closers heading only while collapsed | The count is never hidden, and not shown twice |

## To confirm

- Nothing open.

## As built (28 Oct 2026)

Built as designed, with these differences and additions:

- **Menu.** `nav.ts` has Player Approvals as the fourth item of the Closers group (still `adminOnly`, same icon, address and `count: "pendingApprovals"`); Approved Players is the first item of the main group. A closer never gets it because `visible()` lets a closer see only items that list the closer role, and this one lists none; staff are excluded by `adminOnly`. The header comment says so.
- **Design system.** Two exports in `app-shell.tsx`: `closedBadgeTotal(items)` (sum of the numeric badges above zero; text badges such as "Soon" are ignored) and `SidebarGroupToggle` (the presentational toggle: title, badge, chevron), which `SidebarGroup` now renders. The total shows only while the group is closed, as `<span class="app-badge app-nav-toggle__badge">` between the title and the chevron. It is part of the button's accessible name ("Closers 3"), and `aria-expanded` is unchanged. Tests in `tests/sidebar-group.test.tsx` (closed shows the sum, open shows none on the toggle, text badges ignored, no badge or zero shows nothing).
- **Two additions the plan did not list.** (1) The toggle's accessible name now carries the count while collapsed, so `e2e/50-admin.spec.ts` finds it with a name pattern (`Closers` or `Closers <count>`) instead of the exact name `Closers`. (2) The indented items get `gap:8px;padding-inline:10px 8px` (`.app-nav-sub .app-nav-item`, `app.css`): in the 232 px sidebar, "Player Approvals" with its badge no longer fitted on one line under the 16px indent (it wrapped at one digit and again at two). The nested items' icons sit 2px nearer the edge than before.
- **Specs.** `tests/dashboard.test.ts`: the four-item group, Approved Players first of the next group, no Player Approvals for a closer or staff; the badge and flat-order tests are unchanged apart from the plan reference. `e2e/50-admin.spec.ts` (typechecked and linted, not run): the menu order check now ends at Player Approvals, a new test checks the item is inside the group and that, collapsed, the heading carries the pending count (skipped when it is zero; the count is hidden from the heading while open), and the collapse test uses the name pattern. No other spec assumed the old grouping (`10-access` lists a closer's menu, which is unchanged).
- **Looked at in a browser** (a temporary Vite page with the real `AppShell`, `SidebarNav` and CSS, 1280 px wide, nothing from production): light and dark, group open and collapsed, count 3 and zero (and a count of 12 for the width). Open: the badge sits on the Player Approvals item and not on the heading; collapsed with 3: red badge "3" before the chevron; zero: nothing on the heading, in both themes. The page and its files were removed.
- **Not verified:** the real portal (`next dev` or production), and the Playwright specs (not run).
- **Update (plan 0053):** the item is now also in a closer's Closers group (fourth, after My Players): `nav.ts` lists the closer role on it, no longer `adminOnly`, and `buildNav` gives the pending badge to admins only, so a closer never gets the count even if one is passed (the layout still counts only for admins). Staff still do not see it.