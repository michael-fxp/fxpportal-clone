# Plan: Every GHL contact field in D1

Status: built, not deployed (10 Nov 2026, portal 0.3.49, migration 0026 applied locally only; see **As built**). Owner decisions 1 to 4 made 10 Nov 2026; Senior Developer decisions 5 to 9 made 10 Nov 2026 (see **Decisions**). Follows plan 0083 (players in D1).

Keep a full copy of each player's GHL contact in D1: every standard field and all 190 custom fields, by key, plus a cached `ghl_fields` table. The import, import by email and the nightly sync write the copy; the sync also refreshes existing players, never their status. Player Detail and Home then read D1, not GHL; admins get **Refresh from GHL** for one player. GHL stays the source; D1 is a copy.

Branch `feat/0084-ghl_contact_fields_in_d1`. Size large. Portal 0.3.48 to 0.3.49. Migration `0026`.

## Decisions

| Question | Decision |
|---|---|
| 1. Does the nightly sync refresh existing players? (0083 owner question 1) | **Yes** (owner, 10 Nov 2026). Each run rewrites the copy (`contact_json`), the list columns (`list_json`), first and last name and email of every D1 player GHL returns. It never touches `status`, `last_write_id`, `added_by` or pauses. Closes 0083 owner question 1. |
| 2. Where do Player Detail and Home read the profile? | **D1, with an admin "Refresh from GHL" button** (owner, 10 Nov 2026). Data may be up to a day old; an admin re-reads one player live from GHL. |
| 3. Privacy: store every GHL field in D1 on staging and production? (To confirm 1) | **All fields, both environments** (owner, 10 Nov 2026). Guardian and parent data on minors, passports, date of birth, payments and closer notes are stored in `contact_json` on staging and production. Plan 0081 line 194 is amended; its legal question on minors stays open. |
| 4. Own-access gate (`resolveOwnContact`): D1 copy or live GHL? (To confirm 2) | **D1 copy, live GHL when no copy** (owner, 10 Nov 2026). The email check runs on the stored email; with no row or no copy it reads `getPlayer` live as today. `not_linked`, `not_ready`, `mismatch` unchanged. A GHL email change reaches the gate after a sync or Refresh. |
| 5. No `player_contacts` row, or no copy yet: what do Detail and Home show? (To confirm 3) | **Live GHL read, not stored** (Senior Developer). Today's behaviour, so nothing regresses before the backfill; nothing is written, so 0083 membership rules stay untouched; matches the live fallback in Decision 4. |
| 6. Import apply chunking vs seed atomicity (To confirm 4) | **Main batch without the copy, then idempotent copy chunks** (Senior Developer). Keeps 0083's one-transaction seed, rows, pauses and audit; no new row cap; a failed chunk only leaves rows without a copy, which Decision 5 reads live and Sync now fills. |
| 7. Chunked sync: failure, counts, coverage (To confirm 5) | **Run `failed` on any chunk failure, earlier chunks kept; `ghl_sync_runs.refreshed` column shown as Refreshed on both sync cards; refresh every D1 player GHL returns** (Senior Developer). Chunks are idempotent so the next run repairs; no new run status to handle in UI and tests; keeps every returned player's copy current. |
| 8. Import preview: fields ignored when comparing (To confirm 6) | **Ignore `dateUpdated`, `lastActivity`, `followers`** (Senior Developer). These change without a profile change; ignoring them keeps **refresh** meaningful while any real field change still shows. `searchAfter` is never stored. |
| 9. Detail mapping from D1, and empty `ghl_fields` (To confirm 7) | **Rehydrate the GHL shape from `ghl_fields` and reuse `mapPlayerDetail`; when `ghl_fields` is empty, read the field list live (`getFieldDefs`)** (Senior Developer). No mapper change, so Detail output stays identical (Acceptance 4); empty only before the first import or sync. |

## Current state

Read from `feat/0084-ghl_contact_fields_in_d1` at `dd59555` (10 Nov 2026), portal 0.3.48.

