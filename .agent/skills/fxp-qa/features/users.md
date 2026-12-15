# Users

Admin lists, searches, invites and edits portal accounts (admin, staff, closer).

## Sub-features

- `users-list` table: User, Role, Workspace access, Closer dashboard, Email address, Date added, Status.
- `users-search` `Search users` box (⌘K) filters the table.
- `users-invite` `+` → `/users/new` `Invite user` (sends mail: invite email not delivered in no-key mode).
- `users-edit` row `…` → `/users/[id]`, role and hubs (`MANAGED_ROLES`: admin, staff, closer).

## How to get to it (user POV)

- Sidebar `Users` (admin, Administration hub), or `/users`.

## Driving it with Playwright (`users-list` proven)

Preconditions: signed in as admin.

- **List.** `page.goto("http://localhost:3000/users")`. `GET /api/users?...` 200; row `QA Admin`, role `Admin`, `All workspaces`, status `Active`; footer `Showing 1–1 of 1 user` on a fresh DB.
- **Proof.** Screenshot of the table; `getByText(<admin email>)` count ≥ 1.

## Gotchas

- Table shows real emails on a non-fresh DB: `--blur "table td"` or blur in the walk before capture.
- Player accounts are not created here; they come from approving a registration.
