# Plan: Player Detail page (`/players/<id>`)

Status: built, not deployed (4 Nov 2026, portal 0.3.10 after the QA fix round); decisions made (see **Decisions**). See **As built**. Branch `feat/68-player_detail_page`.

Admins click a player's name in the Players table and get one page about that player: profile header, 7 tabs, and a full Overview (Player Information, Next Action, Recent Activity), styled after the reference screenshot. Today the name is plain text and there is no per-player page for admins.

## Current state

- Players table: `apps/portal/src/components/players-page.tsx`, column `Player name` (~line 57) renders `<strong>{row.name}</strong>` (with a pause-reason `Tooltip` on the Paused tab). Actions column = `ActionMenu` from `playerMenuItems` (plan 0044). Rows keyed by GHL contact id.
- Page `/players` and `api/players/route.ts`: admin-only (plans 0064, 0065); others redirect to `/forbidden` / get 403.
- GHL: `src/server/ghl.ts` `getPlayerState(config, contactId)` (~line 156) does `GET /contacts/:id` + contact-type check; `mapPlayer` (in `src/lib/players.ts`) gives name, age, window, passportRegion, passportCountry[], positions[], preferredCountries[], club, partners[], cvUrl, videoUrl, tmUrl, programStatus. No DOB/email/phone in the mapped `Player`.
- D1 (by GHL contact id, only for players onboarded through the portal): `onboarding_submissions` (`ghl_contact_id`, created date, `submitted_by` closer, `answers_json`, status), `onboarding_decisions`, `payments` + `payment_installments` (`server/payments*.ts`, `remainingBalance()`), `player_pause` (`contact_id`). Pre-portal players have none of these.
- Breadcrumbs: `src/lib/nav.ts` `breadcrumbsFor` knows `/players` only.
- Closer player page `/closers/[id]` (submission id, plan 0053) has the "Back to …" link pattern (`closer-player-view.tsx`) and `payments-card.tsx`.
- Design system (`@fxp/design-system`): `Tabs` (navigation.tsx), `Avatar` (people.tsx, `lg`, initials), `ProfileSummary`, `MetaItem`, `ActivityList`, `DecisionHistory`, `Card`/`CardHeader`, `ReviewSections`, `StatusBadge`, `Item`, `Button`, `ActionMenu`, `Tooltip`, `useToast`. No timeline-with-status component; no detail-page header.

## Scope

In:
- Page `/players/[id]` (GHL contact id), admin-only; API `GET /api/players/[id]`, admin-only.
- Name in the Players table becomes a link; "View details" item in the Actions menu.
- Header: avatar, name, position, age, nationality flag + passport region, pathway, Program Status badge, Send Message and Edit buttons (both disabled, "Coming soon" tooltip), back link "Back to Players".
- Tabs: Overview, Assets, Opportunities, Activity, Documents, Social Media, Payments. Overview full; Assets, Opportunities, Activity, Payments with light real content; Documents and Social Media "Coming soon".
- Overview: Player Information, Next Action, Recent Activity.
- Two new design-system pieces with story + test: `DetailHeader` (profile header) and `Timeline` (dated rows with status dot, description, relative time).
- Responsive 1440px and 390px, light and dark.

Out: sidebar/top bar changes (Requests/Partners/Messages stay "Soon"); any GHL write or email from this page; real messaging, profile edit-save, highlight upload/review; real Documents/Social Media data; `/closers/[id]` and `/approvals/[id]`; closer/staff access; new D1 tables or migrations; changes to the payment-link flow of plan 0067 (read only); plan 0052; production deploy.

## Approach

