# Plan: CV Review manual

Status: built, not deployed (15 Nov 2026, portal 0.3.94).

Add a third manual, "CV Review", to `/manual` (plan 0101 pattern). It shows the full CV flow for the player and for the admin, with screenshots and previews of the two CV emails. All manual text is ASD-STE100.

## Current state

- Manuals: `apps/portal/src/data/manual/{types,index}.ts` (`MANUALS`: `user-management`, `onboarding`), rendered by `components/manual-index.tsx` with DS `ManualSteps` in a `Modal`. `/manual` is admin-only (`manual/layout.tsx`).
- Screenshots: `apps/portal/scripts/manual-screenshots.ts`. Guards: localhost base only, `GHL_API_BASE` must be loopback (read stub), browser aborts every non-GET except sign-in, `--seed` writes the local D1 only. Images in `public/manual/<id>/*.webp`, 1280x800.
- CV flow (`src/lib/cv.ts`): stored statuses `own_check`, `own_failed`, `form_sent`, `for_review`, `ready_for_player`, `revision_requested`, `approved` (`CV_STORED_STATUSES`). Labels `CV_STATUS_LABEL` (admin), `CV_PLAYER_LABEL` (player). Moves: player `not_started -> own_check | form_sent`, `own_failed -> own_check | form_sent`, `ready_for_player -> approved | revision_requested`; admin `own_check -> approved | own_failed`, `form_sent -> for_review`, `for_review -> ready_for_player`, `revision_requested -> ready_for_player`.
- Pages: player `/player?tab=cv` (`components/cv-card.tsx`); admin `/cv-review` (queue) and `/cv-review/[id]` (`components/cv-review-detail.tsx`); public `/cv/[version]/...` (versioned link of the approved PDF). Server: `src/server/cv.ts` (R2 file store).
- Emails: `src/lib/cv-mail.ts` `cvReadyMail` (`CV_READY_SUBJECT` "Your CV is ready to review"), `cvFailedMail` (`CV_FAILED_SUBJECT` "Your CV needs a change"), button `CV_MAIL_BUTTON`, link `/player?tab=cv`.
- Model seed: `scripts/verify/cv-seed.ts`, stub `scripts/verify/cv-stub.ts`, `scripts/verify/ghl-read-stub.ts` (`--cv`).
- Portal version 0.3.93.

## Scope

In: `cv-review.ts` manual data, registry entry (third), CV seed and captures in `manual-screenshots.ts`, email previews of `cvReadyMail` and `cvFailedMail`, webp images, tests, version 0.3.94, README note, PLAN_STATUS.
Out: changes to CV flow, statuses, emails or templates; new templates; translations; staging or production screenshots; video; changes to the two existing manuals or to the table and modal.

## Approach

- Data: new `src/data/manual/cv-review.ts` exports `cvReviewManual: Manual` (`id: "cv-review"`). Register it third in `MANUALS`.
  - Sections in flow order (per Q2). Each step title starts with the role ("Player:" or "Admin:") (per Q1).
    1. Overview: the two paths (own CV, CV form) and the status table (admin label and player label, from `CV_STATUS_LABEL` and `CV_PLAYER_LABEL`).
    2. Player: open the CV tab. Add your CV (upload own PDF or ask for the form).
    3. Own-CV branch: Admin: check the CV (`own_check`) -> approve, or fail with a note (`own_failed`). Email: `cvFailedMail` preview. Player: upload again or change to the form.
    4. Form branch: Player: complete the form (`form_sent`, one line about the external form, no screenshot, per Q5). Admin: mark for review (`for_review`), upload the PDF -> `ready_for_player`. Email: `cvReadyMail` preview.
    5. Player: review the CV in the PDF viewer -> approve or ask for a change (`revision_requested`). Admin: upload a new PDF -> `ready_for_player` again.
    6. Approved: status, one line about the public versioned link (per Q5).
  - Subjects, button label and status labels come from the `lib` constants, so text does not drift.
- Seed (per Q3, Q4, Q6): extend `--seed` in `manual-screenshots.ts`, modelled on `scripts/verify/cv-seed.ts`. One fake player per stored status (`manual-cv-<status>@example.test`), CV rows and history in local D1, contacts added to the GHL read stub the script already uses. A generated one-page sample PDF (fake name, no real data) is put in the local R2 binding for the statuses that have a file. Same password handling as the existing seed; not printed.
- Captures:
  - Admin context: `/cv-review` (queue with all statuses), `/cv-review/[id]` for `own_check`, `for_review`, `revision_requested` (note shown), `approved`.
  - Player context (per Q4): second browser context, sign-in as a seeded player, same route block (non-GET aborted except sign-in). `/player?tab=cv` for `not_started`/add, `own_failed` (note), `form_sent`, `ready_for_player` (PDF viewer), `approved`.
  - Emails: render `cvReadyMail` and `cvFailedMail` with fake input to temp HTML, capture like Onboarding. No mail sends.
  - Output `public/manual/cv-review/*.webp`, 1280x800, under 300 KB. Expected about 12 images.
- Guards unchanged: localhost only, loopback GHL with `GHL_READ_ONLY=1`, `RESEND_API_KEY=disabled-local`, non-GET block.
- Tests: `tests/manual.test.ts`: registry has three manuals in order; CV subjects equal `CV_READY_SUBJECT` and `CV_FAILED_SUBJECT`; each stored status label appears in the manual; existing image, STE and duplicate-image checks cover the new files. `e2e/95-manual.spec.ts`: third row "CV Review", `?open=cv-review` opens its modal.
- Version 0.3.93 -> 0.3.94. README: script run note mentions the CV captures. PLAN_STATUS row.

