# FUTXPERFORM

Operations portal for FUTXPERFORM: sign-in, role-based dashboard, user management and player management backed by GoHighLevel (GHL).

## Layout

| Path | What |
|---|---|
| `apps/portal` | Next.js 16 app on Cloudflare Workers (OpenNext) with D1. Admin, Staff and Closer roles, hub access, players. See its [README](apps/portal/README.md). |
| `apps/portal-search-engine` | Private Hono Worker (plan 0034): a D1 copy of the GHL player contacts, refreshed hourly through a queue, that answers the onboarding form's name and email suggestions. Reached only through the portal's service binding. See its [README](apps/portal-search-engine/README.md). |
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
pnpm typecheck && pnpm lint && pnpm test && pnpm build
```

## Deploy

Pushes to `main` deploy through `.github/workflows/deploy-portal.yml`, by directory: a change under `apps/portal` or `apps/shared` deploys `portal-production` (typecheck, lint, test, D1 migrations, build, deploy, health check); a change under `apps/portal-search-engine` deploys the `portal-search-engine` Worker first (typecheck, lint, test, D1 migrations, deploy); a manual run deploys both. Needs the repository secrets `CLOUDFLARE_API_TOKEN` (with Queues: Edit) and `CLOUDFLARE_ACCOUNT_ID`. The dotenvx private keys are Worker runtime secrets (`pnpm --filter @fxp/portal secrets:upload --env production` and `pnpm --filter @fxp/portal-search-engine secrets:upload`), not GitHub secrets.

Live: https://portal-production.futxperform1.workers.dev

## Conventions

See [AGENTS.md](AGENTS.md): no co-author trailers on commits, never commit `.env.keys` or plaintext secrets, Phosphor icons through the design system's `Icon`, reusable UI lives in `@fxp/design-system`.
