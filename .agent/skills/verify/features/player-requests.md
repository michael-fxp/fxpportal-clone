# Player requests

Admins and Recruitment staff answer the players' opportunity requests on the Player requests tab of Opportunities. They filter the list, open a request, send it to the club, or mark it Not a fit with a note that only staff can read (#862).

## Sub-features

- `req-tabs` the tablist "Opportunities sections" with Opportunities log, Player requests and From partners, each with a live count. The tab, the filters and the open request are in the address.
- `req-table` the list opens on Needs action (status Requested), the longest wait first. Stage chips, Source, Country, search and pages of 25, 50 or 100. A wait of 48 hours or more is red.
- `req-level` the Fit column and the preview show a level range (#844) as "Entry Semi Pro to Semi Pro". The verdict is for its upper end.
- `req-preview` a click on a row, or `?request=<id>`, opens the request: fit facts, locks, CV and video links, and the history with the internal notes.
- `req-not-a-fit` Not a fit always asks first. The question shows the strike count, has an optional internal note, and puts the first focus on Cancel. The third strike is a red warning.
- `req-refusals` Send to club is refused for an unpaid player, a completed player and an archived opportunity. A closed opportunity asks first. A closed request has no action.
- `req-bells` a new request and a player's answer ring for active Admins and Recruitment staff. The notice opens the request. A partner's notice opens From partners.
- `req-counts` the sidebar count is the unanswered requests plus the undecided partner submissions. The Dashboard has a Requests card and a Needs Attention line for each unanswered request.

## How to get to it (user POV)

- Staff: sidebar `Opportunities` (`/opportunities`), then the tab Player requests. Also the bell, the Dashboard's Requests card and its Needs Attention lines.
- The same actions are on `/players/<id>`, card "Opportunity requests". For an admin it is in Overview, Market & Opportunities (`?open=requests` opens that section).

## Driving it with Playwright

Preconditions: a server from `launch.mjs`. The walk adds its own data by SQL (prefix `verify862`) and removes it.

- **All sub-features.** Run `walks/player-requests.mjs`. It takes about 1 minute on a warm server and prints one PASS or FAIL line for each expectation, with the criterion's number. `--only=start,previews` runs only those parts (start, table, previews, dashboard, phone, decide, refusals, bells).
- **By hand.** `getByRole("tab", { name: /^Player requests/ })`, then `getByRole("button", { name: /^More actions for/ })` in a row and `getByRole("menuitem", { name: "Not a fit" })`. The question is an `alertdialog` with the field "Internal note".
- **Second view.** `SELECT status FROM opportunity_requests` and `SELECT status, note FROM opportunity_request_decisions`.

Status: proven locally on 2026-12-29 with its walk.

## Gotchas

- Do not run `wrangler d1 execute` while the pages save. A second process on the local D1 can make the server's own write fail ("Failed to get session commit token"). The walk reads the SQLite file read only.
- `/players/<id>` needs GHL, except for a contact whose id starts with `skipped-` and that has a registration.
- An open dialog hides the page behind it from roles. Use `includeHidden` to find the tabs then.
- The preview reads the CV, video, Transfermarkt link and fit from the player's own contact: the login link's, or a registration's contact with the account's email. Give a test contact that email, or the preview is empty. An anonymised player shows none of them.