- **D1 holds only the list.** `player_contacts` (`apps/portal/migrations/0025_player_contacts.sql`): `contact_id`, names, email, `status`, `list_json` (the `mapPlayer` shape), `last_write_id`, `added_by`, timestamps. List reads in `src/server/players-store.ts` select named columns (`contact_id, first_name, last_name, list_json`), never `*`.
- **Detail and Home read GHL live.** `getPlayerDetail` and `getOwnPlayerDetail` (`src/server/player-detail.ts:28,48`) call `getPlayer` (`src/server/ghl.ts:161`): the cached field list (`getContactFields`/`getFieldDefs`, `ghl.ts:62,75`, matched by name in `matchFieldDefs`, `src/lib/players.ts:49`) and `GET /contacts/{id}`, mapped by `mapPlayerDetail` (`players.ts:186`). The status comes from D1 (`playerStatus`).
- **Player's own-access gate reads GHL.** `resolveOwnContact` (`src/server/own-contact.ts:17`): newest submission linked to the account, then `getPlayer`, then the contact's email must equal the account's. Callers: `getOwnPlayerDetail`, `cv.ts:64`, `guardian.ts:32,44`, `player-video-route.ts:27`. `cv.ts:148` (`emailPlayer`) also reads `getPlayer` for the mail address.
- **Read shape.** Contacts come back with `customFields: [{ id, value }]` (`GhlContact`, `players.ts:9`). `field_value` is only GHL's write shape (`ContactInput`, `ghl.ts:181`).
- **Writes to D1.** Import apply (`src/server/player-import.ts:75`, one batch: seed marker, INSERT `ON CONFLICT DO NOTHING`, refresh of names/email/`list_json`, pauses for rows this apply added, audit). Import by email (`src/server/player-import-email.ts`). Sync (`src/server/player-sync.ts:47`): **only adds**, one batch, `too_large` over `APPLY_JSON_LIMIT`.
- **`APPLY_JSON_LIMIT = 1_800_000`** (`player-import.ts:63`), shared by the sync. It exists because D1 caps one bound value at 2 MB: it can't rise, only be chunked.
- **GHL writes.** Only approvals (`src/server/player-approvals.ts:267-299`: find, create or update the contact, add the approval tag). They write nothing to `player_contacts` (0083 decision 3). There are no profile edits.
- **Size.** 267 player contacts with every field is about 1.4 MB (measured 9 Nov 2026), about 5 KB each; 1,000 contacts (0083's cap) is about 5 MB.
- **Staging.** Players data allowed (0083 owner decision 3); `staging-check` already leaves `player_contacts` unscanned (`scripts/staging-check.ts:39`). Plan 0081 line 194 still says Player Detail, date of birth, phone and parent email "stay live-only, never stored".
- **Docs and tests that say "only adds".** README line 28 ("Player Detail still reads the full profile from GHL live") and line 56 ("It **only adds**"); `tests/player-sync-api.test.ts:44,72` assert existing players are untouched.
- **GHL stub.** `scripts/verify/ghl-read-stub-answer.ts` returns three stub custom fields (`stub-cv`, `stub-video`, `stub-ps`) with no keys or types.

## Scope

**In:**
- Migration `0026`: `player_contacts.contact_json`, `player_contacts.contact_copied_at`, table `ghl_fields`, `ghl_sync_runs.refreshed`.
- New pure `src/lib/ghl-contact.ts`: re-key, strip, rehydrate.
- Import, import by email and sync write the copy; sync refreshes existing players (Decision 1).
- Player Detail and Home read D1 (Decision 2); `POST /api/players/[id]/refresh` and the button.
- `resolveOwnContact` reads the D1 copy, live GHL when no copy (Decision 4); CV, guardian and video routes follow it.
- Byte-bounded chunked writes for the import apply and the sync.
- Sync cards show **Refreshed**.
- Tests, the GHL stub, README, plans 0081 and 0083, `PLAN_STATUS.md`, version bump.

**Out:**
- Any new GHL write. Approvals keep writing GHL exactly as today and write nothing to `player_contacts` (0083 decision 3). They don't refresh the copy either; an admin presses Refresh, or the nightly sync picks it up.
- Profile editing (none exists).
- Contacts that aren't players; field history; showing more fields on Detail than today (same page, new source).
- `emailPlayer` in `cv.ts:148` (mail address stays a live read).
- Changing any 0083 rule: no write changes `status`; seed atomicity; `ON CONFLICT DO NOTHING`; pauses only for rows that run added; the incomplete-read 503; 1,000 contacts at most.

## Approach

### Data (migration `0026_ghl_contact_copy.sql`, additive)

- `player_contacts.contact_json TEXT NOT NULL DEFAULT '{}'`: the contact as GHL returns it, with `customFields` replaced by `custom: { "<field key>": value }` (for example `"contact.cv_link"`). A custom field id not in `ghl_fields` is kept under its id. `searchAfter` (a search artefact) is never stored.
- `player_contacts.contact_copied_at TEXT` (NULL = no copy yet). Detail shows it as "Copied from GHL <date>". A row with `contact_json = '{}'` or NULL `contact_copied_at` has **no copy** (every row after the migration, until the backfill).
- `ghl_fields (id TEXT PRIMARY KEY, field_key TEXT NOT NULL, name TEXT NOT NULL, data_type TEXT NOT NULL, updated_at TEXT NOT NULL)`: upserted from `GET /locations/{id}/customFields?model=contact` by every import, import by email, sync and Refresh. Rows GHL no longer returns are deleted in the same statement set.
- `ghl_sync_runs.refreshed INTEGER NOT NULL DEFAULT 0` (Decision 7).
- **List queries never select `contact_json`.** `players-store.ts` keeps its named columns; a test pins it.

### `src/lib/ghl-contact.ts` (pure, unit-tested)

- `toCopy(contact, fields)`: GHL contact to stored copy (re-key by `field_key`, keep unknown ids, drop `searchAfter`, strip per Decision 8 for comparison only).
- `fromCopy(copy, fields)`: stored copy back to `GhlContact` (`customFields: [{ id, value }]`) and `GhlField[]` from `ghl_fields`, so `matchFieldDefs`, `mapPlayer` and `mapPlayerDetail` run unchanged (Decision 9: when `ghl_fields` is empty, the field list is read live with `getFieldDefs`).
- `sameCopy(a, b)`: equality ignoring `dateUpdated`, `lastActivity` and `followers` (Decision 8).
- `list_json` is still `contactRow` from the same GHL contact, so lists don't parse the copy.

### `ghl.ts`

- `getContactFields` returns `data_type` as well; `getFieldDefs` unchanged.
- `getPlayerContact` and `getPlayer` stay for the live paths (Refresh, the no-copy fallback, `emailPlayer`).
- **Check (Risks):** `GET /contacts/{id}` and `POST /contacts/search` give the same contact shape, notably `dateOfBirth` (string or epoch) and `customFields`. If they differ, `toCopy` normalises both to the search shape.

### Writes

- **Import apply** (`player-import.ts`), Decision 6: the main batch stays exactly as today (seed marker, new rows, refresh, pauses, audit) and carries no `contact_json`. Then follow-up batches write `contact_json` and `contact_copied_at` with `UPDATE ... WHERE contact_id IN (json_each(?))` in chunks, each chunk's JSON under `APPLY_JSON_LIMIT` by bytes (not by count: one contact's notes can be large). Chunks are idempotent; a failed chunk leaves rows with no copy, the report says "copied N of M; run Sync now", and Detail copes. `ghl_fields` upserted first. The preview's refresh/no_change test adds `sameCopy` (Decision 8).
- **Import by email** (`player-import-email.ts`): one contact, so one batch with its copy.
- **Sync** (`player-sync.ts`), Decision 7: (1) the add batch exactly as today (INSERT `ON CONFLICT DO NOTHING`, pauses for rows this run added) with no `contact_json`; (2) `ghl_fields` upsert; (3) byte-bounded refresh chunks, one batch each: `UPDATE player_contacts SET first_name, last_name, email, list_json, contact_json, contact_copied_at, updated_at` for every D1 player GHL returned (also covers the rows just added; never `status`, `last_write_id`, `added_by`); (4) the run row with `added` (SQL over `added_by`, as today) and `refreshed` (rows updated). A failed chunk: run `failed`, error `write_failed`, earlier chunks stay (idempotent; the next run redoes them). `too_large` only applies to the add JSON as today. D1 players GHL didn't return are left as they are.
- **Approvals:** unchanged.

