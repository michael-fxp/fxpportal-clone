# Public onboarding form

> **Superseded in part by [0018](0018_player_approvals.md):** `/onboarding` no longer calls GHL when a form is submitted. A submission is stored in the portal as `pending_review` and reaches GHL only when the approver approves it. The GHL bullets below describe the earlier build and are kept as history.

Status: implemented, with the plan's recommended decisions. Verified with schema and API tests (mocked GHL and storage), typecheck, lint and build, and in a signed-out headless Chrome run through all nine steps at desktop and phone widths (validation errors, keyboard use, draft restore, a rejected upload, submit to a local GHL stub and local R2/D1). **Not verified:** any call to the live GHL account (the upsert, tag and note calls follow GHL's published API but never ran against it), Turnstile with real keys (production refuses submissions until `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` are in the encrypted `.env`), the R2 bucket `portal-files` (needed again for the receipt, see the receipt upload revision; it has not been created), and how GHL treats the answer-to-custom-field mapping (the labels are guesses; missing fields fall back to the note).

As built: see "Public onboarding form" in `apps/portal/README.md`. Code: `src/app/(public)`, `src/app/api/onboarding`, `src/server/onboarding.ts`, `src/lib/onboarding*.ts`, `src/components/onboarding-form.tsx`; design system `Wizard`, `RepeatableRows`, `ConfirmationPanel`, `PublicLayout`, `ThemeToggle`, `PaymentChannelField`, a generalised `UploadDropzone` and `@fxp/design-system/phone`; migration `0007_onboarding_submissions.sql`.

Open points found while building:

- GHL's contact create, upsert and update calls have no `type` property, so the portal cannot set Customer. New contacts keep GHL's default type; the Players tabs need Customer, and the Onboarding tab also needs the `pro_pathway` tag. Needs a GHL workflow on `onboarding_submitted` or a decision to do it elsewhere.
- GHL replaces the whole tag list when tags are sent in create, upsert or update, so the tag is added with the add-tag call instead.
- GHL's published input shape for custom fields is `{ id, field_value }`. `setProgramStatus` (0016) sends `{ id, value }` and has only been tested with a mock; check it against a live contact.
- The Review step's privacy text is a placeholder; the final wording is still needed from the client.

## UI revision (2026-10-22)

Changes from visual annotations, after the first build:

- The intro block (eyebrow, "Player onboarding" heading, paragraph) is gone; the page keeps an accessible name through a visually hidden `h1` and the document title.
- `Wizard` has a `showProgressHeader` prop (`WizardProgress` has `showHeader`). The onboarding page sets it to false: the "Application progress" label, "Step n of 9" and the bar are left out and only the numbered stops remain, with `aria-current="step"` on the current stop and a visually hidden "Step n of 9: name" line. The default is unchanged, so other users and the gallery still show the full header.
- Step 1 is titled "Onboarding" (was "Payment"). The Review card that lists the payment channel and contact fields is still called "Payment and contact" because it describes those fields.
- The page no longer locks to light. `PublicLayout` has a `ThemeToggle` (Phosphor sun/moon, `aria-label="Dark mode"`, `aria-pressed`) at the top right and follows the `fxp_theme` cookie or the system setting, like the sign-in page. `ThemeLock` is still exported but unused. Dark tokens for the wizard card, stops, inputs, dropdowns, dropzone, phone picker, repeatable rows, review and confirmation cards, buttons and the cream backdrop were added in `styles/theme.css`.
- Payment channel is a `PaymentChannelField`: a `Dropdown` whose options (and the selected value) show the provider logo on the left (`Dropdown` options accept `icon`; `ChannelLogo` draws the brand marks from `data/channel-icons.ts` and the Phosphor bank icon), plus an "Open payment provider" button under it at the left. It opens the provider's site in a new tab (`rel="noopener noreferrer"`) and stays disabled, with a tooltip, until a channel is chosen. **Bank transfer has no website, so it stays disabled.** The URLs are the ones from the legacy preview (Zoho, Shopify, Wise, Revolut, Airwallex home pages); none were added or guessed. Whether those home pages are the right place to pay (rather than a payment link) needs a decision.

## Single-form revision (2026-10-22)

The wizard and everything about payment were removed. `/onboarding` is now one page and one Submit button that collects the player's details only.

