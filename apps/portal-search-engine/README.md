# Portal search engine

This Worker supplies contact suggestions for the portal's onboarding form. See plan 0034 in `docs/prd/0034_portal_search_engine.md`.

Its D1 database holds a copy of GoHighLevel (GHL) contacts with the player contact type, and of Lead contacts (since 0.2.0), so a closer finds a lead by name or email as they already can by WhatsApp number. It refreshes the copy hourly. Prefix searches use first name, last name and email, with responses in a fraction of a second. The Worker only reads GHL. It never writes to GHL.

The Hono Worker exports `{ fetch, scheduled, queue }`. Production uses `portal-search-engine-production` (plan 0056). Local development uses `portal-search-engine`.

- **`fetch`**: a small private HTTP API (below). The Worker has **no public address**: `workers_dev` and preview URLs are off and no route is attached. The only caller is the portal, through its service binding `SEARCH_ENGINE`, and every route also needs the bearer token as a second lock.
- **`scheduled`**: the Cron Trigger `0 * * * *`. It only starts a run. The queue loads the pages. At 21:00 UTC the run is a full load; every other hour it is a delta (0.3.0): only the contacts GHL updated (`dateUpdated`) since the last good run started, less 15 minutes.
- **`queue`**: consumes `portal-search-engine-queue-production` and its dead-letter queue. Each message loads one GHL page. The handler treats `portal-search-engine-queue-dlq` and `portal-search-engine-dlq-<environment>` queues as dead letters.

## Routes

All behind `Authorization: Bearer <SEARCH_ENGINE_TOKEN>` (missing or wrong: 401). Anything else is 404. A failure answers a generic 500 (`{ "error": "The request could not be completed." }`). The log gets an event name only, never a contact, a token or a message from GHL.

| Route | Does |
|---|---|
| `GET /health` | `{ "ready": true, "version": "0.1.0" }` with `Cache-Control: no-store`: `ready` is true when `SELECT 1` on D1 works. Otherwise `503 { "ready": false, "version" }`. `version` is the `version` in this app's `package.json` (edited by hand, plan 0048). Behind the token like every route, since the Worker has no public address. |
| `GET /suggest?q=` | `q` is 2 to 100 characters in up to 3 words (400 otherwise). Every word must start the first name, the last name or the email (case-insensitive). Answers `{ "matches": [{ id, email, firstName, lastName }] }`, at most 5: Customers (the configured type) before Leads, each ordered by first name then last name (0.3.0). |
| `GET /status` | Returns `{ run, lastSuccess, contacts }`. `run` includes `status`, `pagesDone`, `contactsIndexed` and `failures`. `lastSuccess` includes `finishedAt` and `contactsIndexed` for the last successful run. `contacts` counts searchable contacts. |
| `POST /seed` | Starts a full load of every GHL contact of the configured type and every Lead now: the same start as the cron (`trigger = 'seed'`). `202 { runId }`, or `409` while a run is still going. |

The portal exposes them to people as `GET /api/onboarding/contacts/suggest?q=` (admins and closers), and `POST /api/search/seed` and `GET /api/search/status` (admins only).

## How the index is kept

1. **Start** (the cron every hour, or `POST /seed`): skipped if a run is still `running` (a run older than 2 hours counts as dead and is marked `failed`). Otherwise it inserts a `running` row in `search_index_runs` and sends `{ runId, cursor: null }`. The check and the insert are one statement, so a cron and a seed at the same moment start one run.
2. **Load a page.** Each message loads one GHL page of 100 contacts. Page 1 goes by number; each next page starts after the last contact's GHL `searchAfter` cursor, carried in the message, because GHL refuses page numbers past 10,000 results (Customers and Leads pass that, 0.2.1). Queue settings are `max_batch_size: 1` and `max_concurrency: 1`. The consumer calls `POST /contacts/search` with the portal's contact-type filter. It writes single-row upserts in one D1 `batch()`, with the run ID on each row. It updates `pages_done` and `contacts_indexed`. It sends the next page number as the cursor, or `{ runId, finalize: true }` after the last page.
3. **Finalize**: a delta only marks the run `done` (finding no changed contact is normal; it never deletes, so a contact removed in GHL stays until the nightly full load). A full load deletes every row another run wrote (contacts removed in GHL disappear) and marks the run `done`, in one batch. Until then old and new rows serve together, which is harmless because rows are upserted by id. A run that fails never reaches this step, so the previous contents keep serving.
4. **Handle failures.** GHL 429, 5xx, missing responses, D1 errors and queue errors trigger delayed retries. The delay uses GHL's `Retry-After` seconds when available. Otherwise, it starts at 30 seconds and doubles each attempt. After three retries, the platform moves the message to `portal-search-engine-dlq-production`. Messages there mark their run `failed`. A refused token (401 or 403), missing settings or more than 1000 pages fails the run without retries. A run with **no contacts** also fails without retries. The Worker treats an empty result as a GHL fault and keeps the index. Repeated page loads are harmless. Messages for a run that is no longer `running` write nothing.

Search only matches prefixes. It does not tolerate typos, match text inside a value or fold accents. GHL does not fix the contact order during paging. A contact added or removed during a run can appear twice or remain absent until the next hourly run. No alert reports a stale index. `/status` and run records provide the data for a future alert.

## Data (`migrations/0001_search_index.sql`)

- `search_contact(id PRIMARY KEY, first_name, last_name, email, first_name_lc, last_name_lc, email_lc, run_id)` with an index on each `*_lc` column and on `run_id`. The `*_lc` columns hold the trimmed, lowercased values. Only id, names and email are copied.
- `search_index_runs(id, trigger, started_at, finished_at, status, pages_done, contacts_indexed, failures)`. Times are epoch milliseconds.

