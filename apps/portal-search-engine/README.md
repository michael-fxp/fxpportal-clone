# Portal search engine

Contact autocomplete for the portal's onboarding form (plan 0034, `docs/6-delivery-planning/0034_portal_search_engine.md`). It keeps a copy of the GoHighLevel contacts of the player contact type in its own D1 database, refreshed from GHL every hour, and answers prefix searches on first name, last name and email in a fraction of a second. It only reads GHL; nothing here writes to it.

One Cloudflare Worker, `portal-search-engine-production` in production (plan 0056; `portal-search-engine` is the local development setup), built with Hono and exported as `{ fetch, scheduled, queue }`:

- **`fetch`**: a small private HTTP API (below). The Worker has **no public address**: `workers_dev` and preview URLs are off and no route is attached. The only caller is the portal, through its service binding `SEARCH_ENGINE`, and every route also needs the bearer token as a second lock.
- **`scheduled`**: the Cron Trigger `0 * * * *`. It only starts a run; the queue loads the pages.
- **`queue`**: the consumer of `portal-search-engine-queue-production` (and of its dead-letter queue; the handler treats `portal-search-engine-queue-dlq` and any `portal-search-engine-dlq-<environment>` queue as dead letters), one GHL page per message.

## Routes

All behind `Authorization: Bearer <SEARCH_ENGINE_TOKEN>` (missing or wrong: 401). Anything else is 404. A failure answers a generic 500 (`{ "error": "The request could not be completed." }`); the log gets an event name only, never a contact, a token or a message from GHL.

| Route | Does |
|---|---|
| `GET /health` | `{ "ready": true, "version": "0.1.0" }` with `Cache-Control: no-store`: `ready` is true when `SELECT 1` on D1 works; otherwise `503 { "ready": false, "version" }`. `version` is the `version` in this app's `package.json` (edited by hand; plan 0048). Behind the token like every route, since the Worker has no public address. |
| `GET /suggest?q=` | `q` is 2 to 100 characters in up to 3 words (400 otherwise). Every word must start the first name, the last name or the email (case-insensitive). Answers `{ "matches": [{ id, email, firstName, lastName }] }`, at most 5, ordered by first name then last name. |
| `GET /status` | `{ run, lastSuccess, contacts }`: the latest run (progress of a run in flight: `status`, `pagesDone`, `contactsIndexed`, `failures`), the last run that finished well (`finishedAt`, `contactsIndexed`: how fresh the index is) and how many contacts are searchable now. |
| `POST /seed` | Starts a full load of every GHL contact of the configured type now: the same start as the cron (`trigger = 'seed'`). `202 { runId }`, or `409` while a run is still going. |

The portal exposes them to people as `GET /api/onboarding/contacts/suggest?q=` (admins and closers), and `POST /api/search/seed` and `GET /api/search/status` (admins only).

## How the index is kept

