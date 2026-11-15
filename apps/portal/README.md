# FutXPerform Portal

Next.js portal on Cloudflare Workers, using D1, private R2 storage, Better Auth and GoHighLevel (GHL). Shared UI comes from [`@fxp/design-system`](../shared/design-system).

## Local setup

Requires Node 20.9+ and pnpm 10. Run from the repository root:

```sh
pnpm install --frozen-lockfile
pnpm --filter @fxp/portal db:migrate:local
pnpm --filter @fxp/portal bootstrap:admin
GHL_READ_ONLY=true pnpm dev:portal
```

Restore the encrypted environment files and obtain their private keys first. `bootstrap:admin` creates a local admin through an interactive, masked password prompt. Local migrations and bootstrap do not modify production.

Local development loads **production configuration** by default. Keep `GHL_READ_ONLY=true` for testing; use the local stubs below when testing approvals or profile edits. Never submit the real embedded CV form during QA: its browser request goes directly to GHL.

## Configuration

Settings are committed as dotenvx ciphertext in `.env.production` and `.env.staging`. Private keys stay in gitignored `.env.keys` as `DOTENV_PRIVATE_KEY_PRODUCTION` and `DOTENV_PRIVATE_KEY_STAGING`. Never commit plaintext secrets or `.env.keys`.

- `dev`, `build` and `preview` use `.env.production`. Deployment selects `.env.<environment>`; builds reject plaintext settings.
- Runtime lookup: Worker bindings/secrets → process environment → embedded ciphertext. Cloudflare decrypts with its `DOTENV_PRIVATE_KEY` secret.
- Avoid stale `.env.local` files, which Next.js can load. Do not use `.dev.vars` as the portal's normal configuration.
- After changing encrypted settings, re-encrypt and redeploy. Upload a replacement private key separately after rotation.

| Setting | Purpose |
| --- | --- |
| `APP_URL`, `BUSINESS_TIME_ZONE` | Public portal URL and payment/business dates |
| `BETTER_AUTH_SECRET` | Required for built/deployed runtimes; use a different secret per environment |
| `BETTER_AUTH_API_KEY` | Optional Better Auth dashboard integration in staging/production |
| `BETTER_AUTH_SENTINEL` | `on` enables observe-only checks; `off` disables them |
| `GHL_PRIVATE_TOKEN`, `GHL_LOCATION_ID` | Server-side GHL access |
| `REQUIRED_CONTACT_TYPE` | Player contact type; defaults to Customer |
| `GHL_READ_ONLY` | Blocks server-side GHL writes; always enforced on staging |
| `RESEND_API_KEY`, `RESEND_MAIL_FROM` | Email delivery; sender must use a verified Resend domain |
| `SUPPORT_CONTACT` | Support details in player emails and Welcome PDFs |
| `CV_FORM_URL` | Player-facing CV form; HTTPS outside local development |
| `SEARCH_ENGINE_TOKEN` | Must match the search engine's token |
| `SYNC_CRON_SECRET` | Must match the contact-sync Worker's secret |

Run these from `apps/portal`:

```sh
pnpm env:encrypt                 # .env.production
pnpm env:encrypt:staging         # .env.staging
pnpm secrets:upload --env staging   # or production; uploads only DOTENV_PRIVATE_KEY
```

## Roles and access

| Role | Access |
| --- | --- |
| Admin | User management, players, imports, approvals, payments and all workspaces |
| Staff | Assigned workspaces; Highlight Editors is opt-in |
| Closer | Closer Dashboard, onboarding, own registrations, own read-only approvals and Settings |
| Player | Own profile, CV/video workflows and Settings |

APIs enforce role, status and ownership on every request; writes require the same origin unless explicitly machine-authenticated. Player Approver is a separate flag assigned to active admins in User Details. The last active admin and last active approver are protected.

Roles/workspaces: [`src/lib/hubs.ts`](src/lib/hubs.ts). Navigation: [`src/lib/nav.ts`](src/lib/nav.ts).

## Core workflows

### Players and GHL

`/players` and player profiles primarily read D1 snapshots. `/players/import` supports the one-time Lark `.xlsx` seed, later imports and imports by email. Complete the seed before using lists or sync. A player the seed, a later import or import by email adds gets a portal account without a password and the plan 0067 invite link email to set one (plan 0097; skipped: no, invalid or shared email, an existing account, Paused, and on staging any address the mail guard refuses). The nightly sync creates no accounts. The Player accounts card on `/players/import` checks counts (changes nothing) and creates the missing accounts for players imported earlier, sending at most 25 invites per press.

