# Plan: Players table rework (scouting board)

Status: PR A merged (047784fe, portal 0.73.0). PR B merged (cab587db, portal 0.74.0). PR C of 3 built, not deployed (27 Nov 2026, branch `feat/153-players-table-c`, portal 0.75.0, migration 0077). Left: the Issues column, `issues=critical` and Needs Attention, once the owner confirms which issues count (decision 6).

The contract is GitHub issue #153: the spec in the issue body, the Technical Writer's acceptance criteria and the owner and Senior Developer decisions of 26 Nov. Where this plan and the issue differ, the issue wins. This file records what each PR built and what the next PR must know.

## Slices

| PR | Scope | State |
|---|---|---|
| A | One query parser, rows, tab counts, region counts, All tab, flow 2 registrations on Onboarding, sort, wider search, row-based actions, URL state, inline filter panel, DS chip toggle group | Built (portal 0.73.0) |
| B | Split positions and Level in the snapshot, the column registry and picker, Status/Age/Passport/Positions/Level/Payment/Issues (dash)/Video/Player ID/YouTube columns (no Manager: no source), Cards view, mobile (700px and under), DS skeleton rows, position chips, column picker, selectable cards | Merged (cab587db, portal 0.74.0) |
| C | "Select all N matching", Export and Copy, saved views (migration 0077), DS PromptModal, Dropdown list name and the pinned Actions divider (PR B QA). Issues and Needs Attention stay a dash or hidden until the owner confirms (decision 6) | Built (portal 0.75.0) |

## PR A: what changed

- `lib/player-query.ts` (new): `parsePlayerQuery`, `playerQueryString`, `filtersOf`, `clearFilters`, `withChange`, `sortRows`, `AGE_BANDS`, `SORT_OPTIONS`, `VIEW_TABS`. The page and `GET /api/players` both use it. Keys: `tab`, `q`, `region`, `age`, `pos`, `secondary`, `countries`, `partners`, `preferred`, `tm`, `club`, `sort`, `dir`, `page`, `pageSize`. Legacy keys `status`, `positions`, `ageMin`, `ageMax` still work; a new key wins. Bad values fall back to the default (the API no longer answers 400 for them).
- `lib/players.ts`: `REGISTRATION_STATUSES` covers flow 2 (`proof_uploaded`, `card_requested`, `card_link_sent`, `funds_received`). `Player.status` is the contact's D1 status. `matchesAdvanced` leaves a registration out under any club or TM filter. The filters modal draft helpers and `filtersToParams` are gone.
- `server/players-store.ts`: `queryPlayers` (contacts plus open registrations on All and Onboarding, filters, sort, page, region counts) and `tabCounts` (null on a failed count, so the page hides the counts). Search adds the snapshot's club and passport countries, read only from valid JSON. A page past the end gives the last page.
- `server/onboarding-registrations.ts`: `openRegistrations` and `countRegistrations`; a registration linked to a contact already in `player_contacts` is left out everywhere (the contact stands for it). The dashboard Onboarding count follows.
- `GET /api/players` answers `{ seeded, rows, total, page, pageSize, counts, regionCounts }`. The pause reason is looked up for every paused row on every tab. The default tab is All and the default page size 20.
- Page: header (eyebrow, title, search with "/", Field check, Import from GHL, New player), tabs with counts, the inline filter panel (it replaced the modal), the results bar (total, EU and Non-EU badges, sort), the table. Actions and the Status column follow the row's status. All view state is in the URL (`router.push` for tab, filters, sort and page; `router.replace` for typing and page size).
- DS: `ChipToggleGroup` (`aria-pressed` pill buttons, story and test), `Tabs` `count`/`countLabel` (story and test), `RecordDataTable` `emptyMessage` takes a node.

## PR A decisions (not settled by the issue)

1. Default tab All and default page size 20 in the parser; the page and API share them.
2. Level sort: the key parses and the sort supports it (`SortableRow.level`), but the option is hidden until PR B gives rows a level.
3. "Include secondary" is parsed and kept in the URL with `pos`; the checkbox is hidden until PR B, and a position matches any listed position (every snapshot has an unknown split today).
4. Tab counts ignore the search as well as the filters. Clear resets the search too, and keeps the tab, sort and page size.
5. More filters opens inside the panel instead of a modal: countries, partners, preferred countries, TM link and club.
6. Status column on All and Onboarding: a registration shows its approval label, a contact its D1 status (Onboarding contacts no longer show "Approved").
7. The "/" key: the navbar's Go to page search also uses "/", so the Players page listens first (capture) and focuses its own search.

## What PR B must know

