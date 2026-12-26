# CV upload and history

A player (or a guardian acting for one) starts a CV by uploading a PDF that prefills the CV form, or by starting blank. Staff review the CV on CV Review, where the "History" timeline lists who did what. The prefill upload must name its uploader in that history like the other CV actions, for example "<Parent Name> (Guardian)" (#619).

## Sub-features

- `cv-start` the start choice "How do you want to start your CV?" with "Upload my CV" and "Start blank".
- `cv-prefill` the upload dropzone (one PDF, up to 10 MB). The PDF must have a text layer, not a scan. Fields read from it show the source hint.
- `cv-ai` with the admin switch "AI reading of CVs" on (Settings, off by default, #817), a model fills the facts the rules missed. A CV sent before the call goes to the model only after the button "Read my CV with AI" in the form. What the model read is in no autosave until the player presses "Save these answers".
- `cv-form` the CV answers form. It autosaves, then the player sends it to the team.
- `cv-history` staff `/cv-review/[id]`, heading `History`, timeline "CV history": each event with the actor and the time. With #619 fixed, the prefill upload is an event with its actor (player, or guardian as "<name> (Guardian)").
- `cv-staff-uploaded` staff see the newest uploaded CV (file name and time) on the review page.

## How to get to it (user POV)

- Player: Home "Window ready" list, item "Your CV", then the CV step. It is reachable after the steps before it (Agreement and payment, then Player details).
- Guardian: the same pages with the child selected (`/parent`, then the child).
- Staff: sidebar `CV Review` (`/cv-review`), then the player. Also `/players/<id>`, CV tab.

## Driving it with Playwright

Preconditions:

- A player whose CV step is open. A funds-received seed player shows "Your CV · To do" on Home (seen 2026-12-17 with `player:funds_received`), but "Player details" comes first.
- A one-page PDF with a text layer. `fxp-guardian-messaging-verify/verify.mjs` builds one (`textPdf`).
- For the guardian path: a guardian linked to the player. Locally none is seeded. On staging, `fxp-guardian-messaging-verify` makes `e606verify` guardians.

- **Start (cv-start).** `open({ as: "player:funds_received", width: 390 })`, `goto("/player/home")`, `settle`. Follow `Continue: …` to the CV step. The group "How do you want to start your CV?" is visible.
- **Upload (cv-prefill).** Choose "Upload my CV". Use `page.setInputFiles` on the dropzone's file input with the PDF. The form opens, and the fields read from the PDF are filled.
- **History (cv-history).** As admin at 1280, open `/cv-review`, then the player's row. In `getByRole("list", { name: "CV history" })` (or the timeline with that label), an event for the upload names the player (or "<name> (Guardian)" when a guardian uploaded). Capture it.
- **Second view.** Reload the review page and check the same event. Then run `SELECT from_status, to_status, actor_account_id, created_at FROM player_cv_events WHERE contact_id = <the player's contact id> ORDER BY created_at DESC`. The history timeline reads this table.
- **Proof.** Captures of the start choice, the prefilled form and the staff history, plus the SELECT.

- **AI reading (cv-ai).** `walks/cv-ai.mjs` drives the switch, the upload and the CV sent before the call, with a stub model in the same file (its header has the launch command). Workers AI has no local version, and no walk may call a real model. `--serve` keeps only the stub up, for a check by hand.

Status: unproven. The handles come from `cv-answers-form.tsx`, `cv-card.tsx` and `cv-review-detail.tsx`.

## Gotchas

- A scanned PDF (no text layer) is refused. Use a generated text PDF.
- The portal makes no CV PDF (issue #695). The admin reaches the CV Generator by the `?cv=` link on CV Review (Copy, Open); the check reads the link and never opens it. Steps that make the final CV PDF are "not checked: external".
- `cv-history` before #619: the upload has no event, and the CV moves around it name the actor. If the upload event is missing, that is the bug, not a missing precondition.
- The guardian path needs `x-fxp-child` and the child cookie. Drive it through the guardian's own pages, never by setting headers.
