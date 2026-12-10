# FUTXPERFORM

FUTXPERFORM uses this portal for sign-in, dashboards, user access and player management. The portal connects to GoHighLevel (GHL).

## Layout

| Path | What |
|---|---|
| `apps/portal` | Next.js 16 app on Cloudflare Workers (OpenNext) with D1. It supports Admin, Staff, Closer and Player roles, workspace access, players and payment links. See its [README](apps/portal/README.md). |
| `apps/portal-search-engine` | Private Hono Worker (plan 0034). It refreshes a D1 copy of GHL player contacts hourly through a queue. It supplies name and email suggestions for onboarding. Only the portal can call it, through a service binding. See its [README](apps/portal-search-engine/README.md). |
| `apps/welcome-pdf` | Private Worker (plan 0067). It creates Welcome PDFs with pdf-lib and stores them under `welcome/` in the portal's private R2 bucket. The portal serves each PDF at `/welcome/<id>.pdf` and calls the Worker through `WELCOME_PDF`. See its [README](apps/welcome-pdf/README.md). |
| `apps/cv-info-redact` | Private Worker (plan 0113). It removes a player's contact details from an approved CV (`POST /redact`) and builds the image-only partner copy (`POST /assemble`). It stores nothing; the portal calls it through `CV_REDACT`. See its [README](apps/cv-info-redact/README.md). |
| `apps/portal-chat` | Private Worker (issue #375), deployed as `portal-chat-staging` and `portal-chat-production` (`portal-chat-local` for local dev only). One Durable Object (`ChatRoom`, WebSocket Hibernation, SQLite backend on the Free plan) per conversation pushes new messages to open portal pages. It stores no messages (D1 stays the record); the portal calls it through `CHAT`. See its [README](apps/portal-chat/README.md). |
| `apps/shared/design-system` | `@fxp/design-system`: React components, styles and a gallery. Icons are Phosphor only. |
| `apps/legacy-admin`, `apps/legacy-affiliate` | Previous Cloudflare apps, kept for reference. Not part of the pnpm workspace. |
| `docs/` | Specs, process flows, wireframes and delivery plans and PRDs (`docs/prd`). |

## Quick start

Use Node 22 and pnpm 10. The root `packageManager` field pins pnpm.

```sh
pnpm install
pnpm --filter @fxp/portal db:migrate:local   # local D1
pnpm dev:portal                              # http://localhost:3000
pnpm dev:chat                                # optional: live messages (the portal-chat-local Worker, issue #375)
pnpm preview                                 # design-system gallery
```

The portal uses dotenvx-encrypted `.env.production` and `.env.staging` files. Obtain the private keys from a teammate. Keep them in gitignored `apps/portal/.env.keys`. See [Configuration](apps/portal/README.md#configuration).

## Checks

```sh
pnpm run check      # typecheck, lint and test for every package (about 50 s)
pnpm build
```

Checks run locally before each push (plan 0041). The `.githooks/pre-push` hook runs `pnpm run check` and stops the push if a check fails.

`pnpm install` enables the hook through the root `prepare` script. It sets `core.hooksPath` to `.githooks` unless another path exists. Do not bypass the hook with `--no-verify` unless the owner asks. GitHub Actions only deploys.

## Deploy

A push deploys nothing. A GitHub release starts the deployment workflow:

- Production: `.github/workflows/deploy-production.yml`, branch `main`, tag `v{version}`.
- Staging: `.github/workflows/deploy-staging.yml`, branch `staging`, prerelease tag `v{version}-staging`.

Use the version in `apps/portal/package.json` (plan 0055). The workflow fails if the tag or branch is wrong. It checks the build and health, but does not run typecheck, lint or tests. A push that bypasses the hook therefore leaves those checks unverified.

The workflows deploy the search engine, Welcome PDF and CV redaction Workers in parallel before the portal. They then build the portal, apply its D1 migrations, deploy it and check its health. Contact sync deploys next. The `smoke` job runs last. See the workflow files for each service's migration and deployment steps.

Repository secrets: `CLOUDFLARE_API_TOKEN` (including Queues: Edit) and `CLOUDFLARE_ACCOUNT_ID`. Dotenvx private keys are Worker runtime secrets, not GitHub secrets. Upload them with `pnpm --filter @fxp/portal secrets:upload --env production` and `pnpm --filter @fxp/portal-search-engine secrets:upload --env production`.

Live: https://portal.futxperform.com (a Vultr Caddy proxy in front of the Worker at https://portal-production.futxperform1.workers.dev). Staging: https://portal-staging.futxperform1.workers.dev.

Each release follows the same steps: preflight, backup, release, smoke check. Release staging first (`v<version>-staging` from `staging`, fast-forwarded to the `main` commit), then production (`v<version>` from `main`). Commit env changes before you tag. Start a production release not earlier than about 2 hours after 18:30 UTC. Each workflow ends with a `smoke` job.

```sh
pnpm --filter @fxp/portal release:preflight --env production                    # read-only; key names only; stop if it fails
pnpm --filter @fxp/portal release:rehearse --export <file.sql>                  # once per release with migrations; local only
pnpm --filter @fxp/portal release:backup --env production --out <outside repo>  # bookmarks and exports of both databases; hard gate
# publish the GitHub release v<version> from main
cd apps/portal && pnpm exec dotenvx run -f .env.production -- pnpm release:smoke --env production
```

Do not start the release without the backup. One named person watches health and Workers Logs for 48 hours after each production release. To roll back: stop and drain (contact sync triggers off), disable the live Airwallex webhook, then roll back each Worker with `wrangler rollback <version id> --env <env>` in reverse deploy sequence (contact sync first), then restore the portal database from the backup bookmark (`wrangler d1 time-travel restore`). A restore is allowed only before the first real registration or payment. The backup does not include R2 files. See [Release runbook and Rollback](apps/portal/README.md#release-runbook-issue-349). Local development reads `.env.production`, so set `GHL_READ_ONLY=true` locally.

## Conventions

See [AGENTS.md](AGENTS.md): no co-author trailers on commits, never commit `.env.keys` or plaintext secrets, Phosphor icons through the design system's `Icon`, reusable UI lives in `@fxp/design-system`.

## Documentation skill

Use [asd-ste100](.agent/skills/asd-ste100/SKILL.md) to clarify technical English. For READMEs, use its STE-flavored mode. Preserve commands, conditions, limits and warnings. The skill includes a structural linter, but does not certify compliance with the official ASD dictionary.