- Columns: `TAB_COLUMNS` and `playerColumns(tab, handlers, visible)` in `components/players-page.tsx` are the seam for the keyed column registry (`PlayerColumnKey`) and the `cols` URL key. Add `cols`, `view` and `level` to `PlayerQuery`, `parsePlayerQuery` and `playerQueryString`.
- Level: set `SortableRow.level` in `contactRows` and `openRegistrations` (higher rank sorts first with `dir=desc`), then add the Level options to `SORT_OPTIONS`.
- Positions: `filtersOf` passes `pos` as `positions`; with split positions, apply `secondary` and the unknown-split rule in `matchesAdvanced`, and show the "Include secondary" checkbox in `PlayerFilterPanel`.
- #297 is merged: `playerNumbersFor` and `youtubeLinksFor` are available for the Player ID and YouTube columns.
- Mobile: the page wraps at 390px but the table still scrolls sideways; PR B replaces it with Cards.

## PR B: what changed

- Snapshot (`list_json`, written by `mapPlayer` at import, sync and edit): `primaryPositions`, `secondaryPositions` (a code in both is main only) and `level` (GHL Application Playing Level through `tierOf`). `positions` stays the merged list. A snapshot written before PR B has no split (`primaryPositions` unset = unknown split) and no level until the next sync or import rewrites it. No migration and no stored column: `payment_plans` is untouched.
- `lib/levels.ts` (new): `LEVEL_TIERS`, `levelTier`, `tierOf`, `asTier`, `levelRank` (Amateur 1 to Mid pro 5, College or academy 0). `lib/registration.ts` re-exports them. `PLAYING_LEVEL_FIELD_ID` moved to `lib/players.ts` (`lib/intake-fields.ts` re-exports it) to avoid an import cycle.
- `lib/player-columns.ts` (new): the keyed registry `PLAYER_COLUMN_KEYS` (name, status, playerId, age, passport, positions, level, payment, issues, video, youtube, partners, window, actions), `COLUMN_HEADERS`, `FIXED_COLUMNS` (name, actions), `defaultColumns(tab)`, `parseColumns`, `columnsValue`, `visibleColumns`. Defaults: Status on All and Onboarding only, Partners on all but Onboarding, Window, Player ID and YouTube hidden.
- `lib/player-query.ts`: `level` (one tier), `view` (`cards`; `table` is the default) and `cols` (the optional columns, comma separated in registry order, `none` for none, left out when it is the tab default). `filtersOf` passes `secondary` and `level`. Level sort options added; `sortRows` puts College or academy after the pro scale and blanks last in both directions. `POSITION_NAMES` moved here. Clear keeps the view and the columns.
- `lib/players.ts`: `matchesAdvanced` matches positions on the main positions only, unless `secondary` is set or the split is unknown; the level filter. New types `PaymentCell`, `PaymentState`, `VideoState`, and page-only `Player` fields (`playerNumber`, `youtubeUrl`, `payment`, `video`) that the snapshot type leaves out.
- `server/player-list-extras.ts` (new): `planLevels` (the newest linked not-superseded submission's `payment_plans.playing_level`, read for every row because the Level filter and sort need it; a registration row uses its own plan), `paymentCells` (the payment state rules, page only), `flow1State`, `flow2Plan`, `flow2State`, `videoStatuses`, `videoStateOf`. Ids bound as one JSON value with `json_each`, so a page of 100 fits D1's limit.
- `server/players-store.ts`: rows get the plan level over the snapshot level; `withPageExtras` adds payment, video, player number (`playerNumbersFor`) and YouTube (`youtubeLinksFor`) for the page; each failed lookup is logged and hides that value only. `paymentPlans` (plan 0071 overlay, newest submission with a valid plan) is gone: `paymentPlan` now follows the newest linked submission (a newest one with no valid plan falls back to GHL).
- Page: the column registry (`playerColumns(tab, handlers, visible)`), Columns picker (DS `ColumnPicker`, table view only), Table/Cards `SegmentedControl`, Cards (DS `SelectableCardList` and `PlayerCard`) with the same pager (DS `TablePagination`), skeleton rows (8) and cards, row and card checkboxes named "Select <player name>", "N selected" with Clear selection (kept across pages, cleared by a tab, filter, search or sort change). At 700px and under: Cards only, the toggle and picker hidden, the filter panel behind a Filters button with a count, Field check and Import from GHL in the header's More menu. Filter panel: Level dropdown, Include secondary checkbox (disabled without a position), shorter search placeholder.
- DS: `PositionChips`, `ColumnPicker`, `SelectableCardList`, `TablePagination` (split out of `RecordDataTable`), `RecordDataTable` `skeletonRows`, `rowName` and `selectedCount` (off on Players: the results bar shows the count, so no empty toolbar), `Dropdown` `aria-labelledby` (fixes PR A QA: Age and Sort had no name), icons `columns` and `cards`. Stories in `data.stories.tsx`; tests in `tests/players-table-pieces.test.tsx`.

## PR B decisions (not settled by the issue)

1. No migration: split positions and level live in the `list_json` snapshot; the plan level is read from `payment_plans` at request time. Old snapshots are not recovered from `contact_json` (that needs the field list per row); they show the unknown split until the next sync. The next manual import preview lists every contact as changed once (its snapshot gains the new keys).
2. Manager is left out (no source), per the PR B brief; the spec's dash column is not built.
3. Issues is a column shown by default with the dash for every row (decision 6), so the layout does not shift when PR C fills it.
4. Player ID and YouTube are in the picker, hidden by default; the club shows under the player's name.
5. Cards show a fixed set (name, ID, status, age, passport, positions, level, payment, issues, video, actions); the picker applies to the table only and is hidden in Cards view.
6. A registration with a flow 2 plan has a level (its own `playing_level`), so the Level filter can match it.
7. Flow 2 Custom plans: Paid in full needs every instalment of `schedule_json` recorded in full (the rule's seq 1 and 2, extended).
8. The table is wider than the card at 1280px with the default columns: it scrolls sideways inside the card and the Actions column is pinned to the right edge.
9. Payment labels are "Full", "Split", "Custom" and "Full (card)" (was "Full Payment"), with a state badge: Paid in full (success), Overdue (danger), Payment recorded (info), No payment and No schedule (neutral).

## What PR C must know

- Selection: page state `selected` (a `Set` of row ids) in `PlayersPage`, cleared when `selectionScope(query)` changes. Add "Select all N matching" and send the ids or the query to export and copy.
- CSV columns: use `visibleColumns(query.tab, query.cols)` without `actions`, headers from `COLUMN_HEADERS`; cell text from the `Player` fields (`payment`, `video`, `playerNumber` via `formatPlayerId`, `youtubeUrl`, `level`, `primaryPositions`/`secondaryPositions`). Export ignores `page`/`pageSize`, so call `withPageExtras` in batches of 100 over the whole set.
- Issues: replace `issuesCell` in `players-page.tsx` and the card's Issues fact; add `issues` to `PlayerQuery` next to `level`.
- Saved views store `playerQueryString(query)`; it already carries `view`, `cols` and `level`.
- Migration: main's highest is 0076; take the next free number at build time.

## PR C: what changed

- Migration `0077_player_views.sql`: `player_views(id, account_id → account ON DELETE CASCADE, name 1 to 60, query ≤ 2000, created_at, updated_at, UNIQUE(account_id, name))`. Additive; no other table changes.
- `server/players-store.ts`: `matchingRows` is the filtered, sorted set, shared by `queryPlayers` (the page) and the new `selectedPlayers` (Export and Copy: page and pageSize ignored; with `ids`, only ids still in the set, the others counted as `skipped`; the page-only columns read with `withPageExtras` in batches of 100). `MAX_SELECTED_IDS` is 1000.
- `lib/player-export.ts` (new): RFC 4180 CSV writer (UTF-8 BOM, CRLF, every field quoted, quotes doubled), formula guard (`=`, `+`, `-`, `@`, tab, CR get a leading `'`), `cellText` per column (badge text as plain text, blank for the dash), `exportColumns` (visible columns without Actions), `copyText` (one Copy profile block per player).
- Routes: `POST /api/players/export` (CSV download, `X-Skipped-Count`, `X-Row-Count`, audit event `players.exported` with counts, scope, tab and columns only) and `POST /api/players/copy` (`{ text, count, skipped }`), both through `server/players-bulk.ts` (same origin, active session, `can(user, "players.list")`, body `{ query, ids? }`, at most 1000 ids). `GET|POST /api/players/views` and `PATCH|DELETE /api/players/views/[id]` (`server/player-views.ts`): own rows only (another admin's id is 404), 20 per admin, names unique ignoring case, the query normalised without the page.
- `lib/clipboard.ts` (new): `copyFetched` writes a `ClipboardItem` whose text is the fetch's promise from inside the click (Safari keeps the user activation); where `ClipboardItem` is missing or the write is refused it falls back to `writeText` after the fetch. Checked locally on WebKit and Chromium.
- Page: "Select all N matching" once the whole page is ticked ("All N selected" sends the query, not ids); the header Export (the whole filtered set, on mobile too) and the results bar Export and "Copy N blocks" (the selection, else the set); notices (left-out ids, failures) below their own button; Save view and the Saved views menu (open a view; Manage saved views renames and deletes). Components `player-bulk-actions.tsx` and `player-views.tsx`.
- DS: `PromptModal` (one line of text, with a story), icons `bookmark` and `file-csv`, `Dropdown` list named by its `aria-labelledby` (`listNaming`, PR B QA). CSS: a hairline and soft shadow on the pinned Actions column (PR B QA).

## PR C decisions (not settled by the issue)

1. The CSV has a Club column after Player, because the table shows the club under the name. No email, phone or other contact detail.
2. Copy leaves registrations out (their menu has no Copy profile); the toast counts the profiles copied.
3. A saved view stores the query without the page (it opens on page 1) and keeps the page size, view and columns.
4. Unticking a row while "Select all N matching" is on keeps the page's other rows ticked and drops the rest of the set.
5. Export and Copy answer 409 before the seed. A view name is trimmed and inner spaces are collapsed.