- **Gone:** the nine steps, step stops, progress, Back and Continue, the Signup and Review steps, the payment channel dropdown and "Open payment provider" button, the receipt upload (and its file type and limits), the payment fields in the zod schema, the API, the GHL mapping (`ONBOARDING_FIELD_LABELS`) and the stored D1 JSON, and all payment wording in the note and the confirmation. A submission that still sends `paymentChannel` is rejected as an unknown field (400); a stray `receipt` file part is ignored. No migration: answers are JSON and nothing had been deployed.
- **Remains:** sections on one page (new design-system `FormSection` and `FormActions`): Contact, Player details, Football profile, Club history, Playing profile, CV / media (player photo is required, CV, highlights link or team-made highlights, production link, game photos), Additional details, and a final Confirm and submit section (accuracy and privacy checkboxes with the placeholder text, Turnstile, Submit). Same field names and validation rules, whole-form validation on submit with inline errors and focus on the first invalid field, `localStorage` draft (autosave plus a small Save draft button; the draft no longer stores a step), honeypot, same-origin check, rate limit, Turnstile, caps, confirmation panel, dark mode toggle.
- **Names:** the header brand reads "FutXPerform" with "Player Onboarding" under it (Capital Case, no forced upper case); the page title is "Player Onboarding | FutXPerform".
- **Design system:** `Wizard`, `WizardProgress`, `PaymentChannelField` and `ChannelLogo` stay (reusable, in the gallery) but the portal no longer uses them. The earlier text on this page about steps, the Payment step and `PaymentChannelField` describes the previous build.
- **Still open:** the privacy wording, live GHL and Turnstile checks, the contact type and tag point above.

## First-step-only revision (2026-10-22)

`/onboarding` now holds the first step of the old wizard only. The earlier sections below describe the previous builds.

- **Remains:** one section ("Your details"): first name, last name, Program (Single Window, Double Window, VSL), Player or Guardian, player's email, guardian's email (required for a guardian), WhatsApp number with country picker, one required privacy consent checkbox (placeholder text, now without any mention of uploads), honeypot, Turnstile and a **Submit** button. Dark mode toggle, inline errors with focus on the first invalid field, `localStorage` autosave and restore (the Save draft button was dropped; the consent tick is never restored), and a confirmation panel ("Details received") that no longer mentions CV, photos or materials. Payment stays out, as in the single-form revision.
- **Removed:** Player details, Football profile, Club history, Playing profile, CV / media, Additional details, the Confirm and submit section with its separate accuracy checkbox, and the "materials to follow" text. In code: the schema fields and rules for those (including the required player photo, repeatable clubs, achievements, languages and references, and the link fields), `SECTIONS` (now one `FORM_SECTION`), the file rules, MIME and signature checks, `onboarding-review.ts`, and the GHL mapping for everything except name, email, phone, Program, respondent role and guardian email (date of birth and country are no longer sent either). A submission with any other field is rejected as unknown (400).
- **API:** JSON (`{ answers, website, turnstileToken }`) instead of multipart; the body cap fell from 41 MB to 16 KB (413, also enforced on the real body). Same-origin check, rate limit, honeypot, Turnstile (closed in production without a secret) and generic errors are unchanged.
- **Storage:** no uploads, so R2 is gone: the `PORTAL_FILES` binding was removed from `wrangler.jsonc` and `cloudflare.d.ts`, and the `portal-files` bucket notes from the deploy workflow and the README. **The "create the `portal-files` bucket before deploy" prerequisite no longer applies.** The `files_json` column of `onboarding_submissions` stays (migration 0007 is not edited) and always holds `[]`; no new migration. The legacy admin app has its own unrelated `PORTAL_FILES` binding.
- **Design system:** `Wizard`, `FormSection`, `RepeatableRows`, `UploadDropzone`, `PaymentChannelField` and the rest stay and remain in the gallery; the portal just no longer uses most of them.
- **GHL:** tag `onboarding_submitted` and upsert by email as before; the note lists only the answers that matched no custom field. Still not verified against the live account.
- **Decision for the client:** whether the first step should also hold a payment channel and receipt (it does not, since payment was removed earlier), and whether the removed profile questions return later as a second, optional form.

## Payment method revision (2026-10-22)

The form is still one section, now headed **"Onboarding"** (was "Your details"), with the line "Who is applying, how you will pay and how we can reach you." The visually hidden `h1` "Player Onboarding" and the header branding are unchanged. A required **Payment method** field is back at the top of the form.

