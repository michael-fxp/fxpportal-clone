# Plan: Staging environment for the portal and the search engine

A second, separate copy of the portal and of the contact search engine on Cloudflare, every resource named with a `-staging` suffix. Changes (code, migrations, settings) are tried there before they reach production. Production already uses the `-production` names of plan 0056 (`portal-production` with `portal-db-production`, `portal-files-production` and `portal-search-engine-production`) and is not touched.

Status: built and deployed to staging, 28 Oct 2026 (commit ff3a059 on `main` and `staging`; first pre-release `v0.2.0-staging`, **Deploy staging** run 40773876007 succeeded) and to production by the release `v0.2.0` (run 40774690881). Decisions made (see **Decisions**). The owner's steps are under **As built**.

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

**4. Settings and secrets: one encrypted file per environment, in both apps** (`apps/portal` and `apps/portal-search-engine`):
- **`.env.production`** replaces `.env` (`git mv`). The values keep their ciphertext, so nothing is re-encrypted and the runtime secret `DOTENV_PRIVATE_KEY` already on the Workers still opens them. Only the names change to dotenvx's convention for that file: the header line `DOTENV_PUBLIC_KEY` becomes `DOTENV_PUBLIC_KEY_PRODUCTION`, and in the gitignored `.env.keys` the line `DOTENV_PRIVATE_KEY` becomes `DOTENV_PRIVATE_KEY_PRODUCTION` (same values, the owner edits the local key files). `dotenvx encrypt`, `set` and `get` then work with `-f .env.production`.
- **`.env.staging`** is new, **encrypted with dotenvx** (`dotenvx encrypt -f .env.staging`), which makes its own key pair: public key in the file as `DOTENV_PUBLIC_KEY_STAGING`, private key in `.env.keys` as `DOTENV_PRIVATE_KEY_STAGING`, different from production's. Never committed: `.env.keys`.
- **Contents of the staging files:** its own `SEARCH_ENGINE_TOKEN` (different from production's; the same value in both staging files) and its own `APP_URL` (`https://portal-staging.futxperform1.workers.dev`); the GHL values are production's (copied with `dotenvx get ... | dotenvx set ...`, never printed); `GHL_READ_ONLY=true`. Email: staging sends none until plan 0067; since plan 0067 staging sends email, only to the addresses in `MAIL_TEST_RECIPIENTS` (its own setting, here and not in production), from its own staging `RESEND_MAIL_FROM`, with a `[staging]` subject prefix.
- **Only ciphertext in git:** `.gitignore` exceptions change from `!apps/portal/.env` and `!apps/portal-search-engine/.env` to the two files of each app (`.env.production`, `.env.staging`); `AGENTS.md`, `.env.example` and the READMEs say the same. A test reads all four files and fails on any value that is not `encrypted:...` (the `DOTENV_PUBLIC_KEY_*` header excepted), so a plaintext value cannot be committed by mistake; `.env.keys` and a plain `.env` stay ignored.
- **The build picks the file by target:** `next.config.ts` and the engine's `scripts/wrangler.ts` read `.env.<target>` (`production` or `staging`) and fail when it is missing, instead of falling back to a default file. The target is `--env` (opennext's `--env` has to export `CLOUDFLARE_ENV`; if it does not, the workflow step sets it). Local `dev`, `preview` and `env:encrypt` use `dotenvx run -f .env.production` / `-f .env.<target>`, as `.env` did, so local behaviour is unchanged.
- **Runtime secret per Worker:** `pnpm secrets:upload --env staging` puts `DOTENV_PRIVATE_KEY_STAGING` on the staging Worker as `DOTENV_PRIVATE_KEY`; production's stays as it is. A plaintext `.env.local` must not exist (Next.js loads it and it would shadow the file; the README already says so).
- **Rollout and rollback of the rename:** one commit renames the production files, changes the build and the scripts, and deploys through the normal path; check `/api/health` and one signed-in read afterwards. Rolling back is reverting the commit, because the Workers' secrets are untouched.

