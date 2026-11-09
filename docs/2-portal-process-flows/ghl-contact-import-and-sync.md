# GHL contact import and daily sync

Two flows (proposal, not built). Delivery plan with sequence diagrams: [0083](../6-delivery-planning/0083_ghl_contact_import_and_daily_sync.md). **Superseded in part:** 0083 makes D1 the source of truth for Players and the sync one-way (GHL to portal), uses the Lark sheet as **seed data only** (one seed import per environment; later imports and the sync read GHL only), keeps the preview stateless (no batch tables), and runs the nightly sync in the portal Worker over the full player list (no `dateAdded` cursor, no queue). Where this page differs, the plan wins.

1. **Import (seed)**: one-off load of the GHL players, with each player's starting status taken from the Lark sheet *From GHL players*, shown in a preview table before anything is written. The sheet is not read again after the seed.
2. **Daily sync**: a cron that adds GHL contacts created since the last run, every 24 hours. It only adds new contacts; it never changes existing ones.

Source sheet: Lark wiki *Portal › Current Workflow › From GHL players* (tabs `Sheet1`, `Active, Paused & Completed`, `Onboarding`, `January Sweden Shortlist`, `NOTES`). Read on 9 Nov 2026. Counts below are from that read; no player data is copied here.

## What the sheet holds (cross-check)

| Tab | Rows | Key | Status columns |
|---|---|---|---|
| `Sheet1` | 238 contacts, 47 columns (a GHL export) | `Contact Id`: 238 filled, 0 blank, 0 duplicates | `Program Status` (GHL field), `Payment Status`, `Tags` |
| `Active, Paused & Completed` | 225 players (+3 rows with no name) | **Player name only, no contact id or email** | `Status`: Active 135, Completed 74, Paused 13, blank 3. Also `Window` (Single 101, Double 11) |
| `Onboarding` | 53 players | **Player name only** | `Status` = Onboarding (all 53), `Payment Status` (FULL 26, SPLIT 20), `CV Status` (Complete 40, Pending 13), `Video Highlights` (Completed 28, Pending 25), `Shortlist` (all FALSE), `Window` |
| `NOTES` | free text | – | Extended, expired-but-keep, to remove, not sure, pause lists; "green in Onboarding = fully paid, treat as active; red = remove" |

Name match of the status tabs against `Sheet1` (First Name + Last Name, accents, case and punctuation ignored):

| Tab | Exact | First+last only | Same name twice in Sheet1 | No match |
|---|---|---|---|---|
| Active, Paused & Completed | 205 | 1 | 1 | 15 (Active 7, Completed 8) |
| Onboarding | 30 | 0 | 0 | 23 |

Findings that shape the flow:

- **Contact id is only in `Sheet1`.** The status tabs must be joined by name, so the import needs a match step and human review for the 40 rows that do not match exactly.
- **23 of 53 Onboarding players are not in `Sheet1`**: probably not exported or not in GHL yet (NOTES says some active players "don't exist in GHL yet"). They cannot be imported until a contact id is found.
- **1 player is in both status tabs.** Rule: a row in `Active, Paused & Completed` wins over `Onboarding`; the preview flags it.
- **Lark and GHL disagree for many matched players.** Lark Active vs GHL Completed/Completed - Unresponsive: 9; Lark Completed vs GHL Active: 3; Lark Completed vs GHL Pause: 4; Lark Paused vs GHL Active: 1; Lark Active vs GHL blank: 56. Lark Active vs GHL Extended (10) and Lark Completed vs GHL Completed - Unresponsive (43) are taken as agreeing. The preview must show the current GHL value next to the new one.
- **Cell colours are not usable.** NOTES gives meaning to green and red names in Onboarding, but no green cell was found and colour does not export. Anything that matters (fully paid, remove) needs a real column, or is decided by hand in the preview.
- GHL `Program Status` has more values than the tabs: Active, Active, Extended, Extended, Pause, Completed, Completed - Unresponsive, blank. Map Extended to Active, Pause to Paused, both Completed values to Completed.

## Status mapping

> **Superseded by plan 0083 (decisions 3 and 5):** the portal writes no GHL tags or Program Status; Program Status values are not mapped (Extended is not Active), and the "Lark and GHL disagree" warning compares the Lark status with the GHL tab rule.

