# ghl-contact-sync

The nightly GHL contact sync's cron Worker (plan 0083, PR C, `docs/6-delivery-planning/0083_ghl_contact_import_and_daily_sync.md`, decisions 10 and 12). Once a day it asks the portal to add the GHL players that are not in the portal yet. It holds no GHL token and no database: the sync itself (seed check, GHL read, D1 write, the `ghl_sync_runs` row) runs inside the portal at `POST /api/players/sync/cron` (see the portal README, *Nightly sync*).

One Cloudflare Worker per environment:

| Environment | Worker | Calls (service binding `PORTAL`) | Schedule |
|---|---|---|---|
| local | `ghl-contact-sync` | `portal` | none (trigger it by hand, below) |
| staging | `ghl-contact-sync-staging` | `portal-staging` | none (empty cron list; the portal's cron route also runs on staging, plan 0083 owner decision 3, but nothing calls it on a schedule) |
| production | `ghl-contact-sync-production` | `portal-production` | `30 18 * * *` UTC (02:30 Manila), off the hour so it does not overlap the search engine's hourly GHL paging |

It has **no public address**: `workers_dev` and preview URLs are off, no route is attached, and the entry point exports `scheduled()` only. A test (`tests/wrangler-config.test.ts`) checks the names, bindings and schedule per environment against the portal's own config.

## What a run does

`src/index.ts` awaits `tick()` from `src/tick.ts`, which sends `POST https://portal.internal/api/players/sync/cron` with the header `x-fxp-cron: <SYNC_CRON_SECRET>` through the binding and waits for the answer (the run row: status, counts and an error code, never contact data). A non-2xx answer (401 wrong or missing secret, 502 a failed run, 500), or a 2xx whose JSON `status` is not `done` or `skipped`, throws, so the failed run shows in this Worker's logs; `scheduled()` calls `controller.noRetry()` before rethrowing, so nothing retries until the next night. Without the secret the tick calls nothing and throws.

## Secret: `SYNC_CRON_SECRET` (owner step, once per environment)

The same random value goes on **both** this Worker and the portal of the same environment, as a Worker secret. It is never written to a committed file.

```sh
# one value per environment, e.g. openssl rand -hex 32
cd apps/ghl-contact-sync && pnpm exec wrangler secret put SYNC_CRON_SECRET --env staging      # then --env production
cd apps/portal           && pnpm exec wrangler secret put SYNC_CRON_SECRET --env staging      # the same value; then --env production
```

Until both are set, the portal refuses every cron call (401) and logs `player_sync_cron_unconfigured`; the Worker logs `ghl_contact_sync_failed`. "Sync now" on the import page does not use the secret.

## Deploy

The deploy workflows (`.github/workflows/deploy-staging.yml`, `deploy-production.yml`) deploy it as the last job, after the portal, because it calls the portal. By hand: `pnpm run deploy --env staging` (or `--env production`).

## Local check (as in plan 0083, step 0)

Build the portal with OpenNext, then run both Workers in one `wrangler dev` from `apps/portal`, with throwaway `.dev.vars` files (gitignored) and a fresh local D1:

```sh
# apps/ghl-contact-sync/.dev.vars (example only; delete it afterwards)
SYNC_CRON_SECRET=local-only-made-up-secret
# apps/portal/.dev.vars (example only; delete it afterwards): the same secret, and GHL pointed at the local read-only stub
SYNC_CRON_SECRET=local-only-made-up-secret
GHL_PRIVATE_TOKEN=local-fake-token
GHL_LOCATION_ID=local-fake-location
REQUIRED_CONTACT_TYPE=customer
GHL_API_BASE=http://127.0.0.1:4976
GHL_READ_ONLY=true

cd apps/portal
PATH="$PWD/node_modules/.bin:$PATH" pnpm exec tsx scripts/opennext.ts build --env production   # dotenvx must be on PATH
pnpm exec wrangler d1 migrations apply portal-db-local --local --persist-to /tmp/fxp-sync-check
pnpm exec tsx scripts/verify/ghl-read-stub.ts --players 5                                     # in another terminal
pnpm exec wrangler dev -c ../ghl-contact-sync/wrangler.jsonc -c wrangler.jsonc --test-scheduled --persist-to /tmp/fxp-sync-check
curl localhost:8787/cdn-cgi/handler/scheduled       # before a seed: a skipped run (not_seeded) in ghl_sync_runs
pnpm exec wrangler d1 execute portal-db-local --local --persist-to /tmp/fxp-sync-check --command "INSERT INTO player_seed (id, apply_id, applied_by, applied_at) VALUES (1, 'local-check', 'nobody', '2026-01-01T00:00:00Z')"
curl localhost:8787/cdn-cgi/handler/scheduled       # a done run that adds the stub's listed players; a second curl adds 0
```

Port 8787 is the cron Worker (the first config), which has no `fetch()`; the portal is reached only through the binding. Remove both `.dev.vars` and the persist directory afterwards.

## Logs

Workers Logs (Cloudflare dashboard > Workers > ghl-contact-sync-production > Observability). Event names, the HTTP status, the run's status, counts and error code only: `ghl_contact_sync_done`, `ghl_contact_sync_failed`, `ghl_contact_sync_unconfigured`. The secret is never logged.

## Scripts and tests

| Script | Does |
|---|---|
| `pnpm dev` | `wrangler dev --test-scheduled` on its own (the `PORTAL` binding only answers when the portal runs in the same `wrangler dev`, above). |
| `pnpm run deploy --env staging` | `wrangler deploy` (CI does this). |
| `pnpm test` | `tick.ts` with a fake portal (the path, the method, the secret header, a throw on any non-2xx and on a 2xx without a done or skipped status, nothing sent without the secret, the secret never logged), the entry point exports `scheduled()` only and calls `noRetry()` on a failure only, and the wrangler config per environment. No network. |
