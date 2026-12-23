# Owner on assignment

## Sub-features
Saved ID first, email match second, warning when neither; reassign; re-queue of writes that gave up or found no match.

## How to get to it (user POV)
Admin: Videos, Next on a video in review; the video modal shows the Owner warning.

## Driving it with unit tests
GHL writes happen in production only, so `apps/portal/tests/editor-ghl-user-724.test.ts` runs the job with a fake GHL on a local D1.

## Gotchas
- Never open the write gate to see a write locally or on staging.
