# Plan: Players in D1, synced from GHL (manual import and daily sync)

Status: in progress (step 0 passed 9 Nov 2026; PR A built 9 Nov 2026 on `feat/0083-a-player-import`, portal 0.3.45, with the "rules stay" branch of PR A step 5 until owner decision 3 is made; PR B built 9 Nov 2026 on `feat/0083-b-players-d1`, stacked on A, portal 0.3.46; PR C built 9 Nov 2026 on `feat/0083-c-contact-sync`, stacked on B, portal 0.3.47, with Sync now and the cron route answering 403 on staging under the same rules; PRs #44, #46 and #47 merged to `main`. Owner decision 3 decided 10 Nov 2026 (allowed): the build moved to the "tables are allowed" branch of PR A step 5 on `feat/0083-staging-players-data`, portal 0.3.48, so the imports, Sync now and the cron route run on staging).

Was: proposed (9 Nov 2026; revised 9 Nov 2026: D1 is the source of truth; council rounds 1-21; the Lark sheet is seed data only; import by email added). Not built.

Source: Lark wiki *Portal › Current Workflow › From GHL players* (tabs `Sheet1`, `Active, Paused & Completed`, `Onboarding`, `NOTES`), read 9 Nov 2026. The sheet is **seed data only**: it gives the starting statuses once, and is not read after that. Flowcharts and the full cross-check: `docs/2-portal-process-flows/ghl-contact-import-and-sync.md` (it does not cover import by email; decision 14 is the reference).

PRD: [`0083_prd.md`](0083_prd.md) states the product (problem, solution, user stories, testing, scope). This plan holds the build detail; where they differ, this plan wins.

## Goal

**D1 is the source of truth for Players**: which contacts are players, their status (the Players tab they sit in) and the columns the Players list shows. The Players tabs, counts, filters, Player Detail badge and the status actions all read and write D1, not GHL.

**GHL to Portal only.** Contacts come in three ways:

1. **Manual import** (admin): reads the GHL players, shows a preview table, and writes only the rows the admin confirms.
   - **Seed** (once per environment): the first import also takes the Lark sheet, which gives the players their starting statuses. This is the only time the portal reads the sheet.
   - **Later imports** (no Lark file): add GHL players that are not in D1 yet and refresh the list columns of existing ones.
   - No import ever changes an existing player's status.
2. **Import by email** (admin, anytime after the seed): pulls one player-type GHL contact by its email, whatever its tags, and adds it with the status the admin chooses, or refreshes its list columns if it is already a player (decision 14).
3. **Scheduled sync** (every 24 hours): adds GHL players that are not in D1 yet. It never changes an existing player, so it can't undo a status set in the portal. *Superseded by plan 0084 (`0084_ghl_contact_fields_in_d1.md`, decision 1): the sync also refreshes existing players' names, email, list columns and full GHL copy, never their status.*

The portal never writes a player's status back to GHL. After the seed, statuses are kept in the portal, not in Lark.

Branches `feat/0083-a-player-import` (PR A), `feat/0083-b-players-d1` (PR B, stacked on A) and `feat/0083-c-contact-sync` (PR C, stacked on B). Size medium-large. Three PRs, in this order:
- **A:** the table, the manual import and the import by email.
- **B:** Players read and write D1.
- **C:** the scheduled sync.

A and B ship in **one release**, and the seed runs right after it (see Cutover). This leaves no window in which GHL and D1 both hold live statuses. B is a PR stacked on A, and the two merge into `main` together, so no release can carry A without B. C follows.

## Current state

Read from `main` at `4d27b3d` (9 Nov 2026).

- **GHL is the source today.** `listPlayers`, `playerFacets` and `playerCounts` (`apps/portal/src/server/ghl.ts:107,124,143`) search GHL live. Their callers are `src/app/api/players/route.ts`, `src/app/api/players/facets/route.ts` and the dashboard `src/app/(app)/page.tsx`.
- **Tab rules on GHL** (`src/lib/players.ts:59-70`, `playerList` at `:165-171`). These rules are "the GHL rule" below:
  - Active: `pro_pathway` + `shortlist_completed`, no `program_completed`, Program Status not Pause.
  - Completed: `program_completed`.
  - Paused: Program Status Pause.
  - Onboarding: `pro_pathway`, no `shortlist_completed`, no Program Status.
  - Anything else: `null`, in no tab.
- **Player Detail and the player's Home show the GHL status**: `mapPlayerDetail` sets `list: playerList(...)` (`players.ts:176-180`), and the badge renders it (`lib/player-detail.ts`, `components/player-detail.tsx`).
- **Actions write GHL** (plan `0016`, `planWorkflow` at `players.ts:284`). Complete works from active or paused, pause from active, unpause from paused, renew from completed. `player-workflow.ts` writes the tags and Program Status, and pause history goes to D1 `player_pause` (migration `0006`, one open row per contact). Admin only (`workflowDenied`, `player-workflow.ts:9-11`).
- **Approvals create or find the GHL contact** in `src/server/player-approvals.ts` (`createContact`, `ghl.ts:229`) and tag it `pro_pathway`. They don't set the contact type, so the player shows in Players only once GHL makes the contact a Customer (plan `0009`); `playerContact` refuses other types (`ghl.ts:167`).
- **`audit_events` needs users**: `actor_user_id` and `affected_user_id` are `NOT NULL REFERENCES user(id)` (`migrations/0001_identity.sql`), so a cron can't write it.
- **The Workers plan is Free today**: plan `0078` (Proposed) says the 10 ms CPU limit already causes error 1102 on staging, and Workers Paid is an owner to-do (`PLAN_STATUS.md`, rows 0078 and 0081).
- **`main` already carries Better Auth** (plans `0081` and `0082`, PRs #34 and #35, merged 8 Nov 2026). A release applies migrations and deploys whatever is on `main` (`0081`, Context), and plan `0081` makes the production cutover a separate owner decision.
- **Staging data rules** (plan `0081`, "Staging data rules"): no bulk copy of GHL in the staging portal database, and the Players list, program status and date of birth are never stored there. `scripts/staging-check.ts` enforces part of this. *Amended 10 Nov 2026 by owner decision 3:* `player_contacts`, `player_seed` and `ghl_sync_runs` may hold real data on staging.
- **No Worker has a `scheduled` handler today**: the portal's `wrangler.jsonc` `main` is `.open-next/worker.js`. Last migration `0024`; portal `0.3.39`. No spreadsheet parser in `package.json`.

## What the Lark sheet holds

| Tab | Rows | Key | Status |
|---|---|---|---|
| `Sheet1` | 238 | `Contact Id`: all filled, none duplicated | GHL `Program Status`, `Tags` |
| `Active, Paused & Completed` | 225 (+3 with no name) | **name only** | Active 135, Completed 74, Paused 13, blank 3 |
| `Onboarding` | 53 | **name only** | Onboarding 53; Payment FULL 26 / SPLIT 20; CV, Video, Window |

Name match against `Sheet1` (rows with a status only; the 3 blank-status rows get no Lark status, so the GHL rule applies to them): Active/Paused/Completed has 205 exact, 1 on first and last name only, 1 ambiguous and 15 with no match; Onboarding has 30 exact and 23 with no match. One player is in both status tabs. Lark and GHL Program Status disagree for about 17 matched players (the preview's warning compares Lark with the GHL rule, so its count may differ). The Onboarding cell colours are not usable.

## Decisions

1. **Source of truth: D1** (owner, 9 Nov 2026). `player_contacts` decides membership, status and the list columns. GHL gives a new player its starting status and its list columns. After that, GHL never changes a player's status; only the portal's actions do (decision 7). *Since issue #502 (epic #500), a status that changed in GHL since the last sync is copied too; see decision 7.*
2. **The Lark sheet is seed data only** (owner, 9 Nov 2026). One import per environment, the seed, reads it; no later import does.
   - **The seed comes first.** Until a seed has been applied, the import page offers only the seed, the server refuses an import without Lark rows and import by email (409), and the Players page shows "Not seeded yet" with a link to the import for admins. After the seed, the page drops the Lark upload and shows who seeded and when; the server refuses Lark rows and `seed: true` (409). Preview and apply both check.
   - **One transaction.** Every apply (seed or later import) is a single `db.batch`, which D1 runs as one transaction, with a fixed number of statements over one JSON parameter (Apply, below). It writes everything or nothing, so there is no partial seed to resume.
   - **The marker** is the one-row table `player_seed` (Data). The seed's batch starts with `INSERT INTO player_seed (id, …) VALUES (1, …)`, with no `ON CONFLICT`: a second seed, even a concurrent one, hits the primary key, its whole batch rolls back, and it gets 409. A seed that fails rolls back with its marker, so the admin simply runs it again. The nightly sync and Sync now record a skipped run until the marker exists.
   - **Re-seeding is out of scope.** A contact left out of the seed comes in later through the GHL rule (import or nightly sync) or an admin's choice in an import (decision 4); staff then set its status with the actions in decision 7. To seed staging again during QA, the README lists the `wrangler d1 execute --env staging` statements that delete `player_seed`, `player_contacts`, `ghl_sync_runs` and the "Imported" pauses; no script is built for it.
3. **One-way** (owner, 9 Nov 2026). The status actions stop writing tags and Program Status to GHL. Other GHL writes stay as they are: approvals creating or updating the contact and tagging it, and profile edits. Approvals write nothing to `player_contacts`; an approved player comes in through the nightly sync (or an import) once GHL lists it as a player, as today. GHL automations that fire on `program_completed` or `program_paused` stop firing, which needs checking with the team before the release.
4. **Which contacts are players.** A GHL contact of the player type is a player when the GHL rule gives it a tab, when the Lark sheet gives it a status (seed only), or when an admin includes it with a status in an import or adds it by email (decision 14). The sync uses the GHL rule only. Other contacts are skipped; the preview lists them as "skipped: not in a list", and the admin can include one by choosing its status. This matters after the release, when staff stop setting tags in GHL and the GHL rule leaves more players out.
5. **Status at import.**
   - **A new player** (not in D1) gets, in the seed, the status of its matched Lark row; otherwise, and in every later import, the GHL rule. The admin can change it in the preview.
   - **An existing player** keeps its status in every import, a resumed seed included. The import only refreshes its name, email and list columns. So no import can undo a seeded status or a staff change, and there is nothing to merge.
   - Program Status values (Extended, Completed - Unresponsive) are not mapped. In the seed, the "Lark and GHL disagree" warning compares the Lark status with the GHL rule.
6. **Join key:** GHL contact id. In the seed, Lark rows are joined to `Sheet1.Contact Id` by normalised name (accents, case, punctuation and extra spaces removed).
   - Only exact single matches are pre-selected; a first-and-last-name match is proposed but not selected. A row in `Active, Paused & Completed` wins over `Onboarding`, and the preview flags it.
   - Lark rows that don't resolve to one contact returned by GHL (ambiguous, no match, or a Sheet1 id the search didn't return) go to a read-only "Lark rows not applied" panel with their name, tab, Lark status and any candidate contacts. They never block Confirm. The admin finds the right contact with the preview's name and email filter and sets its status there.
   - In the seed, a "skipped: not in a list" row that Lark matched is pre-selected with its Lark status.
7. **Transitions** (D1 only, admin, audited). The server reads the player's current status (404 without a row, as today), checks it is an allowed from-status, then runs one `db.batch`: `UPDATE player_contacts SET status = ?, last_write_id = ? WHERE contact_id = ? AND status = <the status it read>`, then the pause and audit statements guarded on that `last_write_id`, with the audit's from being the status it read. No row changed means 409 (another action got there first). There is no version column, since the request is `{ action, reason? }` and the from-status guard does the job:
   - *Superseded for status by issue #502 (epic #500, owner decision 2, 9 Dec 2026): the contact sync, every 15 minutes in production, also copies a status that changed in GHL since the last sync. `player_contacts.ghl_status` keeps the last GHL status seen; when GHL's value differs, the sync applies it through the same batch shape as these transitions (status guarded on the status it read, `player_pause` opened or closed with the reason "Changed in GHL", an audit row in `player_status_events` with actor NULL), then records the new `ghl_status`. Any change is copied, Onboarding included (a move to Onboarding closes an open pause; the player stays live). A status set in the portal stands until GHL changes again. Contacts with a new-flow registration never take part. Migration 0105.*
   - **activate** (new): onboarding to active. This replaces the GHL `shortlist_completed` tag as the way into Active.
   - **complete**: active or paused to completed, closing any open pause.
   - **pause**: active to paused (reason required).
   - **unpause**: paused to active.
   - **renew**: completed to active.
8. **Excluding and missing rows.** Excluding a row only affects that import: an excluded new contact is still added by a later nightly sync if the GHL rule gives it a tab. The hint next to the exclude control (and the README) says how to keep one out for good: before the next sync, take it out of the GHL rule in GHL (remove `pro_pathway` and `program_completed`, clear Program Status Pause) or change its contact type. In the seed preview, every excluded row that the GHL rule puts in a tab is marked "the nightly sync will add this", and the seed's confirm dialog shows how many there are. An excluded existing player is not refreshed. A D1 player the GHL read didn't return gets a "not in GHL" warning and stays; removing players is out of scope.
9. **List columns are a snapshot** (`list_json`, the `Player` shape from `mapPlayer`, with date of birth instead of age). They are written when a player is added and refreshed by a manual import or import by email, never by the scheduled sync. Player Detail reads the full profile from GHL live. *Superseded by plan 0084: the scheduled sync refreshes them too, and Player Detail reads a D1 copy of the GHL contact.*
   - *Owner question 1 (answered 10 Nov 2026 in plan 0084, decision 1: **yes**, never the status):* may the nightly sync also refresh the snapshot of existing players, never their status? Default: no, following "new contacts only". The cost of the default: CV, video and Transfermarkt links, club and positions added in GHL after a player came in stay out of the list and the Profile copy text until an admin runs an import.
   - *Owner question 2 (does not block the build):* import by email takes player-type contacts only (decision 14), not "any GHL contact"; a contact of another type must have its type changed in GHL first. Default: player type only.
10. **Scheduled sync runs in its own cron Worker, which calls the portal.**
    - A new Worker, `apps/ghl-contact-sync` (base name `ghl-contact-sync`, like `portal-search-engine`), deployed as **`ghl-contact-sync-staging`** on staging and **`ghl-contact-sync-production`** on production. It has only a `scheduled()` handler and no public route (`workers_dev: false`).
    - It holds no GHL or D1 access. Its `scheduled()` does `await env.PORTAL.fetch(new Request("https://portal.internal/api/players/sync/cron", { method: "POST", headers: { "x-fxp-cron": <SYNC_CRON_SECRET> } }))` through a service binding (`PORTAL` → `portal-staging` / `portal-production`), awaited so the runtime waits for it. The sync then runs inside the portal's normal request context and settings, since `getCloudflareContext` and the dotenvx settings only exist there.
    - The tick logic (build the request, await the fetch, throw on a non-2xx so the failed run shows in the Worker's logs) lives in `apps/ghl-contact-sync/src/tick.ts`, which takes the fetcher as a parameter, so it can be tested with a fake one; `src/index.ts` only wires it up. The portal's `wrangler.jsonc` `main` stays `.open-next/worker.js`.
    - **Auth:** a shared secret, `SYNC_CRON_SECRET`, one value per environment, dotenvx-encrypted in the committed `.env.staging` and `.env.production` of both the portal and the cron Worker (ciphertext only; the cron Worker embeds its file at deploy and opens it with its `DOTENV_PRIVATE_KEY` Worker secret, uploaded by the owner with `pnpm --filter @fxp/ghl-contact-sync secrets:upload --env staging|production`). The route refuses a missing or wrong header at once, compares in constant time, and is exempt from `requireSameOrigin`.
    - There is no queue: each night it reads all player-type contacts (about 3 pages of 100, the same search as today) and adds the missing ones. A failed night is recorded and the next night retries. `searchAll` stops at 10 pages (`ghl.ts:83,95`), so the sync and the import fail, rather than run on a partial list, when the distinct contact ids read are fewer than GHL's `total`. The search body adds a stable sort (`sort: [{ field: "dateAdded", direction: "asc" }]`, if the live API accepts it in Steps step 0), so page order holds while paging. Page order may still slip, so a repeated row can hide a missed one; counting distinct ids catches that. The preview and the apply ask the admin to reload; the sync records a failed run and retries the next night.
    - The custom entry is checked first, in Steps step 0, before any PR. If it fails, stop and ask the owner; there is no planned fallback host.
11. **Upload (seed only):** the Lark `.xlsx`, parsed in the browser with SheetJS CE from its pinned CDN tarball (`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`, not the stale npm `xlsx`). Only the needed columns go to the server as JSON.
12. **Schedule:** `30 18 * * *` UTC (02:30 Manila), off the hour so it doesn't overlap the search engine's hourly GHL paging. `ghl-contact-sync-staging` gets an empty cron list ("Sync now" still works there); `ghl-contact-sync-production` gets the schedule. GHL errors use the existing `ghl()` retry (2 retries); there is no long back-off, and the next night retries.
13. **Pauses when a player is added** (import or sync). `player_pause` allows one open row per contact (migration `0006`), and portal pauses made before the release are open today.
    - A player added as paused by an import opens a pause with `INSERT … ON CONFLICT(contact_id) WHERE resumed_at IS NULL DO NOTHING`, so an existing portal pause and its reason are kept. The new reason is "Imported (Lark)", "Imported (GHL)" or "Imported (email)", with the admin as the actor (`reason` and `actor_user_id` are NOT NULL).
    - A player added with any other status closes an open pause (`resumed_by_user_id` may be NULL, so the sync can do this too).
    - The sync never opens a pause, because a cron has no user; a paused player it adds shows no reason, which the UI already handles.
    - Imports don't change existing players' status, so they never open or close their pauses.

14. **Import by email** (owner, 9 Nov 2026; narrowed to the player type, owner question 2 under decision 9). For one contact the bulk import or the GHL rule leaves out, such as a player staff never tagged, without reading every page.
    - **Find:** `POST /api/players/import/email/preview { email }`. The email is trimmed and lowercased (zod email). The server calls a new `ghl.ts` export, `searchPlayersByEmail`: the same search as `searchContactsByEmail` (`ghl.ts:255`, the player-type filter and the email as the query) but reading every page of 100 (GHL's query is fuzzy, so an exact match can sit past the first page), with the same distinct-id check against `total` as the bulk import (decision 10): fewer means "reload", never a partial answer. It returns the full rows, keeping only those whose lowercased email equals the input and whose `type`, when present, equals the player type (not relying on GHL's filter alone), and maps an upstream 401 or 403 to 503 as `findContactByEmail` does (a plain search gives 502). A parent's or lead's contact sharing the email is never picked in the player's place.
      - **One match:** its preview card.
      - **Several:** a short list (name, email, contact id); the admin picks one. The preview returns the full card data for every exact match, so picking needs no extra request.
      - **None:** the server calls `findContactByEmail` (`ghl.ts:215`) and reads any id it returns with `getPlayerContact`. A player-type contact is used as the match. An id that `getPlayerContact` doesn't return (another type, or gone) gets "No player-type contact was found for this email. Another GHL contact uses it, often a parent. If that contact is the player, change its type in GHL, then try again". No id gets "No GHL contact has this email". Both answer 200 `{ matches: [], outcome: "other_type" | "none" }`; nothing is written.
    - **Any tags, player type only.** Tags, Program Status and the GHL rule don't matter. The contact type must be the player type, because Player Detail, the player's Home and the CV, guardian and video routes refuse other types (`playerContact`, `ghl.ts:167`). This narrows the owner's "any GHL contact" on purpose.
    - **Preview card:** the GHL name, email, contact id, tags, and the status the GHL rule would give it (or "not in a list"). If it is in D1 already, its current status too.
      - **New:** the admin picks a status (default: the GHL rule's, else Onboarding).
      - **Existing:** the only choice is to refresh the name, email and list columns. The status never changes (decision 5); staff use the actions in decision 7.
    - **Apply:** `POST /api/players/import/email/apply { contactId, status? }`. `status` is required when the contact has no D1 row (else 400) and ignored otherwise.
      - The server reads the contact again with `getPlayerContact`, a thin new export `getPlayerContact = (config, id) => playerContact(config, id, true)` (`ghl.ts:161`; existing callers unchanged): `GET /contacts/{id}`, player type, GHL's 400 treated as not found. Missing or no longer of the player type: 409. The row's names and `list_json` come from the raw contact through the same pure mapper as the bulk import (`src/lib/player-import.ts`), not from `getPlayer`, whose detail shape has no first and last name.
      - A D1 read decides new or existing. Then one `db.batch`: for a new contact, `INSERT … ON CONFLICT DO NOTHING` (`added_by` = this apply id); for an existing one, the refresh `UPDATE`; the pause open (reason "Imported (email)") or close of decision 13, both selecting through `player_contacts WHERE contact_id = ? AND added_by = <apply id>` (open adds `AND status = 'paused'`, close `status <> 'paused'`), so they change nothing unless this INSERT added the row; and one `audit_events` row, action `players.import_email`, actor and affected user both the admin (as `player-workflow.ts` does), with the contact id, the status and the outcome `added`, `refreshed` or `already_added` (counted in SQL) in its metadata.
      - **Errors:** `player-import-email.ts` maps any `GhlError` with an upstream 401 or 403 to 503, whether it came from the search, the field definitions or the contact read, on both preview and apply.
      - If the D1 read finds a row the preview showed as new (a sync or another admin added it), the chosen status is ignored and the result says "Already a player: refreshed, status kept as <status>".
      - If the INSERT changes nothing, someone else added the contact since that read: "already added", its status kept, no refresh, as in the bulk import.
    - **When:** anytime after the seed, without waiting for the nightly sync. Before the seed the routes answer 409 like the bulk import, so the seed's Lark statuses are never pre-empted. On staging, the routes follow PR A step 5.

## Data (migration `0025_player_contacts.sql`)

- `player_contacts`
  - Columns: `contact_id` (primary key), `first_name`, `last_name`, `email`, `status`, `list_json`, `last_write_id`, `added_by`, `created_at`, `updated_at`.
  - `status` is one of `onboarding`, `active`, `paused`, `completed` (CHECK).
  - `last_write_id` is set by the workflow actions; their pause and audit statements check it (decision 7).
  - `added_by` is the import apply id or sync run id that added the row. The pause statements of an apply or a sync select the rows it added through it.
  - An index on `status`.
- `player_seed(id INTEGER PRIMARY KEY CHECK (id = 1), apply_id, applied_by, applied_at)`: the seed marker (decision 2). Reading it is a primary-key lookup.
- `ghl_sync_runs(id, trigger CHECK IN ('cron','manual'), started_at, finished_at, status CHECK IN ('done','failed','skipped'), seen, added, skipped, error)`: one row written when the run ends. A run that crashes leaves no row, and "Last sync" shows the previous one.
- **No batch tables.** The preview is stateless (below).
- **Audit.** Each apply's batch ends with one `audit_events` row for the admin (action `players.seed` or `players.import`; import by email writes `players.import_email`, decision 14); it commits or rolls back with the rest. Its counts and added ids are computed in SQL inside the batch (`count(*)` and `json_group_array(contact_id)` over `player_contacts WHERE added_by = ?`), since `meta.changes` is only known after the batch returns. Each workflow action writes its own row (from, to). Sync inserts are traced by `added_by` and the run row, since a cron has no user to audit.

## Manual import: sequence

```mermaid
sequenceDiagram
    autonumber
    actor Admin
    participant UI as Portal UI (browser)
    participant API as Portal API
    participant D1
    participant GHL

    Admin->>UI: Players › Import from GHL
    UI->>API: GET /api/players/import (seed applied? who, when)
    opt Seed: no seed applied yet, admin chooses the Lark .xlsx
        UI->>UI: Parse Sheet1, Active Paused Completed, Onboarding
        alt Tab or column missing
            UI-->>Admin: Show what is missing, stop
        end
    end
    UI->>API: POST /api/players/import/preview { larkRows? }
    API->>API: Admin only, same-origin, zod
    API->>D1: Seed done? Before it only a seed, after it no Lark rows (else 409)
    loop Each page of 100 (player contact type)
        API->>GHL: POST /contacts/search
        GHL-->>API: Contacts (tags, Program Status, list fields)
    end
    API->>API: Remove duplicate ids, refuse if distinct ids are fewer than total (reload)
    opt Seed
        API->>API: Match Lark rows to contact ids, apply precedence
    end
    API->>D1: SELECT every player_contacts row (about 250, joined in memory, no IN list over the D1 100-parameter limit)
    API->>API: Per contact: new (with proposed status), refresh, no_change, skip
    API-->>UI: Contact rows, Lark rows not applied, counts
    UI-->>Admin: Preview table

    Admin->>UI: Set statuses of new rows, include or exclude rows (held in the browser)
    alt Admin cancels
        UI-->>Admin: Nothing was written
    else Admin confirms
        UI->>API: POST /api/players/import/apply { seed, newRows: contactId and status, refreshIds }
        API->>API: zod refuses an id in both newRows and refreshIds
        API->>D1: Not the seed: check player_seed exists (else 409)
        API->>GHL: POST /contacts/search (fresh read for names and list_json)
        API->>API: Refuse the whole apply (409, preview again) if a selected contact is missing from the fresh read. New rows keep the status the admin confirmed
        API->>D1: One db.batch (one transaction), rows passed as one JSON parameter
        Note over API,D1: 1. Seed only: INSERT player_seed id 1 (a second seed fails here and everything rolls back). 2. INSERT player_contacts SELECT FROM json_each WHERE true ON CONFLICT DO NOTHING RETURNING contact_id (added_by = this apply, and SQLite needs the WHERE true before an upsert on a SELECT). 3. UPDATE player_contacts FROM json_each for refresh rows (name, email, list_json, never status). 4. Open pauses for rows with added_by = this apply and status paused, ON CONFLICT(contact_id) WHERE resumed_at IS NULL DO NOTHING. 5. Close open pauses for rows with added_by = this apply and another status. 6. One audit_events row, counts computed in SQL
        Note over API,D1: A new row someone else added since the preview is not returned by step 2, so it is reported "already added" and keeps its status
        API-->>UI: Report (added, refreshed, already added, skipped)
        UI-->>Admin: Report. Running apply again is safe (added rows are now refresh or no_change)
    end
```

### Preview table

- **Columns:** select, Contact ID, GHL name and email, current status (D1, or "new"), new status (editable on new rows only), action, warnings. The seed adds Lark name, source and match.
- **Actions:** new, refresh (name, email or list columns changed), no_change, skip (not in a list).
- **Warnings:** not in GHL, not in a list. The seed adds in both Lark tabs, and Lark and GHL disagree.
- **Above the table:** counts per action and per match, filters on each, a name and email filter, and **Confirm import**. Every included row can be written, so Confirm is never blocked.
- **Seed only:** the "Lark rows not applied" panel (decision 6).
- **Built from** `@fxp/design-system` (DataTable, Select, Badge, ConfirmModal), with Phosphor icons through `<Icon>`.

## Players on D1: sequence

```mermaid
sequenceDiagram
    autonumber
    actor Admin
    participant UI as Players page
    participant API as Portal API
    participant D1
    participant GHL

    Admin->>UI: Open a Players tab
    UI->>API: GET /api/players?tab=active&q=...
    API->>D1: SELECT player_contacts WHERE status = ? (name/email search, counts per status)
    API->>API: Advanced filters and facets in memory over list_json (matchesAdvanced)
    API-->>UI: Table and tab counts (no GHL call), or "Not seeded yet"

    Admin->>UI: Activate, complete, pause, unpause or renew
    UI->>API: POST /api/players/{id}/workflow { action, reason? }
    API->>D1: UPDATE WHERE status IN (from), then guarded player_pause open or close and audit_events (409 if no row changed)
    Note over API,GHL: No tag or Program Status write to GHL
    API-->>UI: Row moves tab

    Admin->>UI: Open Player Detail
    UI->>API: GET /api/players/{id}
    API->>GHL: GET /contacts/{id} (full profile, live)
    API->>D1: Status and pause history (no row means not in a list)
    API-->>UI: Detail
```

## Scheduled sync: sequence

```mermaid
sequenceDiagram
    autonumber
    participant Cron as Cron (daily 18:30 UTC)
    participant W as ghl-contact-sync Worker (scheduled to /api/players/sync/cron)
    participant D1
    participant GHL

    Cron->>W: scheduled()
    W->>D1: Seed done?
    alt No seed yet
        W->>D1: Record a skipped run, stop
    end
    loop Each page of 100 (player contact type)
        W->>GHL: POST /contacts/search
        Note over W,GHL: 429 or 5xx use the existing ghl() retry (2 tries)
    end
    alt GHL failed, refused (401, 403) or distinct ids fewer than total
        W->>D1: Insert a failed run with an error code, tomorrow retries
    else All pages read
        W->>W: Keep contacts the GHL rule puts in a tab
        W->>D1: One db.batch: INSERT player_contacts SELECT FROM json_each WHERE true ON CONFLICT DO NOTHING (status from the GHL rule, list_json, added_by = run id), close open pauses of rows with added_by = run id and status not paused, insert the done run row
        Note over W,D1: Existing players are never changed. The run row's added count is computed in SQL (count of rows with added_by = run id), overlapping runs are harmless
    end
```

A run that adds nothing is a normal, successful run. Because every night reads the full list, a contact that becomes a player late (its type or tags change after it was created, as with an approval) is still picked up.

## Steps

### Step 0: check the risky parts first (before PR A)

1. A throwaway branch with `apps/ghl-contact-sync` (decision 10) and a stub cron route in the portal: run both with `wrangler dev` (the cron Worker with `--test-scheduled`), then `curl http://localhost:8787/cdn-cgi/handler/scheduled`. The route must receive the secret through the service binding, inside the portal's normal request context.
2. One read-only `POST /contacts/search` against GHL with the `dateAdded` sort, checking that GHL accepts it. If it doesn't, leave the sort out; the distinct-id check still guards completeness.
**Result (9 Nov 2026): passed.** (1) `wrangler dev` with both configs and `--test-scheduled`: the cron Worker's request reached a stub portal route through the service binding, the secret matched and D1 answered inside the portal's request context (200). (2) GHL accepted `sort: [{ field: "dateAdded", direction: "asc" }]` (200, rows ascending; without it they were not), so the search body keeps it.

3. If the custom entry fails, stop and ask the owner before PR A. The A+B release and the seed can't be undone, and without C, players only arrive through manual imports.

### PR A: table and manual import

1. Migration `0025` and a migration test.
2. `src/lib/player-import.ts`, all pure and unit-tested against fixtures that mirror the sheet's shapes, with no real names:
   - name normalisation, the Sheet1 index and matching;
   - tab precedence, the status rules (decisions 4 and 5) and the action rules;
   - the `list_json` shape.
3. `src/server/player-import.ts`: the seed check (decision 2), read GHL pages, build the preview, and apply as one `db.batch` with set-based statements over `json_each` (the statement count doesn't grow with the rows, which keeps CPU and D1 query counts low).
4. Routes `GET /api/players/import` (seed state), `POST /api/players/import/preview` and `POST /api/players/import/apply`. Admin only, same-origin, zod validation, generic errors to the client.
5. Staging, per owner decision 3 (**decided 10 Nov 2026: the tables are allowed**; PR A first shipped the "rules stay" branch, replaced on `feat/0083-staging-players-data`, portal 0.3.48: the import, import by email, Sync now and the cron route no longer answer 403 on staging, the page's staging notice and disabled state are gone, and `staging-check` no longer scans `player_contacts`):
   - **If the tables are allowed:** amend plan `0081`'s Staging data rules and its Acceptance 40 (a real contact in Players on staging now needs the seed). `scripts/staging-check.ts` leaves `player_contacts` unscanned, as it does `player_pause` and `audit_events` today; `player_seed` holds no contact id.
   - **If the rules stay** (not taken; built first, then removed): the import preview and apply, import by email and Sync now answer 403 when the environment is staging, and `staging-check` scans `player_contacts.contact_id` for made-up ids like the columns it already checks. Amend Acceptance 40 too: Players on staging stays "Not seeded yet", and PR B is checked locally against the GHL stub (`scripts/verify/ghl-read-stub-answer.ts`, extended in step 6).
6. The GHL stub (`scripts/verify/ghl-read-stub-answer.ts`, whatever owner decision 3 says): answer `POST /contacts/search` as a read (following `isGhlRead`; other POSTs still refused) applying the `type` filter and the query, and `/contacts/search/duplicate` (200 `{ contact: null }` when nothing matches), with a second contact of another type sharing a player's email that `GET /contacts/{id}` also returns with its real `type`, for local QA of the imports.
7. Import by email (decision 14): in `src/server/ghl.ts`, `searchPlayersByEmail` and the exported `getPlayerContact`; `src/server/player-import-email.ts`; and the routes `POST /api/players/import/email/preview` and `/apply` (admin only, same-origin, zod, generic errors).
8. UI `src/app/(app)/players/import/page.tsx`: the Lark upload while no seed is applied (afterwards "Seeded on … by …" and an "Import by email" field with its preview card and confirm, the result linking to Player Detail), preview table, choices held in the browser, confirm modal, report. Reusable pieces go into the design system.
   - Added on review (10 Nov 2026): a read-only "Sync history" card at the bottom of the page, every `ghl_sync_runs` row newest first in the Players `RecordDataTable` and pagination, from `GET /api/players/import/sync-runs?page=&pageSize=` (admin only; it answers on staging, since the rows hold no personal data). PR A writes no run; PR C's "Last sync" card sits above it.
9. Tests:
   - import by email: unknown email; a parent's contact of another type sharing the email is not picked, and the player-type match is; two player-type matches list both, and apply uses the picked `contactId`; a player-type contact the search missed but the duplicate search finds is used as the match; an exact player match past the first 100 results is found even when the duplicate search returns a parent; a contact with no player tags is added with the admin's status; only another contact type gives the type message, nothing written; an existing player is only refreshed, its status unchanged; a new contact without `status` gives 400; added before the apply's D1 read is refreshed, the chosen status ignored and kept, no pause change; an INSERT that changes nothing (a fake D1 adds the row between the read and the batch) gives "already added", no refresh, no pause change; a type change between preview and apply gives 409; 409 before the seed; a paused add opens a pause with "Imported (email)" (keeping an open portal pause), and a non-paused add closes an open pause; an email in mixed case in GHL matches the lowercased input; GHL token denied gives 503 on preview and apply; not signed in 401, not admin 403;
   - matching cases (exact, possible, ambiguous, none, in both tabs);
   - not-in-a-list contacts are skipped, and in any import can be included with a status the admin chooses;
   - an existing player the GHL rule now leaves out still refreshes;
   - an import without Lark is refused (409) before the seed, and Lark rows or `seed: true` after it;
   - unmatched and ambiguous Lark rows land in the panel and don't block Confirm;
   - an existing player's status never changes on a later import, only its name, email and list columns;
   - re-apply adds nothing;
   - a new row added by someone else since the preview is "already added", keeps its status, and gets no pause change;
   - an id in both `newRows` and `refreshIds` is refused (400);
   - the audit row's counts and ids match what the batch added;
   - a Lark-paused new player who already has an open portal pause: no error, the portal reason is kept;
   - a new non-paused player closes an open pause;
   - a failing statement rolls the whole apply back, the seed marker included, and a retry succeeds;
   - two seed applies at once: one succeeds and the other gets 409 and writes nothing;
   - a selected row missing from the fresh read refuses the apply (409);
   - distinct ids fewer than GHL's `total` refuse the preview and the apply, including a read whose raw row count equals `total` but holds a duplicate and misses a Lark-matched contact (no seed marker written);
   - a preview and an apply with more than 100 contacts (the D1 bound-parameter limit);
   - 401/403;
   - Playwright: seed upload → preview → resolve → confirm, then the import page without the Lark upload, against mocked GHL.

### PR B: Players read and write D1

1. `src/server/players-store.ts`: lists, counts and the search from SQL (`LIKE` over `first_name || ' ' || last_name`, last name and email, so a full-name search works; there is no phone column, so phone search is dropped); advanced filters and facets in memory over `list_json`, reusing `matchesAdvanced` and the facet code. Order by name (first, then last name), then contact id. Keep the existing pause-reason and payment-plan overlays (`openPauseReasons`, `paymentPlans` in `api/players/route.ts`).
2. Switch `api/players`, `api/players/facets` and the dashboard to it. Remove `listPlayers`, `playerCounts`, `playerFacets` and their caches from `ghl.ts`. Show "Not seeded yet" on the Players page until the seed is done: `GET /api/players` answers 200 with `seeded: false` and no rows.
3. `player-workflow.ts` and `planWorkflow`: the transitions in decision 7, including the new `activate`, on D1 with the from-status guard, `last_write_id` and audit. Remove the GHL tag and Program Status writes. Add the Activate button on the Onboarding tab.
4. Player Detail and the player's Home (`getPlayerDetail`, `getOwnPlayerDetail`): take `list` from D1; no row means `list: null` (not in a list), never the GHL rule. `mapPlayerDetail` (`players.ts:176-180`) stops setting `list` from `playerList`, so no caller can show a GHL-derived status. `programBadge` (`lib/player-detail.ts:91-94`) then shows "Not in a list" instead of falling back to the GHL Program Status. The contact-type check in `playerContact` (`ghl.ts:167`) stays: it also guards the CV, guardian and video routes through `resolveOwnContact`.
5. Update the `0016` and `0009` notes and the portal README.
6. Staging checks that relied on GHL-backed Players: `staging-check`'s full mode treats `GET /api/players` = 200 as proof that GHL answers, which is no longer true, so move that probe to the search engine's status (its run already reads GHL). Update `e2e/80-players.spec.ts` for the Activate item in the Onboarding menu, and skip it with a clear message when `seeded` is false.
7. Tests:
   - tab membership on D1, and "Not seeded yet" (`seeded: false`) before the seed is done;
   - a search for a full name finds the player;
   - each transition, with no GHL calls, 409 when the from-status no longer holds (no pause or audit written), and 404 for a contact with no row;
   - pause racing complete on the same player: one succeeds, and its audit's from is the real prior status;
   - the badge comes from D1, and is "Not in a list" without a row, even when the contact has a GHL Program Status such as Pause;
   - `mapPlayerDetail` no longer returns a GHL-derived `list`.

### PR C: scheduled sync

1. `apps/ghl-contact-sync` (decision 10, already proven in step 0): `wrangler.jsonc` with `name` `ghl-contact-sync`, env blocks that deploy `ghl-contact-sync-staging` (empty cron list, `PORTAL` → `portal-staging`) and `ghl-contact-sync-production` (`30 18 * * *`, `PORTAL` → `portal-production`), and the deploy workflow step after the portal deploy. Check locally again with `wrangler dev --test-scheduled` and `curl http://localhost:8787/cdn-cgi/handler/scheduled`.
2. `POST /api/players/sync/cron` (`SYNC_CRON_SECRET` auth, exempt from same-origin) and `src/server/player-sync.ts`: the run row, reading the pages (`ghl.ts`), the GHL rule filter and `ON CONFLICT DO NOTHING`.
3. Admin "Sync now" (`POST /api/players/sync`) and a "Last sync" card on the import page, read from `ghl_sync_runs`.
4. Tests:
   - skip-existing;
   - not-in-a-list skipped;
   - an empty run counts as done;
   - two overlapping runs each record correct added counts;
   - a GHL failure, or distinct ids fewer than `total`, gives a failed run and writes no rows;
   - before the seed, a run is recorded as skipped and adds nothing;
   - an added non-paused player closes an open pause; an existing one is untouched;
   - the cron route refuses a missing or wrong secret, and refuses every request when `SYNC_CRON_SECRET` is unset;
   - `tick.ts` with a fake fetcher: it sends the secret to the cron path and throws on a non-2xx response.
5. README (including the staging re-seed statements, decision 2), `PLAN_STATUS.md`, portal version bump.

## Owner decisions before the release

The build can start without them; the A+B release can't.

1. **Workers Paid** (plan `0078`, a paid change). On Free, the 10 ms CPU limit would likely stop the seed preview and the sync.
2. **Better Auth on `main`.** An A+B release from `main` also ships plans `0081` and `0082` to production. Either the owner has run the `0081` production cutover first (secret set, runbook done), or those changes are reverted or gated on `main` before the release. Recommended: decide `0081` first; 0083 doesn't depend on it.
3. **Players data on staging.** Rehearsing the one-shot seed on staging stores names, emails, statuses and dates of birth from GHL there, which plan `0081`'s Staging data rules forbid. Recommended: allow `player_contacts`, `player_seed` and `ghl_sync_runs` on staging (PR A step 5), because the production seed can't be redone. Otherwise, staging QA runs against the local GHL stub only, and the real match (205/1/1/15) is first seen in production.
   **Decided: allowed (owner, 10 Nov 2026).** `player_contacts`, `player_seed` and `ghl_sync_runs` may hold real data on staging; plan `0081`'s Staging data rules and Acceptance 36 and 40 are amended. Built on `feat/0083-staging-players-data` (portal 0.3.48), the "tables are allowed" branch of PR A step 5.
4. **GHL automations.** If any automation that fires on `program_completed` or `program_paused` (an email, a pipeline move) must keep working, stop: one-way ends it, and the plan has no GHL-write fallback.

## Cutover

Do this in each environment:
1. Before the release: list the GHL automations that react to the status tags (decision 3), and the automations and staff habits that set `shortlist_completed`, `program_completed` or Program Status in GHL. Settle the owner decisions above.
2. Workers Paid is on for the account (owner decision 1).
3. Merge A and B into `main` together (B stacked on A; no release from `main` in between), then release. Until the seed, the Players page shows "Not seeded yet" and the actions have no rows to act on.
4. Right after the release, apply the seed (the import with the Lark file). Tell the team that from now on statuses are kept in the portal, not in Lark or GHL: a status change made in GHL no longer moves a player, and Activate replaces the `shortlist_completed` tag.
5. Release C.

Rolling back the A+B release is lossy: status changes made on D1 after it are not in GHL.

## Verify

`pnpm run check`.

On staging (owner decision 3 allows the Players tables there; the local GHL stub, extended in PR A step 6, stays for checks that should not touch staging):
1. Before the seed: the Players page shows "Not seeded yet", an import without Lark and import by email get 409, and Sync now (with C) records a skipped run.
2. Seed with the Lark sheet. The match counts should be 205/1/1/15 and 30/0/0/23. The preview and the apply finish without error 1102 (on the plan tier production will use).
3. Resolve the flagged rows and apply.
4. Apply the same choices again: nothing is added; rows are refresh or no_change.
5. The Lark upload is gone and a Lark request gets 409. An import without Lark changes no status; only contacts left out of the seed show as new.
6. The tab counts equal the D1 counts, and each action makes no GHL call (check with the mock or the logs).
7. With C: run Sync now twice; the second run adds 0.
8. Import by email a player-type contact with no player tags: it appears in the chosen tab. Import it again: refresh only, status unchanged. A non-player-type email is refused.

QA with `/fxp-qa` (video, 7+ steps).

## Out of scope

- Writing player status to GHL.
- Any import or sync changing an existing player's status, and the scheduled sync refreshing existing players.
- Approvals writing to `player_contacts` (the sync picks the player up).
- Removing players deleted in GHL.
- Reading the Lark sheet after the seed, and re-seeding.
- The `January Sweden Shortlist` tab.
- CV, video and payment statuses from the Onboarding tab (shown in the preview only).
- A queue, or moving the sync itself out of the portal; needed only past 1,000 player contacts, where the import and the sync fail loudly (decision 10).

## Risks

- **A wrong name match puts a status on the wrong person.** Only exact single matches are pre-selected, and the preview shows the GHL name and email. The actions can fix most mistakes afterwards, but none leads back to Onboarding, players can't be removed and there is no re-seed. So the seed's confirm dialog says it is the one-time seed and shows how many rows are included, excluded (and how many of those the nightly sync will add anyway) and in "Lark rows not applied".
- **GHL automations on status tags stop firing** (decision 3). List them with the team before the release.
- **Status set in GHL no longer counts.** Staff or automations that set `shortlist_completed`, `program_completed` or Program Status would silently stop moving players. Cutover steps 1 and 4 list and announce this; staff use the portal actions instead.
- **The list snapshot goes stale** for players whose GHL profile changes (decision 9). A manual import or import by email refreshes it; Player Detail is always live.
- **The Lark sheet keeps changing.** After the seed it is ignored, so any status the team still edits there is lost. Announce the switch at the seed (Cutover step 4), and from then on change statuses with the portal actions.
- **Players is empty between the release and the seed.** Run the seed right after the release; on production, release at a quiet time.
- **An approved player appears up to a day later** (decision 3): the sync adds it once GHL lists it as a player. An admin can run an import to add it sooner. Between the A+B release and C, new players arrive only through manual imports.
- **Players deleted in GHL, or whose contact type is changed there, stay listed**, and their Player Detail and Home show not found; removing players is out of scope, and the next import marks them "not in GHL".
- **Import by email can add a non-player.** Any player-type contact can be added whatever its tags, so the preview card shows the GHL name, email and tags before Confirm, and the audit row records who added it. Removing players stays out of scope.
- **GHL rate limits.** Paging is sequential (about 3 pages), with the existing `ghl()` retry on 429 and 5xx.