### Reads

- **Player Detail** (`getPlayerDetail`): one D1 read of `contact_json`, `contact_copied_at` and `ghl_fields`, `fromCopy`, then `mapPlayerDetail`. No GHL call when a copy exists. No row or no copy: `getPlayer` live as today, nothing stored (Decision 5).
- **Home and the player's routes** (`getOwnPlayerDetail`, `cv.ts`, `guardian.ts`, `player-video-route.ts`): through `resolveOwnContact`, which checks the stored email on the D1 copy and falls back to `getPlayer` live when there is no row or no copy (Decision 4). The email check and its refusals (`not_linked`, `not_ready`, `mismatch`) stay as they are, whichever source.
- **Refresh from GHL:** `POST /api/players/[id]/refresh`, admin only, `requireSameOrigin`, `CONTACT_ID` check. Reads `GET /contacts/{id}` and the field list live (reads only, so it runs on staging too), upserts `ghl_fields`, updates the row like a sync refresh (never `status`). Answers 200 with the new `contact_copied_at`; 404 when there is no `player_contacts` row or GHL has no such player-type contact (row untouched); 503 on a GHL failure (row untouched).
- **UI** (`src/components/player-detail.tsx`): a secondary `Button` "Refresh from GHL" with `<Icon name="refresh" />` (Phosphor `ArrowClockwise`, added to `apps/shared/design-system/src/components/icons.tsx`) and the "Copied from GHL <date>" line, admins only. The result shows in an `Alert` **below** the button; on success the page reloads its data (`router.refresh()`).
- **Sync cards** (`player-sync-card.tsx`, `sync-history-card.tsx`): a Refreshed count next to Added. `src/lib/player-sync.ts` gets `refreshed` in `SyncRun`.
- **Import page** (`player-import-page.tsx`): the apply report adds "Copied N of M" when a chunk failed.

### Tests (`node:test`, existing harness)

- `ghl-contact` unit: re-key by key, unknown id kept, `searchAfter` dropped, round trip `fromCopy(toCopy(c))` maps to the same `mapPlayerDetail` result, `sameCopy` ignores volatile fields.
- Sync: **rewrite by design** `player-sync-api.test.ts:44,72` ("existing players untouched") to: an existing player's names, list columns and copy are refreshed, its `status`, `last_write_id`, `added_by` and open pause are not; `refreshed` counted; a failed refresh chunk leaves earlier chunks and records `failed`; the add batch is unchanged (second run adds 0).
- Import: chunks under the byte cap; a failed copy chunk leaves the seed and rows committed and reports it; refresh/no_change with `sameCopy`.
- Detail: with a copy, no GHL call (fetch stub records none); no copy reads GHL live and writes nothing (Decision 5); empty `ghl_fields` reads the field list live (Decision 9).
- Refresh route: admin only (403 closer, 401 signed out), cross-origin refused, 404 no row, status unchanged, GHL failure leaves the row.
- `resolveOwnContact`: copy used without a GHL call, live fallback with no copy (Decision 4), including `mismatch` from the stored email.
- `players-store` list SQL contains no `contact_json`.
- GHL stub (`ghl-read-stub-answer.ts`): more custom fields with keys and data types, a `dateOfBirth` epoch and string, a large notes field to exercise chunking.

### Docs and version

- README: line 28 (Detail and Home read D1, Refresh), line 56 (the sync adds **and refreshes**, never status), the run fields.
- Plan 0081 line 194: amend "Stays live-only, never stored" to say `player_contacts.contact_json` and `ghl_fields` store every GHL field on staging and production (Decision 3). `staging-check` needs no change.
- Plan 0083: owner question 1 answered (link to 0084); its "only adds" sync lines (Goal item 3, decision 9) marked superseded by 0084.
- `PLAN_STATUS.md` row; portal `package.json` 0.3.48 to 0.3.49.

### Release and backfill

Migration `0026` first, then the release, then **Sync now** once per environment, which fills every existing player's copy. Until then every row has no copy and Detail and Home read GHL live as today (Decision 5).

## Risks

