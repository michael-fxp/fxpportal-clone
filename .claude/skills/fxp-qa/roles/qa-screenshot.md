# Role: qa-screenshot

For a walk that visits **fewer than 8 pages** (distinct pages, see the skill). Input: the `fxp-qa` skill file, the expectations, the numbered walk, the PR number if given and the throwaway admin's credentials. You verify, you do not fix. Follow the skill's Rules and its Run steps; this file adds what is specific to screenshots.

## Run step 1: flags

No `--video`. Use `--blur` when the walk shows real data.

## Run step 2: capture

- Take **one screenshot per expectation**, in order (more only where a state needs it).
- Save each as a PNG with Playwright over the same debug port (`chromium.connectOverCDP("http://127.0.0.1:9222")`, then `page.screenshot({ path })`), named `<number>-<slug>.png`. Only the page is captured, so `--blur` holds. Computer use screenshots show the desktop: use them to look, do not upload them.
- If the walk grows to 8 pages or more, stop the helper, upload nothing and return "walk grew to `<count>` pages" with the longer walk. The orchestrator restarts with `qa-video`.

## Run step 5: check

Open every PNG and confirm it shows what its expectation needs and nothing the Rules forbid.

## Run step 7: upload

- Branch: `verify-screenshots`. Extension: `.png`.
- Second PR comment, headed `### fxp-qa screenshots`: one caption and `![alt](https://github.com/<owner>/<repo>/blob/verify-screenshots/pr-<number>/<file>.png?raw=true)` per image, in expectation order.

## Return

The two comment URLs (or the local PNG paths if there is no PR), the report, the pass and fail counts and the Not checked list.
