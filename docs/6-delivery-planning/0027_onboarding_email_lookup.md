# Plan: Email lookup, name autofill and a trimmed GHL save

Two changes to the onboarding form and approval:

- **Lookup.** When a valid email is typed, wait 1 second, look it up in GHL, show the matching GHL email addresses in a dropdown, and fill the name from the one the user picks. Which fields are used depends on **Form completed by**: for **Player**, the player's email fills First name and Last name; for **Guardian**, the form shows **Parent Name** and **Parent Email Address**, and the parent email fills Parent Name.
- **Trimmed GHL save.** Approval writes only the fields below to GHL. The wider mapping built in 0025 is removed.

Status: built (26 Oct 2026), not deployed, not tested against the live GHL API (as 0025): tests use a fake GHL. Verified with typecheck, lint, 153 portal tests and 42 design-system tests. Local browser QA against a fake GHL passed on 26 Oct (see QA below); the Parent Email field check and two test gaps are listed under As built.

**Update (plan 0034, 27 Oct 2026):** the form's suggestions no longer come from this plan's live GHL lookup. First name, last name and email now suggest contacts from the search engine's D1 copy (`GET /api/onboarding/contacts/suggest?q=`, same gate, same 1 second debounce and the same pick rules, `lookupFill`). The hook in the As built list below is now `src/components/use-contact-suggest.ts`. The lookup endpoint `GET /api/onboarding/contacts?email=` and `searchContactsByEmail` described here are still in the code and tested, but the form does not call them.

**Where the save happens (decision).** The form submission still never writes to GHL (0017, 0022): the lookup is read-only. The save happens when Player Approvals approves, in `approveInGhl`. If you want it at submit time, that overturns 0022's "approval is the only write" and needs its own decision.

## What approval writes to GHL (only this)

| Form selection | Written to the GHL contact |
|---|---|
| Player | First Name, Last Name, WhatsApp number (Phone) |
| Guardian | First Name, Last Name, WhatsApp number (Phone), **Parent Email** (custom field) |