- **D1 2 MB per bound value.** Writes chunk by bytes under `APPLY_JSON_LIMIT`; a single contact over the cap is skipped with a logged event and counted, never fails the run.
- **Workers CPU.** Parsing and stringifying about 5 MB for 1,000 contacts can pass the Free plan's 10 ms. Workers Paid is already a release prerequisite (0083, plan 0078); measure the sync's CPU time on staging with the real 267 contacts before release.
- **Partial writes.** Chunks aren't one transaction. Mitigation: the add batch keeps 0083's atomicity; refresh chunks are idempotent and never touch status; the run says `failed`; Detail handles no copy.
- **Search vs GET shape.** `dateOfBirth` may be a string from one and an epoch from the other, and `customFields` may differ. Todo checks both on staging GHL (read-only) before building `toCopy`; `ageFrom`/`birthDate` already accept both.
- **Stale data.** Up to a day old; Refresh covers one player. A contact's email changed in GHL reaches the gate only after a sync or Refresh (Decision 4).
- **Privacy.** Minors' guardian data, passports, date of birth, payments and closer notes land in D1 on staging and production (Decision 3, owner). Plan 0081's legal question on minors is still open.
- **Field renames.** `matchFieldDefs` matches by name; `ghl_fields` is refreshed every run, so a renamed field resolves after the next sync. A copy written before a rename keeps values by key, so nothing is lost.
- **Tests that assert "only adds".** Rewritten on purpose; reviewers should not read it as a regression.

## Todo

- [ ] *(not done, see As built)* Check on staging GHL (read-only) that `GET /contacts/{id}` and `POST /contacts/search` return the same shape for the same contact (`dateOfBirth`, `customFields`); note the result here.
- [x] Migration `0026_ghl_contact_copy.sql`; apply locally.
- [x] `src/lib/ghl-contact.ts` and its unit tests.
- [x] `ghl.ts`: `data_type` from `getContactFields`; `ghl_fields` upsert helper (server).
- [x] Import apply: follow-up copy chunks; preview `sameCopy`; report "Copied N of M". Import by email writes the copy.
- [x] Sync: refresh chunks, `refreshed` column and count; rewrite `player-sync-api.test.ts:44,72`.
- [x] `getPlayerDetail` from D1; no-copy live path (Decision 5); empty `ghl_fields` live field list (Decision 9).
- [x] `resolveOwnContact` on the D1 copy, live fallback (Decision 4); check `cv.ts`, `guardian.ts`, `player-video-route.ts` callers.
- [x] `POST /api/players/[id]/refresh` and tests.
- [x] `refresh` icon in the design system; Refresh button, "Copied from GHL" line and Alert in `player-detail.tsx`.
- [x] Sync cards: Refreshed. Import page: copy report.
- [x] GHL stub: more fields, both `dateOfBirth` forms, a large field.
- [x] README, plan 0081 line 194, plan 0083, `PLAN_STATUS.md`, version 0.3.49.
- [x] `pnpm run check`; `npx playwright test` in `tests/`.

## As built (10 Nov 2026, portal 0.3.49)

Built on `feat/0084-ghl_contact_fields_in_d1` as planned. Migration `0026_ghl_contact_copy.sql` applied locally only.

- **Data:** `player_contacts.contact_json` (default `'{}'`), `player_contacts.contact_copied_at`, table `ghl_fields`, `ghl_sync_runs.refreshed`. List SQL in `players-store.ts` is unchanged (named columns, no `contact_json`); a test reads the file and the list API answer.
- **Pure copy** `src/lib/ghl-contact.ts`: `toCopy`, `fromCopy`, `parseCopy`, `sameCopy` (ignores `dateUpdated`, `lastActivity`, `followers` and key order), `chunkByBytes` (by UTF-8 bytes; an item over the limit alone is set aside, logged as `player_copy_too_large` and never written). `ImportContact` carries `copy`; `ExistingPlayer` carries `contactJson`.
- **Server** `src/server/ghl-copy.ts`: `ghl_fields` statements (upsert, delete what GHL dropped; nothing when GHL returns no field, so a bad answer never empties the table), the chunked writer (one batch per chunk, stops at the first failed chunk), `storedProfile`/`playerProfile` (D1 copy first, GHL live with no row or no copy, nothing stored) and `refreshPlayer`. `getContactFields` now returns `{ id, name, fieldKey, dataType }`; `readPlayerContacts` and `getPlayerContact` also return the field list.
- **Writes:** import apply keeps its one-batch transaction, then `ghl_fields` and the copies of the added and refreshed rows in chunks; `ApplyReport` gains `copied` and `copyTotal`, and the import page adds "Copied N of M GHL contacts; run Sync now to copy the rest." when a chunk failed. Import by email writes the copy and `ghl_fields` in its one batch (a copy over the limit is left out). The sync: the add batch (INSERT and pause close, no run row any more), `ghl_fields`, refresh chunks for every D1 player GHL returned (read after the add batch, so the rows just added are covered), then the run row with `added` from SQL and `refreshed` from the chunks; a failed chunk records `failed`/`write_failed` with the rows refreshed so far. `write_failed`'s text now says players already written stay. Refreshed counts the players the run just added too.
- **Reads:** `getPlayerDetail` and `resolveOwnContact` go through `playerProfile`; `PlayerDetail.copiedAt` (admin only: `toPlayerView` leaves it out). CV, guardian and video routes use `resolveOwnContact` unchanged.
- **Refresh:** `POST /api/players/[id]/refresh` (admin via `workflowDenied`, `requireSameOrigin`, `CONTACT_ID`): 200 `{ copiedAt }`, 404 with no row or no player-type GHL contact, 503 on any GHL failure, nothing written then. UI in `player-detail.tsx` (`GhlCopy`): "Copied from GHL <time>" with seconds (so a refresh in the same minute shows a new time), a secondary button with the new design-system icon `refresh` (Phosphor `ArrowClockwise`), its result in an `ActionStack` alert below, `router.refresh()` on success. `manilaTime` moved to `src/lib/player-sync.ts` (re-exported by the Sync history card).
- **Cards:** Refreshed in the Last sync card's stat band and summary sentence, and a Refreshed column in Sync history.
- **Stub:** fields with keys and data types (`STUB_FIELDS`), a position and both date-of-birth forms per roster player, `--notes` closer notes (180,000 characters each by default, so 12 players pass one chunk), `--rename` and `--program-status` for QA of Acceptance 6 and 7.
- **Tests:** `tests/ghl-contact.test.ts`, `tests/player-copy-api.test.ts` (new); `player-sync-api.test.ts` rewritten on purpose (refresh, status kept); small updates to the import, detail, sync-runs tests. E2E: the Refresh test in `e2e/80-players.spec.ts` (local portal only; success, time change, alert below the button, and a 503 answered in the browser).
- **Not done:** the first Todo, comparing `GET /contacts/{id}` with `POST /contacts/search` on staging GHL. The builder had no read access to staging GHL in this run (local fakes and the stub only). `toCopy` stores either shape as GHL sends it and `ageFrom`/`birthDate` accept both date-of-birth forms, so Detail is unaffected; the only known effect of a shape difference is that a player refreshed with the button may show as **refresh** in the next import preview. QA should check it on staging (read-only).
- **Retro fix (round 1, bug 1, owner approved):** `player-import-page.tsx` keys the Last sync and Sync history cards `` `sync-${reload}` `` and `` `history-${runs}` `` (two bare counters both started at 0 and collided, leaving a stale Last sync card and losing the run sentence). E2E: two Sync now checks in `e2e/85-player-import.spec.ts`.
- **Release:** migration `0026` first, then the release, then **Sync now** once per environment (backfill). Measure the sync's CPU time on staging with the real contacts (Risks).

