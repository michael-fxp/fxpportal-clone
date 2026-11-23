# FUTXPERFORM

FUTXPERFORM uses this portal for sign-in, dashboards, user access and player management. The portal connects to GoHighLevel (GHL).

## Layout

| Path | What |
|---|---|
| `apps/portal` | Next.js 16 app on Cloudflare Workers (OpenNext) with D1. It supports Admin, Staff, Closer and Player roles, workspace access, players and payment links. See its [README](apps/portal/README.md). |
| `apps/portal-search-engine` | Private Hono Worker (plan 0034). It refreshes a D1 copy of GHL player contacts hourly through a queue. It supplies name and email suggestions for onboarding. Only the portal can call it, through a service binding. See its [README](apps/portal-search-engine/README.md). |
| `apps/welcome-pdf` | Private Worker (plan 0067). It creates Welcome PDFs with pdf-lib and stores them under `welcome/` in the portal's private R2 bucket. The portal serves each PDF at `/welcome/<id>.pdf` and calls the Worker through `WELCOME_PDF`. See its [README](apps/welcome-pdf/README.md). |
| `apps/cv-info-redact` | Private Worker (plan 0113). It removes a player's contact details from an approved CV (`POST /redact`) and builds the image-only partner copy (`POST /assemble`). It stores nothing; the portal calls it through `CV_REDACT`. See its [README](apps/cv-info-redact/README.md). |
| `apps/shared/design-system` | `@fxp/design-system`: React components, styles and a gallery. Icons are Phosphor only. |
| `apps/legacy-admin`, `apps/legacy-affiliate` | Previous Cloudflare apps, kept for reference. Not part of the pnpm workspace. |
| `docs/` | Specs, process flows, wireframes and delivery plans (`docs/6-delivery-planning`). |

## Quick start

Use Node 22 and pnpm 10. The root `packageManager` field pins pnpm.

```sh
pnpm install
pnpm --filter @fxp/portal db:migrate:local   # local D1
pnpm dev:portal                              # http://localhost:3000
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

The workflows deploy the search engine and Welcome PDF Worker in parallel before the portal. They then build the portal, apply its D1 migrations, deploy it and check its health. Contact sync deploys last. See the workflow files for each service's migration and deployment steps.

Repository secrets: `CLOUDFLARE_API_TOKEN` (including Queues: Edit) and `CLOUDFLARE_ACCOUNT_ID`. Dotenvx private keys are Worker runtime secrets, not GitHub secrets. Upload them with `pnpm --filter @fxp/portal secrets:upload --env production` and `pnpm --filter @fxp/portal-search-engine secrets:upload --env production`.

Live: https://portal-production.futxperform1.workers.dev

## Conventions

See [AGENTS.md](AGENTS.md): no co-author trailers on commits, never commit `.env.keys` or plaintext secrets, Phosphor icons through the design system's `Icon`, reusable UI lives in `@fxp/design-system`.

## Documentation skill

Use [asd-ste100](.agent/skills/asd-ste100/SKILL.md) to clarify technical English. For READMEs, use its STE-flavored mode. Preserve commands, conditions, limits and warnings. The skill includes a structural linter, but does not certify compliance with the official ASD dictionary.
