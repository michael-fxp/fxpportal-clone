# FUTXPERFORM Portal

One portal for every role. There are two roles, **Admin** and **Staff**. After sign-in, `/` is the dashboard inside a sidebar shell (the figures are sample data in `src/lib/dashboard-sample.ts`). The workspace chooser at `/workspaces` shows only the hubs the user can open; user management at `/users` is for admins. Sidebar items come from `src/lib/nav.ts` and are filtered by role and hub access; the Players, Assets, Requests, Partners, Messages and Settings items are placeholders until those pages exist.

Hub access is stored per user in `user_hub_access`, with the hub list defined in `src/lib/hubs.ts` (keep it in step with `migrations/0003_roles_hub_access.sql`). Admins always have every hub; new staff default to every hub. The session returns `user.hubs` so each hub app can enforce access; the portal does not gate hub routes yet.

## Local setup

1. Install Node 20.9+ and pnpm 10.
2. Copy `.env.example` to `.env.local`; configure `APP_URL`. Use `dotenvx` to encrypt staging/production environment files. Do not create `.dev.vars` for this app.
3. From the repository root run `pnpm install --frozen-lockfile`, then `pnpm --filter @fxp/portal db:migrate:local` and `pnpm dev:portal`.
4. Check the production-equivalent runtime with `pnpm preview:portal`; its `/api/health` endpoint must return `{ "ready": true }`.

## Players (GoHighLevel)

`/players` lists players from GHL (`POST /contacts/search`, server-side filters and paging; see `src/server/ghl.ts`, `src/lib/players.ts`). Needs `GHL_PRIVATE_TOKEN` and `GHL_LOCATION_ID` (Worker secrets when deployed; `.env.local` locally); optional `REQUIRED_CONTACT_TYPE` (default Customer). The token stays on the server. Access: admins and staff with the Player Management hub. Phase 1 is read-only.

## Local verification

Run these commands from the repository root after copying `.env.example` to `apps/portal/.env.local` and configuring local values:

```sh
pnpm install --frozen-lockfile
pnpm --filter @fxp/portal db:migrate:local
pnpm --filter @fxp/portal bootstrap:admin
pnpm typecheck && pnpm lint && pnpm test && pnpm build
pnpm --filter @fxp/design-system preview
```

`bootstrap:admin` prompts for the email, display name and a masked password when attached to a terminal. Its local-fixture stdin format is three newline-delimited fields (email, display name, password); it verifies the D1 account and its salted password hash before reporting success. Do not put real passwords in shell history, scripts, or committed files.

## Operations

- Apply reviewed additive migrations before each staging/production release: `wrangler d1 migrations apply <database> --env <staging|production>`.
- Generate binding types with `pnpm --filter @fxp/portal cf-typegen` after modifying `wrangler.jsonc`.
- Bootstrap is interactive and takes no password argument: `pnpm --filter @fxp/portal bootstrap:admin`. It also accepts protected local-fixture stdin only for automated local verification; use the interactive masked prompt for people.
- Authentication uses random opaque session tokens and needs no application-wide signing secret. `secrets:upload` emits an empty object; configure any future mail-provider secrets through dotenvx and Workers secrets.
- Revoke sessions by deleting session records for the affected account. The account-table migration requires matching application code; restore the database backup together with the old application for rollback.

## Security model

Only active admin users can query or mutate users. The API rechecks role/status on every request; role and hub-access changes delete sessions; the last active admin cannot be demoted or disabled.  Roles are limited to `admin` and `staff`; hub lists are validated on the server (known hubs only, at least one for staff).

## Invited accounts and the default password

Inviting a user creates the account with the shared default password (`src/server/default-password.ts`) and `must_change_password=1`; no email is sent. The invited user can sign in with it, but every signed-in page redirects to `/change-password` (same layout as sign-in; new password and confirmation only, since signing in already proved the default) and the admin APIs stay closed until they choose their own password. Later changes still ask for the current password. The default password then stops working; pending invitations still expire after 7 days or when revoked. Share the sign-in email and default password with the person yourself, and consider changing the default if it leaks.

## Email

No email transport is configured. Password reset and invitation delivery return 503 until a server-only delivery callback is supplied to `createAccountAuth`. They do not expose tokens or pretend an email was sent. Login/logout and existing accounts continue to work. Tests inject an in-memory delivery callback.

## Account-table authentication

`account` owns identity and `password_hash`. PBKDF2-SHA256 uses a fresh 16-byte salt and 600,000 iterations. The cookie contains a random 32-byte session token; D1 stores only its SHA-256 digest. Sessions expire after seven days and require an active, verified account. Password reset and invitations use single-use hashed tokens; public reset requests always return a generic result.

Migration `0002_account_auth.sql` preserves identity IDs and foreign keys, clears legacy sessions, and retains `legacy_credentials` for rollback. Existing PBKDF2-format credentials can be copied; incompatible legacy hashes require password reset through configured mail delivery. Never attempt to decrypt an old hash. Back up D1 before migration. No production database or Worker is changed by local migration commands.
