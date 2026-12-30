# Users

Admin lists, searches, invites and edits portal accounts (admin, staff, closer).

## Sub-features

- `users-list` table: User, Role, Workspace access, Closer dashboard, Email address, Date added, Status.
- `users-search` `Search users` box (⌘K) filters the table.
- `users-invite` `+` → `Invite user` modal (also `/users/new`): a read-only `Password` field with a generated 16-character value, `Regenerate password`, `Copy password`, `Show password` (masked when it opens and in the result); the result keeps the password until `Done` (issue #900). No email is sent. Blur the password in evidence.
- `users-reset` row `…` → `Reset password` (Admin, Staff and Closer rows only): the same field in a modal, `Reset password` confirms, then the same password until `Done`.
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