**5. GHL is read-only from staging** (it uses the production location, so nothing may be written to it). A new setting `GHL_READ_ONLY` (true in `.env.staging` only) is checked in `ghl()` in `src/server/ghl.ts`, the one function every GHL call goes through. A request that is not a read (a GET, or the POST to `/contacts/search`) is not sent: it logs the event `ghl_write_skipped` (the path only, no contact data) and returns an empty success, and `createContact` returns a made-up id (`skipped-<uuid>`). Everything else in an approval (file, D1 rows, payments, notification) runs as in production. Limit: a player created this way has no GHL contact, so the Players list and player pages in staging cannot show them (Approved Players, which reads D1, does); approving an email that already exists in GHL shows the whole flow, because the contact is found and its update is skipped. The engine only reads GHL, so it needs no switch. The switch is off when the setting is absent, so production is unaffected.

**6. Branches, releases and workflows.** A push deploys nothing, on any branch. Two GitHub release events do:

| Step | Branch | GitHub action | Workflow (file, name) | Deploys |
|---|---|---|---|---|
| Try a change | `staging` (new, long-lived; work is pushed or merged here) | Publish a **pre-release** whose target is `staging` (tag `v{version}-staging`, for example `v0.2.1-staging`) | `.github/workflows/deploy-staging.yml`, **Deploy staging** (`on: release: types: [prereleased]`) | Staging: engine first, then the portal |
| Go live | `main` (staging is merged into it when staging is good) | Publish a **release** whose target is `main` (tag `v{version}`, for example `v0.2.1`; a new release, not a promoted pre-release, because the tags differ) | `.github/workflows/deploy-production.yml`, **Deploy production** (`on: release: types: [released]`) | Production: engine first, then the portal |

- **Rename:** `deploy-portal.yml` becomes `deploy-production.yml` (workflow name **Deploy production**; `git mv`). Its `push` trigger and its path-filter `changes` job go (a release has no diff to compare, so each release deploys both Workers). The steps stay the same (they already use `--env production`, `portal-db-production` and `portal-search-engine-db-production` since plan 0056): secrets check, install, build, migrations, deploy, health check. Concurrency groups become `deploy-production` and `deploy-production-search-engine`.
- **`deploy-staging.yml`:** the same steps with `--env staging`, `portal-db-staging` and `portal-search-engine-db-staging`, groups `deploy-staging` and `deploy-staging-search-engine`, and the staging address for the health check. Both workflows check out the release tag (`github.event.release.tag_name`), not a branch head.
- **Tag naming:** `{version}` is the `version` in `apps/portal/package.json` (the root `package.json` has none; it is the version Settings shows, plan 0048), so the tag says what the Settings page will show. Bump it in `apps/portal/package.json` before cutting a release. A tag can be used once, so a second pre-release of the same version needs a new version (a patch bump) or the old pre-release and its tag deleted first.
- **Guards:** a first step fails the run when the tag is not exactly `v` plus the `version` in `apps/portal/package.json` at that tag (plus `-staging` for a pre-release), and when the release target is not the right branch (`staging` for the pre-release, `main` for the release), so a production release cannot be cut from the staging branch by mistake.
- **References to update:** the rename touches the test in `apps/portal/tests/onboarding-api.test.ts` (reads the workflow file for the bucket note), the comments in `apps/portal/README.md` and the engine README, and the comment block at the top of the workflow. Older plans keep the old file name, as history.
- **First pre-release (made with the GitHub CLI):** the staging workflow only runs on a pre-release, so the first staging deploy is local (`pnpm run deploy --env staging` in each app, engine first). Once **both staging Workers are deployed with their bindings** (database, bucket, queues, `SEARCH_ENGINE`) **and the staging database is synced with production** (`pnpm staging:refresh`, row counts equal), the owner cuts the first pre-release from the `staging` branch: `gh release create v{version}-staging --prerelease --target staging --title "v{version}-staging" --generate-notes`, with `{version}` read from `apps/portal/package.json`. That runs **Deploy staging** once from the tag (same commit, so it changes nothing) and proves the workflow end to end. Later pre-releases are made the same way. It is outward-facing (it triggers a deploy and creates a public-to-the-repo tag), so it is done only on the owner's word.
- **Unchanged:** the pre-push hook still runs `pnpm run check` on every branch push, so a `staging` push is checked like a `main` push.
- This changes today's flow: a push to main no longer deploys production, and a release is now the only way to deploy.

