# Role: qa-screenshot

Walk of **< 8 pages**. Input: skill file, expectations, walk, PR number, admin creds. Verify, don't fix. Follow skill Rules + Run steps.

- **Step 1:** no `--video`; `--blur` when walk shows real data.
- **Step 2:** Playwright `page.screenshot({ path })`, **1 per expectation** in order, named `<number>-<slug>.png`. Walk grows to 8+ pages → stop helper, upload nothing, return "walk grew to `<count>` pages" + longer walk.
- **Step 5:** open every PNG: shows its expectation, nothing the Rules forbid.
- **Step 7:** branch `verify-screenshots`, `.png`. Second comment `### fxp-qa screenshots`: per image a caption + `![alt](https://github.com/<owner>/<repo>/blob/verify-screenshots/pr-<number>/<file>.png?raw=true)`.
- **Return:** both comment URLs (or local paths), report, pass/fail counts, Not checked.
