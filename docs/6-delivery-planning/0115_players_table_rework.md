# Plan: Players table rework (scouting board)

Status: PR A of 3 built, not deployed (27 Nov 2026, branch `feat/153-players-table-a`, portal 0.73.0, no migration). PR B and PR C not started.

The contract is GitHub issue #153: the spec in the issue body, the Technical Writer's acceptance criteria and the owner and Senior Developer decisions of 26 Nov. Where this plan and the issue differ, the issue wins. This file records what each PR built and what the next PR must know.

## Slices

| PR | Scope | State |
|---|---|---|
| A | One query parser, rows, tab counts, region counts, All tab, flow 2 registrations on Onboarding, sort, wider search, row-based actions, URL state, inline filter panel, DS chip toggle group | Built (portal 0.73.0) |
| B | Split positions and Level in the snapshot, the column registry and picker, Status/Age/Passport/Positions/Level/Manager/Payment/Video columns, Cards view, mobile (700px and under), DS skeleton rows, position chips, column picker, selectable cards | Not started |
| C | Selection across pages, Export and Copy, saved views (migration 0078 or next free), Issues column and Needs Attention (dash until the owner confirms) | Not started |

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
