# Player opportunities

A live player opens Opportunities to see the clubs' roles that fit them, request a role, and answer a club's response. When staff match an opportunity to the player, it shows "Matched for you" and must be answered in a reply window. Answering Not interested on a matched opportunity opens a decline step.

## Sub-features

- `opps-tabs` the tablist "Opportunities" with the tabs `Fits me`, `All` and `Requested`. Only the first card of a tab is open; the other cards show `View <title>`.
- `opps-matched-tag` a matched card is tagged "Matched for you", also when it is collapsed on the All tab (#628 item 3).
- `opps-answer-now` the warning banner (title "Matched for you", "Waiting for your answer" or "A club responded") has an "Answer now" link button. It switches to Requested and has a plain link style, with no grey button background (#628 item 1).
- `opps-requested-card` on the Requested tab the card title and the badge "Waiting for your answer" wrap inside the card at 390 px (#628 item 2).
- `opps-respond` the Respond card has a countdown and the buttons `Interested` and `Not interested`.
- `opps-guide` the region "Check before you request" above the roles on Fits me and All, with the team's video when an admin has set its link in Settings, "Opportunity video" (#825). The video is a button "Play video: How to request an opportunity": before the press there is no `video` element and no request to its host. Watching gates nothing.
- `opps-migrated` an active migrated GHL player (no portal registration) is matched from their own GHL contact and CV answers, and can request with a GHL CV link (#876). Player Detail lists what matching lacks.
- `opps-decline-step` Not interested on a matched opportunity opens the region "Decline a matched opportunity": "Tell us why" (a reason radio group and a required note) or "Decline anyway".

## How to get to it (user POV)

- Player bottom navigation, then Opportunities, or `/player/opportunities`. A Home card links there once the player is live.
- Staff side, to set it up: sidebar `Opportunities` (`/opportunities`, "Add opportunity"; on the tab Player requests, the actions "Send to club" and "Club responded"). On the player's page `/players/[id]`, the card "Match to player".

## Driving it with Playwright

Preconditions:

- A live player who can request (no lock or pause), at least two open opportunities that fit them, one of them matched by staff and marked Club responded.
- Locally none of this is seeded. The payment-flow seed players are not live, and `/player/opportunities` redirects them to `/player/home` (seen 2026-12-17 with `player:funds_received`). On staging, use a prefixed test player made from the payment-flow seed shapes, as `fxp-guardian-messaging-verify` does. Its live state, level, position, passport and age must fit an open opportunity.

- **Set up (staff, 1280).** On `/opportunities`, use "Add opportunity" (or pick an open one). On `/players/<id>`, use "Match to player". Then, on `/opportunities?tab=requests`, open the request and use "Send to club" and then "Club responded". After each, the notice "Marked … The player was notified." shows under the buttons.
- **Banner (opps-answer-now).** `open({ ..., width: 390 })`, `goto("/player/opportunities")`, `settle`. The alert with the title "Matched for you" is visible. Get the link with `getByRole("button", { name: "Answer now" })` and check it with `evaluate(el => getComputedStyle(el).backgroundColor)`: it is transparent, not grey. Capture it.
- **Collapsed tag (opps-matched-tag).** Click `getByRole("tab", { name: "All" })`. The second matched card is collapsed (it has the button `View <title>`) and still shows "Matched for you". Capture it.
- **Requested card (opps-requested-card).** Click `getByRole("tab", { name: "Requested" })`. In `getByRole("group", { name: "Requested" })`, the card `getByRole("article", { name: <title> })` shows "Waiting for your answer". Check with `evaluate` that the badge's `getBoundingClientRect().right` is at most the card's right edge, and that `document.documentElement.scrollWidth` is 390 (no horizontal scroll). Capture it.
- **Decline step (opps-decline-step).** Click `Not interested`. The region `Decline a matched opportunity` opens. Choose a reason radio button, fill the note, and submit. A confirmation (`DECLINE_DONE`) replaces it. Then the staff `/players/<id>` record card lists the decline.
- **Guidance and video (opps-guide).** Run `walks/opportunity-guide.mjs`. It makes a seed player live by SQL, so it needs no staff setup, and covers the text, the link in Settings (refused, saved, a file that does not load, removed), who may change it, a request without watching, and playback. Needs `ffmpeg`.
- **Migrated GHL players (opps-migrated).** Launch with a loopback GHL stub address, `GHL_STUB_BASE=http://127.0.0.1:4987 mise exec node@22.13.0 -- node $S/launch.mjs --port 3176`, then run `walks/ghl-player-matching.mjs`. The walk serves the stub itself, seeds `verify876` accounts, opportunities and CV answers by SQL, and deletes them at the end (`--keep` leaves them). It covers Home, Fits me, the request, the locks, the staff request page, the sync (a value GHL no longer has, a flow-2 player, a slow earlier read), the refresh and Player Detail. A request to any other GHL address is not possible in no-key mode.
- **Proof.** Capture each step at 390 px at 2x. On staging, blur staff tables.

Status: `opps-guide` proven locally on 2026-12-27 and `opps-migrated` on 2026-12-29, each with its walk. The rest is unproven: the handles come from `player-opportunities.tsx` and the design-system `opportunities.tsx`.

## Gotchas

- The seed players are not live, so the redirect to `/player/home` is a missing precondition, not a bug. Report it as such.
- The reply window is 48 hours by default (Settings). When it is over, `Not interested` is disabled.
- A lock (unpaid balance, overdue second payment) or a pause hides requesting on Fits me and All, but the Requested tab still shows.
- A desk width does not prove a 390 px layout bug. Check `scrollWidth` as well as the screenshot.
