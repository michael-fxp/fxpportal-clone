# Plan: Portal search engine (contact autocomplete for the onboarding form)

## System design

```mermaid
flowchart LR
  Form["Onboarding form<br/>LookupField"]

  subgraph Portal["Portal Worker (Next.js)"]
    Suggest["GET /api/onboarding/contacts/suggest<br/>session, role, rate limit"]
    Seed["POST /api/search/seed<br/>admin only"]
  end

  subgraph Engine["portal-search-engine Worker (Hono)"]
    Api["Hono app, private<br/>GET /suggest, GET /status<br/>POST /seed<br/>bearer auth, validation"]
    Cron["Cron Trigger<br/>0 * * * *"]
    Consumer["Queue consumer<br/>1 GHL page per message"]
  end

  Queue[["Queue<br/>portal-search-engine-queue"]]
  DLQ[["Dead-letter queue<br/>portal-search-engine-queue-dlq"]]
  D1[("D1 portal-search-engine-db<br/>search_contact, search_index_runs")]
  GHL["GoHighLevel<br/>Contacts API (read only)"]

  %% Search path (per keystroke)
  Form -->|"q (1 second debounce)"| Suggest
  Suggest -->|"service binding SEARCH_ENGINE"| Api
  Api -->|"prefix query, limit 5"| D1
  Suggest -.->|"id, email, firstName, lastName"| Form

  %% Seed (full load on demand)
  Seed -->|"service binding"| Api
  Api -->|"POST /seed: run row (trigger seed), first message"| Queue

  %% Hourly refresh
  Cron -->|"1. overlap check, insert run row"| D1
  Cron -->|"2. first message (cursor null)"| Queue
  Queue --> Consumer
  Consumer -->|"3. fetch page (100)"| GHL
  Consumer -->|"4. batch upsert rows, pages_done"| D1
  Consumer -->|"5. next cursor, or finalize"| Queue
  Consumer -->|"finalize: delete old run_id, status done"| D1
  Queue -->|"after 3 retries"| DLQ
```

Two paths: the **search path** runs after each pause in typing, goes through the Hono app over a service binding and only reads D1; the **refresh path** runs hourly, one GHL page per queue message, and deletes old rows only at finalize, so a failed run leaves the previous contents serving.

Adds fast autocomplete on first name, last name and email from GHL Contacts. Today the form's lookup (0027, `searchContactsByEmail` in `src/server/ghl.ts`) asks GHL live after a 1 second pause and matches by email only. This plan keeps a copy of the contacts in D1, refreshed from GHL every hour, with instant prefix search on all three fields.

