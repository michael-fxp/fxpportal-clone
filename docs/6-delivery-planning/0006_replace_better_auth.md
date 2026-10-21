# Replace Better Auth

Status: account-table authentication implemented and migrated locally. Production migration and legacy-storage retirement remain pending. All three clarification choices confirmed.

## Decisions

- One consolidated `account` table for identity and credentials; no separate `users` table.

- Store credentials directly in D1 `account` using salted PBKDF2-SHA256 hashes, not reversible encryption.
- Preserve existing accounts and compatible password hashes; require password reset only for incompatible credentials.
- Replace Better Auth with D1-backed opaque sessions, admin invitations and password reset.

## Implementation

1. **Inventory and runtime check.** Trace Better Auth imports, API calls, SQL, cookies, bootstrap scripts, environment declarations and deployment configuration. Benchmark PBKDF2 in actual Workers preview with the pinned runtime. Select a work factor meeting current password-storage guidance within supported runtime/CPU limits; do not silently lower security to fit. Record algorithm, salt, iterations and encoding in a versioned hash format.
2. **Consolidate into `account`.** Add a new versioned SQL migration; do not rewrite applied `0001_identity.sql`. Replace Better Auth’s credential-only `account` structure with the application-owned `account` table containing identity, normalized unique email, name, role, status, verification state, timestamps, nullable `password_hash` and password-reset-required state. Preserve existing `user.id` values as the consolidated account IDs. Stage the old credential rows under a temporary legacy table before creating the new structure; join them by their existing `userId`, verify credential uniqueness and copy compatible hashes. Never treat incompatible hashes as PBKDF2 or hash an existing hash. Preserve accounts with incompatible credentials and require reset. Rebuild foreign keys for profiles, invitations, audit events, sessions and tokens to reference `account(id)`; validate row counts, uniqueness and `foreign_key_check` on a database copy. Do not create a `users` table. If one exists in another environment, reconcile its records before removing it.
3. **Replace authentication.** Implement server-only hash/verify, login/logout and session lookup. Generate high-entropy opaque session tokens; keep only token hashes in D1 and use expiring HttpOnly cookies with Secure in HTTPS and appropriate SameSite. Enforce active status and current role on protected requests. Add origin/CSRF checks, throttling, generic credential errors and session revocation after password reset, role/status changes or logout.
4. **Restore account lifecycle.** Implement single-use, hashed, expiring invitation/reset tokens with atomic consumption, resend/revoke handling and the existing mail adapter. Admin invitation remains the only registration path. Preserve last-admin protection and under-16 guardian requirements. Invalidate old Better Auth sessions at cutover; everyone signs in again. Never return password hashes through user APIs, audit events or logs.
5. **Switch consumers.** Replace `getAuth()` and Better Auth session calls in layouts and user routes. Replace the catch-all auth handler with explicit application-owned endpoints; update login, logout, invitation and reset forms together. Update all identity SQL to use `account` and update session SQL and the admin bootstrap script. Keep the existing sign-in design and admin workflow.
6. **Remove dependencies and configuration.** Remove `better-auth`, its plugins/crypto imports, Next.js external-package entry and unused helpers/types; regenerate the pnpm lockfile through pnpm. Remove `BETTER_AUTH_SECRET` from env validation, `.env.example`, local dotenvx environments, Cloudflare types, upload helper, CI configuration and active documentation. Keep unrelated secrets. If replacement secrets are needed, manage them through dotenvx and Workers secrets. Remove deployed Better Auth secrets only after cutover verification and the rollback window.
7. **Verify and retire legacy storage.** Test login failures/success, cookie expiration, logout/revocation, disabled accounts, access boundaries, last-admin checks, invitations, reset replay/expiry and hash compatibility/reset-required cases. Test fresh databases and migrated fixtures in Workers preview; run typecheck, lint, tests and build. After backup and accepted cutover, drop the legacy `user`, temporary legacy credential table, any reconciled `users` table, `verification` and legacy session storage in a separate cleanup migration. Retain the consolidated `account` table and application-owned session/token tables, historical SQL and backup material needed for rollback.

## Completion

Credentials reside in `account.password_hash`; no active Better Auth dependency, imports, cookies or configuration remain. Existing identities and relationships survive migration. Login, opaque sessions, invitations and reset work in Workers. Preserve backups and record that database rollback requires a matching application version; cleanup waits until rollback is no longer required.

Local implementation: `0002_account_auth.sql` preserves IDs/relationships, retains `legacy_credentials` for rollback, clears legacy sessions and creates hashed token/rate-limit storage. Local seed credentials were verified before rehashing. Tests cover migration, authentication, session revocation and reset/invitation reuse. No production deployment or remote secret changes performed.

References: [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [Cloudflare Web Crypto](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/).
