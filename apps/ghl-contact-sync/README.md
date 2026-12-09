# ghl-contact-sync

This private cron Worker starts the GHL contact sync, every 15 minutes in production (issue #502; nightly before). See plan 0083, PR C, decisions 10 and 12 in `docs/prd/0083_ghl_contact_import_and_daily_sync.md`.

On each run, it asks the portal to add missing GHL players and refresh existing contact details. It holds no GHL token or database. The portal runs the sync at `POST /api/players/sync/cron`. The portal checks the seed, reads GHL, writes D1 and records the run in `ghl_sync_runs`. See [Players and GHL](../portal/README.md#players-and-ghl).

One Cloudflare Worker per environment:

| Environment | Worker | Calls (service binding `PORTAL`) | Schedule |
|---|---|---|---|
| local | `ghl-contact-sync` | `portal` | none (trigger it by hand, below) |
| staging | `ghl-contact-sync-staging` | `portal-staging` | none (empty cron list. The portal's cron route also runs on staging, plan 0083 owner decision 3, but nothing calls it on a schedule) |
| production | `ghl-contact-sync-production` | `portal-production` | `7,22,37,52 * * * *` (every 15 minutes, issue #502). The minutes are off the payment jobs' quarter hours and 7 minutes clear of the search engine's hourly GHL paging at minute 0 |

It has **no public address**: `workers_dev` and preview URLs are off, no route is attached, and the entry point exports `scheduled()` only. A test (`tests/wrangler-config.test.ts`) checks the names, bindings and schedule per environment against the portal's own config.

## What a run does

`src/index.ts` awaits `tick()` from `src/tick.ts`. The tick sends `POST https://portal.internal/api/players/sync/cron` through `PORTAL`, with `x-fxp-cron: <SYNC_CRON_SECRET>`.

Since issue #502 the run also copies a GHL status that changed since the last sync into the portal (owner decision 2, 9 Dec 2026, on epic #500). A status set in the portal stands until GHL changes again.

The response contains the run status, counts and error code, never contact data. The tick throws on any non-2xx response. Examples include 401 for a wrong or missing secret, 502 for a failed run, and 500. It also throws if a 2xx response has a JSON `status` other than `done` or `skipped`.

Plan 0108 adds a second production schedule, `*/15 * * * *`. On that schedule `src/index.ts` calls `paymentTick()` instead. It sends `POST https://portal.internal/api/payment-flow/cron` with the same header and secret. The portal runs the payment reminders and flags and answers `{ "status": "done", ...counts }`. The portal claims each send in `scheduled_sends`, so a repeated run sends nothing twice. Staging has no schedule. To run it locally, call the portal route directly: `curl -X POST -H "x-fxp-cron: <SYNC_CRON_SECRET>" http://localhost:3000/api/payment-flow/cron`.

A thrown error records a failed run in the Worker logs. Before rethrowing, `scheduled()` calls `controller.noRetry()`. No retry occurs until the next scheduled run. Without the secret, the tick throws without calling the portal.

## Secret: `SYNC_CRON_SECRET` (dotenvx, as in portal-search-engine)

Use the same random secret as the portal for each environment. This app and the portal each encrypt it in their own `.env.staging` and `.env.production` files. This app has its own dotenvx key pair. A test requires ciphertext-only values. `pnpm run deploy --env <env>` (`scripts/wrangler.ts`) embeds the file as the define `process.env.ENCRYPTED_ENV`. At runtime `src/env.ts` opens it with the Worker secret `DOTENV_PRIVATE_KEY`. A plain `SYNC_CRON_SECRET` binding (for example a local `.dev.vars`) wins over the embedded value, as in the search engine.

Owner step, once per environment (the private keys live in the gitignored `.env.keys` here):

```sh
pnpm --filter @fxp/ghl-contact-sync secrets:upload --env staging      # then --env production
```

It uploads only that environment's key, and only after checking that it opens every value of `.env.<env>`. Changing the value: `dotenvx set SYNC_CRON_SECRET <value> -f .env.<env>` here **and** in `apps/portal`, then commit both files.

Without the key (or the value), the Worker sends nothing and logs `ghl_contact_sync_unconfigured` or fails the run. The portal refuses any cron call without its secret (401) and logs `player_sync_cron_unconfigured`. "Sync now" on the import page does not use the secret.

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

Port 8787 is the cron Worker (the first config), which has no `fetch()`. The portal is reached only through the binding. Remove both `.dev.vars` and the persist directory afterwards.

## Logs

Workers Logs (Cloudflare dashboard > Workers > ghl-contact-sync-production > Observability). Event names, the HTTP status, the run's status, counts and error code only: `ghl_contact_sync_done`, `ghl_contact_sync_failed`, `ghl_contact_sync_unconfigured`. The secret is never logged.

## Scripts and tests

| Script | Does |
|---|---|
| `pnpm dev` | `scripts/wrangler.ts dev`: `wrangler dev --test-scheduled` on its own with `.env.production` embedded and its key from `.env.keys` (`--env staging` for staging). The `PORTAL` binding only answers when the portal runs in the same `wrangler dev`, above. |
| `pnpm run deploy --env staging` | `scripts/wrangler.ts deploy`: `wrangler deploy` with `.env.staging` embedded (CI does this). |
| `pnpm env:encrypt` / `pnpm env:encrypt:staging` | `dotenvx encrypt` of `.env.production` / `.env.staging`. |
| `pnpm secrets:upload --env staging\|production` | Puts `DOTENV_PRIVATE_KEY` from `.env.keys` on the Worker, on stdin, never printed. **Changes the live Worker. Run it yourself.** |
| `pnpm test` | Runs local tests with a fake portal. Checks cover the path, method, secret header, failure responses and missing secrets. They also cover entry-point exports, `noRetry()`, environment configs and decryption. Tests check that logs contain no secret and committed settings contain only ciphertext. No network calls occur. |