**6b. Access.** The staging address sits behind Cloudflare Access with an email allow-list, set up by the owner in Zero Trust (no code change). The workflow's health check then needs an Access service token: two new repository secrets, `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET`, sent as headers. The portal-to-engine service binding does not go through Access.

**7. Telling them apart:** `/api/health` and Settings > About show the environment (`staging` or `production`) next to the version, so nobody mistakes one for the other.

**8. Cloudflare resources** are created by hand once, as for production (the workflow does not create them): 2 D1 databases, 2 queues, 1 R2 bucket (private). The API token already covers Workers, D1 and Queues.

**Superseded by plan 0081 (7 Nov 2026), on that branch only until it merges:** staging no longer holds a copy of production. `staging:refresh` and its script are removed; `staging:wipe`, `staging:seed` and `staging:check` replace them, with made-up accounts and GHL data only through the read-only search seed. What follows is the history.

**9. Data: a copy of production** (decided 28 Oct 2026, replacing "empty plus a seed script"). A script, `pnpm staging:refresh` (the owner runs it; it reads production and writes only to staging), does what plan 0056 did by hand:
- **Portal database:** `d1 export` of `portal-db-production`, loaded into `portal-db-staging` in parent-first order (D1 checks foreign keys per statement, so a plain import fails), after dropping the staging tables, so a refresh is a full replace. Row counts of every table are compared afterwards.
- **Not copied:** the tables of live sign-ins and one-time tokens (`session`, `sign_in_sessions`, `auth_tokens`, `verification`, `auth_rate_limits`), so nobody holds a production session or reset link that works on staging. Accounts and their password hashes are copied, so people sign in to staging with their production passwords.
- **Receipts:** the keys come from `onboarding_submissions.files_json`; each object is copied from `portal-files-production` to `portal-files-staging` with the same key, and its size and sha256 are compared.
- **Search index:** not copied; filled from GHL by the admin's seed button (staging has no cron).
- **Safety:** the export goes to a private temporary folder that the script deletes at the end; nothing personal is printed (counts and hashes only). The copy holds real players' personal details, so staging is only as private as Cloudflare Access (item 6b) makes it, GHL writes are skipped (item 5) and, since plan 0067, email only goes to the addresses in `MAIL_TEST_RECIPIENTS` (nothing is sent while the list is empty; it was off, `RESEND_MAIL_FROM` unset, before plan 0067), so nothing reaches a real player. The script refuses to run with production as the target.
- **When:** once after the first staging deploy, then whenever the owner wants staging refreshed (before testing a release that touches data).

**10. Not changed:** production resources and their `-production` names (plan 0056), the database schema, the app's behaviour. The nightly backup of plan 0054 covers production only.

## Todo

