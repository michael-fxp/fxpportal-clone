# Plan: `-production` suffix on the production portal and search engine, with their bindings

Gives every production resource of the portal and the contact search engine a `-production` name, to match the `-staging` names of plan 0055. Cloudflare cannot rename a Worker, a D1 database, an R2 bucket or a queue, so each one is **created new, filled from the old one, switched to, and the old one deleted later**.

Status: built and deployed, 28 Oct 2026 (commit 7c8046f, GitHub run 40694285734: engine and portal jobs succeeded); all old resources were deleted on 29 Oct 2026, earlier than the 7 days planned (owner's instruction). **The Cloudflare Worker `portal-production` is not renamed** (owner's instruction): it keeps its name, address and runtime secret; only its bindings and the search engine side change. Decisions made (see **Decisions**).

```mermaid
flowchart LR
  subgraph Today
    P0["portal-production"] --- DB0[("portal-db")]
    P0 --- R0[("portal-files")]
    P0 -->|"SEARCH_ENGINE"| E0["portal-search-engine"]
    E0 --- EDB0[("portal-search-engine-db")]
    E0 --- Q0[["queue + dlq"]]
  end
  subgraph After
    P1["portal-production"] --- DB1[("portal-db-production")]
    P1 --- R1[("portal-files-production")]
    P1 -->|"SEARCH_ENGINE"| E1["portal-search-engine-production"]
    E1 --- EDB1[("portal-search-engine-db-production")]
    E1 --- Q1[["queue-production + dlq-production"]]
  end
  Today -->|"create, fill, switch, delete later"| After
```

## Current state (from the code)

- The portal Worker is **already** `portal-production` (`portal` + `--env production`), so it keeps its name, its address and its runtime secret. Only its bindings change: D1 `portal-db`, R2 `portal-files` and the service binding `SEARCH_ENGINE` -> `portal-search-engine` (`apps/portal/wrangler.jsonc`, `env.production`).
- The engine is `portal-search-engine` with no env blocks: D1 `portal-search-engine-db`, queues `portal-search-engine-queue` and `portal-search-engine-queue-dlq`, the hourly cron, observability on (`apps/portal-search-engine/wrangler.jsonc`).
- The workflow runs `wrangler d1 migrations apply portal-db ... --env production` and `portal-search-engine-db`, and its comments name the old resources.
- The portal database holds all real data (accounts, approvals, payments, submissions with receipt keys). The receipts bucket holds the files those keys point to. The engine database is only a copy of the GHL contacts and can be rebuilt from GHL.
- A new Worker has no secrets: the engine's `DOTENV_PRIVATE_KEY` has to be uploaded again.

## Design

**1. Names:**

| Resource | Today | New |
|---|---|---|
| Portal Worker | `portal-production` | unchanged |
| Portal D1 | `portal-db` | `portal-db-production` |
| Receipts R2 bucket | `portal-files` | `portal-files-production` |
| Engine Worker | `portal-search-engine` | `portal-search-engine-production` |
| Engine D1 | `portal-search-engine-db` | `portal-search-engine-db-production` |
| Engine queue | `portal-search-engine-queue` | `portal-search-engine-queue-production` |
| Engine dead-letter queue | `portal-search-engine-queue-dlq` | `portal-search-engine-dlq-production` |

The top-level (local development) names stay: `portal-db-local`, `portal-files`, the local engine `portal-search-engine`. They never reach Cloudflare.

