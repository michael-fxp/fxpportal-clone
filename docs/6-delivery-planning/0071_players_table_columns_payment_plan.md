# Plan: Players table columns by parameter, and a Payment Plan column

Status: built, not deployed (portal 0.3.14).

Owner's request: the Players table's columns are set by parameters; Partners leaves the Onboarding table; every Players table shows a Payment Plan column (Split or Full Payment).
Admins can then see how each player pays without opening them. Read only: nothing is written to GHL.

Branch `feat/0071-players_table_columns_payment_plan`. Size medium.

## Current state

- **Table:** `apps/portal/src/components/players-page.tsx`. `playerColumns(tab, handlers)` returns the same seven columns on all four tabs (Player name, Window, Passport region, Passport country, Player position, Partners, Actions). `tab` only changes the name tooltip and the Actions menu. `PlayersPage` passes the result to the design-system `RecordDataTable` through its existing `columns` prop (`apps/shared/design-system/src/components/data-table.tsx`). Only `PlayersPage` uses `playerColumns`. `tests/players-menu.test.ts:109` asserts the exact header list.
- **Rows:** `/api/players` (admin only; `src/app/api/players/route.ts`) calls `listPlayers` in `src/server/ghl.ts`, which maps GHL contacts with `mapPlayer` (`src/lib/players.ts`). Search results carry each contact's custom fields, so reading one more field costs no extra GHL request. `Player` has no plan today. Page size is at most 100 (`route.ts`, `listPlayers`).
- **Pattern to copy:** the pause-reason lookup in the route: `openPauseReasons` (`src/server/player-workflow.ts`) reads D1 by contact IDs, and a failure only hides the value.
- **Filters:** the Advanced filter modal (`player-filters-modal.tsx`) has a Partners group and does not know the tab. `advanced` state in `PlayersPage` stays set when the tab changes.
- **D1 plan value:** `onboarding_submissions.answers_json.paymentPlan` is `full`, `split`, `custom` or empty (optional on the form). `ghl_contact_id` is required when approved. Approvals labels it with `paymentPlanLabel` (`src/lib/onboarding.ts`). The payments ledger has no separate plan value. Players onboarded before the portal have no D1 rows (plan 0068).
- **GHL plan value:** the portal has not written any payment field to GHL since plan 0027, so the GHL field is not filled by portal onboarding.
- **D1 limit:** 100 bound parameters per query (checked on the Cloudflare D1 limits page, updated 30 Oct 2026). A full page of 100 IDs fits only if the query binds nothing else.
- **Closers' My Players** (`src/components/closer-players.tsx`) is a separate table from D1.

### Live GHL check (5 Nov 2026, read only, counts only)

Field **Payment Plan** (`contact.payment_plan`, multiple options) exists with options **Full** and **Split**. There is no Custom option.

| Players list | Players | Plan filled | Full | Split |
|---|---|---|---|---|
| Active | 124 | 58 (47%) | 50 | 8 |
| Completed | 58 | 29 (50%) | 26 | 4 |
| Paused | 16 | 11 (69%) | 10 | 1 |
| Onboarding | 59 | 33 (56%) | 17 | 16 |
| All of the required contact type | 263 | 134 (51%) | 105 | 30 |

- One contact, in Completed, has both Full and Split, which is why that row's Full and Split add up to one more than filled.
- 257 of the 263 are in one of the four lists; the other 6 are in none.
- **FXP Payment Type** and **FXP Payment Option** exist and are filled on 0 contacts: not usable.
- **Payment Status** (Paid in Full, Not Paid, Deposit, Completed (Split Paid)) is filled on 125. It says what was paid, not the plan, so a finished split can read Paid in Full: not used.
- **Not measured:** how many of the 129 players without a GHL value have a D1 value. No production D1 read was made.

## Scope

**In**

- Column list set by a parameter, per tab; Partners removed from Onboarding only.
- Payment Plan column on the four `/players` tabs.
- Plan value on the `/api/players` rows; tests; README; `PLAN_STATUS.md`; portal version bump.

**Out**

- Closers' My Players (the owner said "in the Players"; it is a separate table).
- Filter or sort by plan, editing a plan, writing a plan to GHL, backfill.
- Player Detail, Actions menus, workflow actions, production deploy.

## Approach

Built on the answers in **Decisions**.

**Columns (question 4)**