## Risks

- Screenshot shows real data or a real PDF. Mitigation: local D1 and local R2 only, generated PDF, `@example.test` names; check each image by hand against its step text (0101 retro lesson).
- Player sign-in in the script could post more than sign-in. Mitigation: same route block for both contexts; only the sign-in POST is allowed.
- PDF viewer renders blank in headless capture. Mitigation: wait for the viewer element; fall back to the file card if the viewer is an iframe that does not paint; note it in As built.
- Seed for statuses with history drifts from server rules. Mitigation: seed only valid moves per `canMoveCv`; a test checks seeded transitions with `canMoveCv`.
- Text drifts from UI labels. Mitigation: labels and subjects read from `lib` constants; tests compare.

## Todo

- [x] `cv-review.ts` in STE (facts checked against `lib/cv.ts`, `server/cv.ts`, `cv-card.tsx`, `cv-review-detail.tsx`); register third
- [x] CV seed (D1, stub contacts, sample PDF in local R2)
- [x] Player context and CV captures; email previews; webp images
- [x] Check each image against its step text
- [x] Tests (unit and e2e)
- [x] Version 0.3.94, README, PLAN_STATUS
- [x] `pnpm run check`

## Acceptance

1. As admin, `/manual` shows three rows in order: User management, Onboarding, CV Review. The CV Review row has a summary, a last checked date and Open.
2. Open on CV Review opens a modal titled "CV Review". `/manual?open=cv-review` opens it directly.
3. The modal shows the flow in order: add CV, own-CV check (approve or fail), form path (form sent, for review, sent to player), player review (approve or ask for change), revision, approved.
4. Each step shows its role (Player or Admin). The status names in the text match the labels on `/cv-review` and on the player CV tab.
5. The "Your CV needs a change" email preview shows at the failed-check step; the "Your CV is ready to review" preview shows at the sent-to-player step. Each shows subject, who gets it, and the "Open my CV" button.
6. Screenshots show the admin queue, the admin detail page and the player CV tab, including the PDF viewer with a sample PDF.
7. No screenshot shows a real name, email, phone or CV; all data is fake.
8. The external CV form and the public CV link have one line each and no screenshot.
9. The User management and Onboarding manuals and the table and modal look and behave as before.
10. Staff, closer or player opening `/manual?open=cv-review` lands on `/forbidden`.
11. CV flow and CV emails behave as before; opening the manual sends no email and writes nothing to GHL.
12. Version shown is 0.3.94; `pnpm run check` passes.

## Decisions

| # | Question | Choice | Reason |
|---|---|---|---|
| 1 | Scope | A. Player and admin, each step marked by role | Flow crosses roles at every step; one view shows hand-offs; matches Acceptance 4 |
| 2 | Structure | A. One manual, flow order, own-CV and form branches | Reads as the real sequence; follows 0101 single-manual pattern; no change to table or modal |
| 3 | GHL stub | A. Add CV contacts to the existing read stub | One stub, existing loopback and read-only guards stay; no second process |
| 4 | Player screenshots | A. Second browser context as seeded fake player, same POST block | Shows the real player UI; same guard as admin; no manual work, repeatable |
| 5 | Public link and external form | A. One line each, no screenshot | External form is not our UI; public link shows a CV; low value, lower data risk |
| 6 | PDF viewer | A. Generated one-page sample PDF in local R2 | Fake data guaranteed, no binary in repo, real viewer shown; file-card fallback stays in Risks |

## To confirm

None; all decided.

## As built

- `src/data/manual/cv-review.ts`: 14 steps in flow order, registered third in `MANUALS`. Every step after the overview starts with "Player:", "Admin:", "Admin and player:" or "Email:". Labels, subjects and the button come from `lib/cv.ts` and `lib/cv-mail.ts`. STE lint: 0 hard violations (2 soft "passive" hits are the status labels "Sent to Player" and "Approved").
- `scripts/manual-cv-data.ts` (new, pure): the made-up players (`manual-cv-<status>@example.test`, one per stored status plus one with no CV), their move paths (checked by `canMoveCv` in a test) and a hand-built one-page sample PDF.
- `scripts/manual-screenshots.ts`: `--seed` also seeds the CV players, rows and history in the local D1 and puts the sample PDFs in the local R2 (`wrangler r2 object put --local`). New `--manual <id>` captures one manual only (used here, so the 0101 images are unchanged). Each player signs in in their own guarded context (same block as the admin).
- `scripts/verify/ghl-read-stub.ts`: new `--manual-cv` flag adds the CV players as stub contacts.
- 12 images in `public/manual/cv-review/` (dark theme, as 0101): `admin-queue`, `admin-own-check`, `admin-for-review`, `admin-revision` (scrolled to the history with the player note), `admin-approved`, `player-add`, `player-own-failed`, `player-ready`, `player-pdf`, `player-approved`, `email-cv-failed`, `email-cv-ready`. Each checked by hand against its step text and alt text; no two are identical.
- Deviations: (1) The PDF viewer shot needs the full Chromium in new headless mode (`channel: "chromium"`), because the headless shell downloads PDFs. The PDF route's strict CSP leaves the viewer blank, so the script reads the PDF with a GET in the player session and opens it from a local file in an offline context: the real browser viewer, file name `Finn-Sample-CV.pdf`. (2) No player screenshot for `form_sent` (decision 5: the external form is not our UI); the form steps have text only. (3) The player tab is named "CV Upload" in the UI, so the manual says "CV Upload tab".
