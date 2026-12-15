# Approvals

Admin reviews submitted players and approves or rejects them; approval creates the player account.

## Sub-features

- `approvals-list` views tabs (`Approvals views`) on `/approvals`.
- `approvals-detail` `/approvals/[id]`.
- `approvals-report` `/approvals/report`.

## How to get to it (user POV)

- Sidebar Players → `Approvals`, or `/approvals`.

## Driving it with Playwright (unproven)

Preconditions: signed in as admin; at least one submission (see onboarding.md or a `verify:*-seed` script).

- **List.** `page.goto("http://localhost:3000/approvals")`; tablist `Approvals views` visible.
- **Proof.** Screenshot of list and detail; after approve, reload shows new state.

## Gotchas

- Fresh DB: empty list. An empty-state screenshot is not proof of approve/reject.
- Approve sends mail and may write GHL: key mode → do not approve.
