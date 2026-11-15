# Plan: User Manual as a table of manuals, screenshots, and an Onboarding manual

Status: built, not deployed (portal 0.3.93).

Change `/manual` (plan 0099) from one inline manual to a table of manuals. Each row shows the feature name and an Open button. A click on the row or on Open opens a modal with the steps and screenshots of that manual.
Add screenshots to Manual 1 (User management). Add Manual 2 (Onboarding), which includes each email that the flow sends. All manual text is ASD-STE100.

## Current state

- `apps/portal/src/app/(app)/manual/page.tsx`: server component. It shows section 1 inline in `Card`s. `layout.tsx` sends non-admins to `/forbidden`.
- `apps/portal/src/data/manual/user-management.ts`: typed data, `MANUAL_SUBSECTIONS`, labels from `src/lib/hubs.ts` (`roleLabels`, `STAFF_HUBS`). No screenshots. No registry.
- DS: `Modal`, `ModalSection`, `ModalFooter` (`modal.tsx`), `RecordDataTable` (`data-table.tsx`), `Card`, `Button`, `Icon`, `Figure` (`figure.tsx`), `MediaThumbnail`.
- Onboarding: `src/app/(app)/onboarding/page.tsx` (admin and closer, `canOnboard`), `api/onboarding/route.ts`, `api/onboarding/contacts`, `api/onboarding/player-credentials`. Approval at `/approvals/<id>`.
- Emails (template functions, pure):
  - `lib/approval-notice.ts` `approvalMail`: to Player Approvers, "Review registration".
  - `lib/payment-link.ts` `paymentLinkMail`: to the player, "Upload receipt", link valid `PAYMENT_LINK_HOURS` (24).
  - `lib/player-invite-mail.ts` `playerInviteMail`: to the player, "Activate portal", valid `INVITE_HOURS` (24).
  - `lib/cv-mail.ts` `cvReadyMail`, `cvFailedMail`: to the player, after the CV step.
  - `lib/staff-auth-mail.ts` `staffAuthMail` (invite 7 days, reset 1 hour): staff accounts, Manual 1 only.
  - `lib/email-layout.ts`: shared layout; logo at `public/email/futxperform-logo.png`.
- Portal version 0.3.92. Plan numbers 0099 and 0100 are used.

## Scope

In: manuals registry, table page, manual modal, screenshots for Manual 1, Manual 2 Onboarding data and screenshots, email previews rendered from the template functions, a local capture script, DS pieces, tests, version, README, PLAN_STATUS.
Out: changes to features or email templates, CMS, access for non-admins, translations, production deploy, merge.

## Approach

- Data:
  - `src/data/manual/types.ts`: `Manual = { id; title; summary; lastChecked; sections: ManualStep[] }`, `ManualStep = { title; lines: string[]; image?: { src; alt; caption } }`.
  - `src/data/manual/index.ts`: `MANUALS` registry, in table order: `user-management`, `onboarding`. `manualById(id)`.
  - `user-management.ts`: keep the facts. Map them to the `Manual` shape. Add one screenshot for each main step (Users list, Invite user modal, default password, Edit, account page, Disable, Resend invitation, Approvals for players).
  - New `onboarding.ts`: the flow per Q1. Each email step shows the email preview image, the subject, who gets it, and how long the link is valid. Subjects, button labels and hours come from the constants in the `lib/*` files, so text does not drift.
- Page `manual/page.tsx`: stays a server component under the admin `layout.tsx`. It renders a client `ManualIndex` with `MANUALS`.
  - Table: `RecordDataTable` columns Feature, Summary, Last checked, and an Open `Button` (`Icon name="book"`). Row click and Open open the same modal. Rows are keyboard reachable (Enter opens).
  - Modal per Q3: DS `Modal` size large. One `ModalSection` per step, numbered list of lines, then the image.
- DS (`@fxp/design-system`): add `ManualSteps` (numbered steps with optional figure, built on `Figure`) with a Storybook story. Images: `<img loading="lazy">` with `alt` and width/height to stop layout shift. Click on an image opens it at full size in a new tab.
- Screenshots per Q2: `apps/portal/public/manual/<manual-id>/<step>.webp`, max width 1280, quality 80.
  - `apps/portal/scripts/manual-screenshots.ts`: Playwright against the local dev server and local D1 with seed data only (fake names, `@example.test` emails). It blurs any field marked `data-manual-blur`. It never runs against staging or production (it refuses a base URL that is not `localhost`).
  - Email previews: the script calls the template functions with fake input, writes the HTML to a temp file, and captures it. No dev route ships. No mail sends. No GHL writes (local env has no GHL key; the script checks this and stops if it finds one).
  - README section: how to run the script again.
