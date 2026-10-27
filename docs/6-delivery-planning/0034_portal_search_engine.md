# Plan: Portal search engine (contact autocomplete for the onboarding form)

## System design

```mermaid
flowchart LR
  Form["Onboarding form<br/>EmailLookupField"]

  subgraph Portal["Portal Worker (Next.js)"]
    Suggest["GET /api/onboarding/contacts/suggest<br/>session, role, rate limit"]
  end

  subgraph Engine["portal-search-engine Worker"]
    Cron["Cron Trigger<br/>0 * * * *"]
    Consumer["Queue consumer<br/>1 GHL page per message"]
  end

  Queue[["Queue<br/>portal-search-engine-queue"]]
  DLQ[["Dead-letter queue<br/>portal-search-engine-queue-dlq"]]
  D1[("D1 portal-search-engine-db<br/>search_contact, search_index_runs")]
  GHL["GoHighLevel<br/>Contacts API (read only)"]

  %% Search path (per keystroke)
  Form -->|"q (about 200 ms debounce)"| Suggest
  Suggest -->|"prefix query, limit 5"| D1
  Suggest -.->|"id, email, firstName, lastName"| Form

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

Two paths: the **search path** runs on every keystroke and only reads D1; the **refresh path** runs hourly, one GHL page per queue message, and deletes old rows only at finalize, so a failed run leaves the previous contents serving.

Adds fast autocomplete on first name, last name and email from GHL Contacts. Today the form's lookup (0027, `searchContactsByEmail` in `src/server/ghl.ts`) asks GHL live after a 1 second pause and matches by email only. This plan keeps a copy of the contacts in D1, refreshed from GHL every hour, with instant prefix search on all three fields.

Status: proposed, not built. Decisions made 27 Oct 2026 (see **Decisions**); simplified the same day to a Worker, D1 and a Queue only. Tests use fakes for GHL; nothing writes to the live GHL account (the indexer only reads).

**Stack (decision).** Cloudflare only, three pieces: one **Worker** (`portal-search-engine`: Cron Trigger and queue consumer), **D1** (the contacts and the run records) and one **Queue** (with a dead-letter queue). No Durable Object, no FTS table, no service binding, no external server or keys. The portal reads the `portal-search-engine-db` D1 database directly through a second binding.

**Known limits.** Prefix matching only: a typed word matches the start of the first name, last name or email. No typo tolerance ("Jhon" will not find "John") and no match in the middle of a value ("gmail"). Acceptable for autocomplete; if it is not, this plan does not cover it.

## Design

- **`portal-search-engine` Worker** (`apps/portal-search-engine`, new, separate from the portal; queue `portal-search-engine-queue` and dead-letter queue `portal-search-engine-queue-dlq`; D1 database `portal-search-engine-db`). It has a `scheduled` handler and a `queue` handler and serves no HTTP.
- **D1** (its own database, `portal-search-engine-db`, with its migrations in `apps/portal-search-engine/migrations`, first file `0001_search_index.sql`; the portal Worker gets a second, read-only D1 binding to it):
  - `search_contact(id TEXT PRIMARY KEY, first_name, last_name, email, first_name_lc, last_name_lc, email_lc, run_id)`, with an index on each `*_lc` column and on `run_id`. The `*_lc` columns hold the lowercased, trimmed values.
  - `search_index_runs(id, started_at, finished_at, status, pages_done, contacts_indexed, failures)`. The portal can read the last success from it to know how fresh the index is.
- **Search query** (portal, one read): split the typed text into up to 3 words, lowercase them, and for each word require `(first_name_lc >= ?w AND first_name_lc < ?w_next) OR (last_name_lc ...) OR (email_lc ...)`, where `w_next` is the word with its last character incremented. The range form needs no `LIKE` escaping and always uses the index. Words are ANDed, `ORDER BY first_name_lc, last_name_lc LIMIT 5`.
- **Search path:** the portal route queries D1 directly. No call to the Worker, so there is no binding to configure and no second hop. The browser never talks to D1.
- **Form:** the existing `EmailLookupField` is reused and extended to first and last name.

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
- [ ] Confirm the Workers plan includes Queues.
- [ ] Create D1 `portal-search-engine-db`; migration `0001_search_index.sql` with `search_contact`, its indexes and `search_index_runs`; add the migrate step to the new deploy workflow.
- [ ] Add the second D1 binding to the portal's `wrangler.jsonc` (read only in code) and to its typed environment.
- [ ] Scaffold `apps/portal-search-engine` with `wrangler.jsonc`: cron trigger, queue producer and consumer, dead-letter queue, D1 binding to `portal-search-engine-db`, secrets `GHL_TOKEN`, `GHL_LOCATION_ID`.
- [ ] Build `scheduled` (overlap guard, run row, first message) and the queue consumer (page, batch upsert, next message, finalize).
- [ ] Add retries, the dead-letter queue and stale-run handling.
- [ ] Portal: `GET /api/onboarding/contacts/suggest?q=` with the same gate as the lookup (same origin, active admin or closer past the first password change, rate limit); build the prefix query from the typed words (max 3, 2 characters minimum); answer only `id`, `email`, `firstName`, `lastName`; a D1 failure answers 502 and the form shows no matches.
- [ ] Form: extend `EmailLookupField` to first and last name, debounce about 200 ms (down from 1000 ms), a pick fills the same fields as 0027's lookup.
- [ ] Tests with fakes: prefix matching on each column and across words, ordering, upsert twice, finalize removes deleted contacts, paging and cursor chaining, one failed page retried, finalize only after every page, overlap skipped, suggest route access (staff 403, signed out 401, bad query 400), form pick.
- [ ] Deploy `portal-search-engine` (own GitHub Action next to `deploy-portal.yml`), run once by hand, check the count against GHL, then turn on the cron.
- [ ] Update `PLAN_STATUS.md`, the README (Worker, binding, secrets, freshness) and 0027's notes.

## Done when

Typing in first name, last name or email suggests matching GHL contacts within a fraction of a second; the index refreshes every hour through the queue with no run hitting a Worker limit; and a failed run leaves the previous contents serving.

## Decisions

| Question | Decision | Why |
|---|---|---|
| Which contacts to index | The same set as today's lookup: contact type filter only (`config.contactType`) | Suggestions match what the lookup shows today; smallest personal-data copy. The filter is one config value, so widening it later is a config change |
| Substring matching | No, prefix only | Autocomplete is typed from the start of a word; plain indexes are enough. A substring search can be added later with an FTS5 table |
| Approval adds the contact at once | No, hourly only | One writer path; an approved player is already onboarded and does not need suggesting |
| Typo tolerance | Accepted as missing | Prefix covers typing as you go; a misspelling gives no suggestion and the details can be typed by hand |
| Storage | D1 tables, not a Durable Object | Fewer parts: no object class, binding or FTS table; its own D1 database keeps the hourly writes and the contact copy apart from the portal's data; the portal reads it directly |

## To confirm

- Queues available on the Workers plan in use.
- Contact count: a few thousand rows are trivial for D1; a very large list means more queue messages per run, not a design change.