- **Route + access:** `apps/portal/src/app/(app)/players/[id]/page.tsx`, server component, same admin check as `/players` (non-admin -> redirect `/forbidden`). Unknown id or wrong contact type -> Next `notFound()`.
- **API:** `apps/portal/src/app/api/players/[id]/route.ts`, GET only, same auth as `api/players/route.ts` (401 signed out, 403 closer/staff/player), `Cache-Control: no-store`, 404 when missing. Allowed under `GHL_READ_ONLY`.
- **GHL read:** `getPlayer(config, contactId)` in `ghl.ts`: shares the fetch + type check with `getPlayerState`, returns `mapPlayerDetail(contact, defs)` = `mapPlayer` + `dateOfBirth`, `email`, `phone`. Pure mapping in `lib/players.ts`.
- **Composition:** `src/server/player-detail.ts` `getPlayerDetail(contactId)` -> `{ player, submission?, closer?, payment?, pause?, decisions[], activity[], nextAction }`. Joins D1 by GHL contact id; never uses submission id as the page key (`/closers/[id]`, `/approvals/[id]` stay submission-keyed). Pure helpers (`pathwayLabel`, `paymentStatusLabel`, `activityFrom`, `nextActionFor`) in `src/lib/player-detail.ts`, unit-tested.
- **Field rules:** pathway from window (Single -> "1-Window", Double -> "2-Window"); age and "Feb 14, 2002 (24)" from DOB; position = positions joined ("Striker (ST)"); passport = passportRegion; nationality flag = first passportCountry (emoji flag from ISO code); target markets = preferredCountries; payment status from `payments` + `remainingBalance()` ("Paid in full", "Deposit paid", "Awaiting payment", "No payment record"); assigned staff = closer from `submitted_by` with `Avatar sm`. Missing value -> muted "Not recorded" (current location always, until a source exists). Avatar = initials (`Avatar lg`); no photo source exists.
- **Tabs:** `Tabs` with `?tab=<key>` in the URL (deep-linkable, back button works), default `overview`. On 390px the tab bar scrolls horizontally.
- **Layout:** header row (`DetailHeader`: avatar, name, meta lines, actions slot); below, Overview grid: Player Information (`Card`, two-column label/value list; one column on mobile) left, Next Action (`Item tone="warning"` + `Button`) right; Recent Activity (`Timeline`) full width. Stacks to one column under the existing tablet breakpoint.
- **Table link:** `next/link` to `/players/<contactId>` on the name, same tab, keeps the Paused tooltip. `playerMenuItems` gets "View details" first. Workflow actions (pause, complete, etc.) stay in the table menu only; the page shows status, does not change it.
- **Breadcrumbs:** `/players/<id>` -> `Dashboard › Players › <player name>` (fallback "Player" if name not yet known). Sidebar marks Players current.
- **Icons:** add `pencil-simple`, `paper-plane-tilt`, `flag` (and any others used) to `icons.tsx`; render with `<Icon>`.
- **Sample data:** realistic fixtures (James T. as in the screenshot) live only in the design-system stories, unit tests and the local GHL mock; the live page shows no sample data.
- **Tests:** `tests/player-detail-api.test.ts` (401; 403 closer, staff, player; 404 missing and wrong type; 200 shape, no-store); `tests/player-detail.test.ts` (mapping, pathway, payment label, next action, activity order, pre-portal player with no D1 rows); markup test for the page; `players-menu.test.ts` (View details); `player-access.test.ts` (page redirect); `dashboard.test.ts` (breadcrumb); design-system tests for `DetailHeader`, `Timeline`; e2e `80-players.spec.ts` read-only step (click name -> detail, tabs switch, back link).
- **Recent Activity:** real D1 events only (`activityFrom`): submitted, approved/rejected (`onboarding_decisions`), payment link sent, payments/installments paid, paused/resumed (`player_pause`); newest first. Overview shows the latest few; Activity tab shows all.
- **Next Action:** `nextActionFor` derived from state, first match: pending approval -> "Review in Approvals" (link `/approvals/<submission id>`); awaiting payment; missing CV or video; else "No pending action".
- **Other tabs:** Assets = CV, video, Transfermarkt links (missing -> "Not recorded"); Opportunities = partners list; Activity = full `Timeline`; Payments = read-only `payments-card.tsx`; Documents and Social Media = "Coming soon" empty state.
- **Header buttons:** Send Message and Edit rendered disabled with a "Coming soon" `Tooltip`, like Messages in the sidebar; no handler.
- **Docs:** portal README "Players" section, `PLAN_STATUS.md`, portal version bump (0.3.8 -> 0.3.9 or next free).