- Tests (`apps/portal/tests/manual.test.ts`, extend):
  - Registry: ids unique; each manual has a title, a summary, at least one step; no empty line.
  - Each `image.src` exists under `public/` and has non-empty `alt`.
  - Labels match `roleLabels` / `HUBS`; email subjects match the `lib` constants.
  - STE check: no "should" or "may" in step lines; procedural lines max 20 words.
  - Guard test stays: non-admin to `/forbidden`.
  - DS markup pins updated for `ManualSteps`.
- Version 0.3.92 -> 0.3.93. Portal README pages list. PLAN_STATUS row. Next free numbers at build time win.

## Risks

- Screenshots leak real data. Mitigation: local D1 seed only; localhost check; blur hook; reviewer checks each image in the PR.
- Screenshots and text drift from the UI. Mitigation: `lastChecked` per manual; the script recaptures all images; tests check text against the code constants.
- Repo size grows. Mitigation: webp, max 1280 wide, about 20 images in total; test fails on an image over 300 KB.
- Email previews differ from what a mail client shows. Mitigation: caption says "Preview. The look can change in your email program."
- Modal with many images is slow. Mitigation: `loading="lazy"`, images load only when the modal opens.

## Todo

- [x] `types.ts`, `index.ts` registry; map `user-management.ts` to the new shape
- [x] `onboarding.ts` in STE (facts checked against onboarding, approvals and `lib` mail code)
- [x] DS `ManualSteps` + story
- [x] `ManualIndex` client component (table + modal, `?open=` sync per Q3)
- [x] Seed fake data; `scripts/manual-screenshots.ts`; capture webp images
- [x] Tests
- [x] Version 0.3.93, README, PLAN_STATUS
- [x] `pnpm run check`

## Acceptance

1. As admin, `/manual` shows a table with two rows: "User management" and "Onboarding". Each row has a summary, a last checked date and an Open button.
2. A click on Open opens a modal with the title of that manual. A click on the row (not on the button) opens the same modal.
3. With the keyboard, Tab reaches each row and Open; Enter opens the modal; Escape closes it; focus goes back to the row.
4. The User management modal shows the steps for Admin, Staff, Closer and Player, with screenshots of the Users list, Invite user, Edit, Disable and Resend invitation.
5. The Onboarding modal shows the flow in order, from the start of the form to the first sign-in of the player (per Q1).
6. Each email in the flow shows at the step that sends it, with a preview image, the subject, who gets it, and the link validity (payment link 24 hours, activation 24 hours).
7. Each image has alt text; it loads only after the modal opens; a click opens it at full size.
8. No screenshot shows a real name, email, phone number or payment amount; all data is fake or blurred.
9. With Q3 recommended: `/manual?open=onboarding` opens the Onboarding modal directly; closing the modal removes `?open`; Back closes the modal. An unknown id shows the table with no modal.
10. All manual text is STE: short sentences, imperative steps, one instruction per step, no "should" or "may".
11. Staff, closer or player opening `/manual` or `/manual?open=onboarding` lands on `/forbidden`.
12. Onboarding, approvals, users and all emails behave as before. No email sends and no GHL write happens when an admin opens a manual.
13. Version shown is 0.3.93; `pnpm run check` passes.

## To confirm

None; all decided.

## Decisions

| # | Question | Choice | Reason |
|---|----------|--------|--------|
| 1 | Onboarding scope | A. Staff side from Onboard Player to the player's first sign-in, each email at the step that sends it | Covers the admin/closer task end to end with all flow emails; C/D add player-side and video scope that changes often and grows images. |
| 2 | Screenshot storage | A. Committed static webp under `public/manual/<manual>/` + local capture script | Free, reviewable in PR, repeatable recapture against local seed data only; R2 adds infra, hand capture drifts. |
| 3 | Modal and deep link | A. Modal synced with `?open=<id>` | Meets request (modal) and keeps links shareable, Back closes; low cost over B. |
| 4 | User types in Manual 1 | A. Every role in `hubs.ts`, with note on player import path | Complete and matches code labels; tests pin labels to `roleLabels`. |

## As built

