# Goal: Settings change password

**Status:** Implemented locally. TypeScript, lint, and 33 tests pass; Settings card verified in browser.

Allow signed-in users to change their password from a Settings card built with shared design-system components.

- Two fields only: **New password** and **Confirm password**.
- Add **Change password** button, loading state, and success/error feedback.
- Require matching passwords and enforce the existing password policy on the server.
- Update the signed-in account using existing password hashing; require a valid session and same-origin request.
- Revoke other sessions after success; keep the current session and clear both fields.

**Done when:** Settings is accessible, valid changes work, invalid inputs are rejected, and the new password works at login.
