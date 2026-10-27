# Plan: CI runs locally before every push, GitHub Actions only deploys

Takes the checks (`pnpm typecheck`, `pnpm lint`, `pnpm test`) out of `.github/workflows/deploy-portal.yml` and runs them locally in a pre-push hook. The workflow keeps only CD: path detection, D1 migrations, build, deploy, health check. Replaces the cancelled `0040`, which tried to move the deploy itself off GitHub; this plan leaves the deploy where it is.

Status: built and deployed (28 Oct 2026, commit 784078d). See **As built**.

```mermaid
flowchart LR
  Push["git push"] --> Hook["pre-push hook<br/>pnpm run check:<br/>typecheck, lint, test"]
  Hook -->|"fails"| Stop["push stopped"]
  Hook -->|"passes"| Main[("origin/main")]
  Main --> CD["GitHub Actions (CD only)<br/>changes, build, migrations, deploy"]
  CD --> Health["health check"]
  Bypass["push --no-verify,<br/>another machine, no hook installed"] -.->|"unchecked code"| Main
```

## Current state

- The workflow has three jobs. `deploy-search-engine` runs `pnpm typecheck`, `pnpm lint`, `pnpm test` in `apps/portal-search-engine`, then migrations and deploy. `deploy-portal` runs the root `pnpm typecheck`, `pnpm lint`, `pnpm test`, then migrations, build, deploy and the health check. Tests are about 34 s of the run (portal 26 s, engine 6 s, design-system 2 s); typecheck and lint a few seconds.
- No hook is enforced: `git config core.hooksPath` still says `.githooks` from the cancelled `0040`, but the folder is not in the tree (the work is in `git stash`). Nothing stops a push whose checks fail.
- Root `pnpm test` runs the portal and engine tests only, not the design-system tests.
- Migrations run before the build in the portal job, so a build that fails after them leaves the database migrated.

## Decisions (made 28 Oct 2026)

| Question | Decision |
|---|---|
| How CI runs locally | A versioned `.githooks/pre-push` (no Husky); the root `prepare` script enables it |
| What the local gate runs | typecheck, lint and test |
| What GitHub keeps | **Nothing but CD**: the workflow loses typecheck, lint and test in both jobs |

## Design

1. **One command, `pnpm run check`** (root): `pnpm typecheck && pnpm lint && pnpm test`, stopping at the first failure. Root `pnpm test` also gets the design-system tests, so one command covers every package.
2. **`.githooks/pre-push`** (POSIX sh, executable, versioned): `cd` to the repo root, run `pnpm run check`, exit non-zero with a one-line message when it fails. It skips only a push where every ref is a tag-to-tag push or a delete (checks both the local and the remote ref, so a tag pushed to a branch name is still checked). `git push --no-verify` is the only bypass.
3. **Enabling the hook.** Root `prepare` script sets `git config core.hooksPath .githooks` only when it is unset or already `.githooks`, only inside a git work tree, and never fails `pnpm install`. Clear the stale local setting by running `pnpm install` once.
4. **Workflow becomes pure CD.** Delete the "Typecheck, lint and test" steps from both jobs. Keep path detection, concurrency, the secrets check, install, migrations, build, deploy, `deployments list` and the health check.
5. **Safer order in the portal job.** Move **Build before Apply D1 migrations**, so a failed build never migrates the database. With no checks on GitHub the build is the only gate.
6. **Known risk, accepted:** an unchecked push (`--no-verify`, another machine, a clone where `prepare` never ran) now deploys. The build, the health check and additive-only migrations are the safety net. The rule "always run `pnpm test` before pushing" stays in memory and `AGENTS.md`.

## Todo

- [x] Root `package.json`: `check` and `prepare` scripts; add the design-system tests to `test`.
- [x] `.githooks/pre-push` with the tag and delete skip rule; test it directly with a failing and a passing simulated `pnpm` (and a tag-to-branch push is not skipped); leave no failing test behind.
- [x] Remove the checks from both workflow jobs; move Build before Migrations in the portal job; update the header comment.
- [ ] Run `pnpm install` so `core.hooksPath` is set (done); run one real `git push` of a docs-only change to see the hook pass and the workflow deploy without the checks (waits for the first push).
- [x] Update `AGENTS.md` (run `pnpm run check` before pushing; GitHub only deploys), the READMEs' deploy sections and the memory notes `pnpm-test-before-push` and `local-deploy-instead-of-github-actions` (0040 cancelled); update `PLAN_STATUS.md`.
- [x] Optional (done by writing the hook fresh, with the tag and delete rule): reuse the hook and test ideas from the stash of `0040` (`git stash show -p`); do not pop the whole stash, it also holds the cancelled deploy script.

**Done when:** a push with a failing typecheck, lint or test is stopped locally; a passing push deploys through GitHub with no check steps in the workflow; a failed portal build leaves the database unmigrated; and the hook is enabled by `pnpm install` on a fresh clone.

## To confirm

- Nothing open. One consequence to accept: GitHub no longer rejects a bad push on its own, so keep `--no-verify` for emergencies only.

## As built

- **Root `package.json`:** `check` (`pnpm typecheck && pnpm lint && pnpm test`) and `prepare` (sets `core.hooksPath` to `.githooks` only inside a git work tree and only when it is unset or already `.githooks`; never fails `pnpm install`). Root `test` now also runs the design-system tests.
- **`.githooks/pre-push`** (POSIX sh, executable): runs `pnpm run check` from the repo root; skips only when every ref is a tag pushed to a tag, or a delete; a tag pushed to a branch name is still checked. Tested with a fake `pnpm`: branch push passing (exit 0) and failing (exit 1, one-line message), tag to tag skipped, tag to a branch name checked, delete skipped, push from a subdirectory. The `prepare` rule was tested in temp repos: unset sets it, another path is kept, `.githooks` stays, outside a work tree exits 0. `core.hooksPath` is `.githooks` in this repo.
- **Workflow:** the "Typecheck, lint and test" steps are gone from both jobs; the portal job builds before it migrates; the header says CD only. YAML parses; jobs are `changes`, `deploy-search-engine` (checks, secrets, install, migrations, deploy, deployments list) and `deploy-portal` (secrets, install, build, migrations, deploy, health check).
- **Docs:** `AGENTS.md` (run `pnpm run check` before pushing), root README (Checks and Deploy), the portal and engine READMEs; the memory notes were updated.
- **Verified:** `pnpm run check` exits 0 in about 48 s (portal 234, engine 59, design-system 53 tests; typecheck and lint clean).
- **First push (784078d):** the hook ran `pnpm run check` before the push went out (the whole push took 47 s), and the workflow ran with no check steps: `deploy-search-engine` 41 s and `deploy-portal` 80 s, both succeeded, `/api/health` reports ready. The earlier run (8612b1b, with the checks) took 70 s and 378 s, though the runs differ in more than the checks. Both Workers redeployed because `package.json` and the workflow changed.