**2. Config:** portal `env.production`: new D1 name and id, new bucket, `SEARCH_ENGINE` -> `portal-search-engine-production`. Engine: a new `env.production` block (D1, queue producer, both consumers with today's limits, the dead-letter queue, the hourly cron); the Worker name comes from `portal-search-engine` + `--env production`. `workers_dev: false`, `preview_urls: false` and observability are inherited, so the engine stays private. Deploy commands gain `--env production` (`pnpm run deploy --env production` passes it through `scripts/wrangler.ts`).

**3. Order** (the portal cannot deploy against a Worker or database that does not exist, and the old resources stay untouched until the end, so every step before the cutover can be abandoned):

1. **Create** the six resources by hand: the 2 D1 databases, the bucket, the 2 queues.
2. **Engine first.** Apply the engine migration to the new database, deploy `portal-search-engine-production`, upload its `DOTENV_PRIVATE_KEY` (`pnpm secrets:upload --env production`, the owner runs it). Fill its index from GHL with the admin's seed button (`POST /api/search/seed`), wait until the run is done and suggestions answer through the new Worker. The old engine keeps serving the portal meanwhile.
3. **Copy the receipts** `portal-files` -> `portal-files-production` with the same object keys (rows in D1 refer to the keys, so no row changes). Compare object count, total size and per-object checksum.
4. **Cutover window** (short, announced; closers and admins do not submit or approve): export `portal-db` (`wrangler d1 export`), import into `portal-db-production`, compare the row count of every table, then deploy the portal with the new bindings (the usual workflow run). Health check, then sign in and open one player, one approval and one receipt.
5. **Check no write was lost:** the old `portal-db` must have the same row counts as the export (nothing was written after it). If not, copy the difference over before the window closes.
6. **Retire the old ones** after the 7 days of retention (see Decisions): delete the old engine Worker (its cron and queue consumers go with it), drain and delete the old queues, then delete the old databases and bucket. The old `portal-db` is the rollback until then: pointing `wrangler.jsonc` back and redeploying restores the old state.

**4. Workflow and docs:** migration commands use `portal-db-production` and `portal-search-engine-db-production` with `--env production`; the engine deploy and its "show deployment" step use `--env production`; the create-once comments in the workflow, `apps/portal/README.md` and the engine README name the new resources. If plan 0055 is built first, this touches `deploy-production.yml`; otherwise `deploy-portal.yml`.

**5. Tests to change:** `apps/portal/tests/wrangler-config.test.ts` (service name) and the bucket assertion in `apps/portal/tests/onboarding-api.test.ts` (`env.production` bucket); a new engine config test: `env.production` has the D1, the producer, both consumers and the cron, and no env shares a database or queue name with another.

**6. Care points:** the portal database export must be a single consistent snapshot (`d1 export` is); the engine index is a copy, so it is not exported; during the overlap both engines read GHL on their hourly cron (reads only, harmless); the Cloudflare API token needs no new permission; R2 copy needs either per-object `wrangler r2 object get/put` (fine for a few hundred small files) or `rclone`/Super Slurper with an R2 API token (the owner creates it, and deletes it afterwards).

**7. Not changed:** the portal Worker's name, address and runtime secret, the schema, the app's behaviour, GHL, and the staging names of plan 0055.

## Todo

- [x] Count the receipts (`wrangler r2 object list`) and pick the copy method.
- [x] Create the six Cloudflare resources.
- [x] `apps/portal-search-engine/wrangler.jsonc`: `env.production`; deploy scripts and docs take `--env production`.
- [x] Engine: apply migration, deploy, upload the secret (owner), fill the index, check suggestions through the new Worker.
- [x] Copy the receipts and verify count, size and checksums.
- [x] `apps/portal/wrangler.jsonc`: `env.production` D1 (new id), bucket, `SEARCH_ENGINE`.
- [x] Workflow commands and comments, READMEs, the three tests above.
- [x] `pnpm run check`.
- [x] The cutover window: export, import, count rows per table, deploy, health check, spot checks, old-database row-count comparison.
- [x] `PLAN_STATUS.md` row; record the date 7 days after the cutover, after which the old resources can be deleted.
- [x] Old engine deleted early on 29 Oct 2026 (owner's instruction): Worker `portal-search-engine`, queues `portal-search-engine-queue` and `portal-search-engine-queue-dlq`, D1 `portal-search-engine-db`.
- [x] Old portal database `portal-db` and bucket `portal-files` deleted early on 29 Oct 2026 (owner's instruction), after row counts matched in all 17 tables and both buckets held the same 5 objects.

**Done when:** production runs on `portal-production` with `portal-db-production`, `portal-files-production` and `portal-search-engine-production` (its own `-production` database and queues), every old receipt opens, no row is missing, and the old resources are deleted.

## As built

- Created 28 Oct: D1 `portal-db-production` (3a794ee2) and `portal-search-engine-db-production` (f7676189), R2 `portal-files-production`, queues `portal-search-engine-queue-production` and `-dlq-production`. The `portal-production` Worker keeps its name.
- Engine: `env.production` in `wrangler.jsonc`; deployed as `portal-search-engine-production` with its own `DOTENV_PRIVATE_KEY`. `scripts/upload-secrets.ts` ignored `--env` and re-put the same key on the old Worker once (same value, no effect); it now honours `--env`. **Found and fixed:** the handler recognised its dead-letter queue by the exact name `portal-search-engine-queue-dlq`, so the new Worker would have run dead letters as pages; `isDeadLetterQueue` accepts any `-dlq` suffix (tests added).
- Index: filled from GHL by the new engine's first cron run (13:00 UTC): 253 contacts, 3 pages, 0 failures, 253 distinct ids, equal to the old index.
- Receipts: 5 objects copied with the same keys, size and sha256 verified in both buckets.
- Portal database: copied with `d1 export` and loaded in parent-first order (a plain import failed on foreign keys, because D1 checks them per statement); a final export at 13:09 UTC replaced the earlier copy. All 18 tables had equal row counts, 47 indexes in each.
- Cutover: pushed 7c8046f (portal `env.production` bindings, workflow commands with `--env production`, READMEs, tests). Health `{"ready":true,"version":"0.2.0"}`; as admin (saved session still valid): contact suggestions 200, search status 200 (run done, 253 contacts), approvals 200, users 200. Old and new databases had equal counts after the deploy (nothing written in the window).
- Renamed later the same day: the dead-letter queue is `portal-search-engine-dlq-production` (a new queue, the engine redeployed with it as the main queue's dead-letter queue and its second consumer; `isDeadLetterQueue` matches `portal-search-engine-dlq-<environment>` as well as the local name); the first one, `portal-search-engine-queue-dlq-production`, had no messages (created that day, 0 failed runs) and was deleted.
- Old engine deleted 29 Oct 2026, before the 7 days (owner's instruction; its index was only a copy of GHL, so the new engine's own index is the rollback): consumers removed from both queues (Cloudflare refuses to delete a consumer Worker), then Worker, both queues and `portal-search-engine-db`. Production health stayed `ready`, version 0.2.0.
- Old `portal-db` and `portal-files` deleted 29 Oct 2026, before the 7 days (owner's instruction). Checked first: 17 tables with equal row counts (no rollback copy remains, the production database is the only one); the bucket's 5 objects (keys from `files_json`) were deleted, then the empty bucket. No rollback to the old names is possible now.
- Not checked: a write through the new database from a browser (only reads were checked); R2 objects that no row points to.

## Decisions (made 28 Oct 2026)

| Question | Decision | Why |
|---|---|---|
| Search index on the new engine | **Fill from GHL first**, while the old engine still serves | Recommended; no gap in suggestions and no copy |
| Moving `portal-db` and the bucket | **A short announced window** with no submissions or approvals | Recommended; the old database stays as rollback |
| Keeping the old resources | **7 days**, chosen over the recommended 14 | Shorter rollback window, less duplicate data |

## To confirm

- Nothing open.