Status: built and deployed (27 Oct 2026, commit 073e69b; the engine's `DOTENV_PRIVATE_KEY` is uploaded). The index stays empty until the first run: an admin seed or the next hourly cron. Decisions made 27 Oct 2026 (see **Decisions**); simplified the same day to a Worker, D1 and a Queue only. Verified with typecheck, lint, 59 engine tests, 184 portal tests and 43 design-system tests, all with fakes (a local simulated D1, a fake queue and a fake GHL), plus a local `wrangler dev` run against a loopback GHL stub and a `wrangler deploy --dry-run` bundle. Not tested against the live GHL API, the live queues or the cron, and the workflow has not run (see **As built**). The indexer only reads GHL; nothing writes to the live account.

**Stack (decision).** Cloudflare only, three pieces: one **Worker** (`portal-search-engine`, built with **Hono**: a small private HTTP API plus the Cron Trigger and queue consumer), **D1** (the contacts and the run records) and one **Queue** (with a dead-letter queue). No Durable Object, no FTS table, no external server. The portal reaches the Worker only through a **service binding**; the Worker alone owns the `portal-search-engine-db` D1 database.

**Known limits.** Prefix matching only: a typed word matches the start of the first name, last name or email. No typo tolerance ("Jhon" will not find "John") and no match in the middle of a value ("gmail"). Acceptable for autocomplete; if it is not, this plan does not cover it.

## Design

- **`portal-search-engine` Worker** (`apps/portal-search-engine`, new, separate from the portal; queue `portal-search-engine-queue` and dead-letter queue `portal-search-engine-queue-dlq`; D1 database `portal-search-engine-db`). It is a **Hono** app (`hono`, one dependency) exported with all three handlers: `export default { fetch: app.fetch, scheduled, queue }`. The Hono app is the only HTTP surface (below); `workers_dev` and preview URLs are off and no route is attached, so the only caller is the portal through its service binding.
- **Hono routes** (typed with `Hono<{ Bindings: Env }>`): `GET /suggest?q=` validates the query (max 3 words, 2 characters minimum, 100 characters total; 400 otherwise), runs the search query and answers only `id`, `email`, `firstName`, `lastName`; `GET /status` answers the last run (status, finished_at, contacts_indexed) for freshness. `POST /seed` loads **every** GHL contact of the configured type into D1 on demand: it runs the same start as the cron (overlap guard, `running` run row with `trigger = 'seed'`, first queue message with `cursor: null`), answers `202 { runId }` at once, or `409` while a run is still running. The pages are then loaded by the queue consumer exactly as an hourly run, so a seed needs no extra code path and cannot hit a limit; progress shows in `/status`. Both sit behind `bearerAuth` (`hono/bearer-auth`, secret `SEARCH_ENGINE_TOKEN`, also held by the portal, both from their encrypted `.env`, see **Environment**) as a second lock behind the private binding, and a shared error handler answers a generic 500 with an event name in the log only. Nothing else is routed (404).
- **D1** (its own database, `portal-search-engine-db`, with its migrations in `apps/portal-search-engine/migrations`, first file `0001_search_index.sql`; only this Worker binds it):
  - `search_contact(id TEXT PRIMARY KEY, first_name, last_name, email, first_name_lc, last_name_lc, email_lc, run_id)`, with an index on each `*_lc` column and on `run_id`. The `*_lc` columns hold the lowercased, trimmed values.
  - `search_index_runs(id, trigger, started_at, finished_at, status, pages_done, contacts_indexed, failures)`. `GET /status` reads the last success from it to show how fresh the index is.
- **Search query** (the `/suggest` handler, one D1 read): split the typed text into up to 3 words, lowercase them, and for each word require `(first_name_lc >= ?w AND first_name_lc < ?w_next) OR (last_name_lc ...) OR (email_lc ...)`, where `w_next` is the word with its last character incremented. The range form needs no `LIKE` escaping and always uses the index. Words are ANDed, `ORDER BY first_name_lc, last_name_lc LIMIT 5`.
- **Search path:** the browser calls the portal's suggest route; the portal checks the session, role and rate limit, then calls the Worker's `/suggest` through the service binding `SEARCH_ENGINE` (`env.SEARCH_ENGINE.fetch(...)`, with the bearer token). The browser never reaches the Worker or D1. The portal keeps no D1 binding for search.
- **Seed trigger:** the Worker has no public URL, so the portal exposes `POST /api/search/seed` (admin only, same origin, rate limited to a few calls an hour) and `GET /api/search/status`, both calling the Worker through the service binding. Use it once after the first deploy, because search returns nothing until the first run finishes; no button is built in this plan. A seed after a contact-type change or a bad run is the same call.
- **Form:** the existing `EmailLookupField` is reused and extended to first and last name.

## Environment (dotenvx, copied from `apps/portal`)

Same method as the portal: settings live in a **committed, dotenvx-encrypted `.env`** (AGENTS.md: encrypted only; `.env.keys` and plaintext never committed), and the only Worker secret is `DOTENV_PRIVATE_KEY`.

- **Variables copied from `apps/portal/.env`** (names only here): `GHL_PRIVATE_TOKEN`, `GHL_LOCATION_ID`, `REQUIRED_CONTACT_TYPE`, `GHL_PAGE_LIMIT`. New in the engine's `.env`: `SEARCH_ENGINE_TOKEN`, also added to the portal's `.env`. The portal's other values (`RESEND_API_KEY`, `APP_URL`, `BUSINESS_TIME_ZONE`) are not copied.
- **How to copy:** read each value from the portal with `dotenvx get <NAME> -f apps/portal/.env` (needs the portal's key, run locally, never printed to logs or committed in plain text), `dotenvx set <NAME> <value> -f apps/portal-search-engine/.env`, then `dotenvx encrypt`. The engine gets **its own key pair**, so a leak of one key does not open the other Worker; `.env.keys` is git-ignored.
- **Scripts** (same names as the portal): `env:encrypt` (`dotenvx encrypt -f .env`), `secrets:upload` (puts `DOTENV_PRIVATE_KEY` on the Worker with `wrangler secret put`, key on stdin), `dev` (`dotenvx run -f .env -- wrangler dev`).
- **Runtime:** the deploy embeds the encrypted `.env` as one JSON define; a small `env.ts` (modelled on `src/server/runtime-env.ts`) reads a name from the Worker binding, then the embedded values, and decrypts `encrypted:` values with `DOTENV_PRIVATE_KEY` (`eciesjs`). The queue and cron handlers read GHL settings through it.
- **CI:** the new deploy workflow uses the portal's two repository secrets (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) and never sees a dotenvx private key.

## Deploy (one GitHub Actions file, by directory)

**Superseded by plan `0040` (28 Oct 2026):** the workflow described here was deleted and a push no longer deploys. The same steps and path rules now run locally with `pnpm run deploy`, and the `deployed/*` git tags record what is live. What follows is the design as built at the time.

No second workflow and no Cloudflare-side build integration: the existing `.github/workflows/deploy-portal.yml` is the only deploy file and decides what to deploy from the changed directories.

- **Trigger:** push to `main` (paths: `apps/portal/**`, `apps/shared/**`, `apps/portal-search-engine/**`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `package.json`, the workflow file) plus `workflow_dispatch`, which deploys both.
- **Job `changes`:** `dorny/paths-filter` sets two outputs. `portal` is true for `apps/portal/**` or `apps/shared/**`; `engine` is true for `apps/portal-search-engine/**`. The lockfile, workspace file, root `package.json` and the workflow file set both.
- **Job `deploy-portal`:** the current job unchanged apart from `needs: changes` and `if: needs.changes.outputs.portal == 'true'`.
- **Job `deploy-search-engine`:** `needs: changes`, `if: needs.changes.outputs.engine == 'true'`; steps: install, typecheck, lint, tests (fakes only), `wrangler d1 migrations apply portal-search-engine-db --remote` (backward compatible), build with the encrypted `.env` embedded, `wrangler deploy`, then `wrangler deployments list` (the Worker is private, so no health URL). Cron and queue bindings go live with the deploy.
- **Order:** when both change in one push, `deploy-portal` `needs` the engine job (`if: always() && !failure()` so it still runs alone) so the engine is live before a portal change that calls it.
- **Concurrency:** one group per job (`deploy-portal`, `deploy-portal-search-engine`), no cancel in progress.
- **Secrets:** the existing `CLOUDFLARE_API_TOKEN` (add Queues: Edit) and `CLOUDFLARE_ACCOUNT_ID`; no dotenvx key.
- **Once by hand, before the first run:** create the D1 database and both queues.

## Cron and queue flow

1. **Cron run (`scheduled`, `0 * * * *`)**: skips if the last run is still `running` (stale after 2 hours, then marked `failed`), inserts a `running` row in D1, and enqueues `{ runId, cursor: null }`. It does no paging itself.
2. **Queue consumer (`queue`)**, one message = **one GHL page** (100 contacts, `max_batch_size: 1`, `max_concurrency: 1`):
   - fetch only contacts of the configured contact type (`config.contactType`, the filter `searchContactsByEmail` uses), kept in one config value, from GHL at `cursor` (`startAfterId` or `POST /contacts/search`, v2; confirm the current pagination);
   - map to `{ id, first_name, last_name, email }` plus the lowercased copies, skip rows with no name and no email;
   - write the page with one `D1.batch()` of up to 100 single-row upserts (`INSERT ... ON CONFLICT(id) DO UPDATE`, stamping `run_id`). A batch is one transaction, and single-row statements stay under D1's 100 bound-parameter limit per query;
   - update `pages_done`, then enqueue `{ runId, cursor: next }` or, after the last page, `{ runId, finalize: true }`.
3. **Finalize message**: `DELETE FROM search_contact WHERE run_id <> ?` (contacts deleted in GHL disappear) and set the run row to `done` with the count, in one `batch`. A failed run never reaches finalize, so search keeps serving the previous contents. While a run is in progress, search sees old and updated rows mixed, which is harmless because rows are upserted by id.
4. **Failure handling:** queue `max_retries: 3` with a delay for GHL 429/5xx (honour `Retry-After`); after that the message goes to the dead-letter queue and the run is marked `failed`. One page per message keeps CPU far below the Worker limit and the chain has no total time limit. Upserting a page twice is safe.
5. Alerting on a stale index is not built here; the run row makes it possible later.

## Todo

- [x] **Decided**: index the same contacts as today's lookup; prefix only; hourly refresh only; no typo tolerance (see **Decisions**).
- [ ] Confirm the Workers plan includes Queues (not checked; the queues exist, so the account can at least create them).
- [x] Create D1 `portal-search-engine-db`; migration `0001_search_index.sql` with `search_contact`, its indexes and `search_index_runs`; add the migrate step to the new deploy workflow. (The database and both queues were created beforehand; the deploy job applies the migration.)
- [x] Add the service binding `SEARCH_ENGINE` to the portal's `wrangler.jsonc`, and `SEARCH_ENGINE_TOKEN` to the portal's encrypted `.env` (re-encrypt it).
- [x] Create `apps/portal-search-engine/.env`: copy the four GHL variables from the portal, add `SEARCH_ENGINE_TOKEN`, encrypt with its own key; add `env:encrypt`, `secrets:upload` and `dev` scripts, `env.ts`, and the git-ignore for `.env.keys` and `.env.local`.
- [ ] Run `pnpm secrets:upload` in `apps/portal-search-engine` yourself (it puts `DOTENV_PRIVATE_KEY` on the live Worker; not run here).
- [x] Scaffold `apps/portal-search-engine` with `wrangler.jsonc`: `hono` dependency, cron trigger, queue producer and consumer, dead-letter queue, D1 binding to `portal-search-engine-db`, `workers_dev` and preview URLs off; settings from an encrypted `.env` (see **Environment**), the only Worker secret is `DOTENV_PRIVATE_KEY`.
- [x] Build the Hono app (`/suggest`, `/status`, `/seed`, bearer auth, validation, error handler, 404) and the combined export (`fetch`, `scheduled`, `queue`).
- [x] Build `scheduled` (overlap guard, run row, first message) and the queue consumer (page, batch upsert, next message, finalize).
- [x] Portal: admin-only `POST /api/search/seed` and `GET /api/search/status` through the service binding.
- [x] Add retries, the dead-letter queue and stale-run handling.
- [x] Portal: `GET /api/onboarding/contacts/suggest?q=` with the same gate as the lookup (same origin, active admin or closer past the first password change, rate limit), then call the Worker's `/suggest` through the service binding; answer only `id`, `email`, `firstName`, `lastName`; a Worker or D1 failure answers 502 and the form shows no matches.
- [x] Form: extend `EmailLookupField` to first and last name, a 1 second debounce on all three fields, as 0027's lookup has (`LOOKUP_DELAY_MS` in `src/lib/email-lookup.ts`): each change cancels the pending or running request, and an answer for text no longer in the field is dropped. A pick fills the same fields as 0027's lookup.
- [x] Tests with fakes: prefix matching on each column and across words, ordering, upsert twice, finalize removes deleted contacts, paging and cursor chaining, one failed page retried, finalize only after every page, overlap skipped, Hono routes through `app.request` (valid query, bad query 400, missing or wrong bearer 401, unknown route 404, `/status`, `/seed` returns 202 and enqueues once, 409 while running, seed run loads every page and finalizes), suggest route access (staff 403, signed out 401, bad query 400), form pick.
- [x] Extend `deploy-portal.yml` with the `changes` job and the `deploy-search-engine` job (see **Deploy**; no new workflow file).
- [ ] Add **Queues: Edit** to the `CLOUDFLARE_API_TOKEN` secret, push, deploy, seed once with `POST /api/search/seed`, check the count against GHL (the cron is live from the deploy and does a full load every hour anyway, so the seed only saves the wait for the first one).
- [x] Update `PLAN_STATUS.md`, the README (Worker, service binding, encrypted `.env`, freshness) and 0027's notes.

## Done when

Typing in first name, last name or email suggests matching GHL contacts within a fraction of a second; the index refreshes every hour through the queue with no run hitting a Worker limit; and a failed run leaves the previous contents serving.

## Decisions

| Question | Decision | Why |
|---|---|---|
| Which contacts to index | The same set as today's lookup: contact type filter only (`config.contactType`) | Suggestions match what the lookup shows today; smallest personal-data copy. The filter is one config value, so widening it later is a config change |
| Substring matching | No, prefix only | Autocomplete is typed from the start of a word; plain indexes are enough. A substring search can be added later with an FTS5 table |
| Approval adds the contact at once | No, hourly only | One writer path; an approved player is already onboarded and does not need suggesting |
| Debounce | 1 second on email, first name and last name | Same as 0027; fewer requests, and suggestions appear after the user pauses typing |
| Typo tolerance | Accepted as missing | Prefix covers typing as you go; a misspelling gives no suggestion and the details can be typed by hand |
| Storage | D1 tables, not a Durable Object | Fewer parts: no object class or FTS table; its own D1 database keeps the hourly writes and the contact copy apart from the portal's data |
| Settings | dotenvx encrypted `.env`, values copied from `apps/portal`, own key pair | Same method and variable names as the portal; one Worker secret (`DOTENV_PRIVATE_KEY`); the two Workers cannot read each other's secrets |
| Worker framework | Hono | Routing, validation, bearer auth and error handling for the small HTTP API in a few lines, with tests through `app.request`; runs unchanged on Workers. The search and schema stay in one place, so the portal needs no D1 binding |

## As built (27 Oct 2026)

**Built**

- **`apps/portal-search-engine`** (new workspace app, `@fxp/portal-search-engine`; README inside). `src/index.ts` exports `{ fetch: app.fetch, scheduled, queue }`. `src/app.ts` is the Hono app: `bearerAuth` on every route (SEARCH_ENGINE_TOKEN, opened per request from the encrypted `.env`), `GET /suggest` (validator: 2 to 100 characters, up to 3 words, 400 otherwise), `GET /status`, `POST /seed` (202 `{ runId }` or 409), `notFound` (404), `onError` (generic 500, event name only in the log). `src/search.ts` is the range prefix query. `src/indexer.ts` is `startRun` (overlap guard, stale after 2 hours, run row, first message), the queue handler (one page per message, D1 `batch()` of single-row upserts stamping the run id, next cursor or finalize, retries with delay and Retry-After, the dead-letter queue marking the run failed) and `/status`. `src/ghl.ts` is a minimal read-only copy of the portal's `POST /contacts/search` call. `src/env.ts` is `runtime-env.ts` for a Worker (binding, then `process.env`, then the embedded ciphertext, opened with `DOTENV_PRIVATE_KEY`). `migrations/0001_search_index.sql`, `wrangler.jsonc` (D1 `portal-search-engine-db`, queue producer and consumer with `max_batch_size` 1, `max_concurrency` 1, `max_retries` 3, the dead-letter queue and its consumer, cron `0 * * * *`, `workers_dev` and `preview_urls` off, no route), scripts `dev`, `deploy` (`scripts/wrangler.ts`: embeds the encrypted `.env` as the define `process.env.ENCRYPTED_ENV`, the wrangler equivalent of `next.config.ts`), `env:encrypt`, `secrets:upload`, `typecheck`, `lint`, `test`.
- **Environment.** `apps/portal-search-engine/.env` holds the four GHL values copied from the portal and a new random `SEARCH_ENGINE_TOKEN`, all encrypted with the engine's own key pair (`.env.keys` is git-ignored and was not committed). The same token was added, encrypted, to `apps/portal/.env`; the copied values decrypt to the portal's. The root `.gitignore` and `AGENTS.md` now list the engine's `.env` next to the portal's as the encrypted files that may be committed (without that the engine's `.env` was ignored).
- **Portal.** Service binding `SEARCH_ENGINE` in `wrangler.jsonc` at the top level and in the staging and production envs. `src/server/search-engine.ts` (logic with the engine call injected) and `search-engine-runtime.ts` (the binding and the token through `envValue`). Routes: `GET /api/onboarding/contacts/suggest?q=` (the lookup's gate, 400 for a bad text, 600 searches an hour per account on the `onboarding-suggest` bucket, 502 for any engine failure, only the four fields out), `POST /api/search/seed` (admin only, same origin, 3 an hour on the `search-seed` bucket) and `GET /api/search/status` (admin only).
- **Form.** `EmailLookupField` (not renamed) takes `type="text"` for names (browser autocomplete off by default). `src/lib/contact-suggest.ts` holds the rules; `src/components/use-contact-suggest.ts` replaces `use-email-lookup.ts`; `scheduleLookup` takes a URL builder. A Player's first name, last name and email suggest after a one second pause (`LOOKUP_DELAY_MS`); each change cancels the pending or running request and an answer for text no longer in the field is dropped. A pick fills first name, last name and the player's email; for a Guardian only the Parent Email Address suggests, and a pick fills Parent Name and the parent email (the 0027 rules in `lookupFill`; the player's names and email are never touched). Only text typed in a field asks: a pick, a restored draft and a switch of respondent do not.
- **CI.** `.github/workflows/deploy-portal.yml` only: a `changes` job (`dorny/paths-filter`; a manual run sets both outputs), `deploy-search-engine` (typecheck, lint, tests, `wrangler d1 migrations apply portal-search-engine-db --remote`, `pnpm run deploy`, `wrangler deployments list`), and `deploy-portal` (the old job, renamed from `deploy`, `needs` both, runs when the portal changed and the engine job succeeded or was skipped). One concurrency group per job. The root `lint`, `typecheck` and `test` scripts now include the engine.

**Differences from the plan, and why**

- `GET /status` answers `{ run, lastSuccess, contacts }`: the latest run (so a seed in flight shows its progress), the last good run (freshness) and the number of searchable contacts (to compare with GHL). Times are stored as epoch milliseconds and answered as ISO strings.
- The bearer check covers every path, so an unknown path without the token is 401 and with it 404. The text limits: 2 characters is the length of the whole trimmed text, not of each word.
- Cursor = the next GHL page number. The plan said "`startAfterId` or `POST /contacts/search`, confirm the current pagination": the portal's Players list already pages that call with `page` and `pageLimit`, so the engine reuses it. The last page is the one that reaches GHL's `total`, or a short one.
- Additions the plan did not name: a run that finds no contact at all fails instead of finalizing (an empty answer is more likely a GHL fault than an empty account, and finalizing would delete the whole index); a chain over 1000 pages fails; a message for a run that is no longer `running` writes nothing (a run closed as stale could otherwise stamp rows that the next finalize deletes); permanent GHL answers (400, 401, 403, 404) and missing settings fail the run at once instead of burning the retries; `ORDER BY` ends with `id` so the order is fixed; Workers Logs (`observability`) is on.
- The old lookup `GET /api/onboarding/contacts?email=` (0027) is **left in place, unchanged and still tested, but the form no longer calls it**. Remove it (and `searchContactsByEmail`) when nothing else will use it.
- Guardian: the plan says first name, last name and email suggest; 0027's rule is that a guardian's pick never touches the player's names, so for a Guardian only the parent's email suggests. If suggestions on the player's names are wanted for a Guardian too, a pick would have to fill the player's names and email, which overturns that rule.
- The diagram label "Portal Worker (Hono)" was corrected to Next.js (the portal is not a Hono app).

**Not done or not verified**

- No call to the live GHL API. The page request is the one the portal's Players list sends, but how GHL pages past a few thousand contacts, and whether its default order is stable while a run is paging, is not checked. A contact added or removed mid-run can be missed or seen twice until the next hourly run.
- Nothing ran on Cloudflare: no deploy, no `secrets:upload`, no remote migration, no live queue, cron, dead-letter queue or service binding. Locally, `wrangler dev` ran the Worker with simulated D1 and queues against a loopback stub (a full seed of 230 contacts in three pages, the cron through `/cdn-cgi/handler/scheduled`, bearer auth with the real encrypted token), and `wrangler deploy --dry-run` bundled it. The service binding and the dead-letter path are tested only with fakes.
- The Workers plan including Queues, and the API token having Queues: Edit, are not checked. The workflow was parsed as YAML but not linted with actionlint or run on GitHub (including `dorny/paths-filter` on a first push).
- The form's React wiring (the hook and the state in `onboarding-form.tsx`) has no component test, as in 0027; the logic under it is tested (debounce, cancel, stale answer, what suggests, what a pick fills, the hints). No browser check (no screenshots, 390 px, dark mode) and no check against a running portal with a running engine.
- Prefix only, as decided: no accent folding ("jose" does not find "José").
- Not committed.

## To confirm

- Queues available on the Workers plan in use.
- Contact count: a few thousand rows are trivial for D1; a very large list means more queue messages per run, not a design change.
