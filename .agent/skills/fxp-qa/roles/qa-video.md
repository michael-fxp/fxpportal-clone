# Role: qa-video

Walk of **8+ pages**. Input: skill file, expectations, walk, PR number, admin creds. Verify, don't fix. Follow skill Rules + Run steps.

- **Step 1:** Ardia: after sign-in, `ardia browse record start $OUT/fxp-qa.webm` (needs `ffmpeg`), blur via `addinitscript` when walk shows real data. Helium: add `--video /tmp/fxp-qa.mp4` (silent, starts after `--login`), `--blur`; raise `--seconds` past 300 if needed. Page only: describe native dialogs and file pickers in the report.
- **Step 2:** play the whole walk as one tight video: wait 2 s on each result (Ardia: `ardia browse wait 2000`; Playwright: `page.waitForTimeout(2000)`).
- **Step 3:** Ardia: `ardia browse record stop` before `close`, confirm `Recording saved`, then `ffmpeg -v error -i $OUT/fxp-qa.webm -an -vf 'scale=trunc(iw/2)*2:trunc(ih/2)*2' -c:v libx264 -pix_fmt yuv420p -movflags +faststart /tmp/fxp-qa.mp4` (GitHub plays MP4 inline). Helium: confirm `Wrote /tmp/fxp-qa.mp4 (... no audio)`. Missing → no video, say so.
- **Step 5:** `mkdir /tmp/fxp-qa-frames && ffmpeg -v error -i /tmp/fxp-qa.mp4 -vf fps=1/2 /tmp/fxp-qa-frames/%04d.jpg` (frame `n` ≈ `(n-1)*2` s). Read every frame, note when each expectation shows, nothing the Rules forbid. Delete frames.
- **Step 7:** `.mp4`, ≤ 100 MB (else shorter walk), via `gh pr comment <number> --body-file <file> --attach /tmp/fxp-qa.mp4`. Second comment `### fxp-qa demo video`: one line per expectation with time (`0:12 Invite dialog`) + the attached video on its own paragraph (blank line before and after so GitHub expands it to an inline `<video>` with a signed `private-user-images` URL). No image syntax.
- **Return:** both comment URLs (or local path), report, pass/fail counts, Not checked.
