# Player portal management (Players page)

Status: phase 1 (read-only) implemented and checked against live GHL data and in a signed-in browser. Phase 2 (writes) partly done: complete, pause, unpause and renew are implemented (0016; tested with mocked GHL only, not yet run against a live contact). Window and Partners edits are not started and render disabled. The public onboarding form (0017) no longer creates GHL contacts on submit (0018): when a submission is approved the portal looks the contact up by player email, then guardian email, updates the match or creates a contact when there is none (0025; GHL's upsert is not used), tags it `pro_pathway`, and it shows in the Onboarding tab once its type is Customer (see 0017, 0018 and 0025). Plan 0027 trims that write to First Name, Last Name, Phone (WhatsApp), the Parent Email field for a guardian, the player email as the match key and the tag; no note and no other custom field. The approval write path is tested with mocked GHL only, not yet against a live contact.


Update (plan 0038, 27 Oct 2026): the page is now **Approved Players** at `/approved-players` (the old `/players` redirects) and its API is `/api/approved-players`; the paths below are historical.

Update (plan 0083 PR B, 9 Nov 2026): **Players reads D1, not GHL.** The tabs, counts, search, Advanced filters and suggestions come from `player_contacts` (status and a `list_json` snapshot written by an import), with no GHL call; the GHL tab filters (`tabFilters`) and the `listPlayers`, `playerCounts` and `playerFacets` searches below were removed. Search covers the full name, last name and email (no phone). Before the one-time seed the page shows "Not seeded yet". Player Detail still reads the profile from GHL live, but its badge is the D1 status. See plan 0083.

**Spike results (live API):** `type`, `tags` contains/not_contains, `customFields.<id>` eq/not_eq/not_exists, `query` name search, `page`/`pageLimit` 100 and `total` all work server-side → option A (direct GHL paging), no cache. `contains` on custom fields is rejected (502) → position filter is exact match (`eq`, codes only). Position values in GHL read "CB (3/4)"; UI strips the suffix. Names are lowercase in GHL → title-cased. Passport region is derived from passport country (ported `passport-region.js`; the GHL field is mostly empty) → no region filter.

**Tab rules as built (verified live, no overlap; counts at test time):** Active = `pro_pathway` + `shortlist_completed`, not `program_completed`, Program Status ≠ Pause (113). Completed = `program_completed` (58). Paused = Program Status Pause (16). Onboarding = `pro_pathway`, no `shortlist_completed`, no Program Status (51). Onboarding is a proxy for the legacy ledger — confirm.

**Advanced filters (added):** modal with Passport country, Partners, Preferred countries, Positions (tags), Age (range), Transfermarkt (switch), Club (Signed / Free agent), Passport status (EU / Non-EU); Window is shown disabled (no data yet). Most cannot run in GHL (age from date of birth, derived EU status, free-text clubs), so with any filter on, the tab's players are loaded (≤1000), filtered on the server and paged in memory. Suggestions come from `GET /api/players/facets` (cached 10 min). Data notes: GHL sends date of birth as epoch milliseconds (~78% filled); "Current Club" is free text, so blank/N-A/none/free agent count as free agent; Partner Access is empty for every player today.

**Video Highlights tab (GHL):** the Video Highlights tab in GHL is driven by the `vh_review` and `vh_revision_review` values (noted 23 Oct 2026). Any Video Highlights tab or review queue in the portal should read the same two, not a rule of its own. Not yet checked whether they are tags or custom fields, or what each state means; confirm in GHL before building.

**Env:** `GHL_LOCATION_ID` was copied (not printed) from the legacy admin's gitignored `.dev.vars` into `apps/portal/.env.local`, with `REQUIRED_CONTACT_TYPE` and `GHL_PAGE_LIMIT`. Deployed: set `GHL_PRIVATE_TOKEN` + `GHL_LOCATION_ID` as Worker secrets.

Goal: `/players` in `apps/portal` = "Player Portal Management" table from mock. Data from GHL via `GHL_PRIVATE_TOKEN`, paginated. Table = `RecordDataTable` from `@fxp/design-system`, columns = mock. Legacy ref: `apps/legacy-admin/backend/portal-worker.js` (`searchContactsPage`, `listPlayerContacts`, `FIELD_DEFS`, `ghlHeaders`), `team/players.html`, `js/team-players.js`.

## Mock → columns

Player name | Window (Single/Double select) | Passport region | Passport country | Player position | Partners (multi-select "Select partners") | CV (eye + copy link) | Video (eye + copy) | TM (eye + copy) | Profile (copy link) | Actions (✓ complete, ⏸ pause).
Header: tabs Active / Completed / Paused / Onboarding; "Advanced filters"; name search + Search + Clear. Mock has no Visa col (legacy had) → skip.

## Legacy facts to reuse

- GHL base `https://services.leadconnectorhq.com`, headers `Authorization: Bearer <token>`, `Version`, JSON.
- List = `POST /contacts/search` body `{ locationId, page, pageLimit<=100, filters:[{field:"type",operator:"eq",value:"customer"}] }`; response `contacts[]`, `total`. Stop when `contacts.length < pageLimit` or `page*pageLimit >= total`.
- Contact type = `REQUIRED_CONTACT_TYPE` (default `Customer`). Search results are summaries → full `GET /contacts/{id}` only when needed.
- Custom fields by id: `GET /locations/{id}/customFields?model=contact`, matched by label list (`FIELD_DEFS`: Passport Region, Passport Country, Primary/Secondary Position, CV Link, Video Highlights, Transfermarkt Link, Partner Access, Program Status…). Cache 1h.
- Tab rules (legacy): Active = tag `pro_pathway` or shortlist complete; Completed = tag `program_completed`; Paused = Program Status "Pause"; Onboarding = payments ledger program `pro_pathway` (legacy KV, not GHL).
- Window, visibility, payments = legacy KV overlay, not GHL.

## Steps

1. **Spike (read-only, 1 call each).** Using token: confirm `type`, `tags` contains, `query` name search work server-side; `total` reliable; page size 100; list field ids → fixture map. Decide: (A) direct GHL paging per tab (preferred), (B) D1 cache table synced from GHL (legacy KV cache equivalent) if tag/field filters not supported. Output: short findings in this doc.
2. **Config.** `.env.local` has `GHL_PRIVATE_TOKEN` only; **need `GHL_LOCATION_ID`** (+ optional `REQUIRED_CONTACT_TYPE`, `GHL_PAGE_LIMIT`). Add to `.env.example`, `src/lib/env.ts`, `cloudflare.d.ts`, `scripts/upload-secrets.ts` (Worker secrets). Token never to client, never logged.
3. **Server module** `src/server/ghl.ts`: `ghlHeaders`, `searchContactsPage`, `getFieldDefinitions` (cache D1/in-memory 1h), `mapPlayer(contact, defs)` → `{id,name,window,passportRegion,passportCountry,positions[],partners[],cv,video,tm,profileUrl,status}`. Timeouts + retries on 429/5xx; errors → generic message, details in logs.
4. **API** `GET /api/players?tab=&page=&pageSize=&q=&filters=` → `{rows,total,page,pageSize}`. Auth: session; admin or hub `player_management`; same-origin; zod-validated; pageSize max 100 (UI 25). Tests with mocked fetch: pagination stop, tab filter, 401/403, GHL error.
5. **Page** `src/app/(app)/players` + `players-page.tsx`: tabs (design-system `Tabs`), `RecordDataTable` (server paging, sort where GHL supports), `SearchField` + Clear, Advanced filters dropdown (position, passport region, partner — `SelectionDropdown`). Cells: `Select` window, `SelectionDropdown` partners, icon buttons (Phosphor: eye, copy, check, pause). Loading/empty/error states; keep `ds-` styles (light theme, not mock's dark). Enable sidebar "Players" item (hub `player_management`), breadcrumb.
6. **Writes (phase 2, after read-only ships).** Window, partners, eye visibility, ✓ complete, ⏸ pause. Targets: GHL contact custom field/tag updates (`PUT /contacts/{id}`, `/tags`) vs D1 overlay table (`player_overlay`) for window/visibility. Per-action confirm dialog + audit event (`audit_events`). Until then controls render disabled.
7. **Verify.** Typecheck, lint, tests, build; browser as admin + staff(with/without hub): tabs, page through >1 page, search, clear, copy link, error state (bad token), mobile width. README + env docs.

## Out of scope

Onboarding ledger/payments migration, messaging, partner portal, Gmail CV sync, dark theme of mock.

## Risks / questions

- Tab rules depend on GHL tags/fields; Onboarding relies on legacy ledger → need source (GHL tag vs D1 import).
- GHL rate limits on big lists; cache if A is slow.
- Partners/visibility/window have no GHL home today (legacy KV) → phase 2 data decision.
- Missing `GHL_LOCATION_ID` blocks step 1.
