# Staff Messages inbox

Staff open Messages to see one row for each player thread (and group). The row shows the player's name, a `Player` or `Guardian` badge for whoever wrote the newest message (#604), and a `Payment pending` tag while the payment gate still holds that player (#438). The name must stay readable when the badge and the tag are both there (#618).

## Sub-features

- `inbox-list` the list "Conversations" (an Announcements row first), with the searchbox "Search conversations" and the button "New message".
- `inbox-row-badge` the row badge follows the newest message: Player, Guardian, or no badge when staff wrote it.
- `inbox-row-pending` the row has the tag "Payment pending" (`.ds-thread-list__meta`) while the player's pages are gated.
- `inbox-row-name` with the badge and the tag both present, `.ds-thread-list__name` keeps a visible width (at least a few characters plus an ellipsis) at 1280 px (#618).
- `inbox-thread` opening a row shows the thread in the region "Conversation", with "Sent from: payment screen" on a message sent from the payment help.

## How to get to it (user POV)

- Staff sidebar `Messages`, or `/messages`. A thread is at `/messages/<accountId>`. (Issue #618 says `/dashboard/messages`. That path does not exist; the route is `/messages`.)
- Player side, to make the row: the gated payment screen's "Message the team" link, or `/player/messages/team`.

## Driving it with Playwright

Preconditions:

- `support_messaging` is on. No UI switches it. Locally, run `INSERT INTO portal_settings (key, value, updated_at) VALUES ('support_messaging','on',datetime('now')) ON CONFLICT(key) DO UPDATE SET value='on'`, and delete the row afterwards.
- A gated player sends a message. Locally, use `player:awaiting_payment`: their pages are held on the payment screen.

- **Player message.** `open({ as: "player:awaiting_payment", width: 390 })`, `goto("/player/messages/team")`. Fill the composer `getByRole("textbox", { name: "Message to the FXP team" })` with a long name-free text and send. The message shows in the thread.
- **Inbox row (inbox-row-pending, inbox-row-badge).** `open({ as: "admin", width: 1280 })`, `goto("/messages")`, `settle`. In `getByRole("list", { name: "Conversations" })`, the row of "Pay awaiting payment" (the seed name) shows `Player` and `Payment pending`.
- **Name visible (inbox-row-name).** Run `row.locator(".ds-thread-list__name").evaluate(el => ({ width: el.getBoundingClientRect().width, text: el.textContent }))`. The width is more than 40 px and the text is the player's name. Capture the list at 1280 at 2x, and also at a narrow desk width such as 1024 if the fix is about squeezing.
- **Thread.** Click the row. The region `Conversation` shows the message.
- **Proof.** The two captures, the measured width in the walk output, and a reload that shows the same row.

Status: view proven (2026-12-17: `/messages` as admin at 1280 shows the Conversations list with only Announcements on a fresh DB). The player message and the row checks are unproven.

## Gotchas

- On a fresh local DB the list has only Announcements. An empty list proves nothing about rows.
- The player composer label comes from `components/messages.tsx`. The team thread page may wrap it differently, so confirm the label from the ARIA snapshot before you rely on it.
- Staging holds real threads. Blur `.ds-thread-list li` except your prefixed test player, or capture only that row with `locator.screenshot()`.
- `/messages` logs a React hydration-mismatch console error on load. It was present before this work.
- The staff nudge email for a waiting player message runs on the 15-minute cron. This map does not check it.