- In `players-page.tsx`, each column gets a typed key: `PlayerColumnKey`.
- `TAB_COLUMNS: Record<PlayerTab, PlayerColumnKey[]>` lists the columns per tab, in order.
- New signature: `playerColumns(tab, handlers, visible = TAB_COLUMNS[tab])`. The result still goes to `RecordDataTable` through `columns`. No design-system change.

**Column order (default)**

- Payment Plan is the last data column, right before Actions.
- Active, Completed, Paused: Player name, Window, Passport region, Passport country, Player position, Partners, Payment Plan, Actions.
- Onboarding: the same without Partners.

**Display (defaults)**

- Header `Payment Plan`. Values use the owner's words: `Full Payment` and `Split`. Approvals keeps its own `Full` label, and `paymentPlanLabel` does not change.
- No value shows the table's existing muted dash, not a blank.
- Custom (question 2): a row whose plan is `custom` shows the same muted dash; `Custom` is never displayed.

**Data (question 1)**

- `Player` gains `paymentPlan: "full" | "split" | "custom" | ""`.
- `FIELD_LABELS` gains `paymentPlan: ["Payment Plan"]`. `mapPlayer` reads it through a pure helper, `planFromGhl(value)`: it accepts the list or text form, is case-insensitive, and gives `""` for anything unknown. If both Full and Split are set it gives `split`, since that is the plan with instalments (one contact today).
- New `paymentPlans(database, contactIds)` beside `openPauseReasons`:
  - Reads `json_extract(answers_json, '$.paymentPlan')` from `onboarding_submissions` where `ghl_contact_id IN (...)`.
  - Keeps only valid values, written as literals so only the IDs are bound (100 IDs fit).
  - Newest first (`submitted_at DESC, rowid DESC`); the newest row with a value wins. `custom` counts as a value, so a newer Custom beats an older Full or Split.
- The route calls it on all four tabs, including with advanced filters and search, and lays the D1 value over the GHL value. A `custom` value is laid over too: it stops at the dash and does not fall through to GHL, even when GHL says Full or Split. Only a player with no D1 plan value falls back to GHL. A failed lookup logs `players_plan_lookup_failed` with no personal data and keeps the GHL value; the table still loads.
- Rows stay keyed by GHL contact ID. **Email is not used** (default): list rows do not carry it, adding it would send more personal data to the browser, and an unlinked submission may still be pending or rejected. A linked row is enough, since approval sets the link.
- No migration, no new GHL request, no GHL write.

**Filters (question 3):** no filter changes; the Partners filter stays on every tab, as the owner asked only about the column.

**Tests**

- `tests/players-menu.test.ts`: header lists per tab, Partners absent on Onboarding, a custom `visible` list is respected and keeps its order, plan labels and dash, `custom` shows the dash and never the word Custom; add the field to the `Player` fixtures (also `tests/players.test.ts`).
- `tests/players.test.ts`: `planFromGhl` cases (Full, Split, both, array, unknown, empty).
- New `tests/players-list-api.test.ts`, through the real route with a local D1 (`openPortalDb`) and the GHL stub, in the style of `tests/player-detail-api.test.ts`:
  - D1 beats GHL; empty D1 falls back to GHL; neither gives empty.
  - D1 `custom` with GHL Full stays `custom`, with no fall-through; a newer `custom` beats an older `split`.
  - Newest submission wins; an unlinked submission with the same email is ignored.
  - A failing D1 lookup still answers 200 with the GHL values.
  - A full page of 100 rows works.
  - 401 and 403 hold; the stub saw only the field read and `/contacts/search`.
- `e2e/80-players.spec.ts`: Payment Plan header on all four tabs; Partners header on three and not on Onboarding.

**Docs:** `apps/portal/README.md` Players section, this plan's As built, `PLAN_STATUS.md`.

## Risks

