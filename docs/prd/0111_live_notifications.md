# Plan: Live notifications with a chime, and notifications that open the Video Modal

Status: 0.3.133, not merged (branch `feat/live-notifications`).

The contract is GitHub issue #139 (Spec, Acceptance criteria, Decisions 1 to 4). This file records what was built.

## As built

- Design system: `Toast` has an `info` tone (bell icon, polite live region, 4 s). Story and test.
- D1: migration `0041_notification_sound.sql`, `account.notification_sound INTEGER NOT NULL DEFAULT 1`.
- Server: `listNotifications` reads items, unread count and `sound` in one `batch` (one snapshot). `readNotificationSound` / `saveNotificationSound`. `POST /api/notifications/settings` (strict `{ sound: boolean }`, `withOwnNotifications` gate, answers `{ sound }`). `videoNoticeStatements` writes `/video?video=<id>` (admins) and `/video/editing?video=<id>` (editor); player rows keep `/player/home?step=video`; old rows keep their `href`.
- Client rules: `src/lib/notice-alerts.ts`, no React. `detectNew` (first load seeds, mark-read reload adds read IDs only), `alertText` ("<title> and N more"), `NoticeFeed` (sequence numbers, mark-read barrier with the silent post-write GET, hidden-tab deferral and held responses, coalesced retries 5/15/30 s then 30 s, sound floor after a Settings change).
- Bell: polls every 30 s while visible; one `info` toast and at most one chime (`public/sounds/notification.mp3`, original, CC0, see `public/sounds/LICENSE.md`) per check; a rejected `play()` is ignored. Mark all as read no longer sets local read state; the sequenced reload does. A failed item mark-read reloads. The change event is sent only after an OK answer.
- Settings: "Notifications" card with "Play a sound", only for accounts with notifications; initial value read server-side; one save at a time; failure reverts with an error; success dispatches `fxp:notification-sound`.
- Boards: `useBoard` has a request sequence (`committed`, `latest()`); `load()` still returns a boolean. `useVideoLink` opens `?video=` once on the board, refreshes once per link attempt when it is not, and removes `video` (`router.replace`) on a miss, on close, and when the linked card leaves. Back and Forward follow the parameter.
- Tests: `tests/notice-feed.test.ts` (detection, sequence, barrier, held poll, retries, hidden tab, sound), `tests/notifications.test.ts` (hrefs per audience, settings route), `tests/toast.test.tsx` (DS). Playwright `e2e/76-video-boards.spec.ts` "issue #139" cases, loopback only, all requests stubbed with `page.route`; the editor and player sign-ins in `e2e/auth.setup.ts` are loopback only.

## Deviations

- The player e2e case needs a local player fixture (`FUTXPERFORM_PLAYER_EMAIL`, `pnpm video:player`); it skips without it and was not run for this build.