Imports and sync add eligible GHL contacts and refresh existing profiles **without changing existing portal statuses**. Activate, complete, pause, unpause and renew update D1 only; pause requires a reason. Approvals and profile edits can write GHL in production.

Production sync runs daily at **02:30 Manila** through the private contact-sync Worker; staging has no schedule. Admins can use **Sync now**. The cron endpoint uses `x-fxp-cron` authentication. An incomplete GHL read is refused; failed refresh chunks can be retried.

`POST /api/webhooks/ghl/contact-sync` currently echoes valid JSON and returns 400 for invalid JSON; it does not update D1.

See [import/sync design](../../docs/6-delivery-planning/0083_ghl_contact_import_and_daily_sync.md), [`players-store.ts`](src/server/players-store.ts) and [contact-sync README](../ghl-contact-sync/README.md).

### Onboarding, approvals and payments

1. Admin or closer saves a registration as Awaiting payment.
2. Admin or submitting closer sends a one-time payment link.
3. Player uploads a receipt; registration moves to Pending Approval.
4. A designated approver reviews the payment and approves, rejects or requests changes.
5. Approval updates/creates the GHL contact and adds `pro_pathway`, then creates or links the player account and sends activation instructions and a Welcome PDF when available.

Payment links expire after 24 hours, are single-use and are revoked by resend. The admin or submitting closer can send one while the ledger balance not yet reported (price minus verified and Provisional payments) is above zero, in any status but On Hold, including Approved; with no ledger price only Awaiting payment, Pending Approval and Changes requested qualify. A link stops working once that balance reaches zero. An Approved player's upload keeps them Approved and posts a Provisional payment for an admin to verify (plan 0095). Receipts accept PDF, PNG, JPEG or WebP up to 10 MB; extension, MIME type and file signature must agree. Files remain private in R2 and are served through authorized portal routes.

The double-entry ledger stores integer minor units. **Remaining balance = total price − verified payments**; provisional receipts do not reduce it. Closers report payments on their own registrations; admins verify, approve custom schedules and reverse verified entries. Posted ledger entries are reversed, never edited. Payment method is no longer collected.

Approval requires the explicit payment-check confirmation, even when ledger payments are verified. A failed player email does not undo an approval. Corrections create a replacement registration and invalidate its old payment link.

See [`player-approvals.ts`](src/server/player-approvals.ts), [`payment-links.ts`](src/server/payment-links.ts) and [`payments-ledger.ts`](src/server/payments-ledger.ts).

### Player CV and video

Players use `/player`; profile access is resolved from their session and linked contact, never a client-supplied player ID.

The player's Home has the tabs Overview, Intake, CV Upload, Video Highlights and Activity (plan 0091). CV Upload holds the CV card; Video Highlights shows the player's one video as a read-only board in the player's own step names, and its card opens a modal with the submit, approve and revision controls (a "Send your footage" button above the empty board opens the submit form). The old `?tab=assets` opens CV Upload. The Highlight video and Transfermarkt links end the Overview's Player Information. Admins' `/players/<id>` keeps its Assets tab.

- **CV:** upload a PDF up to 10 MB or use `CV_FORM_URL`; admins review at `/cv-review`, then the player approves or requests changes. CV revisions are unlimited. Approved PDFs remain private.
- **Video:** players submit photo/clip links; admins review at `/video`. **Next** assigns the eligible editor (active staff with Highlight Editors access) with the fewest open videos (Ready for editing, Editing, Revision), random among equals; the initial request accepts no editor selection. With none eligible, Next is disabled with a Users access notice. Admins can **Change editor** only during Ready for Editing, Editing or Revision; the current editor is excluded. Handovers keep the stage, assets, links, revisions and original 24–48-hour deadline. Migration `0032_video_assignment_events.sql` adds nullable assignment audit fields; admins see old/new editor names, replacement editors see activity only from their handover onward, and legacy history keeps its existing fallback. Guarded atomic writes reject stale ownership/stage or lost eligibility without false events. Assigned editors work at `/video/editing`, where they upload the final video (MP4, MOV or WebM up to 2 GB) or paste its link, with a CapCut project ZIP (up to 500 MB) or link, required once per video (plan 0094). Uploads go in 50 MB parts through R2 multipart to `videos/<contact>/edits/`; the player can play the final only from Player Review on and never gets the CapCut item. A player's revision request notifies the assigned editor, and highlight editors have the bell. With a revision request the player can add forgotten clips (upload several at once, or a link; same clip rule, at most 10 clips on the whole video); the editor and admin notices and the activity log say how many were added (plan 0096). Admins perform the final check before player review. Up to three player revisions. Editor views exclude contact/payment details and private staff notes.
- Video workflow changes currently send no email and write nothing to GHL; reminders and final-link synchronization remain separate work.

