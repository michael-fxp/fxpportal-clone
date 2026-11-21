# Plan: Create CV with us: portal form, auto-filled CV Generator, video unlocks on approved CV

Status: built, not deployed (20 Nov 2026, branch `feat/112-create_cv_with_us`, portal 0.4.0). Shopify script in the repo, not published.

The contract is GitHub issue #164 (reviewed Sol High 9/10). This plan follows it and does not redesign it; where the two differ, the issue wins.
Replace the GHL form behind **Create CV with us** with a portal form. The submitted answers fill the Shopify CV Generator through a one-time token. Video Highlights opens only after the player has an approved CV.

## Current state

- `apps/portal/src/lib/cv.ts`: CV statuses and the `MOVES` table, `cvNeedsAdmin`.
- `apps/portal/src/server/cv.ts`: `chooseCvForm` (needs `CV_FORM_URL`), `applyMove`, `uploadCvAsAdmin`, `readStaffCv`, `cvReadyMail`.
- `apps/portal/src/app/api/player/cv/{choice,decision,file,upload}`: player CV routes. `app/api/cv-review/[id]/{file,status}`: admin routes.
- `components/cv-card.tsx`, `lib/player-detail.ts`, `player-detail.tsx`, `player-wizard.tsx`: render the GHL form in `EmbeddedFrame` (`formUrl`, `cvForm`).
- `components/cv-review-page.tsx`: admin review, PDF upload, Send CV to player.
- `app/api/player/video/{route.ts,upload,files,decision}`: video, gated by payment only.
- Shopify page `admin-cv-generator-2026`: editor with localStorage draft and a legacy `?cv=` GHL JSON loader.
- Migrations end at `0041_notification_sound.sql`. Portal 0.3.135.

## Scope