- **UI:** the design-system `PaymentChannelField` (logos on the left in the trigger and the list through `ChannelLogo`; an "Open payment provider" button under it at the left that opens the provider's home page in a new tab with `rel="noopener noreferrer"`, and stays disabled, with a tooltip, until a channel with a website is chosen; Bank transfer has none). The component gained one optional prop, `unselectedHint`, so the tooltip reads "Choose a payment method first". The channel list (`PAYMENT_CHANNELS`: zoho, shopify, wise, revolut, airwallex, bank_transfer, the legacy values and URLs) lives in `src/lib/onboarding.ts`. No receipt upload and no payment processing: the choice is only recorded.
- **Validation:** `paymentChannel` is a required enum in the strict zod schema ("Choose a payment method."), checked in the browser (focus moves to the dropdown) and on the server (missing or unknown value: 400). Any other payment field, such as `receipt`, is still an unknown field.
- **Storage:** the value (for example `wise`) is part of the answers JSON in D1; no migration. The draft restores it (a value that is no longer offered is dropped).
- **GHL:** `ONBOARDING_FIELD_LABELS.paymentChannel` tries the custom field labels "Payment Channel", "Payment Method", "Payment Provider" and sends the channel's label (for example "Wise", "Bank transfer"). Without a match it goes into the note as "Payment method: Wise", like the other answers. "Payment Status" and "Payment Notes" (the Players page fields) are never used. **Checked read-only against the live location: no field with those labels exists today**, so every submission would put the channel in the note until a field is created (the existing "FXP Payment Option" and "FXP Payment Type" text fields were left alone because their meaning is unknown). If the new field is a dropdown, its options must match the labels exactly.
- **Confirmation panel:** unchanged; it has no payment wording.
- **Verified:** schema and API tests (valid channel accepted; missing, unknown and non-string rejected; channel in the GHL custom field, in the note when no field matches, and in the D1 row), and a signed-out headless Chrome run at 1280 and 390 wide, light and dark, against a local GHL stub and local D1: heading, logos left in trigger and list, provider button disabled then opening the provider, required error with focus, draft restore, submit, no console messages. **Not verified:** the live GHL write.

## Receipt upload revision (2026-10-22)

The payment receipt is back, as a required upload under the Payment method field. Everything else on the form is unchanged. This undoes the "no uploads, no R2" parts of the first-step-only and payment-method revisions above, for the receipt only.

- **UI:** `UploadDropzone` below the Payment method field and its "Open payment provider" button: label "Payment receipt", drag and drop or Choose file, file name and size once chosen, Remove or Replace, inline error, and the line "Submitting a receipt starts a review. Your payment still needs to be confirmed." One file, PDF, PNG, JPG/JPEG or WebP, up to 10 MB. The browser checks type and size when a file is chosen, and at submit also the name, declared type and the file's first bytes, with the same messages as the server. A missing receipt is a field error with focus on the dropzone's button (first invalid field wins when several are wrong). Drafts keep the answers only: a file cannot be stored in `localStorage`, so after a refresh the receipt is chosen again (no extra note, to keep it simple). `UploadDropzone` itself was not changed; one CSS rule keeps its hidden file input 1px wide inside a `.wizard-field` (it had been stretching the page sideways).
- **Request:** `multipart/form-data` (`answers` JSON string, `website`, `turnstileToken`, `receipt`) instead of JSON. The body cap is 10 MB plus 64 KB, enforced on the bytes actually read (the stream is cut off at the cap), not only on `Content-Length`. Unknown parts are rejected.
- **Server checks:** extension, declared MIME type and first bytes must agree (PDF `%PDF`, PNG signature, JPEG `FF D8 FF`, WebP `RIFF....WEBP`). Missing or empty 400, other or disagreeing type 415, over 10 MB 413, each with a message for the `receipt` field only. The same-origin check, honeypot (fake success, nothing stored, even without a file), per-IP rate limit, Turnstile (closed in production) and generic errors are as before; logs carry no answers or file names.
- **Storage:** R2 binding `PORTAL_FILES` is back in `wrangler.jsonc` (default and production `portal-files`, staging `portal-files-staging`) and in `cloudflare.d.ts`. Key `submissions/<submission id>/<random>.<ext>`, private, no public URL, no original name in the key. `files_json` holds `[{ key, name, size, type }]` (it held `[]`). Order: store the file, GHL upsert, tag and note, D1 row; any failure after the upload deletes the file and leaves no row. Without the binding the form answers 503.
- **GHL:** the note gets "Receipt received (PDF, 1.2 MB)". No file link, key or name is ever sent to GHL.
- **Deploy prerequisite (applies again):** the R2 bucket `portal-files` must exist before the next production deploy or the deploy fails (the portal README; the comment that said so in `deploy-portal.yml` went with that workflow in plan 0040). It was not created here. Create it once with `wrangler r2 bucket create portal-files`; staging needs `portal-files-staging`. Restart the local dev server after pulling so the simulated bucket binding loads.
- **Tests:** receipt rules and signatures (unit), missing receipt 400, each wrong or disguised type 415, 10 MB limit 413 (also with a lying `Content-Length`), success stores the object and lists it in `files_json`, GHL, storage and D1 failures leave no file and no row, honeypot stores nothing, and the wrangler config has `PORTAL_FILES` in all three blocks.
- **Still open:** how staff open a receipt (needs an authenticated route that streams from R2; not built), retention and deletion rules, virus scanning, and whether a receipt should be required for Bank transfer too (it is, for every method).

## Goal

A new player (or their guardian) can open `/onboarding` in the new portal without signing in, complete the multi-step onboarding form, and submit it. The submission reaches the team as a GHL contact with its custom fields, and the player sees a confirmation. No auth guard on the page or its API; abuse is limited by validation, rate limiting and bot protection instead.

## Legacy reference

`apps/legacy-admin/onboarding.html` ("Onboarding + CV", titled "FXP · Player onboarding") is a **front-end preview only**: drafts and files stay in the browser (`Save draft`), nothing is sent ("UI preview only. No emails, payments or applications are sent"), and its staff and approved panels are mock. So the form's layout, fields and validation are the spec; there is no legacy backend to port. Related legacy data: GHL contact fields and tags used by the Players page (`ONBOARDING-ASSET-LINKS.md`: CV Link, Video Highlight, Transfermarkt Link, Payment Status, Payment Notes).

Steps in the preview (9): Payment, Signup, Player details, Football profile, Club history, Playing profile, CV / media, Additional details, Review.

- **Payment:** payment channel, first and last name, Program (Single Window, Double Window, VSL), Player or Guardian, player email, guardian email (required when guardian), WhatsApp number with country picker, receipt upload.
- **Club history:** clubs and achievements as repeatable rows, with "none to add" checkboxes.
- **Playing profile:** strengths, style, team role, coach description, notes.
- **CV / media:** optional CV (PDF, DOC, DOCX, up to 10 MB), highlights link or "team creates my highlights", production link.
- **Additional details:** languages, references with a permission checkbox, supporting notes. **Review:** summary, materials to follow, accuracy checkbox.
- Player photo is required (step 3); photos use a dropzone.

## Decisions to confirm

1. **Where submissions go.** Recommended: create or update a GHL contact (type customer, tag e.g. `onboarding_submitted`, so it shows in the Players Onboarding tab) through the server-side GHL token, plus a D1 `onboarding_submissions` row with the full answers as JSON. Confirm the exact GHL custom fields and tag.
2. **File storage.** Receipt, photo, CV and game photos need storage. The portal has no R2 bucket now. Recommended: new R2 bucket `portal-files` (private, size and type checks, served only through authenticated team routes), added to `wrangler.jsonc` and the deploy workflow.
3. **Drafts.** Keep the legacy "Save draft" in `localStorage` only (no server drafts, so no accounts needed).
4. **Payment.** Receipt upload only; payment is confirmed by staff, as in the legacy preview.
5. **Guardian rule.** Legacy asks for a guardian email when the respondent is a guardian; the portal dropped guardian handling for users, but the form keeps it. Confirm no under-16 handling is needed beyond this.

## Steps

1. **Route and guards.** Public route group `src/app/(public)/onboarding` with its own layout (design-system public layout, no sidebar, no session check). Make sure `(app)` layout redirects do not apply and the sign-in redirect for signed-in users is not forced. Allow `/api/onboarding/*` without a session.
2. **Design system.** Build the form from `@fxp/design-system`: add a Wizard (progress bar, step stops, back/continue), phone input with country picker, dropzone, repeatable row group, and the field types from the legacy preview; reuse `Input`, `Dropdown`, `Checkbox`, `FormField`. Phosphor icons only. Add them to the preview gallery.
3. **Validation.** One shared zod schema (`src/lib/onboarding.ts`) used by the client per step and by the server on submit; mirror the legacy rules (required fields, emails, https links, file type and size limits).
4. **API.** `POST /api/onboarding` (multipart for files). No auth, but: same-origin check, body and file size caps, MIME and extension allow-list, rate limit per IP (D1 or Cloudflare rate limiting binding), bot check (Cloudflare Turnstile token verified server-side; key in the encrypted `.env`), honeypot field. GHL upsert by email, map answers to custom fields, store files, write the D1 row, return a generic result. Never echo GHL or storage errors; never expose the GHL token.
5. **Privacy.** Short consent line on the Review step (final text from the client). Minors' data: keep logs free of answers; submissions readable only by admins.
6. **Pages after submit.** Confirmation panel ("pending review", materials to follow). Skip the legacy staff and approved preview panels.
7. **Team side.** Submitted players appear in Players, Onboarding tab (check the tab rule: `pro_pathway`, no `shortlist_completed`, no Program Status). Optional later: a staff view of full answers.
8. **Tests and verify.** Schema tests; API tests with mocked GHL and storage (400 invalid, 413 too large, 429 rate limit, 403 failed Turnstile, success path, GHL failure leaves no partial row); a signed-out browser run through all steps at desktop and phone widths, keyboard use, a failed upload, and refresh with a saved draft. No writes to live GHL during tests. Update the portal README and 0009.

## Out of scope

Payment processing, emailing the player, staff review and approval flow, server-side drafts, the legacy "approved" onboarding checklist (welcome PDF and similar), CV generation from answers.

## Risks

- A public endpoint that writes to GHL and storage is a spam and abuse target: Turnstile, rate limits and size caps are required before it goes live, not optional.
- Personal data of minors and payment receipts: private storage only, no public file URLs, no answers in logs.
- A new GHL contact for every submission can duplicate existing players: upsert by email and test against a throwaway contact first.

## Revision: no GHL call on submit (see 0018)

- The submit path makes no GHL request: no upsert, tag or note. The receipt is stored in private R2, then the D1 row is written with status `pending_review`; a failed D1 write deletes the receipt. The tests assert that no request leaves the process on a successful submission.
- The GHL mapping (`ONBOARDING_FIELD_LABELS`, `buildContact`) moved to `src/server/onboarding-ghl.ts` and is used by the approval, which upserts the contact, adds `pro_pathway` (not `onboarding_submitted`) and adds the note.
- The confirmation panel ("Details received") does not mention GHL.

## Revision: lookup before the write, guardian match, payment details (see 0025)

- The approval no longer uses GHL's upsert. It looks the contact up with GHL's duplicate search by the player email, then by the guardian email, before any write; a match is updated (`PUT /contacts/{id}`), otherwise a contact is created with the player email. A contact found only through the guardian email keeps its own name and email (the note says "matched by guardian email"). A failed lookup stops the approval with nothing written.
- The form gained an optional **Payment details** section (payment plan Full / Split / Custom, currency, total program price, amount paid, payment date, additional notes), stored in `answers_json` with the other answers; older drafts and submissions load with them blank. `ONBOARDING_FIELD_LABELS` gained the labels for them (Main Currency / FXP Last Payment Currency; Payment Plan; FXP Last Payment Amount; FXP Last Payment Date; FXP Payment Note); the total price is note only. Still not verified against the live account: see the As built section of 0025.

## Revision: trimmed GHL save and email lookup (see 0027)

- **Approval writes less.** Only First Name, Last Name, Phone (the WhatsApp number), the Parent Email custom field (a guardian only) and the `pro_pathway` tag go to GHL, plus the player email as the match key. The payment details, program, payment method, currency, form choice and the approval note are no longer sent; they stay in `answers_json` and on the review page. Parent Name is never sent.
- **Email lookup on the form.** Once the email of whoever fills in the form (the player's; the parent's for a guardian) is valid and has been left for one second, the form lists the matching GHL player contacts (at most five, name and email). Choosing one fills the first and last name for a Player, or Parent Name for a Guardian. Nothing is filled without a pick. The lookup reads only; it runs through `GET /api/onboarding/contacts`, for the same admins and closers as the submit API.
- **Parent fields.** For a guardian the form shows Parent Name (required) and Parent Email Address (required; the old "Guardian's email address"). Parent Name is stored in `answers_json`; no migration. Older drafts and submissions without it still load and approve.
- **Not verified:** the Parent Email custom field name in the live location (the labels are guesses until checked), and the browser check of the lookup list at desktop and phone widths. See the As built section of 0027.