**Parent Name is never written to GHL.** It is a form field (it receives the lookup's autofill and is stored in D1 and shown on the review page) but approval does not send it, as a custom field or in any other form.

**Parent Email is written only when Guardian is selected.** With Player selected the Parent Email custom field is never sent, even if the stored answers still hold a guardian email (an old draft, or the respondent was switched): `buildContact` sends it only when `respondentRole` is `guardian` and the address is valid, and an existing Parent Email on the contact is left as it is. The form already clears the guardian email for Player (`normalizeAnswers`); the mapping checks the role again so the rule does not depend on that. A test covers Player with a leftover guardian email.

Plumbing that is not a data field and stays: the **player email** is the match key (the contact is found by it, and a new contact is created with it, as in 0025), and the `pro_pathway` tag still lands the player in Player Management. Nothing else is sent. Empty answers are never sent, so an existing value is kept.

## Remove the existing GHL implementation

Check each item against the code, then delete it and its tests; do not leave it switched off.

1. **Custom-field mapping.** In `src/server/onboarding-ghl.ts`, delete the label lists and the matching for `program`, `paymentChannel`, `respondentRole`, `currency`, `paymentPlan`, `amountPaid`, `paymentDate` and `paymentNotes`, and their entries in `answerValues`. Keep only `guardianEmail` (label candidates "Parent Email", "Guardian Email", "Guardian's Email"); do not add a Parent Name mapping. Check these labels against the location's real custom fields; matching stays by label via `matchLabels`.
2. **Contact note and source.** Remove the approval note (reference line, "matched by guardian email" line, receipt line, unmapped answers), `addContactNote` and its calls, the note failure handling, the `source` value (`ONBOARDING_SOURCE`) and the `unmapped` result. The contact no longer gets any text from the form. Remove the note step from the undo path and from the approval response.
3. **Dead code.** Remove anything left unused after 1 and 2 (`BuiltContact.note`, `unmapped`, the receipt-size note helpers if only the note used them, the `GUARDIAN_MATCH_NOTE` export) and their imports. Run the typecheck and lint for leftovers.
4. **Kept on purpose.** The find-then-write flow (player email, then parent email; update the match, else create), the same-version and duplicate-approval guards, the single retry without custom fields on a 400/422, the lookup-failure stop, the `pro_pathway` tag via `updateTags`, and undo only for a contact the approval created. The guardian-match rule from 0025 stays as a limit: a contact found only through the parent email keeps its First Name, Last Name and email (it may be the parent's own record), and only Phone, Parent Email and the tag are written.
5. **Form and D1 are unchanged by this removal.** The form still collects program, payment method, plan, currency, price, amount, date and notes, and the review page and `answers_json` keep them. They are simply no longer sent to GHL. Revisit the payment fields in a later plan (the "store paid players in D1" work) before deciding whether the form should keep collecting them.

## Lookup and form

1. **Lookup endpoint.** `GET /api/onboarding/contacts?email=`. Same checks as the submit API: same-origin, active admin (admin or closer once 0026 lands) who has changed the default password, 401/403 otherwise. The email must pass the form's own validator (`emailOk`), else 400, so a partial address never reaches GHL. Add `searchContactsByEmail(config, email, limit = 5)` in `src/server/ghl.ts`: the existing `POST /contacts/search` with the email as the query, scoped to the location and to the player contact type, returning `{ id, email, firstName, lastName }` only. No phone, tags, notes or custom fields leave the server. A GHL failure answers a generic 502 and the form carries on as if there were no matches.
2. **Limits.** Its own, higher rate-limit bucket (120 lookups per hour per user), and a 60-second cache per user and email so retyping costs nothing. One GHL call per lookup; nothing heavy for the Free Workers plan.
3. **Form behaviour** (`onboarding-form.tsx`). The lookup runs on one email field at a time, the one that belongs to the selected **Form completed by**:
   - **Player:** the player's email field, filling **First name** and **Last name**.
   - **Guardian:** the **Parent Email Address** field, filling **Parent Name** (first and last name joined). The player's own first and last name fields are never touched; they are typed for the player.

   Debounce 1000 ms after the last keystroke; run only when the value is a valid email; abort the previous request when the text changes; ignore a response whose email is no longer the field's value. Show a dropdown below the field with up to 5 matches ("Jane Doe, jane@example.com"), keyboard and screen-reader operable, a "Searching…" line while loading, and nothing when there are no matches. Choosing a match sets the email and the name field(s) above; the user can still edit them. If the name already holds text, the picked match replaces it, and the row says so ("Fills first and last name" or "Fills parent name"). Escape or clicking away closes it without changing anything. Switching **Form completed by** closes any open dropdown and cancels a pending lookup.
4. **Parent Name and Parent Email Address.** When **Guardian** is selected, the form shows **Parent Name** and **Parent Email Address** (the existing "Guardian's email address" field is renamed; Parent Name is new, required, 1–240 characters, trimmed). The player's email stays required. Add `parentName` to `OnboardingAnswers` (`src/lib/onboarding.ts`: `emptyAnswers`, the strict schema, `normalizeAnswers`, `parseDraft`, `withDefaults`, the review page); it is stored in `answers_json`, so no migration, and it is cleared when the respondent is Player, as the guardian email is. The stored key `guardianEmail` and the matching by it are unchanged. Parent Name is not sent to GHL at all (see the table above). If the location has no Parent Email field, the address is not sent and stays in D1 only (there is no note any more); the approve dialog and the review page say so when the field is missing.
5. **Component.** Build the dropdown as a reusable `EmailLookupField` in `@fxp/design-system` (input plus listbox, Phosphor icons only, light and dark, mobile), with a story. The app supplies the fetch and the debounce hook.
6. **Privacy.** The lookup shows GHL contact names and emails to signed-in users who can already onboard players. Matches are limited to player contacts and capped at 5, and nothing is stored in the browser or the D1 submission beyond what the user finally typed.

## Tests and docs

- **Remove or rewrite** the 0025 tests that assert the removed behaviour (payment fields mapped, total price noted, note content, source, unmapped list, note failure). **Add** tests that the contact body holds only First Name, Last Name, Phone, Parent Email (Guardian only) and the tag; that Parent Name is never sent, even when the location has a field labelled "Parent Name" or "Guardian Name"; that a Player submission sends no parent fields, including when the stored answers still hold a guardian email (Parent Email goes out only for Guardian); that none of the removed answers reach GHL even when the location has fields with those labels; that a parent-email-only match leaves names alone; that nothing calls the note endpoint.
- **Lookup tests:** endpoint auth (401, 403, same-origin), invalid email 400, response holds only the four fields, GHL error gives 502, rate limit, cache; component tests with fake timers (no request before 1 s, one request after, a stale response is ignored, picking a match fills the names for Player and Parent Name for Guardian and leaves the player's names alone, switching the respondent cancels a pending lookup, invalid email sends nothing); schema and draft tests for `parentName` (required for Guardian, cleared for Player, older drafts and submissions without it still load and approve).
- Check in the browser at desktop and 390 px, light and dark, with the GHL fake. Update the README onboarding and approval sections, `0017`, `0009`, and mark the mapping table in `0025` as superseded by this plan.

**Done when:** typing a valid email shows GHL's matching addresses after one second and choosing one fills the first and last name (Player) or Parent Name (Guardian); approving writes only First Name, Last Name, WhatsApp, and Parent Email for Guardian (never Parent Name), plus the player email as the key and the `pro_pathway` tag; no note, source or other custom field is sent; and nothing is written to GHL until the submission is approved.

**Decisions made**
- A Guardian submission writes the player's names and WhatsApp plus Parent Email as a custom field; the contact is the player's. Parent Name stays on the form and in D1 but is not sent to GHL.
- The old mapping is removed from GHL but kept in D1 and on the form.
- The player email (match key) and the `pro_pathway` tag stay; the source and the approval note go.

**To confirm**
- The exact GHL custom-field name for Parent Email in this location ("Parent Email" / "Guardian Email" are guesses until checked).
- Whether a single exact match should fill the names without being picked (the plan fills on choosing a row so the wrong person is never filled silently).
- Whether the lookup should include non-player contacts, for example a guardian who is not yet a player (proposed: players only).
- Whether Parent Name should be one field (proposed) or split into first and last name like the player's.
- Whether WhatsApp should also fill from the picked contact (needs the phone returned, which the plan keeps back).

## As built

**Built**

- **Approval trimmed** (`src/server/onboarding-ghl.ts`, rewritten): `ONBOARDING_FIELD_LABELS` holds only `guardianEmail` (Parent Email, Guardian Email, Guardian's Email). `buildContact` writes First Name, Last Name, Phone, and the parent email only for a guardian with a valid address and a matching field. No `source`, note, `unmapped`, `GUARDIAN_MATCH_NOTE`, `BuiltContact.note`, `answerValues` or receipt helpers are left. `addContactNote` is removed from `src/server/ghl.ts`, and so is the note call, its failure handling and the note step in the undo path (`src/server/player-approvals.ts`). The find-then-write flow, the guards, the single retry without fields on 400/422, the lookup-failure stop, the `pro_pathway` tag and undo for a created contact are unchanged.
- **Parent Email missing is flagged.** `getApproval` returns `parentEmailMissing` for a pending guardian submission whose location has no Parent Email field (read from the cached field list through `deps.ghl`; false when GHL cannot say, so no false warning). The detail page shows an info alert and the approve dialog says the parent email is not sent.
- **Lookup endpoint.** `GET /api/onboarding/contacts?email=` (`src/app/api/onboarding/contacts/route.ts`, `src/server/onboarding-contacts.ts`). `searchContactsByEmail` in `src/server/ghl.ts` is the existing `POST /contacts/search` with the email as the query, the `type` filter for the contact type, and a page of five; it returns `{ id, email, firstName, lastName }` only. `withinRateLimit` in `src/server/onboarding.ts` takes a scope and a limit; the lookup uses its own bucket (120 an hour per account).
- **Form** (`src/components/onboarding-form.tsx`). For a guardian: Parent Name (required) and Parent Email Address (required; the former "Guardian's email address"). The lookup belongs to the one email field of the respondent (player's, or the parent's). A pick sets the email and the names (`lookupFill`). The player's email field stays a plain input for a guardian. The hint on each row says what the pick fills and when it replaces typed text.
- **Lookup logic** (`src/lib/email-lookup.ts`, plain functions): `scheduleLookup` (1000 ms debounce, abort on cancel, answers only for the request still current, a failed request gives no matches), `lookupFill`, `lookupFillHint`, `contactName`. The React hook was `src/components/use-email-lookup.ts` (replaced by `use-contact-suggest.ts` in plan 0034): it ran only for a valid address and keys the lookup by respondent and address, so switching the respondent cancels a pending lookup.
- **Parent name in the answers** (`src/lib/onboarding.ts`): `parentName` in `OnboardingAnswers`, `emptyAnswers`, the strict schema (required for a guardian, 1 to 240 characters, trimmed), `normalizeAnswers` (cleared for a player), `parseDraft` (through the existing key merge) and `withDefaults`. The review groups (`src/lib/player-approvals.ts`) show Parent name and Parent email. `emailOk` is exported for the lookup. No migration.
- **Design system.** `EmailLookupField` and the pure `stepActive` (arrow keys, wrapping) in `apps/shared/design-system/src/components/email-lookup-field.tsx`, exported from the components index. Styles in `src/styles/email-lookup.css` (theme tokens, so light and dark follow). The `user` Phosphor icon is added to the icon map. Story "EmailLookupField" in `src/stories/forms.stories.tsx` (with a play function). Tests in `tests/email-lookup.test.tsx` (markup and `stepActive`).
- **Tests.** `tests/onboarding.test.ts` and `tests/player-approvals-api.test.ts` rewritten where they asserted the 0025 mapping or the note; new cases for the parent name, the leftover guardian email on a player, the removed answers with matching labels, Parent Name never sent, the parent-email-only match, a legacy row, and the missing Parent Email field. New `tests/onboarding-contacts-api.test.ts` (auth, same origin, 400, the four fields only, 502, cache, rate limit) and `tests/email-lookup.test.ts` (one-second wait with fake timers, cancel before and after the answer, stale answer dropped, failure gives no matches, fill rules, hints).
- **Docs.** README (portal): onboarding section (lookup bullet, GHL bullet, D1 bullet) and Player Approvals section (review, approval steps, guardian match, what approval writes, open items, production item 4). 0017: revision section. 0009: status line. 0025: status line and the table and "Field mapping" bullet marked superseded. PLAN_STATUS: the 0027 row (Done, In prod No) and the 0025 row.

**Decisions where the plan was open**

- Parent Name is one field (the plan's proposal), required for a guardian, cleared for a player, never sent.
- Players only: the lookup uses the contact type filter. A match is picked before anything fills (no silent fill). WhatsApp is not filled (the lookup returns no phone).
- Labels: "Parent Name" and "Parent Email Address" on the form, as the plan names them. Parent Email labels in the plan's order: "Parent Email", "Guardian Email", "Guardian's Email".
- The row hint reads "Fills first and last name" (or "Fills parent name") and adds ", replacing what is typed" when the name already holds text. This is a small wording addition to the plan's text.
- Same origin for the GET: `Sec-Fetch-Site` must be `same-origin` when the browser sends it, and an `Origin` header, when present, must match. This is stricter than the approvals GET (which also accepted a request with no site header at all).
- The 60-second cache is per Worker process and per account and address. It is a saving only; a cache hit does not use the rate limit.
- Parent Email is written only when it is a valid address, so a bad stored value is never sent.
- The lookup's search is GHL's free-text search with the typed address as the query; the portal does not filter the results further. The user sees each email before choosing one.

**Not done or not verified**

- No browser check (desktop, 390 px, light and dark), and no dev server was started, per the instructions; that is the separate QA pass.
- No call to the live GHL API. The field label "Parent Email" and the `POST /contacts/search` shape for the lookup (the same call the Players list uses) are not checked against the location. The first real approval is the owner's check.
- Component-level tests are missing for the form's wiring: the debounce hook's behaviour when the respondent switches, Escape and leaving the field. Only the logic under them is tested (`scheduleLookup`, the fill and hint rules, `stepActive`) and the component's markup.
- The guardian review's "Parent Email missing" check reads the GHL field list once an hour (the existing cache) on each pending guardian detail view.
- Not deployed and not committed.

## QA (26 Oct 2026, local portal, fake GHL on loopback)

Signed in as a closer: typing a valid player email sent one search after the debounce and showed one row "Fills first and last name"; picking it filled First name and Last name (nothing filled before the pick). Selecting Guardian showed Parent Email Address and Parent Name; the parent email lookup showed "Fills parent name", filled Parent Name and left the player's names and email alone. A partial email sent no request. A full Guardian submission as the closer reached Player Approvals ("Submitted ... by" the closer) and showed Parent name and Parent email. Approving it as the approver sent the fake GHL exactly: a duplicate search by the player email, then `PUT` with First Name, Last Name, email, Phone and the Parent Email custom field only, then the `pro_pathway` tag. No program, payment, Parent Name, source or note was sent, although the fake location had fields with those labels. Not checked: screenshots, 390 px and dark mode, the live GHL field names.