## Risks

- Pre-portal GHL players have no D1 rows: page must render with GHL data only. Mitigation: test fixture with no submission; every D1 section has an empty state.
- Showing invented data (payment, staff, activity) on a real player could mislead admins. Mitigation: decided real data only; missing shows "Not recorded"; no sample data on the live page.
- Mixing GHL contact id and submission id. Mitigation: page/API keyed by contact id only; links to approvals use the submission id from the joined row.
- GHL latency on each open (two calls: contact + field defs). Mitigation: reuse the cached `getFieldDefs`; server-render once.
- Plan 0067 (built, not deployed) also touches payments. Mitigation: read through existing `payments*.ts` exports only; no schema or flow change; rebase after 0067 merges.
- Seven tabs on 390px. Mitigation: horizontal scroll tab bar, checked in the browser.

## Todo

- [x] `lib/players.ts`: `mapPlayerDetail` (DOB, email, phone); `ghl.ts`: `getPlayer` sharing the type check with `getPlayerState`.
- [x] `lib/player-detail.ts` pure helpers + `server/player-detail.ts` composition (GHL + D1).
- [x] `api/players/[id]/route.ts` (GET, admin, no-store, 404).
- [x] Design system: `DetailHeader`, `Timeline` with stories + tests; icons in `icons.tsx`.
- [x] Page `(app)/players/[id]/page.tsx` + client component `player-detail.tsx`: header, tabs with `?tab=`, Overview, Assets, Opportunities, Activity, Payments light real content; Documents, Social Media "Coming soon".
- [x] Header Send Message + Edit disabled with "Coming soon" tooltip; Next Action derived from state; Recent Activity from real D1 events.
- [x] Players table: name link; "View details" menu item.
- [x] `nav.ts` breadcrumb.
- [x] Tests and e2e as listed; README; version bump; `PLAN_STATUS.md`; `pnpm run check`.
- [ ] Browser check with `fxp-verify-behavior` (1440 and 390, light and dark): QA.

## Acceptance

1. As admin on `/players`, each player name is a link; clicking it opens `/players/<id>` in the same tab. The Paused tab still shows the pause reason on hover.
2. The row Actions menu has "View details", which opens the same page.
3. The page keeps the usual sidebar and top bar unchanged; Players is marked current; breadcrumb reads Dashboard › Players › <name>; "Back to Players" returns to `/players`.
4. Header shows avatar (initials), name, position, age, nationality flag with passport region, pathway ("1-Window Pathway" for a Single-window player), Program Status badge, and the Send Message and Edit buttons, both disabled with a "Coming soon" tooltip.
5. Seven tabs in this order: Overview, Assets, Opportunities, Activity, Documents, Social Media, Payments. Clicking a tab changes the URL `?tab=`; reloading keeps it; Overview is the default.
6. Overview > Player Information lists Date of Birth (with age), Position, Passport, Current Location, Pathway, Payment Status, Assigned Staff (with avatar), Target Markets; values match the player's GHL record and D1 data; a missing value shows a muted "Not recorded", never blank, "undefined" or sample data.
7. Overview > Next Action shows one task derived from state (pending approval -> Review in Approvals; awaiting payment; missing CV or video) with a button, or "No pending action".
8. Overview > Recent Activity shows dated rows (newest first) with a description, status dot and relative time, from real D1 events only (submitted, approved/rejected, payment link sent, payments, paused/resumed); a player with none shows "No recent activity."
9. A player who exists in GHL but was never onboarded through the portal opens without error; D1-backed fields show their empty state.
10. `/players/<unknown id>` shows the not-found page; `GET /api/players/<unknown id>` returns 404.
11. A closer, staff member or player opening `/players/<id>` is sent to `/forbidden`; `GET /api/players/<id>` returns 401 signed out and 403 for those roles.
12. Opening the page sends no email and changes nothing in GHL or D1 (no write requests in the network log).
13. At 390px wide: header stacks, tab bar scrolls sideways, Player Information is one column, Next Action sits below it, no horizontal page scroll. Light and dark mode both readable.
14. `/closers/<id>`, `/approvals/<id>` and the payment-link flow behave as before.