- [x] Create the Cloudflare resources: `portal-db-staging`, `portal-search-engine-db-staging`, the two staging queues, the private bucket `portal-files-staging`.
- [x] `apps/portal/wrangler.jsonc`: real D1 id, `SEARCH_ENGINE` -> `portal-search-engine-staging`, observability.
- [x] `apps/portal-search-engine/wrangler.jsonc`: `env.staging`, copied from `env.production` (D1, queue producer, consumers) with the staging names and no cron; extend `tests/wrangler-config.test.ts`.
- [x] `GHL_READ_ONLY`: `ghl()` skips writes when it is true; `createContact` returns a made-up id; tests (every write skipped and logged without contact data, reads and `/contacts/search` unaffected, off by default).
- [x] `git mv .env .env.production` in both apps; the owner renames the key lines in `.env.keys` (`DOTENV_PRIVATE_KEY` -> `DOTENV_PRIVATE_KEY_PRODUCTION`, the public key line in the file likewise); `dotenvx get -f .env.production` still opens every value.
- [x] Create `.env.staging` in both apps and encrypt it with `dotenvx encrypt -f .env.staging` (own keys, staging token and `APP_URL`, production's GHL values, `GHL_READ_ONLY=true`); check that every value is `encrypted:` and that the staging key does not open the production file.
- [x] `.gitignore` exceptions, `AGENTS.md`, `.env.example` and the READMEs; `next.config.ts`, `scripts/wrangler.ts`, `scripts/upload-secrets.ts` and the `package.json` scripts read `.env.<target>`; a test that all four committed env files hold only ciphertext.
- [x] `pnpm secrets:upload --env staging` in both apps (the owner runs it; it changes live Workers).
- [ ] Create the `staging` branch from `main`.
- [x] `git mv deploy-portal.yml deploy-production.yml`: name **Deploy production**, trigger `release: [released]`, no `push`, no `changes` job, both Workers always, branch guard (`main`); update the test and the two READMEs.
- [x] New `deploy-staging.yml`: name **Deploy staging**, trigger `release: [prereleased]`, branch guard (`staging`), engine then portal, health check on the staging address with the Access service token.
- [ ] The owner sets up Cloudflare Access for `portal-staging` (email allow-list, service token) and adds the two repository secrets.
- [x] `/api/health` and About show the environment; tests for both.
- [x] Apply migrations to both staging databases; `scripts/staging-refresh.ts` (`pnpm staging:refresh`): database export and parent-first load without the sign-in tables, receipts copy, row-count and checksum comparison, target guard; a unit test for the load order and the excluded tables.
- [ ] Run the first refresh and check the counts.
- [ ] When both staging Workers and their bindings are deployed and the staging database matches production: create the first pre-release with `gh release create v{version}-staging --prerelease --target staging` (owner's go-ahead); check that **Deploy staging** succeeds and the staging health check passes.
- [ ] First staging deploy done (local, engine first; health ready). Still to check after the data refresh: sign in, onboard a player, approve it (the GHL write is skipped and logged), receipt upload and view, search suggestions after a seed, and the copied data (players, approvals, payments, receipts) opens.
- [x] Docs: `apps/portal/README.md` and the engine README (names, create-once commands, secrets), `PLAN_STATUS.md` row.
- [x] `pnpm run check` passes (309 portal, 70 engine, 87 design-system tests). [ ] Commit and push (owner's word).

**Done when:** `portal-staging` and `portal-search-engine-staging` are live with their own data, settings, queues and storage, share nothing with production (no database, bucket or token) and never write to GHL, a pre-release of the `staging` branch deploys them through **Deploy staging**, a release of `main` deploys production through **Deploy production**, a push deploys nothing, and production's names and data are unchanged.

## As built

- **Cloudflare (staging only, created 28 Oct):** D1 `portal-db-staging` and `portal-search-engine-db-staging`, R2 `portal-files-staging`, queues `portal-search-engine-queue-staging` and `portal-search-engine-dlq-staging`; migrations applied to both databases; each Worker has its one runtime secret `DOTENV_PRIVATE_KEY` (the staging key). Deployed locally, engine first: `portal-search-engine-staging` (no cron) and `portal-staging`. `https://portal-staging.futxperform1.workers.dev/api/health` answers `{"ready":true,"version":"0.2.0","environment":"staging"}`; production's health is unchanged. The databases are empty.
- **Env files:** `.env.production` (renamed from `.env`, same ciphertext, keys renamed to `_PRODUCTION`) and a new encrypted `.env.staging` in both apps; all four hold only `encrypted:` values (a test checks it). `scripts/opennext.ts` (portal) and `scripts/wrangler.ts` (engine) embed `.env.<target>` and fail when it is missing; the portal script also hides the dotenvx keys from the build and empties `next-env.mjs`, because opennext otherwise copies every `.env*` file it finds (production's ciphertext would have landed in a staging bundle). opennext's `--env` is not exported to the Next build, so the script sets `CLOUDFLARE_ENV`. A local production build with the new script succeeds.
- **Code:** `GHL_READ_ONLY` in `ghl()`; `environment` in `/api/health` and Settings > About (`APP_ENV` var); engine `env.staging` (the `triggers` setting is inherited, so staging sets an empty cron list); `scripts/staging-refresh.ts` with `pnpm staging:refresh` (run on 29 Oct, see **First refresh**).
- **Workflows:** `deploy-portal.yml` is now `deploy-production.yml` (trigger: release published; no push); new `deploy-staging.yml` (trigger: pre-release). Both check out the tag, fail unless the tag is `v` + the `apps/portal/package.json` version (`-staging` for a pre-release), the release kind matches and the commit is on `main` (or `staging`), then deploy the engine, then the portal (build, migrations, deploy, health check). The staging health check sends the Access service token only when the two secrets exist. **Deploy staging ran on GitHub** from the pre-release `v0.2.0-staging` (target `staging`): both jobs succeeded and staging's health answers ready with environment staging. **Deploy production ran on GitHub** from the release `v0.2.0` (target `main`, run 40774690881): both jobs succeeded and production's health answers ready, version 0.2.0, environment production. Read-only checks with the saved sessions: as admin, contact suggestions, approvals, Approved Players (reads GHL with the decrypted token), search status and users all 200; as closer, suggestions and approvals 200 and the admin-only routes 403. The production code now includes the 0055 changes (new build script, `.env.production`, environment in health).
- **Not done, the owner's:** Cloudflare Access for `portal-staging` and the repository secrets `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET`; **`pnpm staging:refresh` only after Access is on** (staging is reachable on workers.dev now, and the copy holds players' personal details); sign-in checks on staging after the refresh.
- **First refresh (29 Oct 2026, on the owner's word, before Cloudflare Access was on):** `pnpm staging:refresh --yes` copied `portal-db-production` to `portal-db-staging`: 18 tables, 57 rows loaded, all counts and 25 indexes equal; session, sign-in, token and rate-limit tables created empty on purpose; 5 receipts copied with equal size and sha256. The first attempt loaded the rows but stopped at the count check (D1 allows about 5 SELECTs in one compound query, the script used 18); the counts are now read in batches of 5 and the run was repeated as a full replace. The engine database was copied by hand, since the script leaves the index to the seed button: `portal-search-engine-db-production` to `-staging`, data only (253 contacts, 11 index runs, equal counts; the `d1_migrations` row was not re-inserted). Staging health stays `ready`, environment `staging`.
- **Not verified:** the staging portal's call to the staging engine through the service binding (no staging account exists to sign in with until the refresh), the production workflow on GitHub, the refresh script against real data.
- **Review findings, open (28 Oct, read-only review):** `GHL_READ_ONLY` fails open when the setting is missing (staging holds the production GHL token); `staging:refresh` also copies `legacy_credentials` and invitation token hashes; no approval gate on a production release; the refresh temp export survives a closed terminal; Access secrets are job-level; the test that staging's ciphertext differs from production's cannot fail.

## Decisions (made 28 Oct 2026)

| Question | Decision | Why |
|---|---|---|
| GoHighLevel in staging | **Production location, read-only** (`GHL_READ_ONLY`); chosen over the recommended separate location | Real contacts for search and lookups without creating a GHL location. Writes are skipped, so a player created in staging has no GHL contact |
| When staging deploys | **A `staging` branch; a GitHub pre-release deploys staging (`deploy-staging`), a GitHub release deploys production (`deploy-production`); a push deploys nothing** (updated 28 Oct 2026, replacing "staging on every push, production manual") | The owner chooses when each environment changes, and the release is the record of what went live. No GitHub plan limit |
| Who can open staging | **Cloudflare Access** (email allow-list) | Recommended; no code change, the CI health check uses a service token |
| Starting data | **A copy of production** (updated 28 Oct 2026, replacing "empty plus a seed script") | Realistic data to test releases against. Personal details now live in staging: Cloudflare Access, read-only GHL and the email guard (`MAIL_TEST_RECIPIENTS` since plan 0067; no email before it) are what keep it private; sign-ins and tokens are not copied |

## To confirm

- Nothing open.
