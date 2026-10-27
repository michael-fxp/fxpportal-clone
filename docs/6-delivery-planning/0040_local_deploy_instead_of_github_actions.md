# Plan: run the deploy pipeline locally and remove GitHub Actions

Moves what `.github/workflows/deploy-portal.yml` does (checks, D1 migrations, build, deploy, health check, for the portal and the search engine Worker) onto the developer's machine, then deletes the workflow. Rule that goes with it: **always run `pnpm test` before pushing.**

Status: proposed, not built.

```mermaid
flowchart LR
  Dev["git push"] --> Hook["pre-push hook<br/>pnpm test (always)"]
  Hook -->|"fails: push stops"| Dev
  Hook -->|"passes"| Remote[("origin/main")]
  Deploy["pnpm deploy<br/>(run by hand after the push)"] --> Checks["typecheck, lint, test"]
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

1. **One local script, same steps as the workflow** (`scripts/deploy.ts`, run as `pnpm deploy`, `pnpm deploy:portal`, `pnpm deploy:search-engine`): fail fast, in this order: refuse a dirty tree or a branch that is not `main` and in sync with `origin/main`; `pnpm install --frozen-lockfile`; typecheck; lint; test; D1 migrations (`wrangler d1 migrations apply ... --remote`); build; deploy; for the portal the health check loop; print `wrangler deployments list`.
2. **What to deploy, by directory.** The script compares `HEAD` with a git tag per target, `deployed/portal` and `deployed/search-engine`, using the same path rules as the workflow's filter (portal: `apps/portal/**`, `apps/shared/**`; engine: `apps/portal-search-engine/**`; lockfile, workspace file and root `package.json` count for both). Only changed targets deploy, the engine first. `--all` forces both. After a successful health check the tag moves to `HEAD`, so "what is live" is visible in git (`git log deployed/portal..HEAD`).
3. **Credentials.** Use the existing local Cloudflare login or the token already kept in the git-ignored root `.env`; the script reads it and never prints it. The GitHub repository secrets are no longer needed and are deleted (owner action).
4. **Always run `pnpm test` before pushing.** A versioned `pre-push` hook in `.githooks/` (enabled with `git config core.hooksPath .githooks`, set by a root `prepare` script) runs `pnpm test` on every push and stops the push when it fails. Root `pnpm test` also gets the design-system tests, so one command covers everything.
5. **Remove GitHub Actions.** Delete `.github/workflows/deploy-portal.yml` (and the folder if empty). Update the README and `PLAN_STATUS.md` wording: "deployed" now means `pnpm deploy` ran, not that the push triggered it.
6. **Documented trade-offs.** Deploys happen only when someone runs the script, there is no CI record or log outside the machine, and the deploy depends on that machine's tools and credentials. Mitigations: the clean-tree and in-sync checks, the health check, the deploy tags, and one output log line per run that the person pastes into the plan status.

## Todo

- [ ] **Decide** (below): who deploys, hook mechanism, tag names, and whether to keep a checks-only GitHub workflow.
- [ ] Fix `apps/portal-search-engine/tests/indexer.test.ts` "overlap…" (inject `now` into `scheduled`, or set the test time from `Date.now()`), so `pnpm test` passes at any hour.
- [ ] Add the design-system tests to root `pnpm test`.
- [ ] Write `scripts/deploy.ts` and the root scripts (`deploy`, `deploy:portal`, `deploy:search-engine`); a `--dry-run` that prints the steps and which targets changed without running them.
- [ ] Add `.githooks/pre-push` (`pnpm test`) and the `prepare` script; test that a failing test blocks a push (use a throwaway branch or `git push --dry-run` is not enough: run the hook directly).
- [ ] Create the first `deployed/portal` and `deployed/search-engine` tags at the current deployed commits (`git log` of the last successful workflow runs).
- [ ] Run one real local deploy of each target and compare with the workflow's last run (same health check, same deployment list).
- [ ] Delete `.github/workflows/deploy-portal.yml`; delete the two repository secrets; update the README, `AGENTS.md` (always run `pnpm test` before pushing; deploy with `pnpm deploy`) and `PLAN_STATUS.md`; keep the memory note in step.

**Done when:** a push with a failing test is stopped by the hook; `pnpm deploy` runs the checks, migrations, build, deploy and health check for what changed and moves the tags; the GitHub workflow and its secrets are gone; and the README says how to deploy.

## Decisions to confirm (recommended first)

1. **Who runs the deploy:** the owner or the agent on the owner's word after a push (recommended, same as today's "push it"), or the push itself runs the deploy through the hook (faster, but a slow push and a deploy hidden inside `git push`).
2. **Hook mechanism:** a plain `.githooks/pre-push` with `core.hooksPath` set by `prepare` (recommended, no new dependency), or Husky.
3. **Last-deployed record:** git tags `deployed/portal` and `deployed/search-engine` (recommended), or a small `deploys.log` file committed to the repo.
4. **Keep any GitHub workflow:** none (requested), or later a checks-only workflow that never deploys. Not recommended now, since the hook already runs the same tests.