In: everything in issue #164: D1 migration, player form + autosave + photo, submit, CV state changes (portal vs legacy), admin answers panel, generator token + data + photo routes, Shopify theme script, video gate, notifications, tests, docs.
Out: generator rebuilt in the portal; AI summary; removing `CV_FORM_URL` and the GHL form (later cleanup); deleting a CV (#163).

## Approach

Data (migration `0042_cv_answers.sql`, or next free number at merge): `player_cv_answers`, `cv_generator_tokens`, `notifications.cv_submission_id` + unique partial index `(account_id, cv_submission_id)`. SQL exactly as in the issue.

Shared code:
- `src/lib/cv-answers.ts`: `CvAnswers` type, zod draft schema (all optional), submit schema (required rules, `{ errors: { <path>: msg } }`), `toGeneratorData` (dates `YYYY-MM-DD` to `DD/MM/YYYY`, complete shape, `missing` paths).
- `src/lib/cv.ts`: player moves `form_sent → for_review`, `revision_requested → for_review` (portal only); note required on `ready_for_player → revision_requested`; admin `form_sent → for_review` and PDF resend from `revision_requested` legacy only; `cvNeedsAdmin` false for portal CV in `form_sent`/`revision_requested`.
- `src/lib/video-gate.ts`: `videoUnlocked(player, cv, videoRow)` in the order the issue gives; `{ state: "cv_required" }`.
- `src/server/cv-answers.ts`: load/prefill (GHL name, email, phone, DOB), save with revision check, submit batch (`applyMove` pattern, new `submission_id`, `INSERT OR IGNORE … SELECT` admin notifications); Funds received batch gains the same insert.
- `src/server/cv-generator.ts`: token issue (32 random bytes, SHA-256 stored, 10 min, bound to `submission_id`), atomic consume, photo URL HMAC with `CV_PHOTO_SIGNING_KEY` (5 min).

Routes (new):
- `GET/PUT /api/player/cv/answers`, `POST /api/player/cv/answers/submit` (rate limited).
- `POST /api/player/cv/photo`, `GET /api/player/cv/photo/[id]` (owner; JPG/PNG/WebP ≤10 MB; key `cvs/<contact>/answers-photo-<id>.<ext>`).
- `POST /api/cv-review/[id]/generator-token`, `GET /api/cv-review/[id]/photo`.
- `POST/OPTIONS /api/cv-generator/data`, `GET /api/cv-generator/photo/[id]?sig=` (CORS `https://futxperform.com` only, `no-store`, per-IP rate limit, 403 before token touch on bad Origin).

Routes (changed): `player/cv/choice` (creates row, `portal_flow = 1`, no `CV_FORM_URL` needed; own PDF deletes row), `player/cv/decision` (note required, `pdfRef` check), `player/cv/file` (`?ref=`), `cv-review/[id]/status` (legacy-only moves), `cv-review/[id]/file` (`submission_id` check, 409), `player/video` + `player/video/upload` (gate before R2 write).

UI (all from `@fxp/design-system`; icons via `<Icon name>` with Phosphor added to `icons.tsx`, e.g. `ArrowSquareOut`, `DownloadSimple`):
- `components/cv-answers-form.tsx`: collapsible sections (`Accordion`), DS `Field`/`Input`/`Select`/`Textarea`, repeaters with limits, inline errors under fields, debounced autosave, photo upload, Send to team (flush then submit). Replaces `EmbeddedFrame` in `cv-card.tsx`, `player-detail.tsx`, `player-wizard.tsx`; responses drop `formUrl`/`cvForm`.
- Player card: `form_sent` shows the form / "Continue your CV form"; `revision_requested` shows "Edit your answers" + note (portal) or note only (legacy).
- `cv-review-page.tsx`: read-only answers panel with latest note; "Answers came from the GHL form" fallback; Open CV Generator (`for_review` only; sync `window.open` to `CV_GENERATOR_URL#portal-launch`, token + `cv-ready` in either order, `postMessage` to `https://futxperform.com`); Download photo.
- Video card: "Approve your CV first" locked view in both wizard variants.

Shopify: theme script in `apps/shopify-theme/` (or the theme's snippet; path to set at build) per the issue's 4 steps. No preview theme (Decision 1): the script goes straight to the live theme, so it must be strictly backward compatible. Without `#portal-launch` it does nothing: no listeners, no DOM, no localStorage change, no network call; the legacy `?cv=` loader and the plain page stay byte-for-byte as today. All new code sits behind the `#portal-launch` check and is wrapped in `try/catch` so an error cannot break the editor. Keep a copy of the current theme file before publishing for rollback.

Env: `CV_GENERATOR_URL` (staging and production both point at the live generator page `https://futxperform.com/pages/admin-cv-generator-2026`) and `CV_PHOTO_SIGNING_KEY` in `.env.staging` / `.env.production`, dotenvx-encrypted only.

Tests: unit (schemas, moves, token, gate, notification dedupe both orders); route tests (list in the issue); Playwright `e2e/` spec for token/`cv-ready` both orders, stale `submission_id` 409, full flow against a stubbed generator page. Shopify checked by hand on the live generator page through staging (plain page, `?cv=` link, and portal launch), evidence by `/fxp-qa`.

Docs: this plan, `PLAN_STATUS.md`, portal version bump.

## Risks

- Token leak: never in URL or log; single use, 10 min, hashed, origin-checked. Test asserts no token in logged URLs.
- Old draft of another player in the generator: portal mode skips localStorage, editor cleared on error/timeout.
- Race submit vs admin legacy move or Funds received: conditional batches + `INSERT OR IGNORE`; tests both orders.
- Stale tabs deciding a newer PDF: `pdfRef` / `submission_id` checks, 409.
- Shopify published late or broken: publish first (backward compatible), staging check before prod; portal deploy after.
- No preview theme (human decision): the script is tested only on the live page, so a bug reaches real users of the generator. Mitigation: all new code gated on `#portal-launch` and in `try/catch`; check the plain page and a `?cv=` link right after publishing; keep the old theme file and restore it at once if either breaks. Staging portal launches open the live page, and the live page accepts tokens only from the portal origin that issued them.
- Migration number collision: renumber to next free at merge.
- Existing `form_sent` players: legacy row path (`portal_flow = 0` until first submit).

## Todo

- [x] Migration + `cv-answers.ts` schemas + unit tests
- [x] `cv.ts` moves + `cvNeedsAdmin` + tests
- [x] Answers load/save/submit routes, photo routes, notifications in submit and Funds received
- [x] Choice/decision/file/status route changes, `pdfRef`
- [x] Player form component; replace `EmbeddedFrame` in three places
- [x] Admin answers panel, Download photo, Open CV Generator handoff
- [x] Generator token/data/photo routes, CORS, rate limit, signing key
- [x] Video gate in routes and wizard
- [x] Route tests, Playwright spec with stub generator
- [x] Shopify theme script (strictly backward compatible), in `apps/shopify-theme/`
- [ ] Publish to live theme; check plain page, `?cv=` and staging portal launch via `/fxp-qa` (orchestrator)
- [x] Env vars encrypted; version bump to 0.4.0; `PLAN_STATUS.md`; `pnpm run check`
- [ ] Rollout: publish Shopify script, then deploy portal

## Acceptance

1. A `not_started` player chooses Create CV with us and sees the portal form; no GHL link shows.
2. After reload and on another device the draft is still there; the photo uploads at once and previews.
3. Send with missing required fields shows an error under each one; the status stays the same.
4. Send with valid answers moves the CV to For Review and locks the form. Admins get one notification: at submit if CV Review shows the record, else when Funds received first makes it visible.
4a. Submit with a pending save sends the latest answers; a stale revision gets 409 and no move.
5. The admin sees the answers and opens the generator; it fills itself. Blank optional fields stay blank; the blank summary (and blanks in a fixture) show the warning and highlight, which clears when filled.
6. A token works once, expires after 10 minutes, and is refused from another origin; reuse or expiry gives 401. No token in any URL. The legacy `?cv=` link still works.
7. Admin uploads the PDF and clicks Send CV to player; status becomes Ready for player and the existing email is sent. A stale `submission_id` gets 409 and no send.
8. Request changes needs a note; the player edits and sends again. Draft edits do not change what the admin sees until resubmit; then the generator loads the new answers. A portal CV in `form_sent` is not in the actionable queue, and the admin cannot move it by hand.
9. Approve unlocks Video Highlights. Before that the video card shows "Approve your CV first" and `POST` gives 409.
10. A player with an own approved CV, a legacy GHL CV link or an existing video sees no change.
11. A pre-release `form_sent` player sees the new form; the admin can still move a GHL submission to For Review by hand.
12. The ordinary generator page (no `#portal-launch`) shows no player data after a portal launch, and behaves as today.
13. An old tab that approves or requests changes after a replacement PDF gets 409.
14. Another player's photo id in the answers gives 400.

## Decisions

| # | Question | Decision | Reason |
|---|----------|----------|--------|
| 1 | Preview theme | No preview: publish the backward-compatible script to the live theme and test there; staging `CV_GENERATOR_URL` points at the live generator page | Human answer. Risk recorded in Risks; script gated on `#portal-launch`, `?cv=` and plain page unchanged, rollback copy kept |
| 2 | PR split | One PR, theme script files in the same PR | Issue #164 is one contract; the state moves, video gate and generator handoff depend on each other, and a partial release would leave players with a form but no review path. One QA pass on one staging deploy |
| 3 | Version | 0.4.0 | New player flow and a changed video rule are a visible feature change, not a patch; one PR so one bump |

## To confirm

None; all decided.

## As built

Built 20 Nov 2026 on `feat/112-create_cv_with_us`, portal 0.4.0, one PR (decision 2).

- **Data:** `migrations/0042_cv_answers.sql`, SQL as in the issue.
- **Rules:** `src/lib/cv-answers.ts` (type, draft and submit schemas, prefill, `toGeneratorData`), `src/lib/cv.ts` (`canMoveCv(actor, from, to, portal)`, `cvNeedsAdmin(status, portal)`, `pdfRef` required in the decision), `src/lib/video-gate.ts`, `src/lib/cv-generator-handoff.ts` (token and `cv-ready` in either order).
- **Server:** `src/server/cv-answers.ts` (load, autosave with revision check, submit batch with the `INSERT OR IGNORE ... SELECT` notice, photo store and serve), `src/server/cv-generator.ts` (token issue and atomic redeem, HMAC photo URL, CORS). `src/server/cv.ts`: choice makes the answers row (`portal_flow = 1`) in the move's batch, own upload deletes it, decisions check `pdfRef` in the batch, admin legacy-only moves guarded in SQL, PDF upload checks `submission_id`. Funds received batch (`payment-flow.ts`) runs the same notice statement.
- **Routes:** as listed in Approach. The admin PDF upload takes `?submission=<id>`; the player PDF route takes `?ref=<pdfRef>`.
- **UI:** `cv-answers-form.tsx` (DS `Accordion`, `FormField`, `Input`, `Dropdown`, `TextareaField`, `UploadDropzone`, `MediaThumbnail`), `cv-answers-panel.tsx`, changes in `cv-card.tsx`, `cv-review-detail.tsx`, `player-video-board.tsx` ("Approve your CV first" in both views). Phosphor `Trash` added to the DS icon map (`trash`); `ArrowSquareOut` and `DownloadSimple` were already there.
- **Shopify:** `apps/shopify-theme/cv-generator/portal-launch.js`, the live editor script as it is now (`live-editor.original.html`, rollback copy) and the replacement (`live-editor.patched.html`); steps in `apps/shopify-theme/README.md`. The live page has `window.FXP_CV_DATA` and `?cv=` loaders; neither is changed.
- **Env:** `CV_GENERATOR_URL` (the live generator page, staging and production) and `CV_PHOTO_SIGNING_KEY` (random 32 bytes, different per environment), dotenvx-encrypted in `.env.staging` and `.env.production`; `tests/env-files.test.ts` requires both.
- **Tests:** `tests/cv-answers.test.ts` (schemas, mapping, handoff both orders, gate, theme module and patch), `tests/cv-answers-api.test.ts` (full flow, legacy row, notifications both orders, rate limits); existing CV and video tests moved to the new contract (legacy GHL path, `pdfRef`, fixture players with a legacy CV link). Playwright `e2e/100-create-cv-with-us.spec.ts` (stub generator page), not run.

### Deviations

- The photo URL id is the used token's SHA-256 hash (`/api/cv-generator/photo/<hash>?sig=<expiry>.<hmac>`): opaque, names no player and cannot be redeemed.
- The theme script allows only the two portal origins (`portal-production` and `portal-staging` workers.dev). A local portal cannot hand off to the live page.
- `CV_FORM_URL`, `cvFormAddress` and `cvFormPrefilled` stay in the code, unused by the flow (removal is the later cleanup).

