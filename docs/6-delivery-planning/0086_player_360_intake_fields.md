# Plan: Player 360 intake fields

Status: built, not deployed (portal 0.3.52).

Show the "Football intake field map" on the admin Player Detail (`/players/[id]`): Application form (50 fields), CV + highlights (29) and Shortlist (12), in the groups of the field map, read from the D1 contact copy (0084). The player's own Home gets the same tab with CV + highlights and Shortlist only; Application form data never reaches the player.
Branch `feat/0086-player_360_intake_fields` from `main`. Size medium-large. No D1 migration, no GHL write.

## Current state

- Player Detail (plans 0068, 0080): `src/components/player-detail.tsx` (`PlayerDetailView`), tabs in `src/lib/player-detail.ts` (`DETAIL_TABS`: Overview, Assets, Opportunities, Activity, Social Media, Payments; the player's own Home gets Overview, Assets, Activity via `detailTabs("player")`). Missing values show `NOT_RECORDED` ("Not recorded").
- Fields: `src/lib/players.ts` `FIELD_LABELS` (11 keys), `matchLabels` / `matchFieldDefs` (match by field name or `fieldKey`, exact, leaf, normalised), `mapPlayerDetail`.
- Data (0084, built, not deployed): `player_contacts.contact_json` holds every standard field and all custom fields by id; `ghl_fields` (id, field_key, name, data_type). `src/server/ghl-copy.ts` `playerProfile` reads the copy, else live GHL without storing; `src/lib/ghl-contact.ts` `fromCopy` rehydrates the GHL shape. `src/server/player-detail.ts` composes the page.
- Field ids: 27 confirmed in `docs/1-operations-and-portal-specs/ghl-player-application-form-fields.md` ("Native GHL backing fields"). Already mapped: Primary/Secondary Position, Current Club, Passports Held, Preferred Countries, Transfermarkt Link; standard: names, phone, email, date of birth, country. About 50 not confirmed in the repo: most CV + highlights fields, several investment and attribution fields, Contract Expiry Date, Visas Held, Available Date.
- DS: `ReviewSections` (`review-sections.tsx`: titled sections of label/value rows, `emptyText`), `Card`, `DetailColumns`, `Tabs`.
- Tests pinning Detail output: `tests/player-detail.test.ts`, `player-detail-ui.test.ts`, `player-detail-player.test.ts`, `player-copy-api.test.ts`.
- Overlaps: CV Image Upload vs 0075 CV workflow; Highlights Video Status / Media Link vs 0076; Shortlist vs 0077 (proposed).

## Scope

In:
- `src/lib/intake-fields.ts`: the field map as data (3 collections, groups, fields: label, wanted names, optional confirmed id, kind `text|date|link|list|file|phone`), plus `intakeSections(contact, fields)` → `ReviewSection[]` per collection.
- A new tab "Intake" (decision 1): admin sees three `Card`s (Application form, CV + highlights, Shortlist); the player on their own Home sees two (CV + highlights, Shortlist) (decision 2).
- Server-side audience filter: for the player audience, Application form sections are never built or serialised (decision 2).
- Unit tests; Detail UI test for the tab; portal 0.3.51 → 0.3.52; `PLAN_STATUS.md` row.

Out: editing, GHL writes, new GHL fields or forms, list columns or filters, the Shortlist form (0077), sync or import changes, the Application form in the player's view (decision 2).

## Approach

- **Field map data:** one const array mirroring the image, groups in image order. Shared contact keys (First Name, Last Name, Phone, Email, Instagram Handle) map to one source each; standard fields from the contact (`firstName`, `lastName`, `phone`, `email`, `dateOfBirth`, `country`), Instagram by id `rLlV5qRoMkRVYgch85zQ`.
- **Resolution (decision 3):** confirmed id first; else `matchLabels` against `ghl_fields` (name or `fieldKey`), best match; no match = unresolved. Reuse `FIELD_LABELS` aliases for the six already mapped so Detail and Intake agree.
- **Values:** strings as is; arrays joined ", "; dates via the existing `day` formatter; links as external `<a>` (`rel="noreferrer"`); file fields (CV Image Upload) as a link to the file name (decision 5); no `dangerouslySetInnerHTML`.
- **Empty (decision 4):** "Not recorded" via `ReviewSections emptyText`; unresolved fields shown the same, with a dev-only count in a test helper, not on the page.
- **Duplicates:** shared keys appear in every collection, as the map shows (decision 6).
- **Data path:** `server/player-detail.ts` already has the profile from `playerProfile` (copy or live, nothing stored) and the field list; pass both to `intakeSections(contact, fields, audience)`. For `audience = "player"` the server builds only CV + highlights and Shortlist; Application form is filtered before the props/payload leave the server (not hidden in the client), so its values are absent from HTML, RSC payload and any API response. No extra GHL call when the copy exists; never in list queries.
- **UI:** `DETAIL_TABS` gains `{ value: "intake", label: "Intake" }` after Overview; `detailTabs("player")` also gets Intake after Overview. Admin: three cards; player: two cards (CV + highlights, Shortlist). Cards titled as in the map with the subtitle ("50 fields · qualification, routing and commercial context"). One column on mobile. No new DS component unless `ReviewSections` lacks link rendering (its `value` is `ReactNode`, so none expected).
- **Tests:** `tests/intake-fields.test.ts` (counts 50/29/12, groups in order, id beats name, name match, arrays, dates, empty → Not recorded, unknown contact → all Not recorded, player audience → only CV + highlights and Shortlist collections); Detail UI test (admin sees Intake tab with 3 cards; player sees Intake tab with 2 cards); negative server test: player-audience Detail data and rendered markup for a contact with known Application form values (e.g. Closer Brief, Career Investment Band, Assigned Closer) contain none of those labels or values.
- **Docs:** this plan, `PLAN_STATUS.md`, version bump.

## Risks

- **Wrong match by name** (e.g. "Passport" vs "Passport Countries"): ids for the 27 confirmed; exact-before-fuzzy rank; test the known pairs. Owner check on staging after Sync now.
- **Internal data leaking to the player** (Closer Brief, Assigned Closer, investment): Application form filtered server-side by audience; negative test on payload and markup. Shared contact keys in CV/Shortlist (name, phone, email, Instagram) are the player's own data, acceptable.
- **0084 not deployed:** without copies every Detail load is live GHL; release after 0084 (decision 7).
- **Markup tests pin Detail tabs:** update only for the new tab.
- **Long page:** 91 rows; groups collapse-free but cards split by collection.

## Todo

- [x] Branch `feat/0086-player_360_intake_fields` from `main`
- [x] `src/lib/intake-fields.ts` map + `intakeSections` + unit tests
- [x] Wire profile and field list in `server/player-detail.ts`
- [x] Server-side audience filter (player: no Application form)
- [x] Intake tab in `DETAIL_TABS` and `detailTabs("player")`; cards in `player-detail.tsx`
- [x] UI tests (admin 3 cards, player 2 cards) and negative leak test
- [x] Portal 0.3.52, `PLAN_STATUS.md`
- [x] `pnpm run check`

## Acceptance

1. On `/players/<id>` an admin sees an "Intake" tab after Overview.
2. The Intake tab shows three cards: Application form, CV + highlights, Shortlist, with groups and field labels in the field map's order (50, 29, 12 rows).
3. A field with a GHL value shows it; a field with none shows "Not recorded".
4. Transfermarkt Link and Media Link open in a new tab; CV Image Upload shows a link to the file when present.
5. Date of birth and Contract Expiry Date show as dates (e.g. "Mar 04, 2001"), not ISO strings.
6. Values match GHL for a test player after Refresh from GHL (spot-check 10 fields incl. Primary Position, Passport Countries, Career Investment Band).
7. A player on their own Home sees an Intake tab with only CV + highlights and Shortlist cards (29, 12 rows).
7a. Negative: for the player, no Application form label or value (e.g. Closer Brief, Assigned Closer, Career Investment Band) appears in the page HTML, RSC/network payload or any API response; verified by a server-side test, not only the UI.
8. Other tabs and their content are unchanged.
9. Opening the tab makes no GHL write and, when the D1 copy exists, no GHL request.
10. At 375px the cards stack in one column with no horizontal scroll.

## Decisions

| # | Question | Decision | Why |
|---|---|---|---|
| 1 | Placement | New "Intake" tab with three cards | Recommended; keeps Overview short, one place for the map |
| 2 | Audience | Admin sees all; player sees CV + highlights and Shortlist, never Application form (enforced server-side) | Human answer |
| 3 | Field mapping | Confirmed ids, else name match via `ghl_fields` at runtime | Recommended; no owner blocker, owner spot-checks on staging |
| 4 | Empty fields | Show "Not recorded" | Recommended; matches existing Detail convention |
| 5 | CV Image Upload / Media Link | Plain links, no preview; 0075/0076 unchanged | Recommended; no overlap with asset workflows |
| 6 | Shared contact keys | Repeat in every collection | Recommended; mirrors the map; player cards need them too |
| 7 | Shortlist and release | Build now; Shortlist reads existing fields; release after 0084 | Recommended; avoids live GHL on every load |

## To confirm

None; all decided.

## As built

Built 10 Nov 2026 on `feat/0086-player_360_intake_fields`, portal 0.3.52. No migration, no GHL write.

- `src/lib/intake-fields.ts`: `INTAKE_MAP` (3 collections, groups in the map's order, 50/29/12 fields), `intakeSections(contact, fields, audience)` returning plain, serialisable values (`{ text, href? }` or null), and `unresolvedIntake(fields)` for tests. Resolution: confirmed id, else best `matchLabels` match by name or field key (cached per field list); the six already on Detail use `FIELD_LABELS` aliases (first non-empty match; Preferred Countries merges both fields like Detail). Kind from the map, else from the GHL data type (DATE, FILE_UPLOAD). Standard keys (names, phone, email, date of birth, country) from the contact.
- `server/ghl-copy.ts` `playerProfile` (and `storedProfile`) now also return the rehydrated contact and the field list; the live path uses `getPlayerContact` (same two reads as `getPlayer`). `own-contact.ts` passes them on. `server/player-detail.ts`: admin gets `intake` with all three; `getOwnPlayerDetail` sets `intake` after `toPlayerView` with the player audience (no Application form built).
- UI: `DETAIL_TABS` and the player's tabs gain Intake after Overview; `player-detail.tsx` `Intake` renders one DS `Card` per collection with `ReviewSections` (`emptyText` "Not recorded"), links as `player-link` with the `external-link` Icon, `rel="noopener noreferrer"`. CSS `.player-intake` grid, one column under 300px card width.
- Tests: `tests/intake-fields.test.ts` (counts, groups, id/name/field-key matching, lists, dates, links, file, merge, empty, unsafe link, player audience, markup for admin 3 cards/91 rows and player 2 cards/41 rows, server leak test on `getOwnPlayerDetail` payload, no GHL write); tab lists updated in `player-detail.test.ts`, `player-detail-ui.test.ts`, `player-detail-api.test.ts` keys, `e2e/80-players.spec.ts` (Intake cards).
- **Deviation, owner to confirm:** the field map image ends after UTM Content (41 Application form fields visible). The remaining nine in "Attribution and technical context" are inferred from the location's field list: UTM Source, UTM Medium, UTM Campaign, UTM Term, UTM Date Added, Application Referral Name, Application Form Date Submitted, Application Gate ID, Contact Consent. Change the list in `INTAKE_MAP` if the full map differs.
- Media Link has no GHL field on the location (0084 field list), so it is always "Not recorded" until one exists.

## Revision: field sheet layout (portal 0.3.53)

Owner asked to organize the Intake tab. The three side-by-side cards became one `FieldSheet` (new reusable component in `@fxp/design-system`, `field-sheet.tsx`):
- a collection switcher (one tab per collection the audience may see) showing "N of M recorded" with a gold fill meter;
- the shared contact keys (First Name, Last Name, Phone, Email, Instagram Handle) shown once above the groups; this replaces the "repeat in every collection" decision;
- the chosen collection's groups packed into two columns, each with a recorded/total count; Playing evaluation spans the full width with questions above answers;
- a "Show empty fields" switch (on by default); empty values still read "Not recorded".
The player audience rule is unchanged: the Application form is still never built for a player.

Merged main (plan 0087, portal 0.3.56) into this branch on 11 Nov 2026; the portal version is now 0.3.57 (staging tags up to 0.3.56 exist).
