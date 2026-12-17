---
name: fxp-effect-http-verify
description: Verify issue #627 (Effect 4 phase 0, epic #626) on the real artifacts. Proves effect ^4 is installed in apps/portal, that the server HTTP bridge (success, each tagged error, a defect, a Zod failure) answers correctly inside workerd (Miniflare) and not only in Node, that no client chunk of a Worker build holds Effect (count, plus handler.mjs size from bundle:budget), and that the lint rule rejects an effect import outside src/server, src/app/api and tests. Say "verify #627". Use after any change to the bridge, the lint rule or the effect version.
---

# fxp-effect-http-verify

Rerunnable. A row is PASS only when the run saw the value. A SKIP is never a pass.

Files:

- `verify.mjs`: the run.
- `lib.mjs`: the scratch Worker source, the scenarios and what each must answer, the Effect fingerprint, the lint probes, the check rows, the verdict and the report.
- `selftest.mjs`: the controls. Each check fails on the state it exists to catch. Run `node selftest.mjs` after you change a check.

## Run

From the repo root, Node 22 or later, after `pnpm install`. No login, no secrets, no network.

```sh
export TMPDIR=/Volumes/external-ssd/tmp/        # wrangler and Miniflare write there
node .agent/skills/fxp-effect-http-verify/verify.mjs               # builds the Worker as the deploy does (about 3 minutes)
node .agent/skills/fxp-effect-http-verify/verify.mjs --skip-build  # reuse the last build; bundle-budget is then a SKIP
```

Options: `--out DIR` sets the evidence folder.

Exit code: 0 PASS, 1 FAIL, 2 INCOMPLETE (a SKIP), 3 usage or run error.

Evidence survives in `$TMPDIR/fxp-e627-verify/<time>/`: `report.md`, `report.json` (every response) and `bundle-budget.log`. Cleanup is automatic: the scratch folder (`$TMPDIR/fxp-e627-scratch-*`: the Worker source, its bundle, Miniflare state) is removed and the `wrangler dev` process group the run started is killed. Nothing in the repo is written, except what `pnpm --filter @fxp/portal bundle:budget` writes itself (`.next`, `.open-next`, and `apps/portal/tsconfig.tsbuildinfo`: restore it with `git checkout apps/portal/tsconfig.tsbuildinfo`). The Worker picks free ports, so it never meets another dev server.

## What each row checks

| Row | Proves | PASS when |
|---|---|---|
| `effect-installed` | AC 1 | `apps/portal/package.json` has `effect` `^4.x` and `node_modules/effect` is 4.x |
| `workerd-runtime` | runtime | the scratch Worker reports `navigator.userAgent` `Cloudflare-Workers`, so the rows below ran in workerd, not Node |
| `workerd-success-passthrough` | AC 3 | the handler's own Response (status, body, header) comes back untouched |
| `workerd-401/403/404/409-...`, `workerd-400-validation`, `workerd-502/503-upstream` | AC 3 | each tagged error gives its status and `{ error }` (400 adds `issues`); an upstream error does not name its service |
| `workerd-500-defect` | AC 3 | a thrown defect gives 500 `{ error: "Internal server error." }`, no message or stack in the body, and exactly one log line `{"event":"verify_defect"}` with no message |
| `workerd-zod-failure`, `workerd-zod-success` | AC 3 | `parseWithZod` gives 400 with `issues: [{ path: "email" }]` and never echoes the input; a good input gives the parsed output |
| `fingerprint-control` | the scan can see | a minified Worker build of the bridge holds Effect fingerprints (without this, "0 hits" proves nothing) |
| `client-chunks-scanned`, `client-no-effect` | AC 1 | the scan read client `.js` files in `.next/static` and `.open-next/assets`, and none holds a fingerprint |
| `bundle-budget` | AC 1 | `pnpm --filter @fxp/portal run bundle:budget` exits 0; the report shows the `handler.mjs` size and chunk count |
| `lint-rejects-<path>` | server-only | the same two imports (`effect`, `effect/Data`) linted as `src/components`, `src/lib` and an `(app)` page give 2 `no-restricted-imports` errors each |
| `lint-allows-<path>` | server-only | the same imports as `src/server`, `src/app/api` and `tests` give none |

The Worker is the scratch file `worker.ts`, written by `verify.mjs` from `workerSource()` in `lib.mjs`. It imports the real `apps/portal/src/server/effect-http.ts`, so the run tests the file a route will use. Lint probes use `eslint --stdin --stdin-filename`, so no file is written in the repo.

## Not covered

- The bridge is not in any route yet (phase 0), so `handler.mjs` holds no Effect today. The size in the report is the baseline for later phases. When a route imports Effect, `client-no-effect` still has to read 0 and `handler.mjs` still has to pass the budget.
- Behavior with real services (`Db`, `Ghl`) is phase 2.
- The unit tests (`apps/portal/tests/effect-http.test.ts`) cover the same behavior in Node and run in `pnpm run check`. This skill adds workerd, the client bundle and the lint rule.

## Report

Paste `report.md` in a comment on #627 (or its PR). List each FAIL, and for each SKIP say what turns it into PASS or FAIL.
