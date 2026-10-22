# FUTXPERFORM Portal

One portal for every role. There are two roles, **Admin** and **Staff**. After sign-in, `/` is the dashboard inside a sidebar shell (the figures are sample data in `src/lib/dashboard-sample.ts`). The workspace chooser at `/workspaces` shows only the hubs the user can open; user management at `/users` is for admins. Sidebar items come from `src/lib/nav.ts` and are filtered by role and hub access; the Players, Assets, Requests, Partners, Messages and Settings items are placeholders until those pages exist.

Hub access is stored per user in `user_hub_access`, with the hub list defined in `src/lib/hubs.ts` (keep it in step with `migrations/0003_roles_hub_access.sql`). Admins always have every hub; new staff default to every hub. The session returns `user.hubs` so each hub app can enforce access; the portal does not gate hub routes yet.

## Local setup

1. Install Node 20.9+ and pnpm 10.
2. Settings live in the committed, dotenvx-encrypted `.env` (see Environment below). Ask for the private key (`.env.keys`) or generate your own `.env` from `.env.example` and run `pnpm env:encrypt`. Do not create `.dev.vars` for this app.
3. From the repository root run `pnpm install --frozen-lockfile`, then `pnpm --filter @fxp/portal db:migrate:local` and `pnpm dev:portal`.
4. Check the production-equivalent runtime with `pnpm preview:portal`; its `/api/health` endpoint must return `{ "ready": true }`.

## Environment (dotenvx)

Everything except one secret lives in `apps/portal/.env`, committed with every value **encrypted** by dotenvx. The only secret kept out of the repo is the private key.

- **Local:** the key is in `.env.keys` (gitignored). `dev`, `build`, `preview` and `deploy` run through `dotenvx run -f .env`, which decrypts for you.
- **Cloudflare:** put the key in the Worker runtime secrets: `pnpm secrets:upload` (or `pnpm secrets:upload --env production`) pipes `DOTENV_PRIVATE_KEY` from `.env.keys` to `wrangler secret put`; it is never printed. At build, `next.config.ts` embeds the ciphertext from `.env` in the server bundle; at runtime `src/server/runtime-env.ts` opens each value with `DOTENV_PRIVATE_KEY` (same ECIES scheme dotenvx uses). Without the key, encrypted settings are unreadable and Players shows "not configured".
- **Order of lookup:** Worker binding or secret, then process environment, then the embedded `.env`. Production has no runtime variables: `APP_URL` (the https workers.dev address) and `BUSINESS_TIME_ZONE` come from the encrypted `.env`. Local runs keep the top-level `vars` in `wrangler.jsonc` (`APP_URL=http://localhost:3000`), which win over `.env` there.
- **Changing a value:** edit `.env` (plain text for the new line), run `pnpm env:encrypt`, commit. Rotating the key: `dotenvx rotate -f .env`, then `pnpm secrets:upload` again.
- Delete any old plaintext `.env.local`; Next.js still loads it and it would shadow `.env`.

## Players (GoHighLevel)

`/players` lists players from GHL (`POST /contacts/search`, server-side filters and paging; see `src/server/ghl.ts`, `src/lib/players.ts`). Needs `GHL_PRIVATE_TOKEN` and `GHL_LOCATION_ID` (in the encrypted `.env`); optional `REQUIRED_CONTACT_TYPE` (default Customer). The token stays on the server. Access: admins and staff with the Player Management hub.

### Player actions (complete, pause, unpause, renew)

The Actions column acts per tab: Active has mark complete and pause, Paused has unpause, Completed has renew (Onboarding has none yet). `POST /api/players/[id]/workflow` takes `{ action, reason? }` and needs a session with the hub, a same-origin request, and the live GHL contact to meet the precondition (otherwise 409): complete and pause need the `shortlist_completed` tag, unpause needs the player paused, renew needs `program_completed`. Pause requires a reason (1 to 1000 characters, else 400).

- **GHL writes:** complete adds `program_completed` and removes `program_paused`; pause adds the `program_paused` tag then sets Program Status to "Pause"; unpause removes the tag and clears Program Status; renew removes `program_completed`. Tags go first, then the field. Calls time out after 10 s and retry on 429/5xx; the client only gets a generic error, details are logged. The facet and count caches are cleared after each action.
- **D1:** migration `0006_player_pause.sql` adds `player_pause` (contact ID, reason, start and resume times, acting accounts), one open row per paused contact. It is written only after GHL succeeds, serves as the pause history, and its reason shows as a tooltip on Paused rows (players paused directly in GHL have none). Each action also adds an `audit_events` row (`player.<action>`; the acting account is stored in both account columns and the contact ID is in the metadata).
- **Tests** mock `fetch`, so nothing touches GHL; test only against a single live contact before enabling widely, because tag changes can trigger GHL automations.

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
- Authentication uses random opaque session tokens and needs no application-wide signing secret. `secrets:upload` uploads only the dotenvx private key; put any future mail-provider secrets in the encrypted `.env`.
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

### Settings password changes

`/settings` is available to signed-in users after their required first password change. The shared-component card accepts only New password and Confirm password. Its session-protected, same-origin endpoint validates matching passwords (8–256 characters, excluding the default password), hashes the new password, revokes other sessions, and retains the current session. Successful saves clear both fields.

### Admin password reset

Manage Users → row actions → **Reset to default password** opens a confirmation with the user’s name and email. Cancel sends no reset request. Confirming resets the stored password hash, requires a change at next sign-in, revokes all sessions and outstanding reset tokens, and records an audit event. The endpoint requires an active admin who has completed their own password change and a same-origin request. Roles, hub access, status, and invitation expiry stay unchanged.

### Sign-in history

Settings shows the current user’s login history with location, browser/OS, IP address, relative/exact time, and success/failure status. Filters cover 1 hour, 24 hours, 7 days, and 30 days; results are newest first with 25 rows per page by default and a rows-per-page dropdown. Migration `0005_sign_in_sessions.sql` adds history separate from authentication sessions. Login records successes, failures, and rate-limited attempts; unknown accounts have no account ID. No passwords or session tokens are stored. Location uses Cloudflare request context, and IP uses its connecting-IP header only when that context exists; unavailable values show Unknown. Existing history is not backfilled. Storage failures log a generic event without changing the login response.

### Appearance

Settings → Appearance offers Light, Dark, and System (default). The preference is stored per browser in the `fxp_theme` cookie for one year. The server reads explicit preferences and a head initializer resolves System before first paint. System mode follows OS appearance changes. Shared theme tokens cover the signed-in shell, dashboard, forms, tables, menus, and dialogs.