- Data: `src/data/manual/types.ts`, `index.ts` (`MANUALS`, `manualById`), `user-management.ts` (facts kept; `userManagementManual` maps them to 22 steps: overview, rules, five tasks per role), new `onboarding.ts` (10 steps). Subjects, buttons and hours come from the `lib` mail constants.
- UI: `components/manual-index.tsx` (client): `RecordDataTable` with Feature, Summary, Last checked and Open; `Modal` size `lg` with `ManualSteps`. Open pushes `?open=<id>`, close goes back (or replaces the URL after a direct link), focus returns to the row.
- DS: new `ManualSteps` (+ `Data/Manual` story, test); `RecordDataTable` gets `onRowClick` and `rowLabel` (row in Tab order, Enter opens, clicks on controls in the row are ignored). `ManualSteps` uses an HTML `figure` and `img loading="lazy"`, not the DS `Figure` (that is the monospace number span).
- Screenshots: 18 webp files (9 User management, 9 Onboarding; 4 are email previews: 1 and 3), all 1280 by 800 and under 50 KB, from `scripts/manual-screenshots.ts` against a fresh local D1 with made-up `@example.test` data. GHL on the read stub with `GHL_READ_ONLY=1`, every non-GET browser request aborted, no email sent.
- Deviations: the CV emails (`cvReadyMail`, `cvFailedMail`) are not in the Onboarding manual: they come after the first sign-in, outside decision 1. The plan said the script checks for no GHL key; the local server reads the production env file, so the script instead requires GHL_API_BASE on the loopback stub and blocks every write from the browser. The default password is blurred by the script (no `data-manual-blur` attribute was added to feature code). Player-side pages (pay, accept invite) have no screenshot; the email previews show those steps.
- Tests: `tests/manual.test.ts` (registry, STE words and length, images exist under 300 KB with alt, labels and email subjects against the code), DS `tests/manual-steps.test.tsx`, `e2e/95-manual.spec.ts` (table, modal, `?open`, Back, keyboard, closer to `/forbidden`). `ste-lint.py`: 0 hard violations (4 soft "is Invited" status-name hits).

## Retro

### Round 1 (QA 2026-11-15, PR #116)

| # | Bug | Severity | Root cause | Why missed |
|---|-----|----------|------------|------------|
| 1 | Keyboard-focused manual row unreadable in dark mode | major | New rule in `admin.css` (`tr.ds-table-row--action:focus-visible td{background:#f5f5f6}`) copies the light hover colour. `theme.css` has a dark override for hover and selected rows (`--surface-subtle`) but not for the new focus state. Hits every `RecordDataTable` with `onRowClick`. | Code: new state added without its dark-theme pair. Tests: DS test and e2e check focus and Enter, not colours; no dark-mode visual check before QA. Plan: Risks did not name dark mode. |
| 2 | Horizontal scrollbar under 2-row table at 1440 px | cosmetic | `.ds-record-table` is `white-space:nowrap` inside `.ds-table-scroll{overflow-x:auto}`; long Summary text cannot wrap, so the table is wider than the container. | Plan gave no column width or wrap rule for a long text column; no width check in tests. |
| 3a | `onboarding/approvals-list.webp` same as `user-management/approvals-list.webp`; alt says "Awaiting payment" and "Pending review" | minor | Script captures `/approvals` twice with the same state (default Pending tab); it does not select the tabs the alt text names. | Script review checked privacy, not image-to-text match; `manual.test.ts` checks alt exists, not content or duplicates. |
| 3b | Approve modal shows "Reported 0, verified 0" | minor | Seed for `manual-sub-noah` does not set the reported/verified amount fields the Approve modal reads (list and email use another field). | Same: no human check of each image against its step text. |
| 3c | As built says 8 + 10 images; PR has 9 + 9 | minor | Doc not updated after the approvals image moved. | Doc written from the plan, not from the files. |

Lesson: any new table or row state needs its `[data-theme=dark]` pair in `theme.css`; screenshot scripts must be checked image by image against step text, and a test should fail on byte-identical images across manuals.

Round 1 fixes: dark rule for the focused action row in `theme.css` (`--surface-subtle`), test in DS `dark-styles.test.tsx`. `.manual-summary` wraps (`white-space:normal`, min 16em) in `globals.css`. Script selects the Awaiting payment tab for `onboarding/approvals-list`, alt text matches; `manual.test.ts` fails on byte-identical images. Seed posts Noah's price and reported payment (USD 1,000) to the `payments` ledger, so the Approve dialog shows Reported USD 1,000. Recaptured against a fresh local D1, GHL stub, no mail; 5 images changed.