## As built

Built 4 Nov 2026 on `feat/68-player_detail_page` (portal **0.3.9**), from `origin/main`. Nothing deployed, no migration, GHL never touched (tests mock `fetch`; the API test uses a loopback stub), no email. `pnpm run check`: portal 396 tests, portal-search-engine 70, welcome-pdf 32, design-system 105, all green.

- **GHL:** `mapPlayerDetail` (`lib/players.ts`: `mapPlayer` plus `dateOfBirth`, `email`, `phone`, `programStatus` and `list`, the Players list the contact is in by the same rules as `tabFilters`); `getPlayer` in `server/ghl.ts` shares one private read and type check with `getPlayerState`.
- **Composition:** `server/player-detail.ts` `getPlayerDetail(config, database, contactId)`; pure helpers in `lib/player-detail.ts` (`pathwayLabel`, `positionLabel`, `birthLabel`, `flagEmoji`, `programBadge`, `paymentStatusLabel`, `activityFrom`, `nextActionFor`, `relativeTime`). The page key is the contact ID only; the Approvals link uses the joined submission ID.
- **API** `GET /api/players/[id]` and **page** `(app)/players/[id]/page.tsx` (server render, `notFound()` for an unknown ID, an error alert with Back to Players when GHL fails) with the client `components/player-detail.tsx` (`PlayerDetailView` is hook-free for the markup tests; `PlayerDetail` keeps the tab in `?tab=` with `history.pushState`, so switching tabs does not reload GHL).
- **Design system:** `DetailHeader` + `DetailHeaderMeta`, `Timeline`, `Tabs variant="underline"`, `detail.css` (header band tokens `--hero-*` with dark values), icons `arrow-left`, `arrow-right`, `flag`; story `stories/detail.stories.tsx`, test `tests/detail.test.tsx`.
- **Players table:** name is a `next/link` (`playerHref`), "View details" is the first menu item. **Breadcrumb:** `breadcrumbsFor(path, role, title)`; the page names it through `useCrumbTitle` (`components/crumb-title.tsx`, a context in `PortalShell`), "Player" until then.
- **Payments tab:** `PaymentsCard` got a read-only `variant="view"` (no Add, Propose, Edit price, Verify, Reverse or Approve; no Actions column). The existing `full` and `review` variants are unchanged.
- **Tests:** `tests/player-detail.test.ts` (helpers, mapping, `getPlayer`, composition on a local D1 incl. a pre-portal player), `tests/player-detail-api.test.ts` (401; 403 closer, staff, player; 404 missing, wrong type, malformed; 200 shape; no-store; GET-only GHL calls), `tests/player-detail-ui.test.ts` (markup), `players-menu.test.ts`, `player-access.test.ts` (route scan includes the new route; page rule), `dashboard.test.ts` (breadcrumb); e2e `80-players.spec.ts` (two read-only tests; menu list now starts with View details).

Decided while building (small, within the plan):