1. **Start** (the cron every hour, or `POST /seed`): skipped if a run is still `running` (a run older than 2 hours counts as dead and is marked `failed`); otherwise it inserts a `running` row in `search_index_runs` and sends `{ runId, cursor: null }`. The check and the insert are one statement, so a cron and a seed at the same moment start one run.
2. **One message = one GHL page** (100 contacts, `max_batch_size: 1`, `max_concurrency: 1`): the consumer asks GHL for the page (`POST /contacts/search`, the same call and `type` filter as the portal's Players list), upserts the page with one D1 `batch()` of single-row upserts stamped with the run id, sets the run's `pages_done` and `contacts_indexed`, and sends the next cursor (the next page number) or, after the last page, `{ runId, finalize: true }`.
3. **Finalize**: deletes every row another run wrote (contacts removed in GHL disappear) and marks the run `done`, in one batch. Until then old and new rows serve together, which is harmless because rows are upserted by id. A run that fails never reaches this step, so the previous contents keep serving.
4. **Failures**: a GHL 429, 5xx or no answer (and a D1 or queue error) is retried after a delay: the `Retry-After` seconds when GHL gave them, else 30 seconds doubling each attempt. After the 3 retries the platform moves the message to `portal-search-engine-dlq-production`, whose messages mark their run `failed`. A refused token (401, 403), missing settings, a page loop (over 1000 pages) or a run that found **no contact at all** fail the run at once without retries (an empty result is treated as a GHL fault, so it never wipes the index). Loading a page twice is harmless. A message of a run that is no longer `running` writes nothing.

Known limits: prefix matching only (no typo tolerance, no match in the middle of a value, no accent folding); GHL's contact order is not fixed, so a contact added or removed while a run is paging can be missed or seen twice until the next hourly run corrects it. Stale-index alerting is not built; `/status` and the run rows make it possible.

## Data (`migrations/0001_search_index.sql`)

- `search_contact(id PRIMARY KEY, first_name, last_name, email, first_name_lc, last_name_lc, email_lc, run_id)` with an index on each `*_lc` column and on `run_id`. The `*_lc` columns hold the trimmed, lowercased values. Only id, names and email are copied.
- `search_index_runs(id, trigger, started_at, finished_at, status, pages_done, contacts_indexed, failures)`; times are epoch milliseconds.

The search is one read: for each typed word `(first_name_lc >= w AND first_name_lc < w_next) OR (last_name_lc ...) OR (email_lc ...)`, where `w_next` is the word with its last character incremented. That range form needs no `LIKE` escaping and always uses the index. Words are ANDed.

## Environment (dotenvx, as in `apps/portal`)

Settings live in `apps/portal-search-engine/.env`, **committed with every value encrypted** by dotenvx (AGENTS.md: encrypted only; never commit `.env.keys` or a plaintext value). This app has **its own key pair**, so a leak of one Worker's key does not open the other.

| Name | Meaning |
|---|---|
| `GHL_PRIVATE_TOKEN`, `GHL_LOCATION_ID` | The GHL account to read (the same values as `apps/portal/.env`). |
| `REQUIRED_CONTACT_TYPE` | The contact type to index, lowercased; default `Customer`. The same filter as the portal's lookup. |
| `GHL_PAGE_LIMIT` | Page size, 1 to 100 (default 100). |
| `SEARCH_ENGINE_TOKEN` | The bearer token the portal sends (also in `apps/portal/.env`). |

- **Runtime:** `src/env.ts` (modelled on the portal's `runtime-env.ts`) reads a name from the Worker binding, then `process.env`, then the embedded `.env`, and opens `encrypted:` values with `DOTENV_PRIVATE_KEY` (`eciesjs`, the scheme dotenvx uses). The deploy embeds the ciphertext as the define `process.env.ENCRYPTED_ENV` (`scripts/wrangler.ts`, the equivalent of the portal's `next.config.ts`). The only Worker secret is `DOTENV_PRIVATE_KEY`.
- **Changing a value:** `dotenvx set NAME value -f .env` (encrypts), or put the plain line in `.env` and run `pnpm env:encrypt`; commit `.env`. Copy a value from the portal with `dotenvx get NAME -f ../portal/.env`. Never print or log a value. Rotating the key: `dotenvx rotate -f .env`, then `pnpm secrets:upload` again.
- `.env.example` lists the names only. `GHL_API_BASE=http://127.0.0.1:<port>` (loopback only; anything else is ignored) points a local run at a stub instead of GHL.

## Scripts

| Script | Does |
|---|---|
| `pnpm dev` | `wrangler dev --test-scheduled` with the private key from `.env.keys` passed to the local Worker. Needs the local database: `pnpm exec wrangler d1 migrations apply portal-search-engine-db --local`. Trigger the cron with `curl "http://localhost:8787/cdn-cgi/handler/scheduled"`. To try a full run without GHL, start any stub on loopback and add `--var GHL_API_BASE:http://127.0.0.1:4599 --var GHL_PRIVATE_TOKEN:fake --var GHL_LOCATION_ID:loc`. |
| `pnpm run deploy --env production` | `wrangler deploy` with the encrypted `.env` embedded, to `portal-search-engine-production` (use `pnpm run deploy`: plain `pnpm deploy` is a pnpm built-in). CI does this. |
| `pnpm env:encrypt` | `dotenvx encrypt -f .env`. |
| `pnpm secrets:upload --env production` | Puts `DOTENV_PRIVATE_KEY` from `.env.keys` on the production Worker with `wrangler secret put`, on stdin, never printed. **Changes the live Worker; run it yourself.** |
| `pnpm typecheck`, `pnpm lint`, `pnpm test` | Checks, run locally by the root `pnpm run check` and the pre-push hook (GitHub Actions only deploys). The tests (`tsx --test`) use fakes only: a local simulated D1 (real SQLite), a fake queue and a fake GHL; nothing reaches GHL or Cloudflare. |

## Deploy and first run

`.github/workflows/deploy-portal.yml` is the only deploy workflow: a push that changes `apps/portal-search-engine/**` (or the lockfile, workspace file, root `package.json` or the workflow) runs the `deploy-search-engine` job: `wrangler d1 migrations apply portal-search-engine-db-production --remote --env production`, deploy, `wrangler deployments list`. When the portal changes in the same push, the engine deploys first. The repository secrets are the portal's two (`CLOUDFLARE_API_TOKEN`, now also with **Queues: Edit**, and `CLOUDFLARE_ACCOUNT_ID`); no dotenvx key is used.

Once by hand, before the first deploy: the D1 database `portal-search-engine-db-production` and the queues `portal-search-engine-queue-production` and `portal-search-engine-dlq-production` exist (created, plan 0056); run `pnpm secrets:upload --env production` in this directory so the Worker can open its `.env`; and make sure the Workers plan includes Queues.

After the first deploy, **search returns nothing until the first run has finished**: sign in to the portal as an admin and call `POST /api/search/seed` (a browser console `fetch("/api/search/seed", { method: "POST" })` on a portal page works; no button is built), watch `GET /api/search/status` until the run is `done`, and check `contacts` against the number of players in GHL. The hourly cron then keeps it fresh. A seed after a contact-type change or a bad run is the same call.
