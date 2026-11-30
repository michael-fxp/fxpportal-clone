# Plan: Insert or update the GHL contact on approval

When a submission is approved in Player Approvals, find the player's GHL contact by player email, then by guardian email, and update it; create it only when neither matches. Approval stays the only GHL write (0017, 0022).

Status: implemented (23 Oct 2026), not tested against live GHL. **Mapping superseded by 0027 (26 Oct 2026):** the field mapping table in item 3 and the "Field mapping" paragraph under As built no longer apply. Approval now writes only First Name, Last Name, Phone, the Parent Email field for a guardian, the player email as the match key and the `pro_pathway` tag. Find-then-write, the guardian-match rule (names and email left alone) and the guards stand. Verified with typecheck, lint, 119 portal tests (GHL faked in memory; no request leaves the process) and a production build. Not deployed, not checked in a browser, and no submission was approved anywhere.

Today approval upserts by the player email only (`upsertContact`, GHL's own duplicate rule) and maps four answers by label (`onboarding-ghl.ts`). This plan makes the lookup explicit, adds the guardian email, and widens the field mapping. **Nothing in this plan is tested against the live GHL API**: no approval, search, create, update or delete is run against the real location, by tests, scripts or manual checks.

1. **Find, then write.** In `approveInGhl`, search the location for a contact with the player email, then the guardian email (GHL duplicate search by email), before any write. Match: `PUT` that contact. No match: create it with the player email. GHL's upsert is not relied on, because the location's duplicate rule may merge on phone. The contact id is stored as now (`ghl_contact_id`); a created contact is still deleted again if the `pro_pathway` tag fails.
2. **Guardian match rule.** A contact found only through the guardian email may be the guardian's own record or a sibling. Update its custom fields and tag, but do not overwrite its first name, last name or email; say so in the note ("matched by guardian email"). A player-email match updates names as today. Empty answers are never sent, so existing values stay.
3. **Field mapping.** Standard fields are written directly. Custom fields are matched by label, as today, and anything unmatched goes into the contact note, so no answer is lost. Rows marked **confirm** are mapped only after the GHL field and its dropdown options are checked.

   > **Superseded by 0027.** The table below is kept for the history only. Approval writes the fields 0027 lists and nothing else.
   
   | Form field | GHL field |
   |---|---|
   | Player first / last name | First Name, Last Name |
   | WhatsApp number (with country code) | Phone |
   | Player email | Email |
   | Guardian email | Guardian Email / Parent Email (if present) |
   | Form completed by | Form Completed By / Respondent Role (if present) |
   | Program | **confirm** (Program Access: meaning and options) |
   | Payment method | **confirm** (FXP Payment Type / FXP Payment Option) |
   | Currency | Main Currency; FXP Last Payment Currency |
   | Total program price | no match shown: note only until a field exists |
   | Payment agreement (Full / Split / Custom) | Payment Plan (**confirm** dropdown options) |
   | Amount paid | FXP Last Payment Amount; Total Amount Paid for the cumulative total |
   | Payment date | First / Second / Third Payment Date, or FXP Last Payment Date |
   | Additional notes | FXP Payment Note |
   | Proof of payment | none: stays private in R2; the note records type and size only |
   | Privacy consent | no match shown: kept in D1 only |

4. **Form fields.** The form has no currency, total price, payment agreement, amount paid, payment date or notes yet. Add them to the onboarding form, the validation schema and the review page (decision: which are required, and whether Amount paid and Payment date apply per instalment for Split). Values are stored in `answers_json`, so no migration; drafts and older submissions without them still approve.
5. **Keep the safeguards.** Same-version guard on the decision, duplicate approvals refused before GHL is touched, a custom-field rejection retried once without fields, tag added with `updateTags` (not in the upsert body), note optional. Check that the GHL token can read contacts for the search; if not, the approval fails with the existing "not configured" message rather than creating a duplicate.
6. **Tests and docs.** Unit tests only, with GHL replaced by an in-memory fake (lookup order, guardian-match rule, mapping with and without a matching field, empty answers skipped, create and update paths, failure and undo). No live GHL call and no real token in tests; the test environment has no GHL settings, so a stray call fails closed. Do not approve a submission locally either: the dev server loads the real token from `.env`. The first real approval is the owner's own check after deploy. Update the README approval section, `0017` and `0009`. Record the confirmed field names and dropdown options there.

**Done when:** approving a submission updates the existing contact found by player or guardian email, or creates one when neither exists, writes the mapped fields and notes the rest, and never creates a second contact for the same email.

**To confirm:** the GHL fields and options marked **confirm**; which new form fields are required; Split-payment handling (which payment date and amount slot); whether a guardian-email match should ever update the name.

## As built

- **Find, then write** (`approveInGhl` in `src/server/player-approvals.ts`; `findContactByEmail`, `createContact`, `updateContact` in `src/server/ghl.ts`): after the custom fields are loaded, the player email is looked up with GHL's duplicate search (`GET /contacts/search/duplicate?locationId=&email=`, Version `2021-07-28`, same auth as every other call), then the guardian email when the form has one. A match is updated with `PUT /contacts/{id}`; no match creates the contact with `POST /contacts/` and the player email. `upsertContact` is removed: nothing calls GHL's upsert any more. The tag still goes through `updateTags`, the note is still optional, and the same-version and duplicate guards are unchanged. A 400/422 on the create or update is retried once without custom fields (the lookup is not repeated). A failed lookup throws before any write: a 401/403 from GHL (token without contact read access) becomes a 503 "The GHL token cannot read contacts, so the player could not be looked up and nothing was written. Check the token's contact permissions."; any other failure a 502 "The player could not be looked up in GHL, so nothing was written. Try again."; a 404 is treated as no such contact. A failed guardian lookup does not fall back to creating a contact. The undo (delete) still applies only to a contact this approval created; a matched contact is never deleted.
- **Guardian match** (`buildContact`, `matchedBy`): a contact found only through the guardian email gets the phone, the custom fields, the tag and the note, but no `firstName`, `lastName` or `email`; the note's second line is "Matched by guardian email: the contact's name and email were left as they were." A player-email match (and a create) sends the name and email as before. Empty answers are never sent.
- **Field mapping** (superseded by 0027: the payment, program and note mapping below was removed; `ONBOARDING_FIELD_LABELS` now holds only the Parent Email labels. The text below is the 0025 state.) (`ONBOARDING_FIELD_LABELS`, data only, matched by `matchLabels` best match first): the four existing lists are untouched (Program and Payment method keep today's candidates; neither is wired to "Program Access", "FXP Payment Type" or "FXP Payment Option"). Added: `currency` → "Main Currency", "FXP Last Payment Currency"; `paymentPlan` → "Payment Plan"; `amountPaid` → "FXP Last Payment Amount"; `paymentDate` → "FXP Last Payment Date"; `paymentNotes` → "FXP Payment Note". Total program price has no list and is always noted, as "Total program price: USD 1200". Any answer whose field is missing from the location goes into the note under its form title. "Total Amount Paid" is not written (the portal does not know the cumulative total).
- **Form fields** (`src/lib/onboarding.ts`, `onboarding-form.tsx`): a second `FormSection` "Payment details" after the receipt, with Payment plan (dropdown Full / Split / Custom, stored as `full` / `split` / `custom`), Currency (dropdown of 18 ISO codes, stored as the code), Total program price, Amount paid, Payment date (native date input, `max` today) and Additional notes (`TextareaField`, 1000 characters); consent and the submit button follow it. The receipt stays under the WhatsApp number. New `OnboardingAnswers` keys `currency`, `totalPrice`, `paymentPlan`, `amountPaid`, `paymentDate`, `paymentNotes` (strings), in `emptyAnswers`, the strict schema, `normalizeAnswers` (trim; amounts lose their separators) and `parseDraft` (missing keys fill in blank, unknown plan or currency is dropped; `DRAFT_VERSION` stays 1). `withDefaults` fills the keys for rows stored before this plan; `answersOf`, `reviewGroups` and `buildContact` use it, so older submissions render (a "Payment details" review section with every row "Not given") and approve with no payment field sent. No migration.
- **Review page:** `reviewGroups` adds a "Payment details" section (plan, currency, total and amount shown with the currency, date, notes). The approve dialog now says the existing contact found by player or guardian email is updated, or a new one created.
- **Tests:** `tests/onboarding.test.ts` (schema and normalisation of the new fields, drafts without the new keys, label lists, guardian-match rule in `buildContact`, mapping with and without fields, blank and legacy rows) and `tests/player-approvals-api.test.ts` (lookup order player → guardian → none and that the lookup precedes the write; update vs create; a player-email match sends names and email, a guardian match does not; failure and undo only for a created contact; lookup failure writes nothing, 503 for a token without access, 502 otherwise, 404 means create; retry without fields; payment details mapped and the total price noted; empty answers skipped; a legacy row renders and approves; the race test now creates once and updates once). The fake GHL answers the duplicate search from an in-memory email → id map. 119 portal tests pass.
- **Docs:** README (Player onboarding and Player Approvals sections, production checklist item 4), 0017 (new revision section), 0009 (status line).

**Decisions where the plan was open**

- None of the six new fields is required. Amount paid and total program price are checked only when given: a positive number with at most two decimals, thousands separators (comma or space) allowed and stripped, a decimal comma refused (it would read "600,00" as 60000). Payment date is checked only when given: a real `YYYY-MM-DD` day no later than today at UTC+14 (so a date typed in the morning east of the server is accepted). Notes up to 1000 characters.
- Split and Custom capture the latest payment only: amount and date go to "FXP Last Payment Amount" / "FXP Last Payment Date". No First / Second / Third Payment Date slots, and no cumulative "Total Amount Paid".
- A guardian-email match never updates the name or email, not even when the respondent is the player.
- Currency is written to one field, the best label match ("Main Currency" before "FXP Last Payment Currency"), not both.
- Payment plan is sent as its label ("Full", "Split", "Custom") to "Payment Plan"; the dropdown options are not confirmed, so a refusal falls back to the note through the existing retry.

**Risks and not done**

- Nothing ran against the live GHL location. The duplicate-search response shape is assumed to be `{ contact: { id } }` (or empty / 404 when none); the create response `{ contact: { id } }`. The first real approval is the owner's check after deploy (README, "Before this works in production", item 4).
- The lookup needs contact read access on the token. Without it every approval fails with the 503 above and writes nothing; it does not fall back to a blind create.
- Date and dropdown fields receive display strings (`2026-10-21`, `Full`). GHL's accepted shape for them is not confirmed from the existing code; a refusal costs the custom fields for that approval (they land in the note), not the approval itself.
- A contact that exists under the player's phone but a different email is still a GHL-side duplicate: the portal finds contacts by email only, as planned.
- Not done: no browser check of the form or review page (typecheck, lint, tests and build only); the live confirmation of the field names and options marked **confirm**; per-instalment payment slots.
