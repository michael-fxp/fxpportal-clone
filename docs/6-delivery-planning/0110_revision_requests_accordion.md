# Plan: Revision requests as an accordion on the player's video

Status: 0.3.130, not merged (branch `feat/138-revision-requests-accordion`).

The contract is GitHub issue #138 (Spec, Acceptance criteria, Decisions 1 to 4). This file records what was built.

## As built

- Design system: `Accordion`, `AccordionItem`, `AccordionTrigger` (with an optional `meta` on the right and the `chevron` icon) and `AccordionContent`. `ui/accordion.tsx` wraps the `radix-ui` package like `ui/collapsible.tsx`; `components/accordion.tsx` adds the classes. CSS `styles/accordion.css`: the shared `--ds-rule` line between items, a `--focus` ring, DS spacing; below 480 px the date wraps under the title. Preview section "Accordion"; markup tests `tests/accordion.test.tsx`.
- Data: `readPlayerVideo(database, contactId, playerId)` adds `revisions: PlayerRevision[]` (`number`, `requestedAt`, `note`, `clips: { title, url }[]`, `state`). Pure helper `playerRevisions` in `server/videos.ts`. Requests are the player's own `player_review` to `revision` moves, ordered `created_at, rowid`. Clips are this video's `kind = 'clip'` files whose ID starts with `<event ID>:clip-`. State: approved (newest request and video `done`), returned (a later move into `player_review`), else with the editor. Only real moves count (`from_status IS NOT to_status`). No migration.
- API: `GET /api/player/video` sends `revisions` inside `video`, with the signed-in player's account as `playerId`.
- UI: `RevisionHistory` in `PlayerVideoDetail` (Home video step and board modal), above the approve and request form. Shown only with 1 or more requests; `type="multiple"`, all closed. Header "Revision N of 3" with `longDate` (UTC calendar date). Open: the note as plain text (`white-space: pre-wrap`), the clips (title or "Clip N", "Open clip" link in a new tab), the status badge. The "N of 3 used" line and `RevisionForm` are unchanged.
- Tests: `tests/player-revisions.test.ts` (order with equal `created_at`, exact clip prefix, state across cycles, same-status rows ignored, player-only notes); `tests/player-video-api.test.ts` (JSON privacy through the real route); `tests/player-video-ui.test.ts` (markup); `e2e/99-revision-requests.spec.ts` (Playwright DOM: open and close independently, Enter and Space, `aria-expanded` and `aria-controls`/`aria-labelledby`, closed panel not focusable, clip link opens, 390 px without overflow). The e2e test replaces the `GET /api/player/video` answer in the browser, so it writes nothing; it needs `FUTXPERFORM_PLAYER_EMAIL` and `FUTXPERFORM_PLAYER_PASSWORD` and runs against a local or deployed portal (`FUTXPERFORM_PORTAL_URL`); `pnpm run check` runs only the unit and markup tests.

## Deviations

- `readPlayerVideo` now takes the player's account ID as a third argument, to keep only the player's own requests. The seed's `revision` events (actor `seed`) therefore do not show as requests.