- **Registrations by email too.** A registration gets its `ghl_contact_id` only on approval, so a contact-ID-only join would never see a registration that is pending approval or awaiting payment, and the first Next Action could not trigger. The join also takes registrations with no contact ID whose player email equals the GHL contact's email. Linked rows of other contacts are never included.
- **Payment status** is computed from the payments ledger (verified payments against the live price, `summarize`), not from the closer-typed amounts that `remainingBalance()` reads: "Deposit paid" means some money is verified; a reported but unverified payment still reads "Awaiting payment".
- **Status badge** shows the Players list the contact is in (Active, Completed, Paused, Onboarding), from tags and Program Status as the table tabs define them; a contact in no list shows its Program Status or "Not in a list".
- **Activity** has no installment events: installments are a schedule, not payments (a payment covering one is already the "Payment … verified" event). Price edits are not events.
- **Relative times** use the request time passed from the server, so server and browser render the same text; dates are shown in the business time zone (Asia/Manila), date of birth in UTC.
- **Sample data:** there is no local GHL mock in the repo, so the "James T." fixtures live in the stories and the unit tests only.

QA fix round (4 Nov 2026, portal **0.3.10**). `pnpm run check`: portal 397, portal-search-engine 70, welcome-pdf 32, design-system 105, all green.

- **Bug 1, unknown ID:** GHL answers 400 (not 404) for a contact ID it does not know, so the page showed the error alert and the API answered 502. `getPlayer` now treats GHL's 400 on `GET /contacts/:id` as not found (`playerContact(…, badRequestIsMissing)`); `getPlayerState` (pause and resume) keeps its behaviour. Tests: `getPlayer` unit test, API test asks a 400 ID and gets 404.
- **Bug 2, Paused tooltip placement:** not changed. `Tooltip` and its wrapper are unchanged from `main` and position from the wrapper, so the `<strong>` to `<a>` swap cannot move it. The likely cause is the CSS blur filter QA puts on player data before screenshots: a `filter` on an ancestor makes the tooltip's `position: fixed` relative to that ancestor.
- **Bug 3, nationality flag:** `countryCode` also maps common nationality words ("Canadian", "South African", "Filipino") to the country, so the flag shows. Unit test added.
- **Bug 4, layout:** the dark header band runs straight into the tab panel, whose rounded top overlaps the band's bottom edge (one panel, no gap), as in the reference. The status badge sits at the end of the position and age line instead of its own row. Checked at 1200px light and dark and at 390px.
- **Push from a worktree:** `tests/env-files.test.ts` failed only inside the pre-push hook of a linked worktree (git sets `GIT_DIR` for hooks, so `rev-parse --show-toplevel` answered `apps/portal`). Its git calls now drop the inherited `GIT_*` variables. The design-system package has no `tsx` of its own, so in this worktree the check ran with the portal's `tsx` on `PATH`.

Gate 3 change round (4 Nov 2026, portal **0.3.11**), asked by the human at the merge gate.

- **Separate header card:** the header (avatar, name, position, age, status, flag, passport, pathway, actions) is its own card again, with the normal 16px gap before the tab card; the joined look from the QA fix round (overlap, square bottom corners) is removed. Both cards keep 20px corners and their borders.
- **Back to Players above the cards:** the link left the header and sits above it in a `page-title` with the `back-link` class and the `left` icon, the same markup as Onboarding (and the page's own error state). Unit test checks it is outside the header.

## Decisions

| # | Question | Decision |
|---|----------|----------|
| 1 | Data shown on the live page | Real GHL/D1 values where they exist, else muted "Not recorded"; sample data only in stories, tests and local mock |
| 2 | Recent Activity source | Real D1 events: submitted, approved/rejected, payment link sent, payments, paused/resumed |
| 3 | Next Action | Derived from state: pending approval -> Review in Approvals; awaiting payment; missing CV or video; else "No pending action" |
| 4 | Six other tabs | Light real content: Assets, Opportunities, Activity, Payments; Documents and Social Media "Coming soon" |
| 5 | Send Message button | Disabled with "Coming soon" tooltip |
| 6 | Edit button | Disabled with "Coming soon" tooltip |

## To confirm

None; all answered.