Rules: [`cv.ts`](src/lib/cv.ts), [`video.ts`](src/lib/video.ts). Detailed [CV](../../docs/6-delivery-planning/0075_cv_upload_workflow.md) and [video](../../docs/6-delivery-planning/0076_video_highlights_workflow.md) plans.

## Authentication and email

Better Auth handles sign-in/out and sessions at `/api/auth`. Its user model maps to `account`; credentials map to `credential`. Public sign-up is disabled. Passwords use PBKDF2-SHA256 with 100,000 iterations; [`credentials.ts`](src/server/credentials.ts) owns password writes.

Sessions use signed HttpOnly, SameSite=Lax cookies, expire after seven days and do not slide. Account eligibility is checked on every request. Password changes revoke other sessions; admin reset-to-default requires a change at the next sign-in. Standard staff invitations use the [default password](src/server/default-password.ts) and require a first password change; player activation links let players choose their password.

Staging accepts real account/onboarding emails and keeps GHL read-only. Admin-only `POST /api/onboarding/player-credentials` creates a staging player login from a GHL contact with an explicit password-change setting; it refuses existing accounts and is unavailable outside staging. Real-email staging sign-ins bypass dashboard/Sentinel plugins.

**Outbound mail is guarded separately:** production can send normally; local sends only to Resend test inboxes. Staging also permits the owner's labelled test aliases. Ordinary real player addresses remain blocked. See the exact allowlist in [`mail-guard.ts`](src/lib/mail-guard.ts). Missing mail settings prevent delivery. Preview templates without sending:

```sh
pnpm --filter @fxp/portal mail:preview
```

## Deployment and operations

- Staging and production have separate Workers, D1 databases and private R2 buckets. Resources must exist before deployment; keep `portal-files-staging` and `portal-files-production` private.
- Apply migrations before deploying matching application code. Workflows deploy search/PDF services before the portal, then contact sync. See [staging](../../.github/workflows/deploy-staging.yml) and [production](../../.github/workflows/deploy-production.yml) workflows.
- Bump `apps/portal/package.json` for a release. A prerelease tagged `v<version>-staging` targets `staging`; a production release tagged `v<version>` targets `main`.
- Configure a 30-day R2 lifecycle rule for `welcome/`; the portal also refuses expired Welcome PDFs.
- Enable at least one active Player Approver, verify the Resend sender domain and validate GHL contact scopes/custom-field mappings before live approvals.
- Public `GET /api/health` checks D1 and authentication configuration; it returns readiness, package version and environment (503 when unready). Settings also shows the version.
- Back up D1 before auth migrations. `auth:cutover --env <environment>` is dry-run by default; `--yes` applies it. Rollback requires compatible database and application versions.
- Seed tooling requires a random `STAGING_SEED_PASSWORD` of at least 32 characters; keep it out of committed files.
- Staging-only tools: `staging:wipe`, `staging:seed`, `staging:check`; writes require `--yes`. `staging:seed --fill-search --yes` fills the search copy through the portal API. The checker evaluates the seed-data baseline, so deliberate real staging records can fail its fake-data checks. Wipe removes staging data and files.

Contact suggestions use the private `SEARCH_ENGINE` service binding. Start it locally with `pnpm dev:search-engine`; suggestions remain empty until the initial seed finishes. Admin API: `POST /api/search/seed`, `GET /api/search/status`. See [search engine README](../portal-search-engine/README.md) and [Welcome PDF README](../welcome-pdf/README.md).

## Verification

From the repository root:

```sh
pnpm run check          # typecheck, lint and tests; required before code pushes
pnpm build
pnpm preview:portal     # production-equivalent Worker runtime; requires an auth secret
```

The pre-push hook runs checks for code pushes; GitHub Actions handles deployment. After changing bindings, run `pnpm --filter @fxp/portal cf-typegen`.

Local fixtures/stubs: `video:player`, `video:seed`, `video:stub`, `verify:cv-seed`, `verify:cv-stub` (portal package scripts). They support local QA without changing real GHL data; see [`scripts/verify`](scripts/verify).

Production Playwright checks use gitignored root `.env` credentials and run via `pnpm --filter @fxp/portal e2e:prod`. They can create `PWTest` registrations and provisional payments; never confirm real approvals, verification or reversals during QA. Feature checks use explicit `E2E_*` opt-ins. Review and remove test data with `e2e:cleanup --dry-run` before applying cleanup.
