# Plan: run the deploy pipeline locally and remove GitHub Actions

Moves what `.github/workflows/deploy-portal.yml` does (checks, D1 migrations, build, deploy, health check, for the portal and the search engine Worker) onto the developer's machine, then deletes the workflow. Rule that goes with it: **always run `pnpm test` before pushing.**

Status: built, audit FAILED (see **Audit report**) 28 Oct 2026, with the recommended option of each of the 4 decisions (the owner has not answered them). Not committed, not pushed, and **no real deploy has been run**: the script was checked by unit tests with fakes and by `--dry-run` only. See **As built** at the end.

```mermaid
flowchart LR
  Dev["git push"] --> Hook["pre-push hook<br/>pnpm test (always)"]
  Hook -->|"fails: push stops"| Dev
  Hook -->|"passes"| Remote[("origin/main")]
  Deploy["pnpm run deploy<br/>(run by hand after the push)"] --> Checks["typecheck, lint, test"]
  Checks --> Which{"changed since the last deploy tag?<br/>portal / search engine"}
  Which --> Mig["D1 migrations --remote"]
  Mig --> Ship["build + deploy"]
  Ship --> Health["health check, then move the deploy tag"]
```

## Current state

- One workflow, three jobs: `changes` (path filter), `deploy-search-engine` and `deploy-portal`. Each runs `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, then migrations, build/deploy, and (portal only) a health check on `/api/health`. The two repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are used only here.
- Every push to `main` that touches the app folders deploys. Nothing stops a push whose tests fail locally; the workflow just fails after the push.
- Root `pnpm test` runs the portal and search engine tests but **not the design-system tests**. The search engine test `indexer.test.ts` ("overlap…") reads the real clock against a fixed time and fails today; it must be fixed before this rule can hold.
- No git hooks are configured (`core.hooksPath` is empty). Local Cloudflare login already works for `wrangler` (used for D1 checks and secrets today).

## Design

1. **One local script, same steps as the workflow** (`scripts/deploy.ts`, run as `pnpm run deploy` (plain `pnpm deploy` is a pnpm built-in, see As built), `pnpm deploy:portal`, `pnpm deploy:search-engine`): fail fast, in this order: refuse a dirty tree or a branch that is not `main` and in sync with `origin/main`; `pnpm install --frozen-lockfile`; typecheck; lint; test; D1 migrations (`wrangler d1 migrations apply ... --remote`); build; deploy; for the portal the health check loop; print `wrangler deployments list`.
2. **What to deploy, by directory.** The script compares `HEAD` with a git tag per target, `deployed/portal` and `deployed/search-engine`, using the same path rules as the workflow's filter (portal: `apps/portal/**`, `apps/shared/**`; engine: `apps/portal-search-engine/**`; lockfile, workspace file and root `package.json` count for both). Only changed targets deploy, the engine first. `--all` forces both. After a successful health check the tag moves to `HEAD`, so "what is live" is visible in git (`git log deployed/portal..HEAD`).
3. **Credentials.** Use the existing local Cloudflare login or the token already kept in the git-ignored root `.env`; the script reads it and never prints it. The GitHub repository secrets are no longer needed and are deleted (owner action).
4. **Always run `pnpm test` before pushing.** A versioned `pre-push` hook in `.githooks/` (enabled with `git config core.hooksPath .githooks`, set by a root `prepare` script) runs `pnpm test` on every push and stops the push when it fails. Root `pnpm test` also gets the design-system tests, so one command covers everything.
5. **Remove GitHub Actions.** Delete `.github/workflows/deploy-portal.yml` (and the folder if empty). Update the README and `PLAN_STATUS.md` wording: "deployed" now means `pnpm run deploy` ran, not that the push triggered it.
6. **Documented trade-offs.** Deploys happen only when someone runs the script, there is no CI record or log outside the machine, and the deploy depends on that machine's tools and credentials. Mitigations: the clean-tree and in-sync checks, the health check, the deploy tags, and one output log line per run that the person pastes into the plan status.

## Todo

- [x] **Decide** (below): who deploys, hook mechanism, tag names, and whether to keep a checks-only GitHub workflow. The owner did not answer; the recommended option of each was built.
- [x] Fix `apps/portal-search-engine/tests/indexer.test.ts` "overlap…" (inject `now` into `scheduled`, or set the test time from `Date.now()`), so `pnpm test` passes at any hour. Already fixed before this plan was built (the test time comes from `Date.now()`); root `pnpm test` was green before any change.
- [x] Add the design-system tests to root `pnpm test`.
- [x] Write `scripts/deploy.ts` and the root scripts (`deploy`, `deploy:portal`, `deploy:search-engine`); a `--dry-run` that prints the steps and which targets changed without running them. Run it as `pnpm run deploy` (see As built: plain `pnpm deploy` is a pnpm built-in).
- [x] Add `.githooks/pre-push` (`pnpm test`) and the `prepare` script; test that a failing test blocks a push (the hook was run directly, with a failing and a passing fake `pnpm`; not through a real `git push`).
- [x] Create the first `deployed/portal` and `deployed/search-engine` tags at the current deployed commits (both at `8612b1b`, the commit of the last successful workflow run; local, not pushed).
- [ ] Run one real local deploy of each target and compare with the workflow's last run (same health check, same deployment list). **Not done**: needs the owner's word.
- [x] Delete `.github/workflows/deploy-portal.yml` (deleted in the working tree; GitHub stops running it only once this is committed and pushed); update the README, `AGENTS.md` and `PLAN_STATUS.md`.
- [ ] Owner: delete the two repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` on GitHub (after the push, and after the first real local deploy has worked); push the two tags; keep the memory note in step (it still says "proposed, not built").

**Done when:** a push with a failing test is stopped by the hook; `pnpm run deploy` runs the checks, migrations, build, deploy and health check for what changed and moves the tags; the GitHub workflow and its secrets are gone; and the README says how to deploy.

## Decisions to confirm (recommended first; built as recommended, the owner has not answered)

1. **Who runs the deploy:** the owner or the agent on the owner's word after a push (recommended, same as today's "push it"), or the push itself runs the deploy through the hook (faster, but a slow push and a deploy hidden inside `git push`).
2. **Hook mechanism:** a plain `.githooks/pre-push` with `core.hooksPath` set by `prepare` (recommended, no new dependency), or Husky.
3. **Last-deployed record:** git tags `deployed/portal` and `deployed/search-engine` (recommended), or a small `deploys.log` file committed to the repo.
4. **Keep any GitHub workflow:** none (requested), or later a checks-only workflow that never deploys. Not recommended now, since the hook already runs the same tests.

## As built

**Decisions taken** (the recommended option each): the owner or the agent runs the deploy by hand after the push, on the owner's word (the push does not deploy); a plain versioned `.githooks/pre-push` with `core.hooksPath` set by the root `prepare` script (no Husky); git tags `deployed/portal` and `deployed/search-engine`; no GitHub workflow.

**Files.** Created: `scripts/deploy.ts` (starts it), `scripts/deploy-io.ts` (the real git, processes and `fetch`), `scripts/deploy-run.ts` (walks the plan with injected functions, stops at the first failure), `scripts/deploy-plan.ts` (pure: path rules, tag decision, refusal checks, command plan, printing), `scripts/tests/` (`deploy-plan.test.ts`, `deploy-run.test.ts`, `deploy-io.test.ts` with harmless commands and a loopback server, `pre-push.test.ts`: 56 tests), `scripts/tsconfig.json`, `scripts/eslint.config.mjs`, `.githooks/pre-push`. Changed: root `package.json` (scripts `prepare`, `deploy`, `deploy:portal`, `deploy:search-engine`; `test` now also runs the design-system and `scripts/tests` suites after the existing two; `typecheck` and `lint` also cover `scripts/`; `"type": "module"`; devDependencies `tsx`, `typescript`, `@types/node`, `eslint`, `typescript-eslint` at the versions the apps already pin), `pnpm-lock.yaml` (only the root importer), the three READMEs, `AGENTS.md`, `PLAN_STATUS.md`, plan `0034` (a note that its workflow section is superseded) and `apps/portal/tests/onboarding-api.test.ts`. Deleted: `.github/workflows/deploy-portal.yml` and the empty `.github` folder.

**How it behaves.** `pnpm run deploy [--dry-run] [--all | --portal | --search-engine]`. It refuses a dirty tree (the two tracked files every typecheck and build rewrite, `apps/portal/tsconfig.tsbuildinfo` and `next-env.d.ts`, do not count), a branch other than `main`, or a `HEAD` that differs from `origin/main` after `git fetch --no-tags origin main`, and lists every reason. It compares `HEAD` with each tag using the old workflow's path rules (`git diff --name-only --no-renames -z`); a missing tag means deploy; docs, `scripts/deploy*.ts`, `scripts/tests` and `.githooks` deploy nothing. Then `pnpm install --frozen-lockfile`, typecheck, lint, test once at the root, and per target, engine first: the same wrangler and OpenNext commands as the workflow (migrations `--remote`, build/deploy; engine `wrangler deployments list`; portal health check, 6 tries 10 s apart with `fetch`, `"ready":true`). A target's tag moves with `git tag -f` right after its last step succeeds (the portal's after the healthy answer); the engine's stays moved if the portal then fails. Tags are never pushed: the script prints the push command. A run ends with a `DEPLOYED <date> <commit> <targets>` line for the plan status. Credentials: wrangler's login; `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` pass through only if already in the environment, are never read or printed, and any text printed from outside is scrubbed of them and of credentials in URLs. `--dry-run` runs only read-only git commands (including the fetch), prints the targets, the reasons, every command and the tag push command, exits 0 even when a real run would be refused (it says so), and moves no tag.

**Deviations from the plan text.**
1. **The command is `pnpm run deploy`, not `pnpm deploy`.** `deploy` is a pnpm built-in that wins over a script of the same name: `pnpm deploy --dry-run` answers "Unknown option: 'dry-run'". `pnpm run deploy`, `pnpm deploy:portal` and `pnpm deploy:search-engine` work (the engine README already warned about this). The usage text, READMEs and `AGENTS.md` say so.
2. **The root `.env` token is not read.** The plan allowed "the token already kept in the git-ignored root `.env`"; the script does not open that file (it also holds the e2e logins). Export `CLOUDFLARE_API_TOKEN` first if the wrangler login is not enough.
3. **Root devDependencies and `"type": "module"`** were added so the new scripts have a typecheck, lint and test runner of their own; they are the versions already in the lockfile.
4. **Where the tests live:** `scripts/tests`, run by the last step of root `pnpm test` (`tsx --test scripts/tests/*.test.ts`). It also tests the hook with a fake `pnpm` first on the `PATH`.
5. **The hook skips a push that only sends tags or deletes refs** (the deploy tags are pushed that way and carry no code); every other push, and a hook run with nothing on stdin, runs `pnpm test`.
6. **An existing portal test had to change:** `wrangler config binds the private PORTAL_FILES bucket...` asserted that the deleted workflow's comment says the R2 bucket must exist first; it now asserts the same sentence in `apps/portal/README.md`.
7. The workflow file is no longer a deploy trigger (it is gone); a per-request 15 s timeout was added to the health check and there is no pause after the last failed attempt.

**Checks run (28 Oct 2026).** Root `pnpm test`: portal 234, search engine 59, design system 53, scripts 56, all passing; `pnpm typecheck`, `pnpm lint` and `pnpm run build` in `apps/portal` pass. `pnpm run deploy --dry-run` was run against the real repository (dirty tree, tags at `8612b1b`), with temporary tags at older commits (portal changed, engine changed, tags missing) and on a throwaway branch; the tags were put back. The hook was run directly with a failing and a passing fake `pnpm`, for a branch push, a tags-only push and no stdin. `prepare` was run in a repository, in a directory that is not one and with `git` off the `PATH`: exit 0 each time.

**Not verified.** Any real deploy: the migrations, the OpenNext build and deploy from this machine, whether the local wrangler login has the Workers, D1 and Queues scopes (otherwise a token in the environment is needed), wrangler's confirmation prompt for migrations in a terminal, the health check against the live URL, and the end of the flow (tag moves, push of the tags) on real commits. The hook was not exercised through a real `git push`. Not built: a lock against two deploys at once (the workflow queued them). The comparison with the workflow's last run is still open. The first `pnpm run deploy` after this work is committed will deploy **both** Workers, because the root `package.json` and `pnpm-lock.yaml` changed (the old rules count them for both); that is expected, or move the tags by hand after reading the diff.

**Owner actions.** Review and commit this work, push it (the workflow disappears from GitHub with that push), then delete the two repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (cannot be done from the repository). Say when to run the first real `pnpm run deploy` (start with `--dry-run`). Push the tags the script prints, once, after that deploy (`git push --force origin refs/tags/deployed/search-engine refs/tags/deployed/portal`); the two local tags at `8612b1b` can be pushed now if another machine should see them. Create a Cloudflare API token (Workers Scripts, D1 and Queues: Edit) only if the wrangler login is refused.

## Audit report (28 Oct 2026, independent QA)

**Verdict: FAIL** (1 High, 1 Medium). Do not run the first real deploy until findings 1 and 2 are fixed. I re-checked finding 1 myself: the existing local build artifact `apps/portal/.open-next/cloudflare/next-env.mjs` (from 21 Oct) holds 54 keys, 48 of them with plaintext values.

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | High | A local portal build bundles gitignored env files into the production Worker. OpenNext's `extractProjectEnvVars` reads the root `.env` and `apps/portal/.env.local` and decrypts `apps/portal/.env` with `.env.keys`; the result goes into `next-env.mjs`, which is copied into `process.env`, and `runtime-env.ts` prefers `process.env` over the embedded ciphertext. Cloudflare, R2, GHL and Resend credentials would ship in the Worker. The old CI built from a clean checkout, so this never happened. The script builds in-tree (`scripts/deploy-plan.ts:123-125`, `deploy-io.ts:14`). | Build and deploy the portal from a clean checkout (`git worktree add --detach /tmp/x HEAD`, `pnpm install --frozen-lockfile` there, run the steps with that cwd); add a test that the build cwd is the clean worktree. |
| 2 | Medium | Declining wrangler's migration prompt exits 0, so the script goes on to build and deploy against an unmigrated schema (`deploy-plan.ts:116,123` do not check it). | Run migrations with `CI=1`, or run `d1 migrations list --remote` afterwards and fail unless it says "No migrations to apply". |
| 3 | Low | The pre-push skip looks only at the local ref: `git push origin refs/tags/x:refs/heads/fake` created a branch without running the tests (`.githooks/pre-push:10`). | Skip only when the remote ref is also `refs/tags/*`, or the local ref is `(delete)`. |
| 4 | Low | `prepare` overwrites a different `core.hooksPath` (`package.json:7`). | Set it only when unset or already `.githooks`. |
| 5 | Low | Lost from the workflow: the Node 22 pin (this machine runs v24) and the secrets pre-flight. | Add `engines` or `.nvmrc`; run `wrangler whoami` before the checks. |
| 6 | Low | The `PLAN_STATUS.md` row said Done although the secrets still exist and no real deploy ran. | Now "Partly" (updated with this report). |
| 7 | Low | Stale text: `apps/portal/wrangler.jsonc:18` ("the workflow orders them"), `0034` Todo about the `CLOUDFLARE_API_TOKEN` secret, the dry-run described as read-only although `git fetch` updates `origin/main`, and the memory notes. | Reword; the memory notes were updated with this report. |

**Checks run:** root `pnpm test` 402 pass, 0 fail (portal 234, engine 59, design-system 53, scripts 56); typecheck, lint and the portal build exit 0; `pnpm install --frozen-lockfile` works offline in a clone. 21 mutations of the deploy script were all caught by the tests; the hook's tests did not catch skipping extra branch names or dropping the `cd`. A real `git push` through the hook behaved correctly: failing tests blocked it, passing tests let it through, `--no-verify` bypassed it, and tags-only and delete-only pushes skipped it. With a fake `pnpm`, a dirty tree, the wrong branch, behind and ahead each refused with exit 1; a failing step left the tag unmoved; dry-run moved no tag and ran no command. `pnpm deploy --dry-run` fails ("Unknown option", pnpm's built-in); `pnpm run deploy --dry-run` and `pnpm deploy:portal --dry-run` work. `wrangler whoami` shows one account with Workers, D1 and Queues write and no R2 scope (same as the CI token). Both remote D1 databases report "No migrations to apply". No remote tags exist; `core.hooksPath` is `.githooks`; both local tags sit at `8612b1b`.

**Needs owner decision:**
- The clean-checkout build (finding 1).
- Whether to redeploy at all now: since `8612b1b` only two READMEs and one test changed under `apps/`, but `package.json` and the lockfile mark both targets as changed. Alternative: after the push, move both tags to the new HEAD by hand, push them, and deploy on the next real change.
- Rename the root script (for example `deploy:changed`), since `pnpm deploy` is pnpm's built-in and fails closed.
- Owner actions, in order: commit and push (the old workflow is gone, so nothing deploys), `pnpm run deploy --dry-run`, first deploy or tag move, delete the two GitHub secrets, then `git push --force origin refs/tags/deployed/search-engine refs/tags/deployed/portal`.
- There is no lock against two deploys at once.

