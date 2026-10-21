# Goal: Reset user password to default

**Status:** Implemented locally. TypeScript, lint, and 33 tests pass; unauthenticated API requests return 401. Visual confirmation check blocked by browser preview timeouts.

Add an admin-only **Reset to default password** action in Manage Users using shared design-system components.

- Require confirmation showing the target user's name/email; provide **Cancel** and **Reset password** buttons.
- Reuse the existing default password; store its hash in the account table.
- Require password change at next sign-in and revoke the user's existing sessions.
- Enforce admin authorization and same-origin validation on the server; preserve role, hub access, and account status.
- Show loading, success, and error feedback; cancel leaves the account unchanged.

**Done when:** Confirmed resets allow login with the default password and force a password change; cancelled and unauthorized requests make no changes.
