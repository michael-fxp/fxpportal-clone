# Plan: Move the portal from custom auth to Better Auth

Status: built and merged into `main` (#34, 8 Nov 2026), not deployed to production; the next production release carries it unless gated. Stages 1 to 4 done; Stage 5 onward waits on the owner. See **As built**.

Replace the custom session and sign-in code in `apps/portal` with open-source Better Auth at `/api/auth`, the owner's request. This reverses plan `0006`. Roles, under-16 guardian rules, last-admin checks, rate limits and sign-in history stay as they are.

Branch `feat/0081-better_auth_migration`. Size large. This PR ends at staging, and stays open and unmerged until the owner decides on production (Decision 13). No production key, plugin or cutover.

**Dependency:** the password-in-URL fix is a separate PR (#33), being done outside this plan. It isn't in this PR's scope. This plan leaves the sign-in and change-password forms unchanged, so the code doesn't conflict; only the version line and `PLAN_STATUS.md` do (see **As built**). Check at Stage 6 whether it has merged, and say so in the PR.

Marked **(unverified)**: read from package source or docs, or designed, and not run. Stage 1 tests these before anything else is built.

## Current state

Paths are under `apps/portal`. Read from the worktree on 7 Nov 2026.

- **Route:** `src/app/api/auth/[...all]/route.ts` already forwards to `createAccountAuth().handler`: get-session, sign-out, sign-in/email, change-password, settings/change-password, request-password-reset, reset-password.
- **Sessions:** cookie `fxp_session`, 7 days, fixed expiry. `session.token` holds a SHA-256 hash (`src/server/account-auth.ts`). Only that file reads the cookie.
- **Who may hold a session:** one SQL rule, `sessionAllowed`, checked on every request. Active and verified, or invited, on the default password, with an open invitation.
- **Passwords:** PBKDF2-SHA256, 100,000 iterations (`src/server/password.ts`). Its comment records that Workers WebCrypto rejects more. Not re-run for this plan.
- **Flows the library doesn't have:** default password (`src/server/reset-default-password.ts`), settings change without the current password, per-email and per-IP throttles (`auth_rate_limits`), player sign-in after activation, invited accounts.
- **Tokens:** reset and invite links are hashed in `auth_tokens` with an atomic batch claim. `src/server/player-invite.ts` writes `account`, `invitations` and `auth_tokens` directly.
- **Schema, `session`** (`migrations/0001_identity.sql`, never altered since): `id`, `expiresAt` TEXT, `token` TEXT UNIQUE, `createdAt`, `updatedAt` (TEXT, default `CURRENT_TIMESTAMP`), `ipAddress`, `userAgent`, `userId`. Custom code writes `expiresAt` as ISO and leaves the defaults, so two date formats exist in one row.
- **Schema, `verification`:** `id`, `identifier`, `value`, `expiresAt` TEXT, `createdAt`, `updatedAt`. No code in `src` or `scripts` reads or writes it.
- **Schema, `account`:** the former Better Auth `user` table (`0002`, rebuilt in `0018`), so identity columns keep Better Auth names. Roles CHECK: admin, staff, closer, player.
- **Schema, `legacy_credentials`:** the former Better Auth `account` table, same shape, still holding old hashes (`0002`).
- **Migrations:** the highest is `0022` on `main`, `origin/staging`, both `0076` branches and every other remote branch. `0020` and `0021` are on `staging` and the `0076` branches only. `0077` plans a migration with no number yet. So `0023` is free; check again before the migration is committed.
- **Staging data:** `scripts/staging-refresh.ts` replaces staging with a copy of production: accounts with password hashes, `legacy_credentials`, invitations, player data and receipts. Only `session`, `sign_in_sessions`, `auth_tokens`, `verification` and `auth_rate_limits` are left empty. It ran on 29 Oct 2026 (`0055`: 18 tables, 57 rows, 5 receipts, plus 253 search contacts by hand). So **staging holds real people's data**. It has no schedule: only `package.json` calls it, and no workflow does. `tests/` has no test for it, though `0055` mentions one.
- **Search contacts:** the 253 rows are real. `0055` records them as copied from `portal-search-engine-db-production`, which fills from GHL. Read on 7 Nov 2026, counts only: 253 `search_contact`, 11 `search_index_runs`.
- **Staging bucket:** `portal-files-staging` held 21 objects, 1.2 MB, on 7 Nov 2026. Only 5 were copied as receipts. Welcome PDFs and CV files are written there too, so treat every object as possibly real.
- **Staging GHL:** `.env.staging` holds the production GHL token and location, read-only (`0055`), and this stays (Decision 10). So staging shows real contacts live (14 files in `src` use it). `GHL_API_BASE` accepts loopback addresses only, so a stub can't serve deployed staging.
- **GHL read-only switch:** `ghl()` in `src/server/ghl.ts` skips every write when `GHL_READ_ONLY` is on, and `tests/ghl-read-only.test.ts` proves it. Absent means off, and `tests/env-files.test.ts` sees only the name, because the value is ciphertext. So today a staging file that lost the value would write to the production location.
- **Search copy:** `POST /api/search/seed` (admin session, same origin, 3 an hour; no button in `src/components`, despite `0055`) calls the engine's `/seed`, and its queue pages through GHL `POST /contacts/search`, the only GHL call the engine makes. It stores `id`, first name, last name, email and lowercase copies in `search_contact`, for contacts of `REQUIRED_CONTACT_TYPE`. `0055` copied the staging rows by hand, so this path has **not been run on staging (unverified)**. Staging has no cron, so the copy changes only on a seed.
- **Staging mail:** `RESEND_API_KEY` and `RESEND_MAIL_FROM` are in `.env.staging` by name, so mail is configured there and `.env.example` is out of date. Every send goes through `resendMailer` (`src/server/approval-notice.ts`), built only by `approvalMailer`, which refuses anything but `delivered@resend.dev` and its labels unless `APP_ENV` is exactly `production` (`src/lib/mail-guard.ts`; the list is fixed in code). It covers invites, payment links, CV mail and approver notices. Staff reset has no mailer: `src/server/auth.ts` passes no `deliverMail`.
- **Real addresses can reach `account`:** `inviteApprovedPlayer` inserts the `account` row **before** the mail guard refuses the invite. So approving a submission for a real contact leaves a real address in `account`, even though no mail goes out. Nothing stops a closer submitting a real contact picked from the suggestions.
- **Own contact:** `resolveOwnContact` needs the GHL contact's email to equal the account's. A seed player at `@example.test` can't link to a real contact, so the player side still can't load contact data on staging, even with GHL on.
- **Approvals on read-only:** `createContact` returns a made-up `skipped-<uuid>` ID, so an approval on staging stores that as the contact ID.
- **Video Highlights on staging:** staging runs the combined build, portal 0.3.31, carrying unmerged `0076`. Read from `d1_migrations` on 7 Nov 2026: `0020` and `0021` applied 5 Nov, `0022` applied 6 Nov, nothing newer. The `player_videos`, `player_video_files`, `player_video_events`, `player_cvs` and `player_cv_events` tables exist. `0020` and `0021` aren't on `main`.
- **e2e accounts:** `e2e/support/accounts.ts` reads sign-ins from the root `.env`; values already in the environment win. `playwright.config.ts` defaults to the production address. `e2e/support/identity.ts` writes `chpecson+pwtest-*@gmail.com`, a real inbox.
- **Staging access:** `0055` lists Cloudflare Access as the owner's open item. On 7 Nov 2026 an anonymous `GET /api/health` on the staging workers.dev address returned 200, not an Access redirect. One request, so it doesn't prove every path is open, but Access doesn't look to be on there.
- **Env:** by name only, `BETTER_AUTH_API_KEY` is in `.env.staging` (encrypted) and not `.env.production`. `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL` are in neither.
- **Environment name:** `APP_ENV` is set per block in `wrangler.jsonc`; `parseEnvironment` turns anything unknown into `local`. A build's target is `CLOUDFLARE_ENV`, and `next.config.ts` treats unset as production.
- **Release:** a merge deploys nothing. A published release applies D1 migrations, then deploys the Worker (`.github/workflows/deploy-production.yml`). Whatever is on `main` goes with the next release.
- **Footprint** (Brief, spot-checked): 37 files use `getAuth` or `server/auth`; 16 files in `src` and 3 in `scripts` query `account` or `session` directly.

### Plan 0002 and plan 0006

- `0006` lists decisions and states no reason for leaving Better Auth. Its explicit decisions include "keep only token hashes in D1".
- The `0002` defects came mostly from app code around the library: the route created users with role `user`, and the app's `onPasswordReset` callback activated accounts and threw after the password had changed. Later rechecks in `0002` show most were fixed while still on Better Auth. They don't prove the library unfit, but this design must not bring those patterns back.
- `0002` defect 4 used a `player_guardian` role that no longer exists. Today's activation doesn't read `player_profiles`: under-16 rules live in `src/server/guardian.ts` (plan `0073`), from the live GHL date of birth. Acceptance 11 tests today's rule and adds no new one.

### Better Auth Infrastructure (dash)

Read from the `@better-auth/infra` 0.4.27 npm tarball on 7 Nov 2026 (`dist/index.mjs`). Not run. Vendor behaviour, pricing and legal sufficiency are **(unverified)**.

- **Key:** `BETTER_AUTH_API_KEY` is only for `dash()`. The open-source library doesn't need it.
- **Outbound:** events go to `dash.better-auth.com` for sign-in, sign-out, session revoke and password change, with user ID, email, name, user agent, IP, city and country. A before hook also calls `kv.better-auth.com` on identification routes (1 s timeout, 2 retries). No documented way to redact. These start when the plugin is on, before anyone clicks Connect.
- **How `/dash/*` is gated.** 86 endpoints:
  - 81 use `jwtMiddleware`: a JWT signed by the vendor's published keys, at most 5 minutes old, whose `apiKeyHash` matches our key, with a one-time ID check unless newly issued. The key alone isn't enough; whoever the vendor issues a JWT for can act. No key configured means 401.
  - `/dash/validate` has the same check without the one-time ID.
  - `complete-invitation-social` needs a library session, then a vendor-checked invitation token.
  - **`accept-invitation`, `complete-invitation` and `complete-invitation-handoff` have no JWT.** They trust a token the vendor confirms. `accept-invitation` creates a session for an existing user by email, with no password.
- **What a vendor JWT can do on staging:**
  - Read: `list-users`, `export-users`, `user`, stats, and `execute-adapter` `findMany` on any library model, which includes `credential` password hashes and `session` tokens.
  - Write: `update-user`, `delete-user`, `set-password` (writes `credential`), `sessions/revoke*`, and `execute-adapter` `create` and `update`.
  - Refused without the admin plugin, which this plan doesn't add: `impersonate-user`, `create-user`, `ban-user`, `ban-many-users`, `unban-user`, `set-user-role`, `organization/update-member`.
  - These writes skip the portal's rules (last admin, audit, guardian). A result reached through the dashboard doesn't count as QA of those rules.
- **Database:** the plugin adds `user.lastActiveAt` only with `activityTracking.enabled`, and directory-sync tables only with `managedDirectorySync.enabled`. Both stay off, so it needs no migration.
- **Size:** `index.mjs` is 526 KB unminified, 788 KB unpacked in all. It also pulls `libphonenumber-js`, `@xmldom/xmldom`, `jose` and a pinned `better-call`.
- **How dash reaches the database** (read from `@better-auth/infra` 0.4.27 and current `@better-auth/core`, not run; Stage 1 tests it): every endpoint uses `ctx.context.adapter` or `internalAdapter`, with no raw SQL. `execute-adapter` passes `model` to the adapter, which throws for a model not in the library's schema, and output keeps only schema fields.
  - **Direct read:** only the library's models: `user` (`account`), `account` (`credential`), `session`, `verification`. Of these, only `account` could hold GHL-derived data, its name and email, and the staging guard keeps that made up.
  - **No direct read:** `search_contact` and `search_index_runs` are in the engine's own D1, which the portal Worker has no binding to. `onboarding_submissions`, `onboarding_decisions`, `payments`, `player_pause`, `player_cvs`, `player_videos`, `guardian_contacts`, `audit_events` and `legacy_credentials` aren't library models.
  - **Indirect read, everything:** a vendor JWT can `set-password` on `seed-admin`, or write `credential` through `execute-adapter`, then sign in. An admin session reads every real contact live from GHL, including date of birth, phone and parent email, plus the search copy. **So all GHL contacts on staging are reachable by whoever the vendor issues a JWT for.** This plan doesn't remove that.
- **Sign-in events:**
  - A success event carries the `account` row's name and email, so seed data only.
  - A **failed** sign-in event sends the email **as typed** (`trackEmailSignInAttempt`), and the plugin's email validation can send it to `kv.better-auth.com` if the vendor's policy is on. So a real address typed at staging's public sign-in would reach the vendor. The staging guard answers these before the library runs.
- **Mail through dash:** `/dash/send-verification-email` and `/dash/send-reset-password-email` use the library's mail callbacks, which this plan doesn't set. The vendor can send mail itself only to addresses it holds. Its `createEmailSender` belongs to Sentinel, which is out of scope.
- **Minors:** the vendor's policy says not directed at under-13s and its DPA doesn't mention minors. That's why production stays out of scope. On staging, the owner accepted the exposure without settling the question (Decision 12).

## Scope

**In**

- Better Auth core for sign-in, sign-out and sessions, on the existing `/api/auth` URLs.
- Additive migration `0023`, password carry-over. No dual-write.
- `getAuth()` wrapper that keeps the current `api.getSession` shape for its 37 callers, and that also serves `get-session`.
- `@better-auth/infra`, enabled only when `BETTER_AUTH_API_KEY` is present and the environment is staging.
- Wiping staging of the production copy, removing `staging:refresh`, made-up seed accounts, filling the search copy from GHL through the existing read-only seed, and a check that proves it (**Stage 5a**, **5b**, **Staging data rules**).
- Staging guards: read-only GHL forced by environment, and made-up addresses only for accounts, submissions and sign-in.
- `bootstrap-admin` and `verify/cv-seed` updated.
- Regression tests from `0002`, a cutover script, the runbook, README, `PLAN_STATUS.md`, version bump.

**Out**

- Merging this PR, a production release or cutover. This skill never does the last two, and the merge waits for the owner's production decision.
- The dash in production. No key and no plugin there.
- A new bulk importer from GHL into the portal database.
- Settling the legal question on the DPA and minors: unresolved, see Decision 12.
- Sentinel, SSO, 2FA, organizations, Better Auth email or SMS.
- `portal-search-engine` code and `welcome-pdf`. The engine's staging data and one new test are in. Its code and `.env.staging` don't change.
- The password-in-URL fix: separate PR, see **Dependency**.
- Real mail or GHL writes in any check.
- Fixing Cloudflare Access or the open `0055` review findings. See **Risks**; they're the owner's.
- Dropping `password_hash` or `legacy_credentials`: a later plan.

## Approach

Follows **Decisions**.

### Data, migration `0023`

- Better Auth `user` maps to the existing `account` table with `modelName`. No rename, no foreign-key rebuild.
- Better Auth `account` maps to a new table, `credential`, with the library's columns, a foreign key to `account(id)` ON DELETE CASCADE, a unique `(userId, providerId)` and index `idx_credential_user`. (`idx_account_user` is already taken by `legacy_credentials`.)
- Don't reuse `legacy_credentials`, though it has the right shape: its old hashes could revive old passwords.
- `session` and `verification` stay as they are. Stage 1 confirms the library reads the two date formats and the integer `emailVerified` **(unverified)**.
- Backfill: one `credential` row per account with a hash and `password_reset_required=0`, with `id='backfill:'||account.id`, `providerId='credential'`, `accountId=account.id`. A NULL hash or `password_reset_required=1` gets no row. Invited staff on the default password do get one.
- The migration clears nothing and drops nothing. Sessions are cleared by the cutover script.
- Comment in the migration: any later rebuild of `account` must stash `credential` too, as `0018` does for the others.

### Server

- `src/server/better-auth.ts`: builds the instance per request from the D1 binding **(unverified: direct binding, kysely dialect)**.
  - `baseURL` from `APP_URL`; `secret` from `envValue("BETTER_AUTH_SECRET")`. No `BETTER_AUTH_URL`.
  - Custom `password.hash` and `verify` from `password.ts`; `maxPasswordLength` 256.
  - Sign-up off. Cookie cache off. 7-day sessions with no sliding renewal. Built-in rate limiter off. Telemetry off, set explicitly.
  - No `role` or `status` as input fields, no admin plugin. The library never inserts accounts or changes roles.
- `src/server/auth.ts`: `getAuth()` keeps `{ handler, api: { getSession, requestPasswordReset, createUser, emailDeliveryAvailable } }`.
  - `getSession` asks Better Auth for the session, then runs the same `sessionAllowed` SQL and the hub query, and returns today's `{ user, session: { id, expiresAt } }`. The library's token never leaves the wrapper.
  - The rule stays in one place and applies on every request.
  - `GET /api/auth/get-session` answers from this wrapper, as it does today. The library's own `get-session` isn't reachable: it would return the raw token and skip `sessionAllowed`.
- `src/server/account-auth.ts`: shrinks to the custom flows.
- **Route order:** `get-session` goes to the wrapper. Other non-POST requests are 404. `requireSameOrigin` then runs on every POST **before** anything reaches the library or a custom handler. It's the same order as today's `handler`, and it isn't left to the library's own origin check.
- **Route allowlist:** `[...all]/route.ts` sends only `sign-in/email` and `sign-out` to Better Auth. The other known paths go to the custom handlers. Everything else is 404, so `sign-up/email`, `update-user`, `delete-user`, `change-email`, `set-password` and the like don't exist.
- **Dash routes, only when `dashEnabled()` is true:** `/dash/*` also goes to the library, and it alone skips `requireSameOrigin`, because the vendor's calls carry a foreign or missing `Origin` and its gate is the JWT. Whether the vendor calls from its server or the browser, and so whether CORS or `trustedOrigins` are needed, is **(unverified)**; the owner's Connect step in Stage 5c shows it. `accept-invitation`, `complete-invitation`, `complete-invitation-handoff` and `complete-invitation-social` stay 404: invites are custom, and the first of these signs people in with no password.
- **Sign-in:**
  - Before hook: email normalising and length checks, `login-ip` and `login-email` throttles.
  - `databaseHooks.session.create.before`: refuses accounts the rule refuses, with the same 401 and message as a wrong password.
  - After hook: `recordSignIn` for success and failure, and removes the session token from the JSON body.
  - `advanced.ipAddress` uses `cf-connecting-ip`.
- **Stays custom, same URLs and forms:** `change-password`, `settings/change-password`, `request-password-reset`, `reset-password`, default-password reset, `createUser`, `player-invite.ts`. They keep `requireSameOrigin`, the throttles and `auth_tokens`.
- **`setPassword` helper:** the one writer of passwords. It upserts or deletes the `credential` row and bumps `updatedAt`. No dual-write: it doesn't copy a new hash to `account.password_hash`, which stays frozen for rollback. Used by change-password, reset-password, default-password reset, `createUser`, the re-invite in `player-invite.ts`, `bootstrap-admin`, `verify/cv-seed`, the staging seed.
- **One exception:** a deliberate clear (the re-invite) also sets `account.password_hash` to NULL in the same batch. Otherwise the cutover script or a rollback would bring the old password back. A test fails if another file writes `password_hash`, or if anything writes a value to it.
- **Dash, `src/server/better-auth-dash.ts`:**
  - `dashEnabled({ appEnv, key })` is true only for `appEnv === "staging"` and a non-empty key. Unknown means off.
  - `dash()` gets the key explicitly, with `activityTracking` off.
  - Staging loads the package with `await import()` inside that check, so it isn't on the start-up path.
  - **Production never carries it:** `next.config.ts` aliases `@better-auth/infra` to a stub that throws, for any build whose target isn't staging. Unset `CLOUDFLARE_ENV` means production, so the default is safe. Two layers: the build has no code, and the runtime check refuses. Alias mechanism (Turbopack or webpack) is **(unverified)** until Stage 1.
  - Pin the version exactly.
- **Staging guards**, both no-ops outside staging:
  - `ghlConfig()`: read-only is on when `appEnvironment()` is `staging`, whatever `GHL_READ_ONLY` says. The setting stays in the file. This closes the gap that a test can't see an encrypted value.
  - `stagingEmailAllowed(environment, email)` in `src/lib/mail-guard.ts`: on staging, only `@example.test`. Called by `createUser`, `inviteApprovedPlayer` (before its insert), `handleOnboarding` (player and guardian email, before any row or R2 write), and `[...all]/route.ts` for `sign-in/email`, before the library runs, with the same 401 and message as a wrong password. A real contact can be found and viewed on staging, but not onboarded, invited or used to sign in.
- **Player sign-in after activation:** creates the session through the library's internal adapter and sets the signed cookie **(unverified)**.
- **Old cookie:** `fxp_session` is ignored and expired on the next sign-in or sign-out.

### Unchanged

`src/components/login-form.tsx`, `change-password-form.tsx`, `portal-shell.tsx` (sign-out already posts JSON), user pages, roles, hubs, `guardian.ts`, last-admin and last-approver checks, `sign_in_sessions`.

### Scripts and env

- **Remove `staging:refresh`:** delete `scripts/staging-refresh.ts` and the `package.json` command. Keep from `src/lib/staging-refresh.ts` only what the wipe reuses (`assertStagingTarget`, `parentFirst`, `referencesOf`, `countQuery`, `redact`), renamed `src/lib/staging-data.ts`. Update `0055` and the README: staging no longer holds a production copy.
- `scripts/staging-wipe.ts`, `staging-seed.ts` and `staging-check.ts`: see **Stage 5a** and **5b**. Each is a dry run by default, refuses any target but staging, and prints counts only.
- `scripts/auth-cutover.ts`: dry run by default, `--yes` to act, `--env`, prints counts only.
  - Creates a `credential`, on the backfill's rule, for an account with no row, and updates only a `backfill:` row whose `updatedAt = createdAt`, so nothing has touched it since the backfill. `setPassword` bumps `updatedAt` and gives new rows random IDs. This covers changes in the gap between migration and deploy.
  - It never overwrites a password set after cutover. Then it clears `session`. Safe to repeat. The dual-write is what used to make a blind re-sync safe, so a blind one would now undo new passwords.
- `.env.staging`: add `BETTER_AUTH_SECRET`, encrypted with dotenvx. Owner generates it. `BETTER_AUTH_API_KEY` stays, now read by `dash()`.
- `.env.production`: unchanged by this PR. If the owner later decides on Stage 7: `BETTER_AUTH_SECRET` only, new and different. Never the API key.
- GHL on staging: the token, location and `GHL_READ_ONLY` stay in both apps' files as they are (Decision 10). The engine has no `GHL_READ_ONLY`; it makes one read call only, and a new test holds it to that.
- `lib/env`, `.env.example`, `next.config.ts` externals: whatever Stage 1 shows the build needs.
- `e2e/support/identity.ts`: uses `pwtest-<run>@example.test` when the target is staging. Production runs are unchanged.

### Staging data rules

Replaces "made-up data only" (Decision 12).

**The wipe still removes:** copied production accounts, password hashes, `legacy_credentials`, sessions, invitations, player data, receipts and R2 objects.

**Stays made up:** every staff, QA and player account, and every submission, payment, guardian, CV and video row and file. No real person can sign in to staging.

**GHL data may enter only here:**

| Table | Database | GHL data | Path |
|---|---|---|---|
| `search_contact` | Engine | Contact ID, names, email | `POST /api/search/seed`, read-only. The bulk fill |
| `search_index_runs` | Engine | None, counts only | Same |
| `player_pause` | Portal | Contact ID only, plus the tester's reason | Player workflow action on a real contact, QA only. The GHL write is skipped |
| `audit_events` | Portal | Contact ID in `metadata_json`, plus that reason | Same action |
| `player_contacts` | Portal | Contact ID, names, email, status and the Players row snapshot (`list_json`) | Plan 0083's seed, import, import by email and sync, read-only on GHL. Owner decision, 10 Nov 2026 |
| `player_seed` | Portal | None (who applied the seed and when) | Plan 0083's seed. Same decision |
| `ghl_sync_runs` | Portal | None, counts and error codes only | Plan 0083's sync. Same decision |

**Seed is enough, no importer.** Nothing in the portal database is a bulk copy of GHL: the screens read GHL live, and the engine's table is the only stored copy. Filling portal tables from GHL would need new code, and would place real contacts in rows that seed accounts then act on. *Amended by plan 0083 (owner decision 3, 10 Nov 2026):* the Players tables above are the exception. Players reads D1, and on staging its rows come from GHL through plan 0083's seed, imports and sync, so a real contact appears in Players there only after the seed.

**Stays live-only, never stored:** Player Detail, tags, program status as GHL holds it, date of birth, phone and parent email, except what `player_contacts` stores. *Amended by plan 0084 (owner decision 3, 10 Nov 2026):* no longer live-only. `player_contacts.contact_json` stores every GHL contact field of each player (tags, Program Status, date of birth, phone, guardian and parent data on minors, passports, payments and closer notes) and `ghl_fields` the location's custom field list, on staging and production; Player Detail and Home read that copy. The legal question on minors below stays open. *Amended by plan 0083 (owner decision 3, 10 Nov 2026):* the Players list, its counts and facets, and each player's portal status are stored in `player_contacts` on staging too, with real data from GHL; `player_seed` and `ghl_sync_runs` may hold real data as well. The import, import by email, Sync now and the cron route run on staging (GHL stays read-only there), and `staging-check` leaves `player_contacts` unscanned. (PR A first kept these tables empty on staging, with the routes answering 403; that branch was removed.)

**Any other way in is a failure:** a hand copy of the production engine database, `staging:refresh` from an older checkout, or a real address in any other table. `staging-check` catches these.

**Testing with a real contact:** view and search are allowed. Workflow actions touch only the two rows above. Keep QA to what the change needs.

### Tests

Extend `tests/account-auth.test.ts`, `tests/ghl-read-only.test.ts`, `tests/mail-guard.test.ts`, the engine's `tests/ghl.test.ts`, and the 13 test files that sign in through `/api/auth`. New `tests/better-auth-regression.test.ts` holds the `0002` cases against local D1 in `workerd`. New `tests/better-auth-dash.test.ts` and `tests/staging-data.test.ts` hold the gate, wipe, guard and check cases. Playwright in `tests/` before commits and `pnpm run check` before push, as usual.

## Stages

Each stage is safe to stop after. Nothing reaches production before Stage 7.

| # | Stage | Who | Changes for users |
|---|---|---|---|
| 0 | Decisions made. Password-in-URL PR runs separately | Owner | No |
| 1 | Spike on a throwaway local build: go or no-go | Developer | No |
| 2 | Migration `0023`, `credential`, remove `staging:refresh` | Developer | No, additive |
| 3 | Better Auth core, wrapper, allowlist, `setPassword`, dash gate | Developer | Local only |
| 4 | Regression tests, cutover, wipe, seed and check scripts, docs, QA locally | Developer, QA | Local only |
| 5 prerequisite | **Workers Paid on the account that hosts staging** | **Owner only.** The Developer can't do it | Account-wide, production too |
| 5a | Wipe staging | **Human gate 2, a separate yes** | Staging data is gone |
| 5b | Deploy, seed, check, cutover script, fill the search copy from GHL, QA, benchmark | **Human gate 2**, QA | Staging sign-in again |
| 5c | Connect the dashboard | **Owner, or with the owner present** | No |
| 6 | PR review. **The PR stays open and unmerged** | **Human gate** | No |
| 7 | Production cutover. **Not planned**: only if the owner later decides on production | **Owner, outside this PR** | Everyone signs in again |
| 8 | Cleanup migration, once the owner closes rollback | Later plan | No |

**Stage 1 must show, in `workerd` with local D1:**

- Better Auth runs on the D1 binding; D1 transaction behaviour is known, and the `auth_tokens` batch claim still holds under two concurrent resets.
- An existing PBKDF2 hash signs in through a backfilled `credential`, including a 256-character password.
- Old-format and ISO dates, and integer `emailVerified`, read correctly.
- Disabling takes effect on the very next request. A database token without a valid signature doesn't authenticate.
- Custom-endpoint session creation works.
- Worker bundle size against the plan limit, and CPU per sign-in and per `getSession` against today's. Today's login is already 60 to 70 ms (`0078`).
- A production build has no `@better-auth/infra` code: the alias works, and the output contains no `dash.better-auth.com`. Record the size of the production build and of the staging build, so the package's cost is a number.
- With the plugin on, its hooks don't undo the token removal from the sign-in body or the `session.create.before` refusal, and sign-in time with its vendor calls stubbed is recorded.
- The adapter refuses models outside the library's schema and returns only schema fields, as read (Acceptance 41).

Any failure here stops the work and goes back to the owner with what was found.

**Stage 5 prerequisite: Workers Paid.** The owner upgrades the account before anything in 5a or 5b, about $5 a month (`0078`, check when paying). The Full-Stack Developer can't pay or change the plan. Gate 2 asks whether it's on and stops if it isn't. The upgrade is account-wide, so production gets it too. The Developer then confirms the login page no longer returns 1102 on staging.

**Stage 5a: wipe staging.** Destructive, and the deleted rows aren't kept. No backup export, since that would be another copy of real data. It needs **its own yes at gate 2**, separate from the deploy yes. In this order:

1. Confirm Workers Paid is on. Tell whoever is testing `0076` or `0075` on staging, and confirm nobody is mid-run.
2. Stop refills. The `staging:refresh` removal is on the `staging` branch before the wipe. The owner agrees not to run it from an older checkout or to copy the engine by hand; see **Risks**.
3. Portal database, `portal-db-staging`: delete all rows, children first, from every table except `d1_migrations` and the internal ones. Schema stays. Rows, not tables, so `0020` to `0022` stay applied and the next deploy applies only `0023`.
4. Engine database, `portal-search-engine-db-staging`: delete all rows from `search_contact` and `search_index_runs`, keeping `d1_migrations`, which also removes the hand-copied rows. Purge the staging queues if they hold anything. Stage 5b refills it. Staging has no cron, so it stays empty until then.
5. Bucket `portal-files-staging`: delete **every** object, not only receipts. Wrangler can't list a bucket, so the script uses Cloudflare's R2 list API **(unverified: token scope)**, or the owner empties it in the dashboard.
6. `staging-check --expect-empty`: every table but `d1_migrations` is 0, the engine is 0, and `wrangler r2 bucket info` shows 0 objects.

**Stage 5b: deploy, seed, fill, check.** In this order. The plugin goes live with this deploy, which is why the wipe comes first.

1. Owner edits `.env.staging`, encrypted: adds `BETTER_AUTH_SECRET`. The GHL token, location and `GHL_READ_ONLY` stay, in both apps' files.
2. Merge this branch into `staging`, keeping `0076`. Re-check migration numbers. Gate 2 yes, then the pre-release: it applies `0023` and deploys. Staging now has the plugin on, with an empty database. The guards are live from here.
3. `staging-seed --yes`: the data below.
4. `auth-cutover --env staging`, dry run then `--yes`.
5. `staging-check --before-fill`: the check below, with the search copy still empty. **If it fails, stop: no fill, no QA, no connection.**
6. **Fill from GHL:** `staging-seed --fill-search` signs in as `seed-admin`, calls `POST /api/search/seed` with the staging origin, and polls `GET /api/search/status` until the run is done. It prints counts only. If this first run on staging fails, stop and report. Don't copy by hand.
7. `staging-check`, then QA and the benchmark.
8. `staging-check` again, because QA writes data. It must pass before 5c.

**Seed data.** Committed, made up, safe to repeat. GHL contact data is not part of it; it enters only by step 6.

- **Accounts, all `@example.test`, with invented names:** `seed-admin`, `seed-closer`, `seed-staff`, `seed-editor` (`highlight_editors` hub), `seed-invited` (default password, open invitation), `seed-disabled`, `seed-player-adult`, `seed-player-15`, `seed-player-17`. Written through `setPassword`, so each has a `credential` row.
- **Business rows:** at least one row per screen QA opens, with contact IDs prefixed `seed-`: onboarding submissions and decisions, payments and installments, guardian contacts, a player CV, and one `player_videos` row per board status. Video files are `https://example.test/...` links. Video and CV rows are skipped if those tables are absent, so the seed still works once staging no longer carries `0076`.
- **Files:** a small generated PDF and PNG under `submissions/seed-*/`, so receipts open.
- **Left empty:** `legacy_credentials`, `sign_in_sessions`, `auth_tokens`, `session`. The engine's search tables are empty until step 6.
- **Passwords:** `STAGING_SEED_PASSWORD`, strong and random, from the process environment. Never committed or printed. `seed-admin` can now read every real contact, and staging seems reachable without Access.

**e2e accounts.** Recreated by the seed: `seed-admin` and `seed-closer`. A staging run sets `FUTXPERFORM_PORTAL_URL`, `FUTXPERFORM_PORTAL_EMAIL`, `FUTXPERFORM_PORTAL_PASSWORD`, `FUTXPERFORM_CLOSER_EMAIL` and `FUTXPERFORM_CLOSER_PASSWORD` in the process environment, which win over the root `.env`, so production's sign-ins stay out. Specs that read GHL (`35-suggestions`, `80-players`) run on staging, read-only, against real contacts. Their traces, videos and screenshots stay local and aren't uploaded (Acceptance 43). Writes use the `@example.test` identity.

**The staging data check, `staging-check`.** Read-only, counts only, exit code decides. Real contacts are expected in the search copy. It passes only if:

- every `account` email ends in `@example.test`, and the same for `onboarding_submissions` (player and guardian), `invitations` and `guardian_contacts`;
- `legacy_credentials` is empty;
- no real password hash: `account.password_hash` is NULL on every row, no `credential` ID starts with `backfill:`, and every `credential` belongs to an `@example.test` account. `setPassword` is the only writer on staging, so anything else was copied;
- every contact ID in `onboarding_submissions`, `onboarding_decisions`, `payments`, `player_cvs` and `player_videos` is NULL or starts with `seed-`, `pwtest` or `skipped-`. `player_pause`, `audit_events` and `player_contacts` (plan 0083, owner decision 3) may hold a real contact ID, as **Staging data rules** allows; `player_seed` holds none;
- the bucket's object count matches what the seed and the rows account for, so a copied receipt or any other extra object fails;
- signed in as `seed-admin`, `GET /api/players` answers 200, so GHL is answering;
- `GET /api/search/status` shows a latest run that's done, and more than 0 contacts. Every `search_contact.run_id` belongs to a `seed` run in `search_index_runs`, so a hand copy fails. `--before-fill` instead requires both engine tables to be empty, and skips the two checks above this one.

The check can't prove a value is not real, only that it came through the allowed paths. It reads the search copy as counts and run IDs only, never names or emails.

**Effect on Video Highlights QA.** The wipe doesn't change `0076`'s schema or code, and its evidence on the PRs is untouched. All video and CV rows, their accounts and any uploaded files on staging are gone. The admin and editor boards keep working from seed rows, because they make no GHL call per card. GHL is on, so Player Detail opens for real contacts, read-only, though with no video or CV rows; a `seed-` contact ID has no GHL contact, so its Player Detail won't resolve. The player side still can't load contact data on staging, because a seed player can't link to a real contact (**Current state**), so that QA stays on the local `video:stub`. `0020` and `0021` stay applied.

**Stage 5c: connect the dashboard.** After 5b's last check passes. The owner has accepted what this exposes (Decision 12). It uses the owner's own account in the owner's existing Helium, so the owner does this or it's done with them present. See Acceptance 32. Starter has 1 seat and 1-day retention, so check the event the same day.

**Stage 7, production cutover runbook. Reference only: not part of this work, and it needs the owner's production decision first (the owner runs it, not this skill).** That decision also has to revisit the staging guards and the legal question.

1. Add a new `BETTER_AUTH_SECRET` to `.env.production`, encrypted; no API key. Workers Paid is already on from Stage 5. Pick a quiet time, tell staff and players they'll sign in again.
2. Export production D1 and note the Time Travel point.
3. Publish a release containing only this change. It applies `0023` and deploys.
4. Run `scripts/auth-cutover.ts --env production`, dry run first, then `--yes`.
5. Check: an admin signs in with their existing password; a test account's password change works; `/api/health` is ready; `/api/auth/dash/config` is 404.

**Rollback:** redeploy the previous version, clear `session`. Everyone signs in again. Invite and reset links survive because `auth_tokens` stays. `0023` stays in place. **No dual-write, so passwords changed after cutover are lost** (see **Risks**). Before rolling back, count `credential` rows with `updatedAt` after the cutover, and tell those people to reset. There's no fixed window: each day after cutover, a rollback costs more. Stage 8 waits until the owner says rollback is closed.

## Risks

Decision 17 closes the Access row below as an accepted risk rather than an open question.

| Risk | Mitigation |
|---|---|
| **Real contacts, possibly minors, are reachable by the vendor** | **Owner's decision, with this consequence (Decision 12). Not mitigated.** Reach is indirect, through an admin takeover, but covers everything GHL returns (**How dash reaches the database**). Legal question unresolved. Production stays out, with neither the code nor the key. To end it: remove the key, redeploy, empty the engine tables, and (since plan 0083's owner decision 3, 10 Nov 2026) the Players tables `player_contacts`, `player_seed` and `ghl_sync_runs`, which now also hold real contacts on staging. |
| Real addresses reach the vendor directly | Accounts stay made up. The staging guard refuses real addresses at `createUser`, invite, submission and sign-in, so none enter `account` or a sign-in event. `staging-check` passes before Connect. |
| **Testers' own data still reaches the vendor** | Seed accounts are made up, but events carry the IP, city, country and user agent of whoever signs in. Only the owner and QA sign in to staging. Not removable from this side. |
| **Staging replaced by a deploy without this branch** | The PR stays open, so `main` doesn't carry it. Every later staging pre-release **must include this branch** or it replaces it, and then: seed accounts can't sign in (old code reads the empty `password_hash`), the plugin and guards are gone, GHL read-only rests on the setting alone, and the old code can write real addresses to `account`. Any other PR's staging build merges this branch first; say so in `PLAN_STATUS.md` and in the gate 2 ask. If it happens, redeploy with this branch and re-run `staging-check`. |
| Long-open branch drifts | `0023` stays applied on staging while another PR could take that number (`0077` plans one). Re-check numbers at every merge into `staging`, and rebase before any production decision. |
| Real contacts in QA evidence | `/fxp-qa` uploads screenshots and video to the PR. Acceptance 43 keeps real contacts out. |
| GHL writes from staging | Forced by environment and the setting, with one write path in each app; tests (Acceptance 38). |
| Mail to real contacts from staging | Guard fixed in code in the one mailer, seed accounts only; tests (Acceptance 39). |
| Production enables the plugin by accident | Build alias, runtime check and no key; tests for each (Acceptance 34, 35). |
| Vendor or dashboard account compromise | A JWT can read made-up hashes and session tokens on staging and set passwords, and through that read every real GHL contact. The owner accepted this for staging only. It doesn't carry over to production or to any other environment. |
| **Rollback loses passwords (no dual-write)** | The owner accepted this. After a rollback: anyone who changed or reset a password since cutover loses it, and **their old password works again**, even if they changed it because it leaked. Accounts created since cutover can't sign in until they reset. Everyone must sign in again. Count them first, and tell them. Rollback is rehearsed locally, including this loss (Acceptance 29). |
| Frozen `password_hash` holds stale hashes until Stage 8 | Not read after cutover. Re-invite clears it. Later plan drops it. |
| Production copy comes back on staging | The command is removed on this branch only, so `main` and the `0076` branches keep it for as long as the PR stays open, and anyone with a wrangler login can copy by hand. Code can't prevent that; the owner agrees not to, and `staging-check` fails if it happens. Re-run it before any later connect. |
| Wipe isn't total | D1 Time Travel keeps restore history for about 30 days **(unverified)**, Workers Logs and old Worker versions remain, and these can't be purged here. They aren't sent to the vendor, and no one but the account holder can reach them. |
| GHL token on staging | Kept by the owner's decision (Decision 10). Real contacts show live to any signed-in admin or closer, and the production token sits in staging's encrypted file. |
| Search copy goes stale | Staging has no cron, so a contact removed from GHL stays until the next seed or until the engine tables are emptied. Re-seed before relying on it, and empty the tables when staging QA ends. |
| **Staging seems reachable without Access** | **Stakes went up: real contacts are now one password away from the public internet.** Still the owner's decision; raised again at gate 2. Seed passwords are strong; `/dash/*` needs a JWT. If Access goes on, the vendor's calls may need a bypass on `/api/auth/dash/*` **(unverified)**. |
| Library endpoints widen the attack surface | Route allowlist, 404 by default, same-origin before hand-off, tested per path. Invitation routes blocked. |
| Session tokens plain at rest, a step back from `0006` | Owner accepted. Signed cookie reduces the risk (inferred; Stage 1 tests it). `get-session` never returns the token. |
| Disabled user keeps access through a cached session | Cookie cache off; `sessionAllowed` on every request and on `get-session`; test. |
| Password change during the migrate-to-deploy gap | The cutover script re-syncs rows nothing has touched since the backfill. |
| CPU or size limits on Workers | Stage 1 and staging benchmarks. Scrypt avoided **(fallback to pure JS unverified)**. Workers Paid first. The plugin's vendor calls add wall time at sign-in; measured. |
| Merge puts this in the next release, carried by something unrelated | The PR isn't merged until the owner decides on production (Decision 13). |
| Staging is a combined build with `0076` | Wipe and sign-outs disturb its QA; see **Effect on Video Highlights QA**. Re-check migration numbers at the gate. |
| New personal data at rest: IP and user agent per session | Same values as `sign_in_sessions`; removed with the session. |
| Dash limits | Starter is $0, 1 seat, 10k audit logs a month, 1-day retention, from vendor pages. The key's plan and over-limit behaviour **(unverified)**. |

## Todo

- [x] Stage 0: owner's answers recorded in **Decisions**
- [x] Stage 1: spike and its go or no-go report, including production and staging build sizes
- [x] Stage 2: `0023` after re-checking numbers, backfill test; remove `staging:refresh`
- [x] Stage 3: `better-auth.ts`, `auth.ts` wrapper with `get-session`, same-origin before hand-off, route allowlist, sign-in hooks
- [x] Stage 3: `setPassword` with no dual-write, move every writer, player sign-in after activation
- [x] Stage 3: `better-auth-dash.ts`, `dashEnabled`, production build alias, dash routes
- [x] Stage 3: staging guards: read-only by environment in `ghlConfig`, `stagingEmailAllowed` at `createUser`, invite, submission and sign-in
- [x] Stage 3: `bootstrap-admin`, `verify/cv-seed`, env wiring, e2e identity on staging
- [x] Stage 4: `better-auth-regression.test.ts`, `better-auth-dash.test.ts`, `staging-data.test.ts`, update existing tests, writer guard test
- [x] Stage 4: `auth-cutover.ts`, `staging-wipe.ts`, `staging-seed.ts`, `staging-check.ts` with local rehearsals; README; `0055` note; `PLAN_STATUS.md`; version bump
- [x] Stage 4: `pnpm run check`, Playwright (access specs only, locally); QA role's local QA still to run
- [ ] Stage 5 prerequisite: **owner turns on Workers Paid**; gate 2 confirms it; Developer confirms no 1102 on staging
- [ ] Stage 5a: **separate yes for the wipe at gate 2**; tell `0076` testers; wipe in order; empty check passes
- [ ] Stage 5b: owner adds the secret to `.env.staging`, GHL settings stay; gate 2 deploy yes, raising Access again; seed; cutover script; check before the fill; fill the search copy through the seed route; check; QA; benchmark; check again
- [ ] Stage 5c: owner connects the dashboard, or it's done with them present
- [ ] Stage 6: PR with evidence and no real contacts in it, password-in-URL PR status. PR stays open; note in `PLAN_STATUS.md` that other staging builds must include this branch
- [ ] Owner decides on production. Until then, nothing below happens
- [ ] Stage 7: owner runs the runbook, outside this PR
- [ ] Stage 8: later plan drops `password_hash` and `legacy_credentials`

## Acceptance

Checked locally, and again on staging with seed accounts. No GHL writes. Seed accounts are `@example.test`, so staging sends them no mail; checks that need a mailed link (8, 13) issue the token on staging by inserting its hash, and delivery itself is checked locally. Checks that need a player's own GHL contact (at least 11, 15, 21) run locally against the stub, because a seed player can't link to a real contact on staging.

**Sign-in and sessions**

1. An account made before the migration signs in with its existing password, without a reset.
2. A wrong password and an unknown email give the same message and status.
3. After sign-in the browser has a Better Auth cookie, `HttpOnly`, `Secure` on https, `SameSite=Lax`, about 7 days. The sign-in response body doesn't contain the session token.
4. Visiting with only an old `fxp_session` cookie shows the sign-in page, not an error.
5. Using the portal for a day doesn't extend the 7-day expiry.
6. The 11th sign-in attempt for one email in 15 minutes gets 429, and an attempt appears in Settings sign-in history for success and failure.

**Plan 0002 regressions**

7. Role on create: an admin creates a staff user and a closer from Users; both are created with that role and it's unchanged after their first sign-in. An invalid role is refused, and no account is left behind.
8. Disabled and reset: with a reset link issued before disabling, opening it and submitting fails, status stays disabled and sign-in fails. A reset request for a disabled account shows the usual message and sends no mail.
9. Disabled sign-in: correct password gives 401 with no cookie and no new session row.
10. Disabling a signed-in user: their next page load goes to sign-in, with no delay from caching.
11. Incomplete activation: an invited account can activate only through an open invitation. A `reset` link for an invited account is refused. An expired or revoked invite link is refused. Setting an invited player to active in Users doesn't let them sign in.
12. Sign out: clicking Sign out returns to sign-in with no 415; reusing the old cookie on `/api/users` gets 401.
13. Reset success: for an active account, reset shows success; the old password fails, the new one works. If the password write fails, the user sees an error and the old password still works.
14. Origin: mutations to `/api/users*` and `/api/auth/*` with a foreign or missing `Origin` get 403, not 500, and change nothing. This includes `sign-in/email` and `sign-out`, and a test proves the check runs first: the library handler isn't called, and no session row, sign-in history row or throttle count appears. The only exception is `/dash/*` with the plugin on.
15. Failed invite leaves no orphan account. An adult player accepts an invite with no guardian record and lands on `/player`.
16. `bootstrap:admin` creates a first admin locally, password masked, and that admin can sign in.

**Rules kept**

17. Invited staff sign in with the default password and can only reach the change-password page. It refuses the default as the new password, and Settings is refused until it's done.
18. An admin's default-password reset signs that user out and forces a change. Refused for a player, with the Resend invite message.
19. A player accepting an invite is signed in and lands on `/player`. Others go to sign-in.
20. The last active admin can't be demoted or disabled. The last active approver can't be removed.
21. A 15-year-old test player sees and can edit guardian details in Settings; a 17-year-old is refused; staff get 403. Same as `tests/player-guardian-api.test.ts` before this change.
22. Changing a role or hubs signs that user out. Staff still see only their hubs.

**Negative**

23. `POST /api/auth/sign-up/email`, `/update-user`, `/delete-user`, `/change-email` and `/set-password` return 404. With the plugin off, `/dash/list-users` returns 404. With it on, `/dash/*` without a valid vendor JWT returns 401, and the four invitation routes return 404. A signed-in user can't change their own role by any route.
24. A session row's token, used in a hand-made cookie without a valid signature, doesn't authenticate.
25. With the plugin off (no key, or any environment but staging), sign-in, sign-out and password change make no request to any Better Auth host (test spies on `fetch`).
33. `GET /api/auth/get-session` returns exactly `{ user, session: { id, expiresAt } }`, or `null`. The body holds no session token. A disabled account gets `null` on its next request, with its cookie still valid. The library's own handler isn't called for this path.
34. (Superseded by plan 0090.) Production can't enable the plugin even with the key set: with `APP_ENV=production` and `BETTER_AUTH_API_KEY` present, `dashEnabled` is false, `dash()` isn't constructed, `/api/auth/dash/config` is 404 and `fetch` sees no Better Auth host. Same for `local` and an unknown value. `.env.production` has no `BETTER_AUTH_API_KEY` or `BETTER_AUTH_SECRET` in this PR (test on names only, the second removed if Stage 7 is ever decided).
35. (Superseded by plan 0090.) A production build contains no `@better-auth/infra` code: `dash.better-auth.com` doesn't appear in the output. The staging build's extra size is recorded and fits the limit.

**Migration, rollback and staging data**

26. Applying `0023` to a copy of the schema keeps every account row and ID. A NULL hash or `password_reset_required=1` gets no `credential` row.
27. After a password change or reset, `credential` holds the new hash and `account.password_hash` is unchanged. After a re-invite, there's no `credential` row and `password_hash` is NULL. A test fails if another file writes `password_hash`, or writes it any value but NULL.
28. `auth-cutover.ts` without `--yes` changes nothing and prints counts only. Run twice, the result is the same, and a password changed between the two runs survives the second.
29. Rollback rehearsal locally, on the previous version: an unchanged password signs in; a password changed after cutover no longer works and the old one does (the accepted loss); an account created after cutover can't sign in until reset; a re-invited account can't use its old password; an open invite link still works.
30. `pnpm staging:refresh` no longer exists on this branch, and no script exports production. `staging-wipe` without `--yes` changes nothing, refuses any target but staging, and rehearsed locally empties all tables, keeps the schema and `d1_migrations`, and empties the bucket.
36. `staging-check` passes on seed data with GHL answering and search contacts present from a seed run. It fails on each of: one real-looking `account` email, one real-looking submission or guardian email, a non-NULL `account.password_hash`, a `backfill:` credential, one `legacy_credentials` row, one extra receipt object, a real contact ID on a submission, a search contact from no seed run, GHL not answering. `--before-fill` fails on one search contact. It passes with a real contact ID in `player_pause` and a `skipped-` ID on a submission. It prints counts only. *Amended by plan 0083 (owner decision 3, 10 Nov 2026):* it also passes with a real contact ID in `player_contacts`, which it leaves unscanned (PR A's scan was removed); `player_seed` and `ghl_sync_runs` may hold real data.
37. On staging: `d1_migrations` still lists `0020`, `0021`, `0022` plus `0023`; `/video` shows seed rows; the check passes before Stage 5c, with its output recorded in the PR.
38. GHL stays read-only on staging. With `APP_ENV=staging`, `ghlConfig().readOnly` is true with `GHL_READ_ONLY` set, absent or `false`, and `createContact`, `updateContact`, `updateTags` and `deleteContact` send nothing to `fetch`. With `local` or `production` the setting still decides. `tests/env-files.test.ts` still requires the name in the portal's staging file. The engine's test proves a full run sends only `POST /contacts/search`. `services.leadconnectorhq.com` appears only in each app's `ghl.ts`.
39. Nothing on staging emails a real contact. With `APP_ENV=staging` and mail configured, a real address sent through `approvalMailer` makes no request to Resend, and each sender (invite, payment link, CV, approver notice) refuses or sends nothing, with `fetch` spied. Only `delivered@resend.dev` and its labels pass. `api.resend.com` appears only in `approval-notice.ts`, and only `approvalMailer` builds `resendMailer`. If this plan connects `deliverMail`, it uses `approvalMailer`. No Better Auth mail callback is set, so `/dash/send-verification-email` and `/dash/send-reset-password-email` send nothing.
40. Real addresses stay out. On staging, `createUser`, approving a submission and `POST` of an onboarding submission with a non-`@example.test` player or guardian address are refused and leave no `account`, `invitations` or submission row and no R2 object. `sign-in/email` with such an address gets the wrong-password 401 and message, the library isn't called, and `fetch` sees no Better Auth host. `local` and `production` behave as before. On staging with GHL on, a real contact still appears in Players and suggestions. *Amended by plan 0083 (owner decision 3, 10 Nov 2026: `player_contacts`, `player_seed` and `ghl_sync_runs` may hold real data on staging):* once Players reads D1 (0083 PR B), a real contact appears in Players and its suggestions on staging only after plan 0083's seed (or a later import, import by email or sync); before the seed Players shows "Not seeded yet". The import, import by email, Sync now and the cron route run on staging, read-only on GHL. (PR A's earlier amendment, Players staying "Not seeded yet" because those routes answered 403, no longer applies.)
41. The dash reaches only what's recorded. With the plugin on, adapter calls with model `guardian_contacts`, `onboarding_submissions`, `payments`, `player_pause`, `legacy_credentials` or `search_contact` are refused, and a `user` read returns no `password_hash`. On the built staging Worker, each sign-in sends `user_signed_in` and `session_created`, sign-out sends `user_signed_out`, and a failed sign-in sends `user_sign_in_failed` (Decision 19). Each holds only the seed account's ID, name and email (for a failure, the email as typed, and `unknown` for an unknown one), plus the tester's IP, location and user agent; never a password, hash or session token. A failed sign-in still answers the same 401 body and status, with the same throttle counts and sign-in history row as with the plugin off.
42. Fill. On staging, `staging-seed --fill-search` as `seed-admin` ends with a done `seed` run and more than 0 contacts, and prints counts only. Suggestions return real matches. Workers Logs show no GHL write from the engine or the portal during the run, beyond any `ghl_write_skipped` line.
43. No real contact in QA evidence. Screenshots, video and reports uploaded to the PR from staging don't show Players, Player Detail or suggestions with real data. Those screens are captured locally against the stub, or described in words. The reviewer checks this before Stage 6.
31. On staging, CPU per sign-in and `getSession` is recorded against today's numbers, and the Worker fits its size limit. The owner reads the numbers before Stage 6.

**Dash onboarding**

32. Connect existing project at `https://dash.better-auth.com/onboarding`, in the owner's existing Helium, after staging runs with seed accounts and the filled search copy. Recorded with screenshots and no key on screen.
    - **Who:** connecting needs the owner's own account, so the owner does this step, or it's done with them present. No agent signs in alone.
    - **Before:** Acceptance 36 and 37 pass the same day. Never connect if `staging-check` fails.
    - **Pass:** the staging project connects on Starter, and one seed account's sign-in appears as an event within Starter's 1-day retention. Record the key's plan and any limits shown.
    - **After:** note in the PR what the dashboard shows and whether it needed CORS or `trustedOrigins`. Dashboard writes aren't QA of portal rules.
    - **Never:** production, or any environment but staging. Staging's exposure of real GHL contacts is the owner's decision (Decision 12), and doesn't extend further.

## To confirm

None; all decided.

## Decisions

Owner's answers, 7 Nov 2026. Options are as the plan listed them.

| # | Question | Decision | Note |
|---|---|---|---|
| 1 | Direction | Open-source core, staged. Better Auth owns sign-in and sessions, custom flows stay, PR ends at staging | Reverses `0006` |
| 2 | Dash scope | Wipe staging, fill the search copy from GHL, then connect. Replaces "made-up data only" (Decision 12) | Stages 5a to 5c. Not the recommended option. `@better-auth/infra` is in scope, staging only. The wipe keeps its separate yes at gate 2 |
| 3 | Paid | Workers Paid before staging; dash on Starter, $0 | Workers Paid is an owner prerequisite for Stage 5, about $5 a month, account-wide |
| 4 | Secrets | New encrypted `BETTER_AUTH_SECRET` per environment, URL from `APP_URL`, `BETTER_AUTH_API_KEY` in staging only | Owner generates secrets |
| 5 | Rollback | No dual-write. Passwords changed after cutover are lost on rollback | Not the recommended option. Cutover script and Acceptance 27, 28, 29 rewritten |
| 6 | Sessions | Accept plain tokens with a signed cookie | Acceptance 24, 33 |
| 7 | Passwords | Keep PBKDF2 at 100,000 | Below OWASP's 600,000; `password.ts` records Workers' cap |
| 8 | Reset and invite links | Keep custom hashed tokens | Vendor invitation routes blocked |
| 9 | Password-in-URL bug | Separate PR now, outside this plan | Dependency, not in scope |
| 10 | GHL on staging | **Owner:** stays, read-only, `GHL_READ_ONLY` on. The token and location stay in both staging env files | Replaces the earlier decision to remove them. Acceptance 38 |
| 11 | Package in production | Build alias to a stub, plus a runtime check; staging uses a dynamic import; sizes measured at Stage 1 | Chosen by the Senior Developer |
| 12 | Real contacts and the dashboard | **Owner:** wipe, then fill staging from GHL with read-only queries, then connect. The owner was told that real contacts, possibly including minors, become reachable by the vendor, and chose this | **Legal question (DPA and minors): unresolved, owner-accepted for staging, not settled.** Reach is indirect but covers everything GHL returns, not only the search copy |
| 13 | Production | **Superseded by plan 0090 (11 Nov 2026): production runs the plugin with its own key.** **Owner:** staging only. PR stays open and unmerged until the owner decides on production. No production key, plugin or cutover | Other staging builds must include this branch (**Risks**) |
| 14 | How the fill works | Only `POST /api/search/seed`, into the engine's tables. No importer | Chosen by the Senior Developer. **Staging data rules** |
| 15 | Guards for the new exposure | Read-only forced by environment. Only `@example.test` for accounts, submissions and sign-in on staging | Chosen by the Senior Developer; small code in scope. Without it, approving a real contact puts a real address in `account`, and a typed address reaches the vendor. Acceptance 38, 40 |
| 16 | Vendor reach on staging | **Owner, final:** accepts the full exposure. `/dash` admin endpoints stay on for vendor-signed tokens on staging, knowing a vendor token could set `seed-admin`'s password and read every GHL contact live, including date of birth, phone, parent email and minors' details. The unauthenticated invitation routes stay 404 | Confirms and tightens Decision 12. Staging only. Legal question still unresolved |
| 17 | Cloudflare Access on staging | **Owner, final:** none. The owner accepts relying on sign-in alone. Long random seed-account passwords, rate limits kept | Closes the Access question in **Risks**; no longer raised at gate 2 as open |
| 18 | `/api/health` and the secret (retro round 1) | **Owner:** approved adding `/api/health` to scope. It answers `ready:false` with 503 when `BETTER_AUTH_SECRET` is missing or can't be opened, so a deploy job without the secret fails after the Worker is up | Outside the plan's file list. The deploy workflows are unchanged: they already wait for `"ready":true` |
| 19 | Failed sign-in events (retro round 2, item 6a) | **Owner:** send failure events too. The owner was told the typed email, possibly a real one, reaches the vendor, and chose this | Staging only, plugin as before. On staging the route already refuses any address not `@example.test` before the library runs, so what reaches the vendor is an `@example.test` address as typed (a typo included). Acceptance 41 rewritten |

## As built

Built 7 Nov 2026 on `feat/0081-better_auth_migration`, portal 0.3.33. `better-auth` 1.7.18, `@better-auth/infra` 0.4.27 and `better-call` 1.4.5 are pinned exactly. Migration `0023` was re-checked free on every remote branch before commit (the highest anywhere is `0022`; `staging` also has `0020` and `0021`). Nothing was deployed, seeded, wiped or connected, and no remote `wrangler` write ran.

### Stage 1: go

Run in `workerd` means the built Worker through `wrangler dev` on a scratch local D1, with made-up settings and no dotenvx key. Run on local D1 means the real library in Node through `getPlatformProxy`, whose D1 is `workerd`.

| Item | Result | How |
|---|---|---|
| Better Auth on the D1 binding | Works with `database: env.DB`, using the library's own D1 dialect. No interactive transactions; the flows used don't need them | `workerd` |
| Library schema check against the migrations | Passes, and fails if `credential` is missing. It's off at runtime (`validateSchema: false`), because it would read the whole schema per instance | Local D1 |
| Two concurrent resets | One 200, one 400. The winner's password works, the loser's and the old one don't | `workerd` and local D1 |
| PBKDF2 carry-over, 256-character password | Signs in through a backfilled row; 257 refused | `workerd` (normal length), local D1 (both) |
| Old and ISO dates, integer `emailVerified` | Read correctly; old-format `createdAt` parses, integer reads as `true`, an expired ISO date ends the session | `workerd` and local D1 |
| Disabling | Next `get-session` is `null` with the cookie still valid; correct password gets 401, no cookie, no session row | `workerd` and local D1 |
| Token without a signature | Doesn't authenticate; nor does a wrong signature or an old `fxp_session` | `workerd` and local D1 |
| Custom-endpoint session (player activation) | Signed cookie through the library's internal adapter; signed in, 7 days | `workerd` and local D1 |
| Sign-out | 200 with JSON, with no body and no content type, and with no session. Old cookie then gets nothing | `workerd` and local D1 |
| Production build has no plugin code | `dash.better-auth.com` and `kv.better-auth.com` appear in 0 files of the output; the stub is there. Staging's output does hold it. The Turbopack alias is what works | Two real builds, `wrangler deploy --dry-run` for sizes |
| Plugin on: token removal and refusal hold | Body is `{"success":true}`; a disabled account still gets the 401; `getSession` makes no vendor call | Local D1, `fetch` stubbed |
| Adapter refuses other models | `guardian_contacts`, `onboarding_submissions`, `payments`, `player_pause`, `legacy_credentials`, `search_contact` all refused; a `user` read holds no `password_hash` or `role` | Local D1, through `/dash/execute-adapter` with a token signed by a test key standing in for the vendor's |

**Bundle size** (`wrangler deploy --dry-run`):

| Build | Raw | Gzip |
|---|---|---|
| Today, staging target, before this work | 10,918 KiB | 2,208 KiB |
| This branch, production target | 19,511 KiB | 4,094 KiB |
| This branch, staging target | 17,385 KiB | 3,520 KiB |

So the library adds about 1.3 to 1.9 MB gzipped. **Both builds are over Workers Free's 3 MB limit and under Paid's 10 MB**, so Workers Paid isn't optional for this branch. The production build being larger than staging, though staging also carries the plugin, is a chunking result I didn't explain; Turbopack copies the library into each route's chunks. Marking it external to bundle it once fails the OpenNext build on pnpm's layout (`@better-auth/core/instrumentation` won't resolve), so that was backed out. **Startup time on real Workers is unverified**, and a larger bundle raises it; the first staging deploy shows it.

**Time, local wall clock, not CPU** (median, `workerd`, made-up data):

| Build | Sign-in | `get-session` |
|---|---|---|
| Today | 15 ms | 5 ms |
| This branch, no plugin | 15 ms | 6 ms |
| This branch, plugin on, real network | 20 ms | 9 ms |

With vendor calls stubbed, in Node on local D1, the plugin made no measurable difference: sign-in 29 ms off and 27 ms on, `getSession` 9 ms and 8 ms. CPU on real Workers stays unverified until staging (Acceptance 31).

### Mistake to know about

Two local runs of the staging build had the plugin on with a made-up key: the 8-sign-in benchmark above and one later sign-in. I expected the second to go to a local stub, but the stub received nothing, and I didn't establish why. So up to 9 sign-ins may have sent events to `dash.better-auth.com` and `kv.better-auth.com`: the made-up `bench@example.test` account, the name `Bench`, and this machine's IP and user agent, under a made-up key the vendor should reject. No real key, secret or contact was involved. I stopped, and every later check used the build with no plugin code, or a stubbed `fetch`.

**Cause (retro round 2, bug 6):** the library had no background handler, so the plugin's sends were fire and forget, and `workerd` cancels those when the response ends. That's why the stub received nothing. Most likely those sign-ins sent nothing to the vendor either; the round 2 rerun of the old code in a loopback-only sandbox sent 0 events to the stand-in (inferred for the earlier runs, not proven).

### Choices made while building

- **Where the checks run:** the route, not the before hook, parses the body, normalises the email and strips everything but `email` and `password`, because the staging guard has to answer before the library runs and malformed JSON has to be recorded as today. Throttles and length checks are in the before hook, the refusal in `session.create.before`, history and token removal in the after hook, as planned. The after hook returns exactly `{ success: true }` or the one 401, rather than removing the token alone, so the forms see what they always did. Since retro round 2 that after hook is a small plugin (`fxp-sign-in-answer`) listed after the dashboard plugin, so the dashboard sees the library's own error first (Decision 19).
- **Added beyond the listed sites:** `stagingEmailAllowed` also guards the user PATCH's email change, because that's another way a real address reaches `account`. Decision 15 reads "accounts", and it's one line. The first build didn't pass the environment from the route, so the guard never held there; fixed in retro round 1.
- **`trustedOrigins`** returns the request's Host-derived origin. `requireSameOrigin` has already checked it, and otherwise the library's own check refuses `127.0.0.1` against `localhost` or a workers.dev address against `APP_URL`.
- **No secret** (corrected in retro round 1): any built or deployed Worker refuses, whatever `APP_ENV` says, and is loud about it (503, a log line naming the setting, `/api/health` not ready). Only a local run with `NODE_ENV` `development` or `test` uses a random secret, one per process on `globalThis`, never a fixed one. The first build said "per process" but held it in a module constant, which the bundler copies into each route's chunks.
- **`logger.level: "error"`:** the library's warnings add nothing and shouldn't reach Workers Logs.
- **`/events/*` stays 404.** The plugin also adds those routes, on a library session. The plan allows only `/dash/*`. If the dashboard needs them, Connect shows it.
- **`/dash/organization/:id/...` with an uppercase ID is 404.** The route pattern allows lowercase only, to block encoded spellings of the invitation routes, and there's no organization plugin here.
- **`auth-cutover`:** also removes an untouched `backfill:` row whose account's password was cleared in the gap, otherwise the old password would come back. It also reports addresses not in lower case, because the library looks up in lower case. Its dry run is the way to find out before production.
- **A failed staff invite** left an orphan account before this work too: the route writes in two steps. Acceptance 15 asks for none, so `POST /api/users` now deletes the account if the second step fails. A player's invite keeps its account on purpose (plan `0067`, so Resend invite works).
- **Row counts** go 5 tables at a time: the local D1 refuses a compound SELECT of all 21 tables. So `countQuery` over every table, as the removed script did, would likely fail today.
- **`.env.production` is unchanged**, and this branch can't run on production as is: with no `BETTER_AUTH_SECRET`, every signed-in request fails. That's the Stage 7 step, and another reason not to merge first.

### Consequences to know

- **Staging mail can't reach a seed account.** The mail guard allows only `delivered@resend.dev`, and the new guard allows only `@example.test` as an account or submission. So on staging an invite, a payment link or a CV email to a seed player is refused, and `delivered+label@resend.dev` players (`0072`) can no longer be created. Those flows stay checked locally, as **Acceptance** says, but it's a loss from what staging could do.
- **The `0075` plan** still mentions `staging:refresh` in its notes. Left alone, since this role doesn't touch other plans.
- **`e2e/10-access` has one failure unrelated to auth:** the closer's menu check also finds a second `Dashboard` link (breadcrumb). The other access specs passed against the local Worker with seed accounts, in a real browser.

### PR #33 (password-in-URL)

Still open and not included. Merging both conflicts only on the version line in `apps/portal/package.json` (0.3.32 against 0.3.33; keep the higher) and on `docs/6-delivery-planning/PLAN_STATUS.md`. Its code touches the auth pages and form components, none of which this branch changes.

### Acceptance

**Passed by running it:**

- In `workerd` and in tests on local D1: 1, 2, 3 (`Secure` on https in tests only), 4, 9, 10, 12, 14, 23, 24, 33. 5 and 6 in tests.
- In tests on local D1: 7 (at the route and `createUser`; the Users page itself is QA's), 8, 11, 13, 15, 17, 18, 19, 20, 21, 22, 25, 26, 27, 28, 34 (except a real `/dash/config` on a deployed Worker), 38, 39 (the one mailer, and the senders' existing tests), 40 (not the last sentence: seeing a real contact in Players needs real GHL), 41.
- 16: `bootstrap:admin` and `verify:cv-seed` ran on a local D1, and both accounts signed in.
- 29: rehearsed with the auth code from the commit before this work, against a database the new code had used. Every line as the Acceptance says, including the accepted loss. One-off script, not committed.
- 30, 36: tests on local D1, plus the real scripts through `--rehearse` on wrangler's simulator: wipe, seed, cutover, `--before-fill`, wipe, `--expect-empty`.
- 35: two real builds. Sizes above.
- The engine's run sends only `POST /contacts/search`, and each host and mailer appears in one file (Acceptance 38, 39).

**Not run, and why:**

- **Against real services:** 31 (CPU on Workers), 32 (Connect), 37 (`d1_migrations` on staging, `/video`), 42 (the fill) and 43 (evidence review). They need the deploy, the seed and the owner.
- **The scripts' remote paths:** `wrangler d1 execute --remote` with these statements, and the R2 API with `CLOUDFLARE_API_TOKEN`. Token scope is **unverified**; the owner can empty the bucket in the dashboard instead. `staging-check`'s full mode ran with stubbed HTTP only.
- **The vendor's own behaviour:** whether its calls come from the server or the browser, CORS or `trustedOrigins`, and over-limit behaviour. A test key stood in for the vendor's signing key.
- **Real sign-in events as the vendor receives them:** seen only as the plugin's outgoing requests, with `fetch` stubbed.
- **Local QA by the QA role and the wider e2e specs.**

### Retro round 1 fixes

Portal 0.3.34, 8 Nov 2026. Local only: nothing deployed, no GHL write, no mail, no vendor call.

- **Secret:** `librarySecret` allows the random fallback only when the environment is `local` and `NODE_ENV` is `development` or `test`; it's held on `globalThis` under `Symbol.for`, so every chunk copy shares it. A missing secret throws an error named `MissingAuthSecret` (matched by name, since `instanceof` doesn't hold across copies). The `/api/auth` handler checks the secret first and answers 503 `{"error":"Authentication is unavailable."}` with one log line naming `BETTER_AUTH_SECRET`; the catch-all maps the same error to 503, not 400. `/api/health` adds `authSecretReady()` (in `src/server/auth.ts`): ready needs D1 and a secret that's set and opens.
- **Real build:** `next build` inlines `NODE_ENV` as `"production"` into the compiled `librarySecret` (read in `.next/server`, 32 files hold the module), so a built Worker never takes the fallback.
- **Tests:** `pnpm test` now sets `NODE_ENV=test`; the test secret is taken with `"test"` explicitly. New `tests/auth-secret.test.ts`: two module copies share one secret; refusal for `production`, `staging`, `local` and an unknown `APP_ENV` on a built or unset `NODE_ENV`; sign-in and `get-session` 503 through the real route with the name logged and no value; `/api/health` 503 `ready:false` for missing and unopenable secrets; a local development run signs in and stays signed in through the route; the user PATCH through the route on staging. Five of six failed on the code before the fix (the local sign-in one passed there too, since a test imports one copy).
- **User PATCH:** the route passes `await appEnvironment()`. `patchUser` takes `UserPatchDeps`, where `environment` is required; `setPlayerApprover` keeps `UserAdminDeps`, which has none.
- **Deploy workflows:** unchanged. Both already wait for `"ready":true`, so without the secret they now fail after the Worker is up, as intended. Production's `.env.production` still has no `BETTER_AUTH_SECRET`, so a production deploy of this branch would fail its health check (Stage 7, and Decision 13 keeps it unmerged).

### Retro round 2 fixes

Portal 0.3.35, 8 Nov 2026. Local only: nothing deployed, no GHL write, no mail, no vendor call.

- **Events after the response (bug 6):** `LibraryConfig.background` sets `advanced.backgroundTasks.handler`. `getAuth()` passes `work => ctx.waitUntil(work)` from `getCloudflareContext`, called on `ctx`. With a handler, the library's `runInBackgroundOrAwait` no longer awaits; here only paths that are off reach it (library mail callbacks, rate limiter, `activityTracking`, security), as the comment says. The plugin off: no change, and `fetch` still sees no Better Auth host (25, 34 tests unchanged and passing).
- **Failure events (6a, Decision 19):** the portal's sign-in after hook moved from `hooks.after` into a plugin of its own, `fxp-sign-in-answer`, listed after the dashboard plugin. The library runs `hooks.after` first and plugins in order, so the dashboard now sees the library's `APIError` and sends `user_sign_in_failed`; then the portal's hook records history and answers as before. No fork, no library patch. The before hook (throttles, length checks) stays in `hooks.before`, so it still runs first; throttled or malformed attempts never reach the library and send no event.
- **Tests** (`tests/better-auth-dash.test.ts`): the handler receives the work, nothing has finished when the response is out, and holding the work until it settles is what completes the `user_signed_in` and `session_created` sends (stub delays each send), with seed data only; `auth.ts` passes `ctx.waitUntil`. A failed sign-in for a known, an unknown and a disabled account each sends one `user_sign_in_failed` with the email as typed, no password; the client gets the same 401 body, no session cookie; sign-in history and throttle counts are as before. Both failed on `f9fe8a6`'s source.
- **Built staging Worker, loopback stand-in:** `CLOUDFLARE_ENV=staging` `next build` and `opennextjs-cloudflare build --skipNextBuild` (no dotenvx key in the process), then `wrangler dev` with a scratch config and scratch local D1, all under `sandbox-exec` allowing loopback only, DNS denied. Local Worker vars only (a scratch `.dev.vars`, not `.env.staging`): `APP_ENV=staging`, made-up secret and key, `BETTER_AUTH_API_URL` and `BETTER_AUTH_KV_URL` at the stand-in, `GHL_READ_ONLY=true`, made-up GHL and mail settings. The stand-in answered `/api/v1/events/track` after 1 s. One made-up `seed-closer@example.test` account. Two rounds on one `wrangler dev` (second warm): 3 sign-ins, 3 sign-outs and 1 failed sign-in each. **Fixed:** 20 events, all `POST /api/v1/events/track`: 6 `user_signed_in`, 6 `session_created`, 6 `user_signed_out`, 2 `user_sign_in_failed`; every one held only `seed-closer`, `Seed Closer`, `seed-closer@example.test`, `127.0.0.1` and `curl`'s user agent, no token or password; no KV call. Responses stayed 20 to 70 ms, so the 1 s send runs after the response. **`f9fe8a6`, same steps:** 0 events. Client answers identical in both: 200 `{"success":true}`, sign-out 200, failure 401 `{"error":"Invalid email or password"}`. No DNS lookup or non-loopback connection was allowed by the sandbox; the system log showed no denied DNS lookup and no `better-auth.com`.
- Not done: the dashboard itself (Acceptance 32) and real Workers, which need the deploy and the owner.

### Combined staging build with plan 0076

Portal 0.3.36, 8 Nov 2026. `origin/staging` (plan 0076 Video Highlights, unmerged) merged into this branch; scripts keep this plan's and 0076's `video:*`, no `staging:refresh`. Local only. Fixes, no behaviour or scope change for either plan:

- `localPlayerSql` (`src/server/videos.ts`, used by `video:player`) wrote `account.password_hash`; it now inserts the account without a hash and sets the password with `setPasswordSql`, so the one-writer test holds unweakened. Re-running still replaces the password; `--clear` deletes the account, and `credential` and `session` go with it (cascade).
- 0076's `video-api` and `player-video-api` test fixtures carry the hash into `credential` with `carryOverPasswords`, as the 0075 tests do. Its routes already used `getAuth().api.getSession` and `user` fields this plan keeps; no `fxp_session`, session SQL or `staging-refresh` in 0076 code. `video:seed` and the staging seed's video rows touch no accounts beyond the `@example.test` seed set.
- `staging-data.test.ts` built stand-in video tables; migration `0020` now makes the real ones, so the stand-in is gone and the seed test runs on the real schema.
- Left: 0076's plan still names `staging:refresh` in a risk; staging no longer copies production, so that risk is moot on this build.

### Owner's list before staging

1. Turn on Workers Paid. Both builds exceed the Free limit.
2. Generate `BETTER_AUTH_SECRET`, new, and add it to `.env.staging`, encrypted. Leave the GHL settings as they are.
3. Generate `STAGING_SEED_PASSWORD`, at least 32 random characters, and keep it out of the repo. The seed refuses anything shorter.
4. Tell whoever is testing `0076` and `0075` on staging; confirm nobody is mid-run. Don't run `staging:refresh` from an older checkout or copy the engine by hand.
5. Provide `CLOUDFLARE_API_TOKEN` with R2 write and `CLOUDFLARE_ACCOUNT_ID`, or empty `portal-files-staging` in the dashboard.
6. Gate 2: a separate yes for the wipe, then a yes for the deploy. Merge this branch into `staging` keeping `0076`; other staging builds must include it from then on.
7. In order: wipe; `--expect-empty`; pre-release (applies `0023`); seed; `auth:cutover --env staging`; `--before-fill`; `--fill-search`; `staging:check`; QA; benchmark; check again; Connect, by the owner or with the owner present.
8. Decide on production. Until then, this PR stays unmerged.

## Retro

### Round 1

QA report: PR #34, comment 6707745820, local run on 7 Nov 2026. Causes below were read from the code by the Senior Developer, compared with `384ea90`, the commit before this work. None of it was run in this retro.

| Bug | Severity | Root cause | Why missed |
|---|---|---|---|
| 1. No secret: sign-in 200, every page back to `/login` | Major | `localSecret` in `src/server/better-auth.ts` is a module-level random value. Turbopack copies that module into each route's chunks: 24 files in `.next/server` hold it. So a route that signs the cookie and a page that verifies it can hold different secrets. Strongly inferred: QA saw it depend on the secret, and the chunk count fits, but no run printed the two values. `pnpm dev` should fail the same way, since `.env.production` has no such name (read, not run) | **Code:** "random per process" was assumed; it's per module copy. **Tests:** they import one copy, so all share a secret. **Plan:** Stage 1's `workerd` runs set a made-up secret, so the no-secret path never ran in a real build, yet As built says `next dev` needs no setup |
| 1a. Found in this retro: a missing secret isn't loud where deployed, and the fallback isn't limited to local | Major | **Fallback:** it depends only on `environment === "local"`. `parseEnvironment` turns a missing or unknown `APP_ENV` into `local`, `appEnvironment()` returns `local` on any error, and `createAccountAuth` defaults to `local`. So a deployed Worker that lost `APP_ENV` would run on random secrets. **Silence:** the library starts only when used, so signed-out pages work. The handler's catch turns the throw into a 400 "Unable to complete authentication" with no log. `/api/health` checks only D1, so it stays `ready:true` and both deploy workflows pass | **Plan:** nothing required loud failure, only "refuse". **Tests:** the secret test asserts `getSession` throws for `staging` and `production`. It doesn't cover sign-in's answer, health or an unknown `APP_ENV`. QA's "not run" on unknown `APP_ENV` (34) is this gap |
| 2. User email PATCH skips the staging guard (40) | Major | Confirmed. `src/app/api/users/[id]/route.ts` calls `patchUser` with no `environment`, and `user-admin.ts` uses `deps.environment ?? "local"`, so the guard passes everything. The other sites are wired: `getAuth`, the onboarding route, and `player-invite.ts`, where the field is required. `saveGuardian` has no guard, but on staging it stops earlier: a seed player can't resolve a real contact | **Code:** the field is optional, so the type check couldn't see the omission. **Tests:** the test calls `patchUser` with `environment: "staging"` directly, not through the route. As built listed this guard as added, with no check of the real route |
| 3. Reset request returns 503 (8) | Minor, not from this PR | Confirmed unchanged. `getAuth()` passes no `deliverMail`, here and in `384ea90`, and the 503 fires before any account lookup. This is on every environment by the code, not only locally; production itself wasn't checked. It reveals nothing about the account, but contradicts the comment on mail availability | **Plan:** Current state records that staff reset has no mailer, yet Acceptance 8 expects the usual message. **Tests:** they pass a mailer |
| 4. Old cookie on `/api/users` gets 403, not 401 (12) | Minor, not from this PR | Confirmed. `admin()` in that route answers 403 for no session, here and in `384ea90`. `get-session` is `null`, so no access is gained | **Plan:** the criterion was carried from `0002` without reading the route. **Tests:** the sign-out test checks `get-session`; `closer-access.test.ts` accepts 401 or 403 for signed out. As built marked 12 passed on that basis |
| 5. Hydration error on `/reset-password?token=` | Minor, not from this PR | Confirmed unchanged. The page renders `<ResetPasswordForm/>` with no `linkToken`, so the server shows the email form and the browser the password form; the component's comment names the fix. The `current!.user` error on `/` is also in files this PR didn't change | Outside this plan's files; only a real browser shows it |

**Partial, not bugs:** 36 (full mode), 39 (payment link and CV senders), 41 (adapter refusal, failure event). As built records these as covered in tests or with stubbed HTTP; QA hadn't run them itself.

**Fix list**

1. **Secret (bugs 1, 1a).** Env and secrets behaviour, but no new name, no value and no `.env` file change.
   - **Deployed:** no secret means no session, on any build. The random fallback is allowed only when `environment` is `local` **and** `NODE_ENV` is exactly `development` or `test`. Unset counts as deployed. A built Worker with `APP_ENV` `local`, unknown or missing, and no secret, refuses. The Developer confirms on a real build that `NODE_ENV` is `production` there.
   - **Loud:** sign-in and `get-session` answer 503, not 400, and log a line naming `BETTER_AUTH_SECRET`, never a value. `/api/health` answers `ready:false` with 503 when the secret is missing or can't be opened, so the deploy job fails.
   - **Local:** `next dev` and `pnpm dev` with no secret sign in and stay signed in across pages. One random value per process, held on `globalThis`, never fixed. A restart ends sessions.
   - **Tests:** two module copies get one secret; built-mode refusal for `production`, `staging`, `local` and unknown; sign-in's 503; health's 503. Correct As built and the README, which say "per process" and "no setup".
2. **User email PATCH (bug 2).** On staging, a real address in `PATCH /api/users/<id>` gets 400 with `STAGING_EMAIL_MESSAGE`, and the row is unchanged. The route passes `await appEnvironment()`. `patchUser`'s `environment` becomes required, so the type check catches an omission. The regression test goes through the route handler with `APP_ENV=staging`. `local` and `production` stay as they are.

**For the human**

- **Deviation:** `/api/health` isn't in the plan's file list, and it's what both deploy jobs read. Without the secret, a staging or production deploy job fails after the Worker is already up. This is the intended loud failure, and it follows the owner's rule. Owner's list step 2 still comes first.
- **Secrets:** nothing for the owner to generate beyond the existing list. A built local run (`pnpm preview`, `wrangler dev`) now needs a made-up secret in the process.

**Minors for gate 3, no fix planned**

- **Bug 3:** staff can't self-request a reset, by the code on every environment. Answering 200 would falsely say a link was sent. Wiring `approvalMailer` is a separate change, and Acceptance 39 allows it if done.
- **Bug 4:** reword Acceptance 12 to "401 or 403", or change the route. No access is gained.
- **Bug 5:** pass the token from the page. Small, separate. Also the `current!.user` server error on `/`.

**Fix status (round 1):** 1 fixed, 2 fixed, both with regression tests that fail on the code before; see **As built**, Retro round 1 fixes. Minors 3, 4, 5 not touched.

**QA recheck:** 1, 3, 10, 12 (sign-out only), 19 and 24 for the session after fix 1, with no secret on `next dev`; 34, including unknown `APP_ENV` on a real build; 7, 20, 22 and 40 for the PATCH path, through the route on staging env. Finish the partials: 36, 39, 41.

### Round 2

QA recheck: PR #34, comment 6713615557, local run on 8 Nov 2026, on `f9fe8a6` (portal 0.3.34). Fixes 1 and 2 hold; 36 and 39 now pass. Causes below were read from the code and from the pinned package source (`better-auth` 1.7.18, `@better-auth/core` 1.7.18, `@better-auth/infra` 0.4.27, `@opennextjs/cloudflare` 1.20.12, `wrangler` 4.151.3) by the Senior Developer. None of it was run in this retro.

| Bug | Severity | Root cause | Why missed |
|---|---|---|---|
| 6. Built Worker with the plugin on sends no dashboard events (41, 32) | Major, staging dashboard only | **Confirmed in source, not run.** Every event in `@better-auth/infra` goes through `ctx.context.runInBackground(track())` (`dist/index.mjs`, `initTrackEvents` and each `track*`); nothing awaits it. `better-auth`'s `create-context.mjs` sets `runInBackground` to `options.advanced?.backgroundTasks?.handler`, or else to `p => { p.catch(() => {}) }`: fire and forget. `createLibrary` sets no `advanced.backgroundTasks`. In `workerd`, a promise not given to `ctx.waitUntil` is cancelled when the response ends, so the `POST /api/v1/events/track` never goes out. Node (`next dev`, vitest) keeps the process alive, so it does go out there. Sends are chained: the outer `track` reads the user, then `trackEvent` waits for `getCurrentAuthContext()` and calls `runInBackground` again for the fetch, so the handler is used twice per event. OpenNext puts the request's `ExecutionContext` on `getCloudflareContext().ctx`; the portal already hands work to `ctx.waitUntil` in `payment-links-runtime.ts` and `player-approvals-runtime.ts` | **Plan:** Approach lists the library options but never says what runs after the response; events were "seen only as the plugin's outgoing requests, with `fetch` stubbed" (As built, Not verified). **Tests:** all event checks run in Node, where fire and forget completes. **Missed signal:** As built, Mistake to know about: the staging build in `workerd` sent nothing to the local stub, and the cause wasn't established. That was this bug. Likely good news for that note: those up to 9 sign-ins probably sent nothing to the vendor either (inferred, not proven) |
| 6a. Found in this retro: no failed sign-in event is ever sent, on any runtime (41) | Minor, by design in effect | **Confirmed in source.** `better-auth` `dispatch.mjs` `getHooks` runs the user's `hooks.after` before plugin after-hooks, and `runAfterHooks` replaces `returned` with each hook's result. The portal's after hook turns a failure into `ctx.json({ error }, { status: 401 })`, which isn't an `Error`, so the plugin's check `ctx.context.returned instanceof Error` before `trackEmailSignInAttempt` is false. Matches QA: no failure event on `next dev` in rounds 0 and 1 | **Plan:** Acceptance 41 expected a failure event and its content; nobody read the hook order. **Tests:** a stubbed-`fetch` test would only show no request, and none asserted a failure event was sent. It sends less to the vendor (no email as typed), which the plan wanted anyway |
| 7. `--rehearse <dir>` puts R2 and D1 in different roots | Minor, rehearsal only | **Confirmed in source.** `scripts/lib/staging-target.ts` passes `--persist-to <dir>` to `wrangler d1 execute`, and wrangler adds `v3` (`getDefaultPersistRoot`), so D1 is `<dir>/v3/d1`. The R2 side calls `getPlatformProxy({ persist: { path: <dir> } })`, and `getMiniflarePersistRoot` uses that path as the `v3` root itself, so R2 is `<dir>/r2`. A Worker with `--persist-to <dir>` reads `<dir>/v3/r2`. Real staging is one remote bucket, not affected | **Code:** the two wrangler APIs treat the same word differently, which isn't documented. **Tests:** the scripts' local tests use one in-memory bucket; only a rehearsal next to a local Worker shows it |
| 7a. Throttled check reported as "GHL is not answering" | Minor | **Confirmed.** `portalAnswers` in `scripts/staging-check.ts` returns the sign-in's status as `players` when sign-in isn't 200. The 11th `seed-admin` sign-in in 15 minutes gets 429 (Acceptance 6), and `src/lib/staging-data.ts` then prints "`GET /api/players` answered 429, so GHL is not answering" | **Code:** one field carried two meanings. **Tests:** the failure case stops the GHL stub, never the sign-in |
| 3, 4, 5 | Minor, not from this PR | Unchanged; see Round 1 | |

**Partial, not bugs:** 41's failure event (6a). 39's approver notice not run; its recipients are `@example.test` approvers on staging.

**Scope:** fix 6 stays in scope. It's the plugin's own wiring in `src/server/better-auth.ts` and `src/server/auth.ts`, which the plan already changes; no new package, env name, secret or route. It makes events actually leave on staging, which Decision 12 accepted and Acceptance 32 needs; no deviation.

**Fix list**

1. **Events after the response (bug 6).**
   - `createLibrary` takes an optional `background: (work: Promise<unknown>) => void` in `LibraryConfig` and, when given, sets `advanced.backgroundTasks.handler` to it. `getAuth()` passes `work => ctx.waitUntil(work)` from `getCloudflareContext({ async: true })`, the same pattern as `payment-links-runtime.ts`. Call it on `ctx`, not detached, or `workerd` throws Illegal invocation.
   - Side effect to know: with a handler set, `runInBackgroundOrAwait` no longer awaits. In this config it's reached only by paths that are off (library mail callbacks, rate limiter, `activityTracking`, security); state that in the comment.
   - Expected: on the built staging Worker with the plugin on, one seed sign-in sends `user_signed_in` and `session_created` to the vendor URL before the request's lifetime ends, and sign-out sends its event. Response body, status, cookie and timing as before. The plugin off: `background` may be set, `fetch` still sees no Better Auth host (25, 34 unchanged).
   - Tests: the handler receives the work; with a `background` that only collects promises, no vendor request happens until they're awaited, and after awaiting, the stubbed `fetch` gets `/api/v1/events/track` with seed name and email only. The test must fail on `f9fe8a6`.
   - Correct As built, Mistake to know about: name the cause.

**Minors for the human, no fix planned**

- **6a:** no failed sign-in event reaches the vendor. Recommend accepting it, as it sends less, and rewording 41 to "no failure event is sent; the success event holds only the seed account's data". The alternative, throwing from the after hook, changes the sign-in body and status the form relies on.
- **7:** pass `persist: { path: join(resolve(dir), "v3") }` to `getPlatformProxy`. Rehearsal only.
- **7a:** report a failed check sign-in as its own line ("seed-admin sign-in answered 429"), not as `players`. On real staging the owner's list signs in as `seed-admin` about 3 times plus QA, so 10 in 15 minutes is reachable.
- **3, 4, 5:** unchanged from Round 1.

**Fix status (round 2):** 1 (bug 6) fixed, and 6a done as the owner decided (Decision 19), each with a regression test that fails on `f9fe8a6`, and proven on the built staging Worker with the loopback stand-in; see **As built**, Retro round 2 fixes. Minors 3, 4, 5, 7, 7a not touched. Portal 0.3.35.

**QA recheck:** 41 events and 32's precondition, on the built staging Worker (`CLOUDFLARE_ENV=staging opennextjs-cloudflare build`, `wrangler dev`, `APP_ENV=staging`, made-up secret and key). Regression on the same build: 3, 9, 12, 25 (plugin off, no Better Auth host), 33, 34. Unit tests and `pnpm run check`.

**How to prove events with no vendor calls:**

- Run every process under `sandbox-exec` with anything but loopback denied, as in round 1, and log DNS lookups; none may name `better-auth.com`.
- Point the plugin at the loopback stand-in with `BETTER_AUTH_API_URL` and `BETTER_AUTH_KV_URL` (read in `@better-auth/infra` `constants`), in the Worker's local vars, not in `.env.staging`.
- The stand-in logs method, path and body keys of each request, and answers `/api/v1/events/track` with 200 after a 1 s delay, so a send not held by `waitUntil` would be cut off.
- Pass: for each of 3 sign-ins, `user_signed_in` and `session_created` arrive, each holding only that seed account's name and email plus IP and user agent; sign-out arrives too. A second run on the same `wrangler dev` (warm isolate) gives the same. Fail on `f9fe8a6` with the same steps, to show the check can fail.

### Round 3, closing

QA recheck: PR #34, comment 6716140430, local run on 8 Nov 2026, on `f507dc1` (portal 0.3.35), built staging Worker with a loopback stand-in. Bug 6 is fixed: 36 events over 3 rounds, all held by `waitUntil`, no token, password or key in them. Decision 19's `user_sign_in_failed` is sent, and the client answer is unchanged. Regression 3, 9, 12, 25, 33, 34 and `pnpm run check` pass. No new bug.

| Bug | Severity | Root cause | Why missed |
|---|---|---|---|
| `current!.user` server error on `/workspaces` with no session | Minor, not from this PR | Same as bug 5's note on `/`: the page reads the session with a non-null assertion before its redirect. `(app)/workspaces/page.tsx` is unchanged here | Outside this plan's files; only the Worker log shows it |

**Fix list:** No fixes needed. Local QA is done; what's left needs real staging (Acceptance 31, 32, 37, 42, 43) and `Secure` on https (3).

**Minors for gate 3, no fix planned:** 3 (staff reset 503), 4 (403 not 401 on `/api/users`), 5 (`/reset-password` hydration, `current!.user` on `/` and `/workspaces`), 7 (rehearsal persist roots), 7a (throttled check worded as GHL down).

**Merging into `staging`:** `origin/staging` (`v0.3.31-staging`) isn't in this branch. A dry merge conflicts only on `apps/portal/package.json` (version, and the scripts block: keep 0081's four, drop `staging:refresh`, keep 0076's `video:*`) and the `PLAN_STATUS.md` header line. Migrations `0020` to `0023` don't clash, and `staging-refresh.ts` goes cleanly.
