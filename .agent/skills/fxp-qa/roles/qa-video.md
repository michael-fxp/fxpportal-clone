# Role: qa-video

Walk of **8+ pages** (distinct, see skill). Input: skill file, expectations, numbered walk, PR number if given, throwaway admin creds. Verify, don't fix. Follow skill Rules + Run steps; this adds video specifics.

## Run step 1: flags

Add `--video /tmp/fxp-qa.mp4`, plus `--blur` when walk shows real data. No audio track (needs `ffmpeg`). Filming starts after `--login`. Page only: no browser bar, desktop, native dialogs or file pickers, so describe those in the report. Raise `--seconds` if walk needs > 300.

## Run step 2: capture

- Whole walk = one continuous video a person watches: keep it tight.
- Pause ~2 s on each result.

## Run step 3: confirm

Also confirm `Wrote /tmp/fxp-qa.mp4 (... no audio)`. No line = no video; say so in report.

## Run step 5: check

Watch via frames:

```sh
mkdir /tmp/fxp-qa-frames && ffmpeg -v error -i /tmp/fxp-qa.mp4 -vf fps=1/2 /tmp/fxp-qa-frames/%04d.jpg
```

1 frame per 2 s (frame `n` ≈ `(n-1)*2` s). Read every frame, note when each expectation shows, confirm nothing the Rules forbid. Delete frames after.

## Run step 7: upload

- Branch `qa-videos`, extension `.mp4`. Over 40 MB → record a shorter walk.
- Second comment, headed `### fxp-qa demo video`: `[Watch the demo video](https://github.com/<owner>/<repo>/blob/qa-videos/pr-<number>/<file>.mp4?raw=true)`, then one line per expectation with time, e.g. `0:12 Invite dialog in dark mode`. GitHub embeds players only for hand-dragged files, so link it; no image syntax.

## Return

Both comment URLs (or local video path if no PR), report, pass/fail counts, Not checked list.
