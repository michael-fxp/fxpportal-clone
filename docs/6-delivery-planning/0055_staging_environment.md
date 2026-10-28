# Plan: Staging environment for the portal and the search engine

A second, separate copy of the portal and of the contact search engine on Cloudflare, every resource named with a `-staging` suffix. Changes (code, migrations, settings) are tried there before they reach production. Production already uses the `-production` names of plan 0056 (`portal-production` with `portal-db-production`, `portal-files-production` and `portal-search-engine-production`) and is not touched.

Status: written, 28 Oct 2026; not built; decisions made (see **Decisions**).

```mermaid
flowchart LR
  Branch["branch staging<br/>(push: nothing deploys)"] --> Pre["GitHub pre-release<br/>deploy-staging.yml"]
  Pre --> SE["search engine<br/>portal-search-engine-staging"]
  SE --> P["portal-staging"]
  P -->|"service binding SEARCH_ENGINE"| SE
  P --- D1P[("D1 portal-db-staging")]
  P --- R2[("R2 portal-files-staging")]
  SE --- D1S[("D1 portal-search-engine-db-staging")]
  SE --- Q[["queues<br/>portal-search-engine-queue-staging<br/>portal-search-engine-dlq-staging"]]
  SE -->|"reads"| GHL["GoHighLevel<br/>production location"]
  P -->|"reads; writes skipped"| GHL
  Access["Cloudflare Access<br/>(email allow-list)"] --> P
  Branch -->|"merge when staging is good"| Main["branch main<br/>(push: nothing deploys)"]
  Main --> Rel["GitHub release<br/>deploy-production.yml"]
  Rel --> Prod["portal-production +<br/>portal-search-engine-production"]
```

## Current state (from the code)

