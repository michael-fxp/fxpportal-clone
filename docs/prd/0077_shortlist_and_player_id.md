# Plan: Shortlist form and player ID

Status: proposed (5 Nov 2026). Not built.

Source: Confluence [3 - Shortlist](https://chpecson.atlassian.net/wiki/spaces/SD/pages/5734402/3+-+Shortlist).

The portal gives each player an ID such as `00350-002`, which sets their CV link. When their video is finished, the player puts it on their own YouTube account and adds the YouTube link and CV link to the Shortlist form.

Branch `feat/0077-shortlist_and_player_id`. Size medium. Part 1 comes before the last step of `0075`; part 2 follows `0075` and `0076`.

## Current state

Read from `origin/main` (5 Nov 2026).

- **No shortlist form or player ID.** Neither the code nor the docs mention this ID, the sequence or the Onboarding Sheet.
- **No program start date in portal code.** A search of `src/lib` and `src/server` finds none, so its source needs choosing.
- **The tag sets the Players tabs.** `shortlist_completed` on GHL moves a player from Onboarding to Active (`src/lib/players.ts:65-68`, `:169`). The complete action also checks it (`:294`). `0030` says old contacts may have only `shortlist_complete`, which the tab filters miss.
- **Base expects staff approval.** `0030` lists "Staff approves the shortlist" as step 7. The Confluence page doesn't show it.
- **Public file route to copy:** `src/app/welcome/[file]/route.ts`. Its ID is 128 random bits, so the links can't be guessed. The `/player/<id>/cv.pdf` address has no such protection.
- **Route overlap:** `/player` is the signed-in Home (`src/app/(app)/player/page.tsx`). A public file route underneath it needs care with sign-in checks.
- **Status storage is decided:** D1 (see `0030`).
- **About 263 existing contacts** have the required contact type (`0071`), so they need IDs too.

## Scope

**Part 1: player ID**

- ID format `[player number]-[row in Onboarding Sheet]`, with the player number as one sequence.
- Backfill for existing players.
- Public CV file route.
- ID shown on the admin Player Detail.

**Part 2: Shortlist form**

- Form on the player's Assets tab, opened once the video is finished.
- YouTube link entered by the player, and the CV link filled in by the portal.
- Shortlist status and history in D1.
- Admin re-upload for CVs hosted elsewhere.
- Tests, README, `PLAN_STATUS.md`, portal version bump.

**Out**

- Publishing to YouTube for the player, or checking their account.
- Partner submissions and opportunities (`0029` section 11).
- A live connection to the Onboarding Sheet, unless question 2 chooses one.

## Decisions already made

Answered by the owner on 5 Nov 2026 while writing the Confluence page.

| Question | Answer |
|---|---|
| CV hosted elsewhere | Re-upload it to the portal, so every player gets the same link format |
| Player number | One sequence across all players, ordered by start date, starting at 1 |

## Approach

**Part 1: player ID**

- **Table:** `player_ids` with GHL contact ID (unique), `player_number` (unique), `sheet_row`, `program_start_date`, created-at time.
- **Sequence:** the page says a Cloudflare Worker tracks the number. The portal is already a Worker, so its D1 database can do this with no separate Worker.
- **Assigning a number:** take the next number in one database statement, so that two approvals at the same moment can't get the same one. The unique constraint is the backstop.
- **Format:** pure functions in `src/lib/player-id.ts`, with the number at 5 digits and the row at 3 digits. They should handle a row above 999 by growing, not by cutting digits.
- **Backfill:** one script sorts existing players by start date and numbers them, with a dry run first. Ties are broken by a stable value such as the contact ID.
- **Numbers stay fixed.** A player who starts late gets the next number, even with an earlier start date, because changing it would break links already shared. The start-date order only applies to the backfill.
- **When:** assign at approval, which is when the player is confirmed.
- **File route:** `src/app/player/[id]/cv.pdf/route.ts`. GET only, approved CV only, nothing but `cv/` keys, with rate limiting. Update the public route tests.
- **Note (plan 0113, 21 Nov 2026):** the public CV link no longer serves the original. `/cv/<version>/<id>` is a partner page that shows only the copy an admin confirmed (contact details removed, image only, no Download); `/cv/<version>/<id>/file` serves only that copy to the page's viewer and sends any other open to the page. A public route built here must follow the same rule: never the original, only the confirmed partner copy (`partnerCv` in `apps/portal/src/server/cv-redact.ts`).

**Part 2: Shortlist form**

- **Tables:** `player_shortlists` (GHL contact ID, status, YouTube URL, submitted-at time) and an events table for history.
- **Opens when:** the video is `done` in `0076`.
- **YouTube link:** accept only real YouTube addresses, on `youtube.com` or `youtu.be`. Reuse `safeUrl` for the wider check.
- **CV link:** shown read-only from Part 1, and not typed by the player.
- **Re-upload:** the admin uploads the player's outside CV on Player Detail, and it follows the file rules in `0075`. Don't fetch the file from the outside link, because that makes the portal open any address it's given.

## Questions for the owner

1. **How do we protect the public CV link?** Numbered addresses let anyone try each one and read every CV, including personal details. Recommended: add a short random part, such as `/player/00350-002-k7m2/cv.pdf`. This changes the format on the Confluence page, so it needs your decision before building.
2. **Where does the row number come from?** The portal has no link to the Onboarding Sheet, and a row changes if the sheet is sorted. Recommended: an admin enters it at approval, it's stored once, and it never changes.
3. **Where does the program start date come from?** Recommended: a required date on approval, with existing players' dates from GHL or the sheet for the backfill.
4. **Does the Shortlist need staff approval?** Base says yes and the Confluence page doesn't show it. Recommended: a simple admin approve step, since it decides who goes Active.
5. **When does `shortlist_completed` get written to GHL?** The Players tabs depend on it, and it may trigger other messages. Recommended: write it at the final step of question 4, and don't change how the tabs read it in this plan.
6. **Is a player's row number shown to the public acceptable?** The ID is part of the link. Recommended: yes, if it's only a number.

## Done when

- Every approved player gets one unique ID, including two approved at the same moment.
- The backfill's dry run matches the expected order, and the real run gives each existing player one ID.
- The CV link opens without sign-in for approved CVs only, and returns the same "not found" for anything else.
- The player can submit a valid YouTube link, and a non-YouTube link is refused.
- `shortlist_completed` is written at the agreed step and never on staging.
- `pnpm run check` passes, and `/fxp-verify-behavior` has checked the form.

## Todo

Part 1

- [ ] Answer questions 1, 2, 3 and 6
- [ ] Add the migration, `src/lib/player-id.ts` and tests
- [ ] Assign an ID at approval, and show it on Player Detail
- [ ] Add the public CV route, with rate limiting and tests
- [ ] Write the backfill script, with a dry run, and run it on staging first

Part 2

- [ ] Answer questions 4 and 5
- [ ] Add the shortlist tables and status rules
- [ ] Build the form on the player's Assets tab
- [ ] Build the admin re-upload and the agreed approval step
- [ ] Write the GHL tag at the agreed step
- [ ] Update the README and `PLAN_STATUS.md`, and bump the portal version
