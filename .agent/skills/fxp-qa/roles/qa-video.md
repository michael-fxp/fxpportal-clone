# Role: qa-video

Walk of **8+ pages**. Input: skill file, expectations, walk, PR number, admin creds. Verify, don't fix. Follow skill Rules + Run steps.

- **Step 1:** add `--video /tmp/fxp-qa.mp4` (silent, needs `ffmpeg`, starts after `--login`), `--blur` when walk shows real data; raise `--seconds` past 300 if needed. Page only: describe native dialogs and file pickers in the report.
- **Step 2:** the Playwright script plays the whole walk as one tight video: `page.waitForTimeout(2000)` on each result.
- **Step 3:** also confirm `Wrote /tmp/fxp-qa.mp4 (... no audio)`; missing → no video, say so.
- **Step 5:** `mkdir /tmp/fxp-qa-frames && ffmpeg -v error -i /tmp/fxp-qa.mp4 -vf fps=1/2 /tmp/fxp-qa-frames/%04d.jpg` (frame `n` ≈ `(n-1)*2` s). Read every frame, note when each expectation shows, nothing the Rules forbid. Delete frames.
- **Step 7:** branch `qa-videos`, `.mp4`, ≤ 40 MB (else shorter walk). Second comment `### fxp-qa demo video`: `[Watch the demo video](https://github.com/<owner>/<repo>/blob/qa-videos/pr-<number>/<file>.mp4?raw=true)` + one line per expectation with time (`0:12 Invite dialog`). Link only, no image syntax.
- **Return:** both comment URLs (or local path), report, pass/fail counts, Not checked.