## Retro

### Round 1 (10 Nov 2026, QA on PR #60: 16 of 19 pass, none fail, 1 minor bug)

**Bug 1 (minor, Acceptance 3): duplicate, stale Last sync card on the import page; the run sentence is missing after Sync now.**

- **Root cause:** in `apps/portal/src/components/player-import-page.tsx` (lines 109, 111) the sibling cards `<PlayerSyncCard key={reload}>` and `<SyncHistoryCard key={runs}>` both use a bare counter as their key, and both counters start at 0. Two siblings with key `0` make React's reconciliation undefined: it keeps an orphan Last sync card (stuck on "Loading…" or on an old run), and the run sentence renders in a card that is not the one on screen. React warns "Encountered two children with the same key `0`" (12 times in QA). Each counter also collides whenever `reload` equals `runs`.
- **Origin:** not from this PR. Added on main by `740cce7` (plan 0083 PR C, "Sync history stays below Last sync, and Sync now reloads it", merged in PR #47), which put `key={runs}` beside the existing `key={reload}`. Plan 0084 changes only the `Report` type and `reportText` in this file. The bug is on main as well.
- **Why missed:**
  - **Plan:** plan 0083 PR C used remount by `key` to reload the cards and did not check for collisions with sibling keys. Plan 0084 checks Acceptance 3 by counts only. It does not check that the page has exactly one Last sync card.
  - **Code:** a bare number as the key of two siblings. A prefixed key (`sync-…`, `history-…`) or a `reload` prop instead of a remount would have prevented it.
  - **Tests:** no e2e test on `/players/import` fails on React console errors, or counts the Last sync cards after Sync now. Unit tests do not render the page.
- **Fix (if taken):** give the two sibling cards distinct keys, for example `` key={`sync-${reload}`} `` and `` key={`history-${runs}`} ``. In `e2e/`: after Sync now, exactly one Last sync card and the run sentence are visible, and no "same key" console error appears. This is outside plan 0084's scope, so the human decides (see the round 1 retro output).
- **Outcome:** fixed in this PR (owner approved the deviation, 10 Nov 2026). The cards are keyed `` `sync-${reload}` `` and `` `history-${runs}` ``. Regression check in `e2e/85-player-import.spec.ts` (local portal with the stub, after the seed): Sync now right after the seed (both counters at 1) and again on a freshly loaded page; each time exactly one Last sync card, the run sentence visible, no "Loading…" left and no "same key" console error. No unit test: the unit tests render markup on the server, where the page shows only its loading state before its first fetch, so they cannot reach the two cards.

## Acceptance

1. After the migration and before any sync, Players lists, counts and filters look exactly as before.
2. Before the backfill, opening a player's Detail page works (live GHL read, Decision 5) and shows no "Copied from GHL" date.
3. After **Sync now**, the Last sync card shows Added and **Refreshed** counts; Sync history shows Refreshed per run.
4. After Sync now, a player's Detail page shows the same profile values as before the change, plus "Copied from GHL <date and time of that run>".
5. With GHL unreachable (stub stopped), a player with a copy still opens on Detail and on the player's Home with all profile values.
6. Change a player's name in the GHL stub, press **Sync now**: the Players list and Detail show the new name; the player stays in the same tab.
7. Move a player to Paused in the portal, change their Program Status in GHL, Sync now: the player is still Paused, and their pause is still open.
8. A player added by Sync now has a copy at once (Detail shows "Copied from GHL").
9. On Detail, an admin presses **Refresh from GHL**: a success Alert appears below the button and the "Copied from GHL" time updates; the tab is unchanged.
10. Refresh with GHL failing: an error Alert below the button; the page still shows the previous copy.
11. A closer, a player and a signed-out visitor don't see the Refresh button; calling `POST /api/players/<id>/refresh` answers 403 (closer, player) or 401 (signed out), and a cross-origin call is refused.
12. Refresh for a contact with no `player_contacts` row answers 404 and stores nothing.
13. A player whose account email doesn't match the contact's email gets the same "mismatch" Home message as today; their CV, guardian and video routes refuse as today.
14. Import (later import) with a contact whose only change is a custom field shows that row as **refresh**; a contact with only `lastActivity` changed shows **no change** (Decision 8).
15. Import apply over 1.8 MB of copies completes; the rows are added with their statuses and every row gets its copy (several chunks).
16. Approving a registration writes GHL as before and adds no Players row and no copy.
17. The Players list API response and its SQL carry no `contact_json` (test).
18. Staging: the import, Sync now and Refresh work; GHL receives no write (read-only config).
19. Portal footer shows 0.3.49.

## To confirm

None; all decided.

## Field list (read from GHL, 10 Nov 2026)

Standard contact fields (40), as returned by `POST /contacts/search` for player-type contacts:

`additionalEmails`, `additionalPhones`, `address`, `assignedTo`, `attributionSource`, `businessId`, `businessName`, `city`, `companyName`, `contactName`, `country`, `customFields`, `dateAdded`, `dateOfBirth`, `dateUpdated`, `dnd`, `dndSettings`, `email`, `firstName`, `firstNameLowerCase`, `followers`, `id`, `inboundDndSettings`, `lastActivity`, `lastAttributionSource`, `lastName`, `lastNameLowerCase`, `locationId`, `opportunities`, `phone`, `phoneLabel`, `postalCode`, `searchAfter`, `source`, `state`, `tags`, `timezone`, `type`, `validEmail`, `website`

Custom fields (190) on the location (`GET /locations/{id}/customFields?model=contact`), sorted by name:

| Name | Key | Type |
|---|---|---|
| Additional Comments | `contact.additional_comments` | LARGE_TEXT |
| Age Group | `contact.age_group` | TEXT |
| Alternative WhatsApp Number | `contact.alternative_whats_app_number` | TEXT |
| Applicant Type | `contact.applicant_type` | TEXT |
| Application Age Band | `contact.application_age_band` | SINGLE_OPTIONS |
| Application Form Date Submitted | `contact.application_form_date_submitted` | DATE |
| Application Gate ID | `contact.application_gate_id` | TEXT |
| Application Motivation | `contact.application_motivation` | SINGLE_OPTIONS |
| Application Past Investment | `contact.application_past_investment` | MULTIPLE_OPTIONS |
| Application Pathway Investment | `contact.application_pathway_investment` | SINGLE_OPTIONS |
| Application Recent Investment | `contact.application_recent_investment` | SINGLE_OPTIONS |
| Application Referral Name | `contact.application_referral_name` | TEXT |
| Application Status | `contact.application_status` | SINGLE_OPTIONS |
| Application Tags | `contact.application_tags` | TEXT |
| Appointment start time | `contact.appointment_start_time` | TEXT |
| Approved CV Link | `contact.approved_cv_link` | TEXT |
| Assigned Closer | `contact.assigned_closer` | TEXT |
| Assigned Editor | `contact.assigned_editor` | SINGLE_OPTIONS |
| Available Date | `contact.available_date` | DATE |
| Browser Timezone | `contact.browser_timezone` | TEXT |
| Budget Currency Group | `contact.budget_currency_group` | TEXT |
| Career Bottleneck | `contact.career_bottleneck` | SINGLE_OPTIONS |
| Career Investment Band | `contact.career_investment_band` | SINGLE_OPTIONS |
| Closer booking link | `contact.closer_booking_link` | TEXT |
| Closer Brief | `contact.closer_brief` | TEXT |
| Closer Meeting Notes | `contact.closer_meeting_notes` | LARGE_TEXT |
| Coach and Team Description | `contact.how_would_a_coach_or_teammate_describe_you` | TEXT |
| College Cost Per Year | `contact.college_cost_per_year` | SINGLE_OPTIONS |
| College Country | `contact.college_country` | SINGLE_OPTIONS |
| Communication and Responsiveness | `contact.communication_and_responsiveness` | TEXT |
| Completed Video Link | `contact.completed_video_link` | TEXT |
| Contact Consent | `contact.contact_consent` | CHECKBOX |
| Contract Expiry Date | `contact.contract_expiry_date` | DATE |
| Countries Preferred | `contact.countries_preferred` | LARGE_TEXT |
| Country Based | `contact.country_based` | TEXT |
| Country Preferences | `contact.country_preferences` | MULTIPLE_OPTIONS |
| Current Club | `contact.current_club` | TEXT |
| Current Country of Residence | `contact.current_country_of_residence` | TEXT |
| Current Residence | `contact.current_residence` | TEXT |
| CV AI Profile Summary | `contact.cv_ai_profile_summary` | LARGE_TEXT |
| CV Editor URL | `contact.cv_editor_url` | LARGE_TEXT |
| CV Image Upload | `contact.cv_image_upload` | FILE_UPLOAD |
| CV Link | `contact.cv_link` | TEXT |
| CV Processing Status | `contact.cv_processing_status` | SINGLE_OPTIONS |
| CV Status | `contact.cv_status` | SINGLE_OPTIONS |
| Date Editor Started | `contact.date_editor_started` | DATE |
| Date Editor Submitted | `contact.date_editor_submitted` | DATE |
| Date Enrolled to Webinar | `contact.date_enrolled_to_webinar` | DATE |
| Discord Username | `contact.discord_username` | TEXT |
| Editing Quality | `contact.editing_quality` | TEXT |
| Education | `contact.education` | TEXT |
| EU Passport Eligibility | `contact.eu_passport_eligibility` | CHECKBOX |
| Fathom Link | `contact.fathom_link` | TEXT |
| First Payment Date | `contact.first_payment_date` | DATE |
| Footage | `contact.footage` | TEXT |
| Full Match Link | `contact.full_match_link` | TEXT |
| FUTXPERFORM Attribution | `contact.futxperform_attribution` | SINGLE_OPTIONS |
| FXP Last Payment Amount | `contact.fxp_last_payment_amount` | TEXT |
| FXP Last Payment Currency | `contact.fxp_last_payment_currency` | TEXT |
| FXP Last Payment Date | `contact.fxp_last_payment_date` | TEXT |
| FXP Payment Intent ID | `contact.fxp_payment_intent_id` | TEXT |
| FXP Payment Note | `contact.fxp_payment_note` | TEXT |
| FXP Payment Option | `contact.fxp_payment_option` | TEXT |
| FXP Payment Type | `contact.fxp_payment_type` | TEXT |
| FXP Total Amount Paid | `contact.fxp_total_amount_paid` | NUMERICAL |
| Height (cm) | `contact.height_cm` | NUMERICAL |
| Highlight Video or Match Footage Link (Optional) | `contact.highlight_video_or_match_footage_link_optional` | TEXT |
| Highlights Video Status | `contact.highlights_video_status` | SINGLE_OPTIONS |
| How soon are you realistically ready to travel for opportunity? | `contact.how_soon` | SINGLE_OPTIONS |
| Inclusive Years | `contact.inclusive_years` | TEXT |
| Income | `contact.income` | TEXT |
| Instagram Handle | `contact.instagram_handle` | TEXT |
| IP Based Country | `contact.ip_based_country` | TEXT |
| Languages Spoken | `contact.languages_spoken` | TEXT |
| Last Check-in Date | `contact.last_checkin_date` | DATE |
| last contacted date | `contact.last_contacted_date` | DATE |
| Latest Opportunity Club | `contact.latest_opportunity_club` | TEXT |
| Latest Opportunity Country | `contact.latest_opportunity_country` | MULTIPLE_OPTIONS |
| Latest Opportunity Date | `contact.latest_opportunity_date` | DATE |
| Latest Opportunity Type | `contact.latest_opportunity_type` | MULTIPLE_OPTIONS |
| Level | `contact.level` | TEXT |
| List of Passports | `contact.list_of_passports` | LARGE_TEXT |
| Main Barrier | `contact.main_barrier` | LARGE_TEXT |
| Main Currency | `contact.main_currency` | TEXT |
| Match | `contact.match` | TEXT |
| Meeting Attendance | `contact.meeting_attendance` | SINGLE_OPTIONS |
| Meeting location | `contact.meeting_location` | TEXT |
| Next Check-in Date | `contact.next_checkin_date` | DATE |
| Opportunity Count | `contact.opportunity_count` | NUMERICAL |
| Opportunity Log | `contact.opportunity_log` | LARGE_TEXT |
| Original Entered Phone | `contact.original_entered_phone` | TEXT |
| Overall satisfaction | `contact.overall_satisfaction` | TEXT |
| Parent Country of Residence | `contact.parent_country_of_residence` | TEXT |
| Parent Email | `contact.parent_email` | TEXT |
| Parent Involvement | `contact.parent_involvement` | CHECKBOX |
| Parent Name | `contact.parent_name` | TEXT |
| Parent Phone Number | `contact.parent_phone_number` | PHONE |
| Partner Access | `contact.partner_access` | MULTIPLE_OPTIONS |
| Passport | `contact.passport` | TEXT |
| Passport Countries | `contact.passport_countries` | TEXT |
| Passport Region | `contact.passport_region` | MULTIPLE_OPTIONS |
| Passports Held | `contact.passports_held` | TEXT |
| Pathway Investment | `contact.application_funding` | SINGLE_OPTIONS |
| Pathway Result | `contact.pathway_result` | TEXT |
| Payment Amount Sent | `contact.payment_sent` | TEXT |
| Payment Plan | `contact.payment_plan` | MULTIPLE_OPTIONS |
| Payment Status | `contact.payment_status` | MULTIPLE_OPTIONS |
| Player Age | `contact.player_age` | TEXT |
| Player Availability | `contact.player_availability` | SINGLE_OPTIONS |
| Playing Level Information | `contact.playing_level_information` | LARGE_TEXT |
| Playing Style | `contact.how_would_you_describe_your_playing_style` | TEXT |
| Playing Style Notes | `contact.playing_style_notes` | LARGE_TEXT |
| Portal Access Enabled | `contact.portal_access_enabled` | CHECKBOX |
| Portal Role | `contact.portal_role` | SINGLE_OPTIONS |
| Position/s | `contact.positions` | TEXT |
| Possible Highlights | `contact.is_there_anything_else_that_should_be_highlighted` | TEXT |
| Preferred Foot | `contact.preferred_foot` | MULTIPLE_OPTIONS |
| Preferred Region | `contact.preferred_region` | MULTIPLE_OPTIONS |
| Previous Club Name | `contact.previous_club_name` | TEXT |
| Previous Country Club | `contact.previous_country_club` | TEXT |
| Primary Position | `contact.primary_position` | MULTIPLE_OPTIONS |
| Product Name | `contact.product_name` | TEXT |
| Proficiency | `contact.proficiency` | SINGLE_OPTIONS |
| Program Access | `contact.program_access` | MULTIPLE_OPTIONS |
| Program End Date | `contact.program_end_date` | DATE |
| Program Extension End Date | `contact.program_extension_end_date` | DATE |
| Program Start Date | `contact.program_start_date` | DATE |
| Program Status | `contact.program_status` | MULTIPLE_OPTIONS |
| Purchase Date | `contact.purchase_date` | DATE |
| Reference | `contact.reference` | TEXT |
| Review Contact ID | `contact.review_contact_id` | TEXT |
| Reviewer Decision | `contact.reviewer_decision` | RADIO |
| Revision Completed Link | `contact.revision_completed_link` | TEXT |
| Revision Notes | `contact.revision_notes` | LARGE_TEXT |
| Revisions Resource Link | `contact.revisions_resource_link` | TEXT |
| Revisions Review Link | `contact.revisions_review_link` | TEXT |
| Role Played | `contact.what_role_do_you_normally_perform_for_your_team` | TEXT |
| Route Destination | `contact.route_destination` | TEXT |
| Second Payment Date | `contact.second_payment_date` | DATE |
| Secondary Position | `contact.secondary_position` | MULTIPLE_OPTIONS |
| Selected Webinar Schedule | `contact.selected_webinar_schedule` | TEXT |
| Shortlist Status | `contact.shortlist_status` | SINGLE_OPTIONS |
| Social Media Handles | `contact.social_media_handles` | TEXT |
| Split Payment Commitment | `contact.split_payment_commitment` | SINGLE_OPTIONS |
| Split Payment Promissory Date | `contact.split_payment_promisory_date` | DATE |
| Strongest Quality | `contact.what_are_your_strongest_football_qualities` | TEXT |
| Submission Status | `contact.submission_status` | RADIO |
| Target | `contact.target` | TEXT |
| Target Level | `contact.target_level` | SINGLE_OPTIONS |
| Third Payment Date | `contact.third_payment_date` | DATE |
| Time Submitted | `contact.time_submitted` | TEXT |
| Timeline | `contact.timeline` | TEXT |
| Timezone Picked | `contact.timezone_webinar` | LARGE_TEXT |
| Top 3 Football Achievements | `contact.achievements` | TEXT |
| Total Amount Paid | `contact.total_amount_paid` | MONETORY |
| Total Football Investment | `contact.total_football_investment` | SINGLE_OPTIONS |
| Transfer Delay Reason | `contact.transfer_delay_reason` | SINGLE_OPTIONS |
| Transfer Timeline | `contact.transfer_timeline` | SINGLE_OPTIONS |
| Transfermarkt Link | `contact.transfermarkt_link` | TEXT |
| Turnaround Time | `contact.turnaround_time` | TEXT |
| Typed Commitment Confirmation | `contact.typed_commitment_confirmation` | TEXT |
| UTM Campaign | `contact.utm_campaign` | TEXT |
| UTM Content | `contact.utm_content` | TEXT |
| UTM Date Added | `contact.utm_date_added` | DATE |
| UTM Medium | `contact.utm_medium` | TEXT |
| UTM Source | `contact.utm_source` | TEXT |
| UTM Term | `contact.utm_term` | TEXT |
| Value for Price | `contact.value_for_price` | TEXT |
| Video Highlight | `contact.video_highlight` | TEXT |
| Video Link | `contact.video_link` | LARGE_TEXT |
| Video Resource Link | `contact.video_resource_link` | TEXT |
| Video Review Link | `contact.video_review_link` | TEXT |
| Video Status | `contact.video_status` | SINGLE_OPTIONS |
| Visa Status | `contact.visa_status` | SINGLE_OPTIONS |
| Visas Held | `contact.visas_held` | TEXT |
| Webinar Attendance | `contact.webinar_attendance` | CHECKBOX |
| Webinar Budget | `contact.webinar_budget` | SINGLE_OPTIONS |
| Webinar Comment | `contact.webinar_comment` | LARGE_TEXT |
| Webinar Evaluation | `contact.webinar_evaluation` | CHECKBOX |
| Webinar Investment Band | `contact.webinar_investment_band` | SINGLE_OPTIONS |
| Webinar Meeting Link | `contact.webinar_meeting_link` | LARGE_TEXT |
| Webinar Requirements | `contact.webinar_requirements` | SINGLE_OPTIONS |
| Weight (kg) | `contact.weight_kg` | NUMERICAL |
| What level are you currently playing? | `contact.application_playing_level` | SINGLE_OPTIONS |
| WhatsApp 24-Hour Commitment | `contact.whats_app_24_hour_commitment` | CHECKBOX |
| WhatsApp Confirmation | `contact.whats_app_confirmation` | SINGLE_OPTIONS |
| WhatsApp Country Code Base | `contact.whatsapp_country_code_base` | TEXT |
| WhatsApp Number | `contact.whatsapp_number` | PHONE |
| whatsapp_gate_status | `contact.whatsapp_gate_status` | TEXT |
| Youtube Link | `contact.youtube_link` | TEXT |

