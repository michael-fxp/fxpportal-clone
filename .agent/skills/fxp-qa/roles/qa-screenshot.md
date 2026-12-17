# Role: qa-screenshot

Walk of **< 8 pages**. Input: skill file, expectations, walk, PR number, admin creds. Verify, don't fix. Follow skill Rules + Run steps.

- **Step 1:** no video; blur when walk shows real data (Ardia: `addinitscript`; Helium: `--blur`).
- **Step 2:** Ardia `ardia browse screenshot $OUT/<file>.png` (Playwright: `page.screenshot({ path })`), **1 per expectation** in order, named `<number>-<slug>.png`. Walk grows to 8+ pages → stop (Ardia: `ardia browse close`; Playwright: stop helper), upload nothing, return "walk grew to `<count>` pages" + longer walk.
- **Step 5:** open every PNG: shows its expectation, nothing the Rules forbid.
- **Step 7:** `.png` files via `gh pr comment <number> --body-file <file> --attach <img1> ...`. Second comment `### fxp-qa screenshots`: per image a caption + `![alt](./<file>.png)` matching each `--attach` path (rewritten to `user-attachments`).
- **Return:** both comment URLs (or local paths), report, pass/fail counts, Not checked.
