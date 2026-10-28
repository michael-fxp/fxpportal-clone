# Plan: Player Approvals Action menu

Combines the two "View" controls of the Player Approvals queue (`/player-approvals`) into one **Action** dropdown menu per row: **View details** (the review page) and **View proof of payment** (the receipt viewer). The separate **Proof of payment** column goes away.

Status: built, 28 Oct 2026 (not committed, not deployed); decisions made (see **Decisions**). See **As built**. Changes the queue columns set by `0039`.

```mermaid
flowchart LR
  Row["Queue row"] --> Menu["Action menu (···)"]
  Menu -->|"View details"| Review["/player-approvals/&lt;id&gt;<br/>review page"]
  Menu -->|"View proof of payment"| Viewer["FileViewerModal<br/>receipt, closes in place"]
  Menu -.->|"no receipt"| Off["item disabled"]
```

## Current state (from the code)

- `approvalColumns` in `src/components/player-approvals-page.tsx` has nine columns. **Proof of payment** is an outline **View** button (opens `FileViewerModal`; shows "None" when the row has no receipt). **Action** is a **View** link to `/player-approvals/<id>`.
- At 1440 px the table is wider than the window: Submission date, Status and Action only show after scrolling sideways (seen in the `0039` demo video).
- The design system already has `ActionMenu` (the `···` button, keyboard support, flips above the row near the bottom). The Users table uses it: `{ label, onSelect, tone?, disabled? }`. The queue does not.

## Design

1. **One Action column.** Remove the **Proof of payment** column. Keep the **Action** column and its visible header; its cell becomes `<ActionMenu label="Actions for <player>" items=[…] />`. Eight columns instead of nine.
2. **Items, in this order:** **View details** (`router.push("/player-approvals/<id>")`) and **View proof of payment** (`setProof(row)`, the same viewer and the same admin-only receipt as today). A row with no receipt keeps the item, **disabled**, so every menu has the same shape and the "None" text is not needed.
3. **No design-system change.** `ActionMenu` is used as it is; the queue's search, tabs, paging and `FileViewerModal` stay.
4. **Unchanged:** who sees what (only admins open the queue; only they get a receipt on a row), the review page, the decision buttons, the API and the database. No migration.

## Todo

- [x] `player-approvals-page.tsx`: drop the `proof` column, put `ActionMenu` in the `view` column (rename its key to `actions`), keep `onProof` for the menu item and add `useRouter` for **View details**.
- [x] `tests/approval-ui.test.ts`: the column list loses "Proof of payment"; replace the proof-button markup check with one for the menu trigger (`aria-label="Actions for Ada Lovelace"`, `aria-haspopup="menu"`, menu closed on first render). The menu items need a click, so they are covered by Playwright.
- [x] `e2e/70-approval.spec.ts` (still skipped until `E2E_APPROVAL=1`): headers without "Proof of payment"; the proof test and the three places that click the **View** link (and the approved-tab link) now open the row's menu and pick the item. Add a small helper `openRowMenu(row, item)` in `e2e/support/page.ts`; add a check that a row with a receipt enables **View proof of payment** and that **Escape** closes the menu.
- [x] (rendered harness, not the real portal) Look at it in a browser at 1440×900 and at a phone width: the menu opens, flips above the last row, closes on Escape and outside click, the viewer opens and closes, **View details** lands on the review page.
- [x] Docs: `apps/portal/README.md` (queue columns), a "changed by `0042`" line under item 4 of `0039`, and a `PLAN_STATUS.md` row.
- [ ] `pnpm run check` passed; the deploy through the normal push (`0041`) is not done yet.

**Done when:** every queue row has one **Action** menu with **View details** and **View proof of payment**, the proof column is gone, both items work as the old controls did, and the tests, typecheck and lint pass.

## Decisions (made 28 Oct 2026)

| Question | Decision | Why |
|---|---|---|
| Open in a new tab | **View details** is a button item (`router.push`); no `href` on `ActionMenuItem` | Same as the Users table; no design-system change. Open in a new tab stops working for this action |
| Row without a receipt | **View proof of payment** stays in the menu, **disabled** | Every menu has the same shape; the "None" text is not needed |

## To confirm

- Nothing open.

## As built

- `player-approvals-page.tsx`: the `proof` column is gone; the last column (key `actions`, header **Action**) renders `ActionMenu` labelled `Actions for <name or email>`. The items come from a new exported pure function `rowMenuItems(row, onDetails, onProof)`: **View details** (the page calls `router.push` from `next/navigation`) and **View proof of payment** (`setProof(row)`, disabled without `row.receipt`). `approvalColumns` now takes `(onDetails, onProof)`.
- `tests/approval-ui.test.ts`: column headers and keys, the closed trigger (`aria-label`, `aria-haspopup="menu"`, `aria-expanded="false"`, no menu markup, the email as the label without a name) and `rowMenuItems` (order, enabled state with and without a receipt, callbacks).
- `e2e/70-approval.spec.ts` and `e2e/support/page.ts`: helpers `rowMenuTrigger(row)` and `openRowMenu(row, item)` (opens the menu and clicks the item); the headers check also asserts no "Proof of payment"; a new test checks the menu items, that the proof item is enabled for the row with a receipt and that Escape closes the menu and returns focus; the proof test, the three review-page tests and the approved-tab test use `openRowMenu`. `10-access` and `50-admin` only visit `/player-approvals` and needed no change. The spec stays skipped without `E2E_APPROVAL=1` and was not run.
- Checked: `pnpm run check` passes (typecheck, lint, tests). The queue was also rendered in Chromium through a throwaway Vite harness (the real columns and design system with fake rows, `router.push` stubbed, outside the repo) at 1440×900 and 390×844: the Action column is visible without sideways scrolling at 1440, the menu opens, flips above the last row in a 600 px high window, closes on Escape (focus back on the button) and on an outside click, the receipt viewer opens and closes, **View details** is called, and a row without a receipt shows the proof item disabled. The real page was not opened (it needs a signed-in admin and the D1 data).
- Deviations: none from the plan. Not covered: the real `router.push` navigation to the review page and an open in a new tab, which no longer works for this action (decided).