- **Many dashes.** 49% of players have no GHL value, and the D1 count is unknown. Without a backfill (out of scope) the column will not be complete, and a dash means "not recorded", not "unpaid". QA reports the visible share per tab on staging.
- **Custom looks like not recorded.** A Custom player shows the same dash as a player with no plan, even if GHL has a value. The owner chose this; the rule is in the README and Approvals still shows Custom.
- **GHL and D1 disagree.** D1 wins, and the admin sees one value with no sign of the other. Mitigation: the rule is in the README.
- **Staging shows less D1 data.** Staging reads the production GHL location but has its own D1, so most values there come from GHL. QA seeds one approved staging submission to see a D1 value.
- **The GHL field is hand-edited or renamed.** Unknown values show a dash and a rename empties the column; both are harmless to the table. The field list is cached for an hour.
- **Wider table.** One more column on three tabs; `ds-table-scroll` already scrolls sideways. QA checks phone width.
- **`Player` is shared.** `mapPlayerDetail` spreads it, so `/api/players/[id]` gains an unused field. The Player Detail page must look the same (Acceptance 9).

## Todo

- [x] `lib/players.ts`: `paymentPlan` on `Player`, `FIELD_LABELS` entry, `planFromGhl`, `mapPlayer`.
- [x] `server/player-workflow.ts`: `paymentPlans`; `api/players/route.ts`: overlay on all tabs with failure fallback.
- [x] `players-page.tsx`: column keys, `TAB_COLUMNS`, `visible` parameter, Payment Plan column, Partners off Onboarding.
- [x] Unit, API and e2e tests as listed.
- [x] README, portal version bump, `PLAN_STATUS.md`, As built.
- [x] `pnpm run check`.
- [ ] Browser check with `fxp-verify-behavior` and the e2e spec: QA's step in `fxp-plan-build-qa`.

## Acceptance

1. Active Players, Completed Players and Paused Players show these headers in order: Player name, Window, Passport region, Passport country, Player position, Partners, Payment Plan, Actions.
2. Onboarding shows the same headers without Partners. Switching tabs adds and removes the column with no reload of the page and no layout error.
3. A player whose GHL Payment Plan is Full and who has no portal submission shows `Full Payment`; with Split, `Split`.
4. An approved player whose portal submission says Split shows `Split` even when GHL says Full. A portal submission with no plan falls back to GHL.
5. A player with no plan anywhere shows the muted dash, and their row, name link and Actions menu work as before.
6. A player whose newest portal plan is Custom shows the muted dash, even when GHL says Full or Split. The word `Custom` never appears in the column.
7. With a filter or a search applied, and on any page, the Payment Plan column still shows the right values; a page size of 100 loads.
8. If the D1 lookup fails, the table still loads and shows the GHL values. No error message appears.
9. Unchanged: Actions menu items per tab, Mark complete, Pause, Unpause and Renew, the Paused name tooltip, the Player Detail page, the Advanced filter modal (Partners filter included), Approvals, and closers' My Players.
10. A closer or staff user still gets 403 from `/api/players` and cannot open `/players`.
11. Loading the table sends GHL only the field read and `/contacts/search`; no GHL contact changes.

## Decisions

| # | Question | Decision | Note |
|---|---|---|---|
| 1 | Plan source | Portal first, then GHL | The portal's submission wins; GHL fills the rest |
| 2 | Custom plan | Show a dash | Not the recommended option. A portal `custom` stops at the dash and does not fall through to GHL |
| 3 | Partners filter on Onboarding | Keep it; no filter change | Still narrows Onboarding by a value not shown in the table |
| 4 | Column parameter | Per-tab column list in the Players page, passed as a parameter to `playerColumns` | No design-system change |

## To confirm

None; all answered.

## As built

Built 5 Nov 2026, portal 0.3.14, no migration and no design-system change.

- **Columns:** `PlayerColumnKey`, `TAB_COLUMNS` and `playerColumns(tab, handlers, visible = TAB_COLUMNS[tab])` in `players-page.tsx`, as planned. Onboarding's list is the full list without `partners`.
- **Data:** `PaymentPlan`, `planFromGhl`, the `FIELD_LABELS` entry and `mapPlayer` in `lib/players.ts`; `paymentPlans` in `server/player-workflow.ts`; the overlay in `api/players/route.ts`. A failure opening the database is treated like a failed lookup.
- **Tests:** `tests/players-list-api.test.ts` is new; `tests/players-menu.test.ts`, `tests/players.test.ts`, `tests/player-detail-ui.test.ts` (fixture only) and `e2e/80-players.spec.ts` are updated. The e2e spec has not been run; QA runs it (the suite defaults to the production URL).
- **Not run by the developer:** the browser check; QA does it with `fxp-verify-behavior`, including the visible share per tab on staging (see Risks).
- **Not measured:** how many players without a GHL value have a D1 value (no production D1 read).