The search is one read: for each typed word `(first_name_lc >= w AND first_name_lc < w_next) OR (last_name_lc ...) OR (email_lc ...)`, where `w_next` is the word with its last character incremented. That range form needs no `LIKE` escaping and always uses the index. Words are ANDed.

## Environment (dotenvx, as in `apps/portal`)

Settings use `.env.production` and `.env.staging` in `apps/portal-search-engine`. Commit only dotenvx-encrypted values. Never commit `.env.keys` or plaintext values. This app has its own key pair, separate from the portal. A leaked key therefore does not decrypt the other app's settings.

| Name | Meaning |
|---|---|
| `GHL_PRIVATE_TOKEN`, `GHL_LOCATION_ID` | The GHL account to read. Use the portal's values for the same environment. |
| `REQUIRED_CONTACT_TYPE` | The contact type to index, lowercased. Default `Customer`. The same filter as the portal's lookup. Lead is always indexed too (one GHL `OR` group of the two types). |
| `GHL_PAGE_LIMIT` | Page size, 1 to 100 (default 100). |
| `SEARCH_ENGINE_TOKEN` | The bearer token the portal sends. Match the portal's token for the same environment. |

- **Runtime:** `src/env.ts` (modelled on the portal's `runtime-env.ts`) reads a name from the Worker binding, then `process.env`, then the embedded `.env.<environment>`, and opens `encrypted:` values with `DOTENV_PRIVATE_KEY` (`eciesjs`, the scheme dotenvx uses). The deploy embeds the ciphertext as the define `process.env.ENCRYPTED_ENV` (`scripts/wrangler.ts`, the equivalent of the portal's `next.config.ts`). The only Worker secret is `DOTENV_PRIVATE_KEY`.
- **Change a value:** use `dotenvx set NAME value -f .env.<environment>`, or edit the plaintext locally and run the matching encryption script. Commit only the encrypted environment file. Use `dotenvx get NAME -f ../portal/.env.<environment>` to copy a portal setting. Never print or log its value. To rotate a key, use `dotenvx rotate -f .env.<environment>`. Then run `pnpm secrets:upload --env <environment>` again.
- `.env.example` lists the names only. `GHL_API_BASE=http://127.0.0.1:<port>` points a local run at a stub instead of GHL. Only loopback addresses apply. Other addresses are ignored.

## Scripts

| Script | Does |
|---|---|
| `pnpm dev` | `wrangler dev --test-scheduled` with the private key from `.env.keys` passed to the local Worker. Needs the local database: `pnpm exec wrangler d1 migrations apply portal-search-engine-db --local`. Trigger the cron with `curl "http://localhost:8787/cdn-cgi/handler/scheduled"`. To try a full run without GHL, start any stub on loopback and add `--var GHL_API_BASE:http://127.0.0.1:4599 --var GHL_PRIVATE_TOKEN:fake --var GHL_LOCATION_ID:loc`. |
| `pnpm run deploy --env production` | `wrangler deploy` with the encrypted `.env.production` embedded, to `portal-search-engine-production` (use `pnpm run deploy`: plain `pnpm deploy` is a pnpm built-in). CI does this. |
| `pnpm env:encrypt` / `pnpm env:encrypt:staging` | Encrypts `.env.production` or `.env.staging` with dotenvx. |
| `pnpm secrets:upload --env production` | Puts `DOTENV_PRIVATE_KEY` from `.env.keys` on the production Worker with `wrangler secret put`, on stdin, never printed. **Changes the live Worker. Run it yourself.** |
| `pnpm typecheck`, `pnpm lint`, `pnpm test` | Checks, run locally by the root `pnpm run check` and the pre-push hook (GitHub Actions only deploys). The tests (`tsx --test`) use fakes only: a local simulated D1 (real SQLite), a fake queue and a fake GHL. Nothing reaches GHL or Cloudflare. |

## Deploy and first run

The deploy workflows are `.github/workflows/deploy-production.yml` (a GitHub release on `main`) and `.github/workflows/deploy-staging.yml` (a pre-release on `staging`). A push deploys nothing (plan 0055). Each runs the `deploy-search-engine` job first: `wrangler d1 migrations apply portal-search-engine-db-production --remote --env production`, deploy, `wrangler deployments list`. The portal job runs after it. The repository secrets are the portal's two (`CLOUDFLARE_API_TOKEN`, now also with **Queues: Edit**, and `CLOUDFLARE_ACCOUNT_ID`). No dotenvx key is used.

Once by hand, before the first deploy: the D1 database `portal-search-engine-db-production` and the queues `portal-search-engine-queue-production` and `portal-search-engine-dlq-production` exist (created, plan 0056). Run `pnpm secrets:upload --env production` in this directory so the Worker can decrypt `.env.production`. Check that the Workers plan includes Queues.

**Search returns nothing until the first run finishes.** After the first deployment:

1. Sign in to the portal as an admin.
2. Call `POST /api/search/seed`. From a portal browser console, use `fetch("/api/search/seed", { method: "POST" })`. There is no button.
3. Read `GET /api/search/status` until the run is `done`.
4. Compare `contacts` with the player count in GHL.

The cron then keeps the index: an hourly delta and a nightly full load at 21:00 UTC. With 76,816 Customers and Leads (December 2026) a full load takes about 14 minutes and 771 GHL pages. Use the same seed call after a contact-type change or a failed run.