- `apps/portal/wrangler.jsonc` already has an `env.staging` block, but it is a stub: the D1 id is `REPLACE_STAGING_DATABASE_ID`, and its `SEARCH_ENGINE` binding points at `portal-search-engine`, the local-development name of the engine and (until the old Worker is deleted on 4 Nov 2026) the retired non-suffixed production engine. Nothing uses it: the workflow and the scripts only know `production`. A deploy of it today would give `portal-staging` talking to that engine and its index.
- `apps/portal-search-engine/wrangler.jsonc` has an `env.production` block (plan 0056: `portal-search-engine-production`, its own D1 and queues, the hourly cron) and no staging block. Bindings, queues and the cron are not inherited by an env, so they must be repeated; staging copies the production block with the `-staging` names and no cron.
- Production Worker names come from wrangler: `portal` + `--env production` = `portal-production`. The same rule gives `portal-staging`, and `portal-search-engine` + `--env staging` = `portal-search-engine-staging`, with no `name` override.
- Settings are one dotenvx file per app (`.env`), embedded as ciphertext at build time (`next.config.ts`, `scripts/wrangler.ts`) and opened with the Worker secret `DOTENV_PRIVATE_KEY`. `scripts/upload-secrets.ts` accepts `--env staging` in both apps (key `DOTENV_PRIVATE_KEY_STAGING`, the engine's since plan 0056).
- The only workflow, `.github/workflows/deploy-portal.yml`, runs on every push to main and deploys production with `--env production` (D1 `portal-db-production` and `portal-search-engine-db-production`): a path filter, the engine first, then the portal; the health check uses `portal-production.futxperform1.workers.dev`. There is only the `main` branch.
- The approval writes to GoHighLevel (upsert, tags, note). A staging portal with the production GHL token would write to real contacts.

## Design

**1. Names** (same pattern for everything; the production column is what plan 0056 deployed on 28 Oct 2026):

| Resource | Production | Staging (new) |
|---|---|---|
| Portal Worker | `portal-production` | `portal-staging` |
| Portal D1 | `portal-db-production` | `portal-db-staging` |
| Receipts R2 bucket | `portal-files-production` | `portal-files-staging` |
| Engine Worker | `portal-search-engine-production` | `portal-search-engine-staging` |
| Engine D1 | `portal-search-engine-db-production` | `portal-search-engine-db-staging` |
| Engine queue | `portal-search-engine-queue-production` | `portal-search-engine-queue-staging` |
| Engine dead-letter queue | `portal-search-engine-dlq-production` | `portal-search-engine-dlq-staging` |
| Portal address | `portal-production.futxperform1.workers.dev` | `portal-staging.futxperform1.workers.dev` |

**2. `wrangler.jsonc`, portal:** finish `env.staging` (real D1 id after creation; `SEARCH_ENGINE` -> `portal-search-engine-staging`; observability on, like production). Nothing else about production changes.

**3. `wrangler.jsonc`, engine:** add `env.staging`, a copy of the `env.production` block with the staging names, with its own D1, queue producer, the two queue consumers (same limits and retry settings) and the dead-letter queue. `workers_dev`, `preview_urls` and `observability` are inherited, so the engine stays private. The handler already treats any `portal-search-engine-dlq-<environment>` queue as dead letters, so the staging dead-letter queue needs no code change. **No cron trigger in staging** (a run is started by the admin's seed button, `POST /api/search/seed`), so staging never reads GHL on its own.

**4. Settings and secrets, separate from production:**
- `apps/portal/.env.staging` and `apps/portal-search-engine/.env.staging`, dotenvx-encrypted with their own keys (`.env.keys`, never committed). `.gitignore` gets the same two exceptions as `.env`.
- Its own `SEARCH_ENGINE_TOKEN` (different from production's) and its own `APP_URL` (`https://portal-staging.futxperform1.workers.dev`). The GHL values are production's (copied with `dotenvx get`, never printed), plus `GHL_READ_ONLY=true`.
- The build picks the file from the target: `next.config.ts` and the engine's `scripts/wrangler.ts` read `.env.<env>` when a staging target is set, `.env` otherwise. Opennext's `--env` has to export `CLOUDFLARE_ENV` for this; if it does not, the workflow step sets it.
- One runtime secret per Worker, `pnpm secrets:upload --env staging` in each app. No email in staging: `MAIL_FROM` stays unset.

**5. GHL is read-only from staging** (it uses the production location, so nothing may be written to it). A new setting `GHL_READ_ONLY` (true in `.env.staging` only) is checked in `ghl()` in `src/server/ghl.ts`, the one function every GHL call goes through. A request that is not a read (a GET, or the POST to `/contacts/search`) is not sent: it logs the event `ghl_write_skipped` (the path only, no contact data) and returns an empty success, and `createContact` returns a made-up id (`skipped-<uuid>`). Everything else in an approval (file, D1 rows, payments, notification) runs as in production. Limit: a player created this way has no GHL contact, so the Players list and player pages in staging cannot show them (Approved Players, which reads D1, does); approving an email that already exists in GHL shows the whole flow, because the contact is found and its update is skipped. The engine only reads GHL, so it needs no switch. The switch is off when the setting is absent, so production is unaffected.

**6. Branches, releases and workflows.** A push deploys nothing, on any branch. Two GitHub release events do:

| Step | Branch | GitHub action | Workflow (file, name) | Deploys |
|---|---|---|---|---|
| Try a change | `staging` (new, long-lived; work is pushed or merged here) | Publish a **pre-release** whose target is `staging` (tag such as `v0.2.1-rc.1`) | `.github/workflows/deploy-staging.yml`, **Deploy staging** (`on: release: types: [prereleased]`) | Staging: engine first, then the portal |
| Go live | `main` (staging is merged into it when staging is good) | Publish a **release** whose target is `main` (tag such as `v0.2.1`), or promote the pre-release | `.github/workflows/deploy-production.yml`, **Deploy production** (`on: release: types: [released]`) | Production: engine first, then the portal |

- **Rename:** `deploy-portal.yml` becomes `deploy-production.yml` (workflow name **Deploy production**; `git mv`). Its `push` trigger and its path-filter `changes` job go (a release has no diff to compare, so each release deploys both Workers). The steps stay the same (they already use `--env production`, `portal-db-production` and `portal-search-engine-db-production` since plan 0056): secrets check, install, build, migrations, deploy, health check. Concurrency groups become `deploy-production` and `deploy-production-search-engine`.
- **`deploy-staging.yml`:** the same steps with `--env staging`, `portal-db-staging` and `portal-search-engine-db-staging`, groups `deploy-staging` and `deploy-staging-search-engine`, and the staging address for the health check. Both workflows check out the release tag (`github.event.release.tag_name`), not a branch head.
- **Guards:** a first step fails the run when the release target is not the right branch (`staging` for the pre-release, `main` for the release), so a production release cannot be cut from the staging branch by mistake.
- **References to update:** the rename touches the test in `apps/portal/tests/onboarding-api.test.ts` (reads the workflow file for the bucket note), the comments in `apps/portal/README.md` and the engine README, and the comment block at the top of the workflow. Older plans keep the old file name, as history.
- **Unchanged:** the pre-push hook still runs `pnpm run check` on every branch push, so a `staging` push is checked like a `main` push.
- This changes today's flow: a push to main no longer deploys production, and a release is now the only way to deploy.

**6b. Access.** The staging address sits behind Cloudflare Access with an email allow-list, set up by the owner in Zero Trust (no code change). The workflow's health check then needs an Access service token: two new repository secrets, `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET`, sent as headers. The portal-to-engine service binding does not go through Access.

**7. Telling them apart:** `/api/health` and Settings > About show the environment (`staging` or `production`) next to the version, so nobody mistakes one for the other.

**8. Cloudflare resources** are created by hand once, as for production (the workflow does not create them): 2 D1 databases, 2 queues, 1 R2 bucket (private). The API token already covers Workers, D1 and Queues.

**9. Data:** staging starts empty. `pnpm bootstrap:admin` creates the first admin; a small seed script adds a test closer and a few players. No production data is copied (it holds players' personal details).

**10. Not changed:** production resources and their `-production` names (plan 0056), the database schema, the app's behaviour. The nightly backup of plan 0054 covers production only.

## Todo

- [ ] Create the Cloudflare resources: `portal-db-staging`, `portal-search-engine-db-staging`, the two staging queues, the private bucket `portal-files-staging`.
- [ ] `apps/portal/wrangler.jsonc`: real D1 id, `SEARCH_ENGINE` -> `portal-search-engine-staging`, observability.
- [ ] `apps/portal-search-engine/wrangler.jsonc`: `env.staging`, copied from `env.production` (D1, queue producer, consumers) with the staging names and no cron; extend `tests/wrangler-config.test.ts`.
- [ ] `GHL_READ_ONLY`: `ghl()` skips writes when it is true; `createContact` returns a made-up id; tests (every write skipped and logged without contact data, reads and `/contacts/search` unaffected, off by default).
- [ ] `.env.staging` for both apps (encrypted), `.gitignore` exceptions, `next.config.ts` and `scripts/wrangler.ts` pick the file by target; `.env.example` notes.
- [ ] `pnpm secrets:upload --env staging` in both apps (the owner runs it; it changes live Workers).
- [ ] Create the `staging` branch from `main`.
- [ ] `git mv deploy-portal.yml deploy-production.yml`: name **Deploy production**, trigger `release: [released]`, no `push`, no `changes` job, both Workers always, branch guard (`main`); update the test and the two READMEs.
- [ ] New `deploy-staging.yml`: name **Deploy staging**, trigger `release: [prereleased]`, branch guard (`staging`), engine then portal, health check on the staging address with the Access service token.
- [ ] The owner sets up Cloudflare Access for `portal-staging` (email allow-list, service token) and adds the two repository secrets.
- [ ] `/api/health` and About show the environment; tests for both.
- [ ] Apply migrations to both staging databases; `bootstrap:admin`; the test-data seed script.
- [ ] First staging deploy; check: sign in, onboard a player, approve it (the GHL write is skipped and logged), receipt upload and view, search suggestions after a seed.
- [ ] Docs: `apps/portal/README.md` and the engine README (names, create-once commands, secrets), `PLAN_STATUS.md` row.
- [ ] `pnpm run check`; push.

**Done when:** `portal-staging` and `portal-search-engine-staging` are live with their own data, settings, queues and storage, share nothing with production (no database, bucket or token) and never write to GHL, a pre-release of the `staging` branch deploys them through **Deploy staging**, a release of `main` deploys production through **Deploy production**, a push deploys nothing, and production's names and data are unchanged.

## Decisions (made 28 Oct 2026)

| Question | Decision | Why |
|---|---|---|
| GoHighLevel in staging | **Production location, read-only** (`GHL_READ_ONLY`); chosen over the recommended separate location | Real contacts for search and lookups without creating a GHL location. Writes are skipped, so a player created in staging has no GHL contact |
| When staging deploys | **A `staging` branch; a GitHub pre-release deploys staging (`deploy-staging`), a GitHub release deploys production (`deploy-production`); a push deploys nothing** (updated 28 Oct 2026, replacing "staging on every push, production manual") | The owner chooses when each environment changes, and the release is the record of what went live. No GitHub plan limit |
| Who can open staging | **Cloudflare Access** (email allow-list) | Recommended; no code change, the CI health check uses a service token |
| Starting data | **Empty plus a seed script** | Recommended; no personal data in staging |

## To confirm

- Nothing open.
