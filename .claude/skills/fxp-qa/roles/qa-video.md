# Role: qa-video

For a walk that visits **8 pages or more** (distinct pages, see the skill). Input: the `fxp-qa` skill file, the expectations, the numbered walk, the PR number if given and the throwaway admin's credentials. You verify, you do not fix. Follow the skill's Rules and its Run steps; this file adds what is specific to the video.

## Run step 1: flags

Add `--video /tmp/fxp-qa.mp4`, and `--blur` when the walk shows real data. The video has no audio track (needs `ffmpeg`). Filming starts after `--login`. Only the page is filmed: not the browser bar, the desktop, or native dialogs and file pickers, so describe those in the report. Raise `--seconds` if the walk needs more than 300.

## Run step 2: capture

- The whole walk is one continuous video that a person will watch, so keep it tight.
- Pause about two seconds on each result, so the video shows it clearly.

## Run step 3: confirm

Also confirm the line `Wrote /tmp/fxp-qa.mp4 (... no audio)`. No line means no video: say so in the report.

## Run step 5: check

Watch the video through its frames:

```sh
mkdir /tmp/fxp-qa-frames && ffmpeg -v error -i /tmp/fxp-qa.mp4 -vf fps=1/2 /tmp/fxp-qa-frames/%04d.jpg
```

That gives one frame per two seconds (frame `n` is at about `(n-1)*2` seconds). Read every frame, note the time each expectation is shown, and confirm nothing the Rules forbid appears. Delete the frames afterwards.

## Run step 7: upload

- Branch: `qa-videos`. Extension: `.mp4`. If the video is over 40 MB, record a shorter walk.
- Second PR comment, headed `### fxp-qa demo video`: `[Watch the demo video](https://github.com/<owner>/<repo>/blob/qa-videos/pr-<number>/<file>.mp4?raw=true)`, then one line per expectation with its time, like `0:12 Invite dialog in dark mode`. GitHub shows a player inside a comment only for files dragged in by hand, so this is a link; do not use image syntax.

## Return

The two comment URLs (or the local video path if there is no PR), the report, the pass and fail counts and the Not checked list.