| Lark | Portal status | Portal tab rule it must satisfy (`src/lib/players.ts`) |
|---|---|---|
| Active | `active` | tags `pro_pathway` + `shortlist_completed`, no `program_completed`, Program Status not Pause |
| Paused | `paused` | Program Status = Pause (+ tag `program_paused`, + open `player_pause` row, reason "Imported from Lark") |
| Completed | `completed` | tag `program_completed`, no `program_paused` |
| Onboarding | `onboarding` | `pro_pathway`, no `shortlist_completed`, no Program Status |

Status is stored in D1 (`player_contacts.status`, same principle as the asset statuses). Whether the import also writes the GHL tags and Program Status, so the GHL-backed tabs agree, is an open decision (below).

## Flow 1: import with preview

> **Superseded by plan 0083:** this was the first design. The plan's seed reads GHL with the contact-type search (not one GET per contact), keeps the preview stateless (no batch tables), never changes an existing player's status (it only adds players and refreshes list columns), never blocks Confirm, lists unmatched Lark rows in a side panel, and writes no GHL tags. Later imports take no Lark file.

```mermaid
flowchart TD
    A([Admin opens Import players]) --> B[Upload Lark export<br/>xlsx or CSV of Sheet1,<br/>Active Paused Completed, Onboarding]
    B --> C{All three tabs present<br/>and headers as expected?}
    C -- No --> C1[Show which tab or column is missing] --> B
    C -- Yes --> D[Parse Sheet1:<br/>Contact Id, First Name, Last Name, Email,<br/>Program Status, Tags]
    D --> E{Contact Id valid,<br/>unique, not blank?}
    E -- No --> E1[Mark row invalid] --> F
    E -- Yes --> F[Build name index:<br/>normalised first + last name to contact ids]

    F --> G[Parse Active, Paused & Completed<br/>and Onboarding rows]
    G --> H{Name match in index}
    H -- One exact match --> I[Contact id found]
    H -- First + last token only --> J[Possible match: needs review]
    H -- Name used by 2+ contacts --> K[Ambiguous: admin picks contact]
    H -- No match --> L[Unmatched: skip, or admin enters a contact id]

    I --> M{Player in both status tabs?}
    J --> M
    K --> M
    M -- Yes --> M1[Active Paused Completed tab wins,<br/>flag the row]
    M -- No --> N
    M1 --> N[Map Lark status:<br/>Active, Paused, Completed, Onboarding]

    N --> O[Look up contact in GHL by id<br/>GET contacts/id, rate limited]
    O --> P{Contact exists in GHL?}
    P -- No --> P1[Flag: not in GHL] --> R
    P -- Yes --> Q[Read current Program Status and tags,<br/>derive current portal status]
    Q --> R[Compare current vs new:<br/>no change, set, change, conflict]

    R --> S[Save dry run in D1:<br/>import_batches + import_rows]
    S --> T[[Preview table]]
    T --> U{Admin reviews}
    U -- Resolve rows --> U1[Pick contact, override status,<br/>exclude row] --> R
    U -- Cancel --> Z1([Batch discarded, nothing written])
    U -- Confirm import --> V{Unresolved or conflict<br/>rows still included?}
    V -- Yes --> V1[Block: resolve or exclude them] --> T
    V -- No --> W[Apply each included row, idempotent:<br/>upsert player_contacts status in D1,<br/>optional GHL tag and field write,<br/>player_pause row for Paused]
    W --> X{Row failed?}
    X -- Yes --> X1[Keep error on the row,<br/>retry later is safe]
    X -- No --> X2[Mark row applied]
    X1 --> Y
    X2 --> Y[Audit event per row,<br/>clear player list caches]
    Y --> Z([Import report:<br/>applied, skipped, failed])
```

### Preview table

Nothing is written until the admin confirms. One row per status-tab row (and per Sheet1 contact with no status row).

