# FUTXPERFORM

Operations portal for FUTXPERFORM: sign-in, role-based dashboard, user management and player management backed by GoHighLevel (GHL).

## Layout

| Path | What |
|---|---|
| `apps/portal` | Next.js 16 app on Cloudflare Workers (OpenNext) with D1. Admin, Staff, Closer and Player roles, hub access, players, payment links. See its [README](apps/portal/README.md). |
| `apps/portal-search-engine` | Private Hono Worker (plan 0034): a D1 copy of the GHL player contacts, refreshed hourly through a queue, that answers the onboarding form's name and email suggestions. Reached only through the portal's service binding. See its [README](apps/portal-search-engine/README.md). |
| `apps/welcome-pdf` | Private Worker (plan 0067): draws the player's Welcome PDF (pdf-lib) and stores it under `welcome/` in the portal's own private R2 bucket; the portal serves it at `/welcome/<id>.pdf`. Reached only through the portal's service binding `WELCOME_PDF`. See its [README](apps/welcome-pdf/README.md). |
| `apps/shared/design-system` | `@fxp/design-system`: React components, styles and a gallery. Icons are Phosphor only. |
| `apps/legacy-admin`, `apps/legacy-affiliate` | Previous Cloudflare apps, kept for reference. Not part of the pnpm workspace. |
| `docs/` | Specs, process flows, wireframes and delivery plans (`docs/6-delivery-planning`). |

## Quick start

Node 22 and pnpm 10 (`packageManager` is pinned).

```sh
pnpm install
pnpm --filter @fxp/portal db:migrate:local   # local D1
pnpm dev:portal                              # http://localhost:3000
pnpm preview                                 # design-system gallery
```

Settings live in the committed, dotenvx-encrypted `apps/portal/.env`. Locally the private key comes from `apps/portal/.env.keys` (gitignored, ask a teammate). See [Environment](apps/portal/README.md#environment-dotenvx).

## Checks

```sh
pnpm run check      # typecheck, lint and test for every package (about 50 s)
pnpm build
```

CI runs here, before the push (plan 0041): `.githooks/pre-push` runs `pnpm run check` on every push and stops it when a check fails. `pnpm install` enables the hook (the root `prepare` script sets `core.hooksPath` to `.githooks`, unless another path is set). `git push --no-verify` is the only bypass, for emergencies. GitHub Actions no longer runs the checks.
## Deploy

The workflow is CD only: it has no typecheck, lint or test steps, so a push that skipped the hook deploys unchecked, and the build and the health check are its only gate. A push deploys nothing. A GitHub **release** deploys production through `.github/workflows/deploy-production.yml` (target `main`, tag `v{version}`) and a **pre-release** deploys staging through `.github/workflows/deploy-staging.yml` (target `staging`, tag `v{version}-staging`), where `{version}` is the version in `apps/portal/package.json` (plan 0055). Each run deploys three Workers, the search engine (D1 migrations, deploy) and the Welcome PDF Worker (deploy) first, side by side, then the portal (build, D1 migrations, deploy, health check), and fails when the tag or the branch is wrong. Needs the repository secrets `CLOUDFLARE_API_TOKEN` (with Queues: Edit) and `CLOUDFLARE_ACCOUNT_ID`. The dotenvx private keys are Worker runtime secrets (`pnpm --filter @fxp/portal secrets:upload --env production` and `pnpm --filter @fxp/portal-search-engine secrets:upload --env production`), not GitHub secrets.

Live: https://portal-production.futxperform1.workers.dev

## Conventions

See [AGENTS.md](AGENTS.md): no co-author trailers on commits, never commit `.env.keys` or plaintext secrets, Phosphor icons through the design system's `Icon`, reusable UI lives in `@fxp/design-system`.
