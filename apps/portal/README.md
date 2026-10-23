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
- **D1:** migration `0007_onboarding_submissions.sql` adds `onboarding_submissions` (id, player and guardian email, GHL contact ID, answers as JSON, `files_json`, status). `files_json` is a one-item list `[{ key, name, size, type }]` for the receipt (`type` is the verified MIME type, `name` the file name the player had, cleaned). The submit path no longer writes GHL (see Player onboarding (admin only)), so the row is written right after the file is stored. The later migration `0008_player_approvals.sql` changed this table (status, review columns, nullable GHL contact ID).
- **Receipt upload:** the design-system `UploadDropzone` (drag and drop or Choose file, shows the file name and size, Remove or Replace, inline error; keyboard operable). One file, PDF, PNG, JPG/JPEG or WebP, 1 byte to 10 MB. The extension, the declared MIME type and the file's first bytes must agree (PDF `%PDF`, PNG signature, JPEG `FF D8 FF`, WebP `RIFF....WEBP`): a renamed file is refused. Rules live in `src/lib/onboarding.ts` and run in the browser and on the server. Server answers: no file or an empty one 400, a type that is not allowed or does not agree 415, over 10 MB 413, each with a short message for the field. The receipt is required: "Attach your payment receipt."
- **Receipt storage:** private R2 bucket, binding `PORTAL_FILES` (`wrangler.jsonc`: `portal-files` by default and in production, `portal-files-staging` in staging; typed in `src/cloudflare.d.ts`). The object key is `submissions/<submission id>/<random>.<pdf|png|jpg|webp>` (a random name; the player's file name is never in the key), stored with its verified content type. There is no public URL and no route that serves it yet; staff access has to be built (see Not built). Order: store the file, GHL upsert, tag and note, then the D1 row; if anything fails after the upload, the stored file is deleted and no row is written. If the bucket binding is missing the form answers 503 instead of accepting a submission without its receipt. In GHL the note gets one line, `Receipt received (PDF, 1.2 MB)` (type and size), and never a file link.
- **Before the next production deploy:** the R2 bucket `portal-files` must already exist in the Cloudflare account (`wrangler r2 bucket create portal-files`), or the deploy fails because the Worker binds a bucket that is not there. The bucket for staging is `portal-files-staging`. The deploy workflow (`.github/workflows/deploy-portal.yml`) does not create it. Keep the bucket private (no public access, no custom domain). Local development and tests use a simulated bucket and need nothing.
- **Tests** mock `fetch`, so nothing touches GHL; test only against a single live contact before enabling widely, because tag changes can trigger GHL automations.

## Player onboarding (admin only): Players → Onboarding Player

Since plan 0022 there is no public form. An admin enters the player's details at **Players → Onboarding Player** (`/players?section=onboarding`, a top-level tab beside **Player Management**, which is the default and holds the existing lists, filters and actions). The tab is shown to admins only, the section is kept in the URL so it can be linked, and `/onboarding` is only a redirect there: signed-out visitors are sent to sign in, and nothing is served anonymously. Staff, even with the Player Management hub, do not see the tab and `?section=onboarding` shows them the player list. Hiding the tab is layout only: `POST /api/onboarding` and the receipt route check the session on every request.

The form is the first step of the old onboarding wizard (plus the payment receipt): payment method (Zoho, Shopify, Wise, Revolut, Airwallex or Bank transfer, with provider logos and an "Open payment provider" button), first name, last name, Program (Single Window, Double Window or VSL), whether the contact is the player or the guardian, player's email, guardian's email (required for a guardian), WhatsApp number (country picker), a required **Payment receipt** upload under it (one PDF, PNG, JPG/JPEG or WebP file, up to 10 MB, drag and drop or choose a file) and a required consent tick ("the player (or guardian) has agreed to the privacy statement"; the final wording is still a placeholder). A submission goes to **Player Approvals** as `pending_review` and shows a reference; the player is **not** added to Player Management until the approver approves it. The payment method is only recorded and the receipt is only stored for staff to check: no payment is taken.

- **Validation:** one zod schema in `src/lib/onboarding.ts`, run in the browser at submit (every problem is shown inline and focus moves to the first invalid field) and again on the server (required names, a payment method from the allowed list, valid emails, Program and role from the allowed lists, guardian email when the respondent is the guardian, phone rules from `@fxp/design-system/phone`, consent). It is strict: any other field is rejected. The receipt is checked on its own (see Receipt upload): the browser looks at the type and size when a file is chosen and again at submit (including its first bytes), the server checks everything again.
- **Drafts:** answers are kept in this browser's `localStorage` (`fxp-onboarding-draft`), saved automatically a moment after each change, restored on refresh and cleared after a successful submit. The consent tick is never restored. Drafts from the earlier longer form are read with their extra fields dropped. The receipt file is never saved in a draft (a file cannot go into `localStorage`): after a refresh the answers come back and the receipt has to be chosen again.
- **API:** `POST /api/onboarding` with `multipart/form-data` and two parts: `answers` (the answers as a JSON string, at most 16 KB) and `receipt` (the file); any other part is rejected (400). Handled in `src/server/onboarding.ts`. Checks, in order: same-origin (403), an active session (401), an admin who has finished the first password change (403 for staff and for an admin still on the default password; a failed session lookup is a 500), content type and declared length (411 without one, 413 over the cap), a per-admin rate limit in D1 (60 requests per hour, 429), the body read with a hard cap on the bytes actually received (the receipt cap of 10 MB plus 64 KB for the answers; a lying `Content-Length` does not help, 413), strict validation (400), the receipt checks (extension, declared type and first bytes must agree, 415), then the receipt goes to private R2 storage under `submissions/<id>/<random>.<ext>` and the D1 row is written; a failed row write deletes the file. Failed checks answer before the body is read. Answers to the browser are generic; logs carry an event name and a status, never answers, file names or personal data. No Turnstile and no honeypot: the endpoint is no longer public.
- **GHL:** submitting makes **no GHL call** (no contact, tag or note). A submission reaches GHL only when the approver approves it, see [Player Approvals](#player-approvals-player-approvals). The mapping of the answers to GHL custom fields (`ONBOARDING_FIELD_LABELS`, `buildContact`) lives in `src/server/onboarding-ghl.ts` and is used by the approval.
- **Contact type:** GHL's upsert call has no `type` property, so the portal cannot set Customer. Approval adds the `pro_pathway` tag (the Onboarding tab of Players needs it), but the contact keeps GHL's default type, and the Players tabs filter on type Customer. Not verified against the live account.
- **D1:** `onboarding_submissions` (migration `0007_onboarding_submissions.sql`, rebuilt by `0008_player_approvals.sql`; `0009_onboarding_submitted_by.sql` adds `submitted_by_user_id` and `submitted_by_email`, the admin who entered it and their email as it was then; rows from the old public form keep them empty and Player Approvals shows "via the public form"). The submission time is `submitted_at`. A submission is written with status `pending_review`, version 1 and no GHL contact ID, after its receipt is stored; a failed write deletes the receipt. The `files_json` column is `[{ key, name, size, type }]`. Nothing here is written to GHL.
- **Testing without GHL:** set `GHL_API_BASE=http://127.0.0.1:<port>` (loopback only; anything else is ignored) to point the GHL calls at a local stub, plus dummy `GHL_PRIVATE_TOKEN` and `GHL_LOCATION_ID` in the process environment (dotenvx does not override variables that are already set). The automated tests mock `fetch` and never reach GHL.
- **Not built:** the final privacy and consent wording (the checkbox text is a placeholder), the longer profile questions (player details, football profile, club history, playing profile, CV and media, additional details), emailing the applicant about a decision (see the open question in 0018), receipt retention or deletion rules, virus scanning of uploads, and payment processing (the payment method is only recorded).

## Player Approvals (`/player-approvals`)

Staff review of onboarding submissions (entered by an admin at Players → Onboarding Player) before a player is admitted to Player Portal Management. Admins and staff with the Player Management hub can open the queue and each submission. **Only a Player Approver can decide.** A Player Approver is an active admin with the Player Approver flag, designated in **User Details** (Manage Users → the user → Player Approver switch). Sidebar: "Player Approvals", with a count of pending submissions for people who can open it.

- **Designating an approver:** the switch is shown only for admins. It stores `account.is_player_approver` (migration `0010_player_approver.sql`, default off). `PUT /api/users/[id]/player-approver` with `{ enabled }` is same-origin, needs an active admin who has finished their password change (401 without a session, 403 otherwise), and refuses targets that are not an active admin (409 with the reason). Each change is audited (`user.player_approver_changed`, with the actor, the target, and the old and new values). Saving the value already stored is a no-op.
- **Checked on every decision:** the decision handler reads the flag from D1 on each request, through the session lookup, and requires an active account, the admin role, no pending password change and the flag. A change applies to the next request; there is no cached permission. Receipts are open to admins only (every approver is an admin).
- **Changing an account:** demoting an admin, disabling the account or moving it back to invited clears the flag in the same change (audited with the reason). Re-enabling or re-promoting an account does not restore it; an admin designates it again. The user PATCH ignores any flag field. **The last active approver cannot be removed, disabled or demoted** (409, "Designate another Player Approver before removing this one."). The check is a read before the write, like the existing last-active-admin rule, so two admins acting at the same moment could in theory both pass it.
- **No approver means nobody can decide** (fail closed): when no active admin holds the flag, the queue and the review page show a banner and every decision is refused.
- **Queue:** `GET /api/player-approvals?view=&q=&page=&pageSize=` (`src/server/player-approvals.ts`). Views: `pending_review` (Pending), `approved`, `changes_requested`, `rejected`. Search covers first and last name, player email, guardian email and program. Newest first, 25 per page (up to 100). Reads only D1, so it works without GHL.
- **Review:** `GET /api/player-approvals/[id]` returns the answers in sections (Player; Program and payment; Guardian details when a guardian filled in the form), the other submissions with the same email (shown as a repeat, never merged), and the decision history. Staff see the answers but not the receipt.
- **Receipt:** `GET /api/player-approvals/[id]/receipt` streams the private R2 object to admins only. There is no public or signed URL. The response is `Content-Disposition: inline` with the player's file name (plus an ASCII fallback), the stored type (PDF, PNG, JPEG or WebP), `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff` and `frame-ancestors 'self'` (only the portal itself can show it in the receipt viewer). A cross-site request is refused, and every request needs a session.
- **Decisions:** `POST /api/player-approvals/[id]/decision` with `{ decision: "approve" | "request_changes" | "reject", reason?, version }`, same-origin only. A reason (1 to 1000 characters) is required for reject and request changes, and an approval takes none. `version` is the version the approver saw: a different one, or a submission that is no longer pending, is a 409, and so is a second approval. Corrections are new submissions: a repeated form gets its own row in Pending, and the earlier one keeps its status and history.
- **Approval is the only write to GHL.** In order: load the custom fields; upsert the contact by email with the mapped custom fields and a note; add the `pro_pathway` tag; then record the decision in D1 in one batch that is conditional on the status and version. A GHL failure records nothing (the submission stays pending, with no history row). An undo deletes a contact this approval created only when the submission is still pending at the version the approver saw and this decision is not recorded (checked again just before the delete). A request that loses a race never deletes anything: another request owns the decision and any contact it wrote. A retry after a failed D1 write repeats the upsert and the tag (both idempotent), and may add a second note. Approval never sets Program Status, payment, profile or opportunity access.
- **History:** `onboarding_decisions` holds one row per decision and is never updated or deleted. It records the decision, the status it came from, the reason, the approver's account, the time, and the GHL contact ID for an approval.
- **Open:** how applicants hear about a decision (no email is sent; see 0018); the contact type (above); two decisions made at the same moment can both reach GHL before D1 settles which one wins; the losing request writes nothing more and deletes nothing.

## Before this works in production

Item 1 blocks every production approval. Items 2 to 4 must be done before go-live (item 3 blocks the deploy).

1. **Designate a Player Approver in User Details.** After the release that adds migration `0010` (applied before the deploy, as for every migration), an existing admin opens Manage Users → the admin's account → **Player Approver**, switches it on and confirms. Production has no approver yet and `PLAYER_APPROVER_EMAILS` is not set there (the setting is retired), so this step is required. Until an active admin is designated, nobody can approve, reject or request changes: the queue shows a banner and every decision is refused (403).
2. **Approved players do not appear in Players until the GHL contact type is Customer.** GHL's upsert call cannot set the type, and the Players tabs filter on Customer. Approval adds the `pro_pathway` tag, so the player lands in the Onboarding tab only once the type is Customer (a GHL workflow, or another route; see 0018, open question 2). Not verified against the live account.
3. **Create the R2 bucket `portal-files`** (and `portal-files-staging` for staging) before the next deploy; receipts are stored there and the deploy fails without it.
4. **Run one approval against a throwaway GHL contact** before using it on real applicants. Everything so far ran against the loopback stub.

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

- Create the R2 bucket `portal-files` once before the next production deploy (and `portal-files-staging` before a staging deploy); the Worker binds it as `PORTAL_FILES` for onboarding receipts and their staff view.
- Restart `pnpm dev` after pulling the binding so the local simulated bucket is available.
- Designate Player Approvers in User Details (see Before this works in production above). `PLAYER_APPROVER_EMAILS` is retired. For a one-time move from it on a local database, `pnpm --filter @fxp/portal approvers:migrate` is a dry run that prints what would change; add `-- --write` to apply. It sets the flag only on accounts that are active admins, reports every other listed address, and never targets production.
- Apply reviewed additive migrations before each staging/production release: `wrangler d1 migrations apply <database> --env <staging|production>`.
- Generate binding types with `pnpm --filter @fxp/portal cf-typegen` after modifying `wrangler.jsonc`.
- Bootstrap is interactive and takes no password argument: `pnpm --filter @fxp/portal bootstrap:admin`. It also accepts protected local-fixture stdin only for automated local verification; use the interactive masked prompt for people.
- Authentication uses random opaque session tokens and needs no application-wide signing secret. `secrets:upload` uploads only the dotenvx private key; put any future mail-provider secrets in the encrypted `.env`.
- Revoke sessions by deleting session records for the affected account. The account-table migration requires matching application code; restore the database backup together with the old application for rollback.

## Security model

Only active admin users can query or mutate users. The API rechecks role/status on every request; role and hub-access changes delete sessions; the last active admin cannot be demoted or disabled. The Player Approver flag can be changed only by an active admin who has finished their password change, through its own endpoint, and only for an active admin; the flag is cleared when that admin is demoted or disabled.  Roles are limited to `admin` and `staff`; hub lists are validated on the server (known hubs only, at least one for staff).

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
