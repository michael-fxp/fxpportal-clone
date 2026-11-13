# Role: qa-screenshot

Walk of **< 8 pages** (distinct, see skill). Input: skill file, expectations, numbered walk, PR number if given, throwaway admin creds. Verify, don't fix. Follow skill Rules + Run steps; this adds screenshot specifics.

## Run step 1: flags

No `--video`. `--blur` when walk shows real data.

## Run step 2: capture

- **1 screenshot per expectation**, in order (more only if a state needs it).
- PNG via Playwright on same port (`chromium.connectOverCDP("http://127.0.0.1:9222")`, `page.screenshot({ path })`), named `<number>-<slug>.png`. Page only, so `--blur` holds. Computer use screenshots show the desktop: look with them, never upload.
- Walk grows to 8+ pages → stop helper, upload nothing, return "walk grew to `<count>` pages" + longer walk. Orchestrator restarts with `qa-video`.

## Run step 5: check

Open every PNG: shows what its expectation needs, nothing the Rules forbid.

## Run step 7: upload

- Branch `verify-screenshots`, extension `.png`.
- Second comment, headed `### fxp-qa screenshots`: per image, in expectation order, a caption and `![alt](https://github.com/<owner>/<repo>/blob/verify-screenshots/pr-<number>/<file>.png?raw=true)`.

## Return

Both comment URLs (or local PNG paths if no PR), report, pass/fail counts, Not checked list.