| Column | Shows |
|---|---|
| Select | include or exclude the row |
| Contact ID | from Sheet1 (or picked by the admin) |
| Lark name | name as written in the status tab |
| GHL name / email | from the GHL lookup, to confirm the match |
| Source tab | Active Paused Completed, Onboarding, Sheet1 only |
| Match | exact, possible, ambiguous, none |
| Current status | derived from GHL Program Status and tags |
| New status | from Lark (editable) |
| Action | no change, set, change, conflict, skip |
| Warnings | in both tabs, not in GHL, GHL disagrees, row in NOTES |

Above the table: counts per Action and Match, filters on each, and a **Confirm import** button that stays disabled while an included row is ambiguous, unmatched or a conflict.

## Flow 2: daily sync of new GHL contacts

> **Superseded by plan 0083 (decisions 10 and 12):** the sync runs in the portal Worker at `30 18 * * *`, reads the full player list each night (no `dateAdded` cursor, no queue, no dead-letter queue, no run lock) and is skipped until the seed has been applied.

New contacts only: a contact already in `player_contacts` is skipped, so the sync never overwrites a status set by the import or by staff. Built like the search engine indexer (cron starts a run, a queue loads one GHL page per message).

```mermaid
flowchart TD
    A([Cron every 24 h<br/>0 18 * * * UTC = 02:00 Manila]) --> B{A sync run<br/>still running?}
    B -- Yes, under 2 h --> B1([Skip this tick])
    B -- Yes, over 2 h --> B2[Mark old run failed] --> C
    B -- No --> C[Insert running row in sync_runs<br/>check and insert in one statement]
    C --> D[Read cursor:<br/>dateAdded of last successful run,<br/>minus 1 h overlap]
    D --> E[Queue message: page 1]

    E --> F[GHL POST contacts/search<br/>type = player, dateAdded after cursor,<br/>sort dateAdded ascending, 100 per page]
    F --> G{GHL answer}
    G -- 429 or 5xx --> G1[Retry after Retry-After<br/>or 30 s doubling, 3 tries] --> F
    G1 -. still failing .-> DLQ[Dead letter queue:<br/>mark run failed,<br/>cursor not moved]
    G -- 401 or 403 --> G2[Fail run at once, alert] --> DLQ
    G -- Page of contacts --> H[For each contact]

    H --> I{contact id already<br/>in player_contacts?}
    I -- Yes --> I1[Skip: never update existing]
    I -- No --> J[Derive status from tags and<br/>Program Status, same rules as the tabs]
    J --> K[Insert row:<br/>status_source = ghl_sync, run id]
    I1 --> L
    K --> L{More pages?}
    L -- Yes --> E
    L -- No --> M[Finalize:<br/>cursor = max dateAdded seen,<br/>run done, counts added and skipped]
    M --> N([Report on sync status page])
```

Notes:

- **Zero new contacts is a normal run**, unlike the search index where an empty result is treated as a GHL fault.
- The 1 h overlap plus "skip if exists" means a contact created while a run pages is picked up next day, never duplicated.
- The cursor moves only after a run finishes, so a failed run is retried in full on the next tick.
- Staging gets an empty cron list (same as `portal-search-engine`), with a manual "Sync now" for admins.

## Open decisions

> **Decided in plan 0083:** 1 (D1 only, no GHL writes), 3 (unmatched rows go to a side panel; the admin sets the status on the right contact's row), 4 and 5 (handled by hand in the preview; Onboarding extras are shown only), 6 (the portal Worker). 2 no longer applies, since the portal writes no tags.

1. **Where status lives**: D1 only (recommended, matches the asset-status decision), or also written to GHL tags and Program Status so the current GHL-backed Players tabs show it. Writing GHL tags may start GHL automations.
2. **Onboarding to Onboarding** when GHL already has `shortlist_completed`: removing the tag is destructive; recommended to flag as a conflict, not change.
3. **The 23 Onboarding and 15 status-tab players with no match**: find their contact ids in GHL before import, or import later.
4. **NOTES lists** (to remove, not sure, extended): add a real column to the sheet, or handle each in the preview.
5. **Onboarding extras** (Payment Status, CV Status, Video Highlights): show in the preview only, or also seed the D1 CV and video statuses.
6. **Host for the cron**: the portal Worker or a new small Worker beside `portal-search-engine` (which already has the GHL cron and queue setup).
