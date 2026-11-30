# Plan: Post-onboarding payment flow (new onboarding flow from Jaden)

Status: Plans 1, 2 and 3 built on `feat/0108-post_onboarding_payment_flow` (portal 0.3.126), PR #150 review fixes done (migrations 0034 to 0038), not merged, not deployed. The switch stays off until the owner turns it on.

The contract is GitHub issue #145 (summary, flow, To confirm items 1 to 26, Approach, Risks, 20 acceptance criteria, Decisions). Every "Proposal" in the issue is treated as decided. Where the Player Payment Plan PDF (version 1.0, 17 Nov 2026) covers a point, the PDF rule applies. This file gives the schema, the migration, the routes, the permissions, the scheduled-job mechanics with the no-duplicate guard, and the test list. It covers the three plans of the issue's Delivery section.

## Lead decisions (constraints)

- Things that need a human are built against settings and the existing stubs. Real bank details: the admin stores them per currency in the portal settings; placeholder bank details are seeded only locally (`scripts/payment-flow-seed.ts`). Live GHL WhatsApp workflow: the portal updates the GHL contact and adds a tag that a GHL workflow sends (plan 3); the evidence log records the message as "requested". Outside production it goes through the existing GHL stub and guards (`ghl-read-only`, the staging stub).
- To confirm item 13: one switch turns new records to the new flow: the D1 setting `payment_flow_v2` = `on`, or the env value `PAYMENT_FLOW_V2=on`. Either one turns it on. It is off by default, so production keeps the old flow until all three plans ship. Local and staging QA turn it on with the seed script or one SQL line. Records saved before the switch keep `flow_version = 1` and the old approval path. Old payment links keep working (the migration keeps every `payment_links` row).
- Scheduled jobs: the portal has no cron. Plan 3 adds `POST /api/payment-flow/cron`, protected by the same shared secret header as `/api/players/sync/cron` (`x-fxp-cron`, `SYNC_CRON_SECRET`). The existing `apps/ghl-contact-sync` Worker calls it through its `PORTAL` service binding on its own schedule (a second cron entry, every 15 minutes in production). Every send is idempotent (see "No duplicate sends").

## Words

- Status values (D1, `onboarding_submissions.status`, new-flow rows): `awaiting_payment`, `proof_uploaded`, `card_requested`, `card_link_sent`, `funds_received`. The player reads `proof_uploaded` as "Payment sent, we're verifying" (item 1). `approved` stays reserved for the go-live follow-up (item 19); a new-flow row also can use `rejected` (On hold) when an admin declines a non-default split.
- Funds reviewer: an active admin with `account.is_funds_reviewer = 1` (Head of Ops, Lore). Only a funds reviewer can tick Funds received, check or reject a proof, record a payment, approve a non-default split, review card requests and export the evidence log (item 23).
- Payer: the person who pays (player or parent), entered by the closer.

## Schema: migration `0033_post_onboarding_payment_flow.sql`

Back up D1 before the migration (`wrangler d1 export`). The migration designs the full schema now, so plans 2 and 3 need no table change.

1. `onboarding_submissions` is rebuilt (SQLite cannot alter a CHECK), exactly as 0019 did: the four tables that point at it (`onboarding_decisions`, `payments`, `payment_installments`, `payment_links`) are stashed, emptied while the parent is swapped and restored; every row is copied unchanged; all indexes are recreated. Changes:
   - `status` CHECK adds `proof_uploaded`, `card_requested`, `card_link_sent`, `funds_received`.
   - New column `flow_version INTEGER NOT NULL DEFAULT 1 CHECK (flow_version IN (1, 2))`. Every existing row is 1.
   - `CHECK (flow_version = 2 OR status IN (old five))`: an old-flow row can never reach a new status. `CHECK (flow_version = 1 OR status IN ('awaiting_payment', 'proof_uploaded', 'card_requested', 'card_link_sent', 'funds_received', 'approved', 'rejected'))`.
2. `payment_plans` (one row per new-flow submission, primary key `submission_id`): the setup and the money.
   - Setup: `package` (`one_window` | `two_window`), `windows`, `payment_option` (`full` | `split`), `bt_price_minor` (EUR cents, entered by the closer), `standard_price_minor` and `saving_minor` (server calculated), `split_first_minor`, `split_second_minor`, `split_due_date` (NULL = default: 28 days after the first funds), `split_custom` (1 when amounts or date are not the default), `offer_expires_on` (YYYY-MM-DD), `country` (ISO 3166-1 alpha-2), `settlement_currency` (from the country), `payer_name`, `payer_email`, `payer_whatsapp`.
   - Reference: `public_code` (6 characters, unique, alphabet without 0 O 1 I L) and `reference` (`FXP-` + code, unique). Same reference for both split payments (item 3).
   - Split approval: `split_approved_at`, `split_approved_by`, `split_declined_at`, `split_decline_reason`.
   - Setup delivery: `letter_sent_at`, `account_created_at`, `invite_sent_at`, `activated_at` (the moment the letter, account and link went out, after an approval when needed).
   - Terms: `terms_accepted_at`, `terms_version`.
   - FX (item 17): `fx_currency`, `fx_rate` (text, as set by the admin), `fx_fixed_at`. Fixed the first time the payment instructions show.
   - Funds: `funds_received_at`, `funds_received_by`, `first_funds_on` (the bank date of the first funds), `paid_in_full_card` (1 after a card request switched a split to pay in full, plan 2), `split_saved_json` (the split stashed while a card request is open, plan 2).
   - Flags and reminders (plan 3, each one a timestamp, NULL until sent): `reminder_1d_at`, `reminder_3d_at`, `reminder_expiry_at`, `closer_flag_at`, `second_reminder_7d_at`, `second_reminder_2d_at`, `second_reminder_due_at`, `overdue_flag_at`, `overdue_cleared_at`, `welcome_sent_at`, `monthly_reported` (not used; the report reads the tables).
3. `plan_payments`: one row per proof upload (or per payment recorded without a proof, for card). `seq` 1 (first or only payment) or 2 (second split payment). `file_key`, `file_type`, `file_size` (the key stays on the server; the player's file name is never stored), `uploaded_at`, `checked_at`/`checked_by` (Proof checked, item 15), `rejected_at`/`rejected_by`/`reject_reason` (item 8), `method` (`bank_transfer` | `card`), `amount_minor`, `received_on`, `shopify_order`, `recorded_at`/`recorded_by` (item 25), `check_flag_at` (24-hour flag), `funds_flag_at` (3-day flag). One open (not rejected) row per `(submission_id, seq)`: partial unique index.
4. `card_requests` (plan 2): `reason` (`no_international` | `fees` | `prefer_card` | `other`), `other_text`, `tick_terms`, `tick_cardholder` (both must be 1, CHECK), `requested_at`, `action` (`approved` | `declined` | `contact_first` | `returned`), `acted_at`, `acted_by`, `decline_reason`, `invoice_url`, `invoice_sent_at`, `invoice_cancelled_at`, `flag_at` (12-hour flag). One open request per submission (partial unique index).
5. `plan_events`: the evidence log. `id`, `submission_id`, `at`, `kind`, `actor_user_id`, `detail_json`. Kinds: `setup_saved`, `split_approved`, `split_declined`, `letter_emailed`, `account_created`, `invite_emailed`, `terms_accepted` (with version), `payment_screen_shown`, `proof_uploaded`, `proof_checked`, `proof_rejected`, `payment_recorded` (method, amount, date, order number), `funds_received`, `email_sent` (template, recipient role, subject and text), `whatsapp_requested` (template), `card_requested` (reason, both ticks), `card_approved`, `card_declined`, `card_contact_first`, `card_returned`, `invoice_sent`, `invoice_cancelled`, `reminder_sent`, `flag_raised`, `overdue_set`, `overdue_cleared`. The export adds the existing `onboarding_decisions`, `player_cv_events` and `player_video_events` for the player. `detail_json` never holds bank details, the reference or a file name.
6. `scheduled_sends`: `key TEXT PRIMARY KEY`, `sent_at`. The no-duplicate guard (plan 3).
7. `portal_settings`: `key TEXT PRIMARY KEY`, `value`, `updated_at`, `updated_by`. Keys: `payment_flow_v2`, `bank:EUR|USD|GBP|AUD|CAD` (JSON: account name, bank name, IBAN or account number, BIC or sort or routing or BSB or transit code, address), `fx:USD|GBP|AUD|CAD` (units of that currency per 1 EUR).
8. `account.is_funds_reviewer INTEGER NOT NULL DEFAULT 0`.

## Pricing (pure, `src/lib/payment-plan.ts`)

- `standardPrice(bt) = round(bt / 0.95 / 10) * 10` in whole euros (EUR cents in storage). €2,500 gives €2,630; saving €130.
- `defaultSplit(bt)`: first = ceil(bt / 2) to the cent, second = bt minus first. The two amounts must add up to the bank transfer price.
- The server always recalculates the standard price and the saving and ignores any sent value. The form shows them read only.
- `convert(eur, rate)` rounds up to the next whole unit (item 17).

## Plan 1 (this build)

### Routes

- `/onboarding` (admins and closers): with the switch on, the form shows the setup section (package, windows, payment option, bank transfer price, standard price and saving read only, split amounts and due date, offer expiry date, country, payer) in place of the old payment section. `POST /api/onboarding` takes a `setup` part next to `answers` and saves a `flow_version = 2` row.
  - Default split (50/50, default date) or pay in full: at once, the portal creates the account, emails the set-password link, and emails the Acceptance Letter PDF to the player (copy to a separate payer).
  - Non-default split: saved and flagged for the funds reviewers (in-app and email). Nothing goes to the player until a funds reviewer approves the split at `/approvals/[id]`.
- `/player/payment` (player, outside the `(app)` shell): the Terms of Service (renamed from "Program Terms and refund policy" on 19 Nov 2026) with the refund policy and the payment clause verbatim, until accepted (`POST /api/player/payment/terms`, stores the timestamp and `TERMS_VERSION`). Then "Complete your payment": offer expiry at the top, package, price with the saving line, split amounts and the second due date (28-day text until the first funds are recorded; an approved date shows at once), bank details in the order EUR, USD, GBP, AUD, CAD (only the ones stored), the amount in the player's currency at the fixed rate, the reference, "Upload proof of payment" (`POST /api/player/payment/proof`) and the small "Can't pay by bank transfer?" button (placeholder; plan 2 wires it).
- Gating: the `(app)` layout sends a new-flow player in `awaiting_payment`, `card_requested` or `card_link_sent`, or one who has not accepted the terms, to `/player/payment`. A direct visit to any `(app)` page redirects. The player APIs for CV and footage refuse such a player (403).
- `/approvals/[id]` for a new-flow record shows the payment plan review (the old decision card is not shown): setup, split approval, proofs with Proof checked and Reject proof (reason), Record payment (method, amount, date; Shopify order number for card), Funds received (needs the payment recorded in full), and the evidence export (`GET /api/approvals/[id]/evidence?format=csv|json`). All actions: `POST /api/approvals/[id]/plan`. Proof files: `GET /api/approvals/[id]/plan/proof/[paymentId]`.
- `POST /api/approvals/[id]/decision` refuses every decision for a `flow_version = 2` record (409), and so does the old payment-link route.
- `PUT /api/users/[id]/funds-reviewer`: a funds reviewer sets or removes the flag of another active admin (review fix 1; nobody changes their own). The first reviewer comes from `funds-reviewer:bootstrap` (staging, production) or `payments:seed --reviewer` (local).
- `/settings` (funds reviewers): bank details per currency, FX rates and the new-flow switch (`GET|PUT /api/settings/payment`).

### Statuses and transitions (plan 1 part)

| From | Action | To | Who |
|---|---|---|---|
| (none) | Setup saved | `awaiting_payment` | Closer or admin |
| `awaiting_payment` | Valid first proof uploaded | `proof_uploaded` | Player |
| `proof_uploaded` | Reject proof (reason) | `awaiting_payment` | Funds reviewer |
| `proof_uploaded` | Funds received (payment recorded in full) | `funds_received` | Funds reviewer |
| `awaiting_payment` (non-default split) | Decline split | `rejected` (On hold) | Funds reviewer |

A short transfer: the reviewer records the amount received; Funds received is refused while the recorded total is below the amount due; the payment screen shows the amount still due. An invalid file is refused with a message and the status does not change. After the offer expiry date (end of the day, business time zone) the payment screen shows "Offer expired" and refuses a first proof.

### Messages

- Acceptance Letter: PDF made in the Worker (`src/server/acceptance-letter.ts`, a small PDF writer, no dependency), attached to the email. The text is the approved copy with the player's amounts, the 28-day text for the default due date, the date for an approved one. No card mention.
- "You're in" email at Funds received with the Welcome Pack link (the existing welcome-pdf Worker), to the player, copy to a separate payer.
- Admin alert at a proof upload: in-app notification and email to every funds reviewer (item 16).
- Every email goes through the one mailer, so the mail guard applies. Every email for the player or the payer is written to the evidence log (template, recipient role, subject, text).
- Wording rule: no "extra", no "5% more" anywhere in new text; "card" only on the "Can't pay by bank transfer?" button, the card screens and the closer line. A test scans the new copy.
- Logs: event names only. Never bank details, references, file names, emails or amounts.

## Plan 2

- Card request flow: the "Can't pay by bank transfer?" button (Awaiting payment only, before the first payment, before expiry) opens the form: 4 reasons (Other with a text box), the card terms with the standard price, "Requesting card switches you to pay in full." for a split, the two PDF checkboxes (both required), "Request card payment". The request stashes the split (`split_saved_json`), sets `paid_in_full_card`, sets `card_requested`, alerts the funds reviewers (in-app and email) and stops the split reminders.
- Admin card queue at `/approvals/[id]` and a "Card requests" tab in Approvals: Approve (paste the Shopify invoice URL; status `card_link_sent`; the URL shows on the player's payment screen), Decline (reason to the player; `awaiting_payment`; the split comes back), Contact first (stays `card_requested`, counts as acting for the 12-hour flag), Return to bank transfer (`awaiting_payment`, split back; in `card_link_sent` only after "Invoice cancelled" is recorded). Funds received for card needs method `card` with amount, date and Shopify order number.
- Steps 1 to 5: open from `proof_uploaded` for bank transfer and from `funds_received` for card. The wizard reads the plan status. CV information and footage sent before Funds received are kept but not shown on the CV Review and Videos boards until Funds received (board queries filter on the submission's flow and status); later items show when sent; the existing video assignment step stays.
- Rejecting a first proof locks Steps 1 to 5 again; the stored CV and footage stay.

### Plan 2 progress notes (built)

- Player: `POST /api/player/payment/card` (`requestCard`). The "Can't pay by bank transfer?" button opens `CardRequestForm`: the 4 reasons (Other needs its text), the card terms with the standard price, the split notice, the two PDF checkboxes, "Request card payment". It is refused after the first payment, after the expiry, and in any status other than Awaiting payment. One conditional batch writes the request row, `paid_in_full_card = 1` (the split is kept in `split_saved_json`), `card_requested` and the `card_requested` event with the reason and both ticks. The funds reviewers get an in-app alert and an email (`payment_card`). Card requested and Card link sent show only their panel, with no upload and no bank details. Card link sent shows the Shopify invoice link. After a decline the screen shows the reason, and the split is back.
- Reviewer (`POST /api/approvals/[id]/plan`): `approve_card` (https invoice URL; `card_link_sent`; email and in-app alert to the player with the link, copy to a separate payer; events `card_approved` and `invoice_sent` with `by: hand` and the time), `decline_card` (reason; `awaiting_payment`; split restored; reason emailed), `contact_first` (stays `card_requested`; `first_action_at` stamped for the 12-hour flag of plan 3), `invoice_cancelled` (Card link sent only), `return_to_bank` (from Card requested, or from Card link sent only after Invoice cancelled; the link is removed; split restored). Card events are conditional on the click that made the change. In Card link sent a bank transfer record is refused. Card Funds received needs method card, amount, date and the Shopify order number, and the standard price in full. It closes the request.
- Approvals page: the "Card requests" list (open requests, oldest first, with the first action time) above the queue. It shows only the closer's own requests to a closer. The detail page has a Card request card with the actions.
- Steps 1 to 5: `playerGate` already locks Awaiting payment, Card requested and Card link sent (pages redirect to `/player/payment`, and `ownContactId` refuses the CV and footage APIs). A card player never passes Proof uploaded, so they open only at Funds received. A rejected first proof locks the steps again, and the data stays stored.
- Boards (item 18): `src/server/held-players.ts` `notHeldSql` removes the contacts of new-flow players before Funds received from `listCvQueue`, `listAdminVideos` and `listEditingVideos`. The contact is linked through the submission's `ghl_contact_id`, `player_account_contacts` or `player_cvs.player_account_id`. Nothing is moved: at Funds received the rows appear with their editor assignment. Old-flow rows are never held.
- Seed: `card_requested` and `card_link_sent` states (with a placeholder invoice link). Seeded submission IDs now use hyphens (`seed-sub-proof-uploaded`), because `/approvals/[id]` refuses underscores. `--clear` also removes the old underscore rows.
- Tests: `tests/card-request.test.ts` (AC 9, 10, 12, 13, 18 card parts), `tests/payment-flow-boards.test.ts` (gating, item 18), card transitions in `payment-plan.test.ts`, card copy and wording in `payment-flow-wording.test.ts`, seed card states in `payment-flow-seed.test.ts`.
- Known gap (closed in plan 3): a new-flow player had no GHL contact, so the wizard showed "profile being set up" at Proof uploaded.

## Plan 3

- `POST /api/payment-flow/cron` (secret header), called by `apps/ghl-contact-sync` every 15 minutes in production (staging: manual call only, like the sync). Jobs: payer reminders (1 day and 3 days after the set-password link, 24 hours before expiry), the closer flag (24 hours before expiry, no payment), proof not checked in 24 hours (per payment), funds not received 3 days after the proof (per payment), card request not acted on in 12 hours, second payment reminders (7 days, 2 days, due date), overdue flag at 4 days (cleared when the second payment is recorded).
- Reminders and the closer flag run only in `awaiting_payment`, `card_requested`, `card_link_sent` and stop at a proof upload or Funds received. Proof flags never start in `card_requested` or `card_link_sent` (no upload there).
- No duplicate sends (item 26): each send has a key, for example `reminder:1d:<submission>` or `flag:check:<payment id>`. The job first runs `INSERT INTO scheduled_sends(key, sent_at) VALUES (?, ?) ON CONFLICT DO NOTHING` and sends only when that insert changed one row; then it writes the matching timestamp column on `payment_plans`, `plan_payments` or `card_requests`. A run that crashes after the claim and before the send does not resend (a missed send is preferred to a duplicate; the evidence log shows the claim without an `email_sent`). Two runs in a row, or two at the same time, send each message once.
- Second split payment: the payment screen takes the second proof (no card button), alerts the reviewers, has its own 24-hour and 3-day flags; the reviewer records it; the status stays `funds_received`; a rejected second proof leaves access.
- WhatsApp through GHL: set-password link, reminders, "You're in" and the WhatsApp copy of the Acceptance Letter. The portal updates the GHL contact (custom field with the message values) and adds a tag; the GHL workflow sends. Evidence: `whatsapp_requested` with the template and time. Outside production the GHL call goes through the existing stub and guard.
- Monthly report at `/approvals/report?month=YYYY-MM` (funds reviewers): card requests by reason and country, approved against declined, the share of players who pay by bank transfer.
- Expired offer: "Offer expired" also blocks a new card request; in `card_link_sent` the admin records the cancelled invoice and the link goes away; the closer can set a new expiry date (plan 3 action at `/approvals/[id]`).

### Plan 3 progress notes (built)

- Contact (the plan 2 gap): `activatePlan` calls `linkFlowContact` (`src/server/payment-flow-contact.ts`) after the account. Live GHL: the contact with the player's email is updated, or one is created, and tagged `pro_pathway`. Read-only GHL (staging) or no GHL settings (local): a portal-only `skipped-<uuid>` contact and its `player_contacts` row (`addPortalOnlyFlowPlayer`, the migration 0028 statement for `flow_version = 2`). `portalProfile` accepts a new-flow registration in any status; the payment gate still decides when Steps 1 to 5 open, and `notHeldSql` still keeps the material off the boards until Funds received. A live GHL failure leaves the player unlinked; the scheduled job retries (20 a run). Event `contact_linked`.
- Scheduled jobs: `src/server/payment-flow-jobs.ts` `runPaymentJobs`, behind `POST /api/payment-flow/cron` (`x-fxp-cron`, `SYNC_CRON_SECRET`, 401 otherwise; answers `{ status: "done", ...counts }`). `apps/ghl-contact-sync` has a second production schedule `*/15 * * * *` that calls `paymentTick`; the nightly `30 18 * * *` still runs the contact sync. Staging and local: no schedule; call the route by hand. Keys: `reminder:1d|3d:<sub>`, `reminder:expiry:<sub>:<date>`, `flag:closer:<sub>:<date>`, `flag:check|funds:<payment>`, `flag:card:<request>`, `flag:expired-invoice:<sub>:<date>`, `reminder:second_7d|second_2d|second_due:<sub>:<due>`, `flag:overdue:<sub>:<due>`. Claim, then stamp the column, then send. The 1-day reminder is sent only before day 3 and the second-payment reminders each in their own window, so a late run sends only the current one. A proof already sent for the second payment stops its reminders.
- Flags: in-app notification and email to the funds reviewers (the Player Approvers when none is set), and to the closer who sent the setup for the closer flag (not the admins). Events `flag_raised` (kind, audience, seq), `reminder_sent`, `overdue_set`, `overdue_cleared`. Staff emails are not `email_sent` evidence (they are not messages to the player or payer).
- Expired offer: the screen shows Offer expired; proof upload and card request are refused (plan 1 and 2 checks). `POST /api/approvals/[id]/expiry` (the closer who sent it, or any admin; a date today or later) sets a new date, resets the expiry reminder and closer flag, writes `offer_expiry_changed` and tells the player in-app. Card link sent at expiry: the funds reviewers get an `expired_invoice` flag to cancel the invoice; Invoice cancelled removes the link from the screen.
- Second split payment: at Funds received the payment screen shows the second amount and due date (28 days after the first funds, or the approved date), the bank details for that amount and the upload; no card button. `uploadProof` takes it as `seq = 2` without a status change and alerts the reviewers ("Second payment proof"). `record_payment` with `seq: 2` (bank transfer only) records it, counts as checked and clears the overdue flag. A rejected second proof keeps access. At Funds received the player gets a "Your second payment" notice linking `/player/payment`.
- WhatsApp: `requestWhatsapp` writes the values to the contact's "FXP WhatsApp Message" custom field (when the location has it), removes and re-adds `fxp-wa-<template>`; the GHL workflow sends. Templates: set_password (carries the same set-password link as the email, `setPasswordUrl`; owner decision 19 Nov 2026), acceptance_letter, reminder_1d, reminder_3d, reminder_expiry, youre_in, second_reminder_7d, second_reminder_2d, second_reminder_due. Every request writes `whatsapp_requested` (template, recipient, tag, result `requested` | `stubbed` | `no_contact` | `failed`, time). Read-only GHL or a portal-only contact: `stubbed`, nothing sent. Needs a human: the GHL custom field and one workflow per tag.
- Monthly report: `/approvals/report?month=YYYY-MM` (funds reviewers; a button on Approvals). `src/server/payment-flow-report.ts`: card requests in the month by reason, by country with the reasons per country, approved (a Shopify link was sent) against declined, and of the players with Funds received in the month, the share who paid by bank transfer.
- Evidence export: the new kinds are `plan_events`, so the export includes them with their times.
- Tests: `payment-flow-cron.test.ts` (AC 14 to 17: every job run twice and concurrently, sends counted; funds flags per payment; no proof flag in card statuses; Contact first; expiry, new date, card link at expiry; second payment and overdue), `payment-flow-contact.test.ts` (contact at setup, steps open at Proof uploaded, CV information and footage, boards hold; live GHL tags and stub), `payment-flow-report.test.ts` (AC 19), wording and screen tests for the new copy, seed states. `apps/ghl-contact-sync`: `paymentTick` and the schedule.

### Review fixes (PR #150, built)

Migration `0034_payment_flow_fixes.sql`: the open-payment index becomes one *pending* (unrecorded) proof per payment, so a payment can be recorded in parts; `card_requests.claim_id`; `player_tasks`.

1. Funds reviewer permission: only an active funds reviewer grants or removes `is_funds_reviewer`, only on another active admin (403 on your own account). The user page shows the switch only to such a viewer (`canSetFundsReviewer` in `GET /api/users/[id]`). First reviewers: locally `payments:seed --reviewer <email>`; staging and production `pnpm --filter @fxp/portal funds-reviewer:bootstrap --email <admin> --env staging|production` (`scripts/funds-reviewer-bootstrap.ts`), one conditional statement that works only while no active funds reviewer exists. No env allowlist.
2. Short second payment: recorded parts add up; until they reach the second amount the payer sees "Amount still due", can upload another proof (one waiting at a time), the reminders ask for the amount still due, the overdue flag stays (it clears only when the payment is covered), and a recorded but short proof still gets the 3-day funds flag (also for the first payment in Proof uploaded).
3. Card actions: the first statement of each batch updates the open request only while the registration still has the status and version the page read, and writes a random `claim_id`; every other write (status, split, events) checks it. Every card action moves the version. Two actions at once: one wins, the other is a 409 and changes nothing.
4. Evidence only for the change that happened: proof upload, reject proof, decline split, record payment, Funds received and new expiry date now insert the event first as the claim (`INSERT ... SELECT ... WHERE <state read>`), and the other writes check for that event's id.
5. Return to bank transfer is refused once a card payment is recorded (tick Funds received instead).
6. Record payment never overwrites: a waiting proof is recorded once (`recorded_at IS NULL`); a short payment is topped up by a further part; a covered payment refuses another record.
7. `notHeldSql` uses NOT EXISTS (a NULL contact no longer empties the boards); the caller passes a qualified column.
8. Approvals: a "Payments to check" tab with its count: new-flow records at Proof uploaded, and at Funds received with a second proof not yet recorded. Rows show EUR price and recorded total.
9. Closer Dashboard and labels: the new statuses have labels and tones everywhere (`NEW_FLOW_LABEL`, `REGISTRATION_LABEL`, onboarding progress). Pending holds Proof uploaded, Card requested and Card link sent; Approved holds Funds received; Outstanding holds Funds received with money still due. Money for `flow_version = 2` comes from `newFlowSummary` (`src/server/new-flow-summary.ts`; SQL twin in the tab filters and the Approvals list). No old payment link for a new-flow record.
10. Steps 1 to 5: at Proof uploaded or Funds received (terms accepted) the wizard shows Welcome video, Confirm your details, Rules, CV information and Footage, all open; CV and footage are never locked and onboarding never shows "waiting". The welcome video embeds the https link in the `welcome_video_url` portal setting (placeholder until set) and has "I watched the welcome video"; the details step lists name, email, WhatsApp and payer with "My details are correct"; the rules are a checkbox list (every rule needed), stored with `RULES_VERSION`. `POST /api/player/tasks` stores each once in `player_tasks` and writes `task_completed` evidence. The rules text in `src/lib/player-tasks.ts` is PLACEHOLDER copy: needs the owner's final rules. Old-flow players keep the old five steps.
11. Email evidence: every email to a new-flow player or payer is in `plan_events` (`email_sent`, template, recipient, subject, text, attachments): the flow's own emails (`sendLogged`), the set-password email (setup and a resend from Users) and the CV emails (`logPlayerMail`, `withMailEvidence` in `src/server/player-mail-evidence.ts`). Sign-in links (any token, invite or reset link) are stored as "[link removed]". No video email exists yet; a later sender uses `withMailEvidence`. WhatsApp entries are unchanged (template and time). The set-password link goes to GHL in the WhatsApp `set_password` message (owner decision 19 Nov 2026, criterion 3); the evidence log still never holds it.
12. `apps/portal/tsconfig.tsbuildinfo` is the origin/main version and is not committed with this work.
13. Reminder clock: the 1-day and 3-day payer reminders count from `invite_sent_at`; when no set-password email was sent (an existing active account, or the mail was refused), they count from `activated_at` (the moment the letter and account went out).

Tests: `tests/payment-flow-review-fixes.test.ts` (one test per item, including concurrent approve and decline, concurrent uploads, rejects, recordings, Funds received and split declines), plus updated `payment-flow-api`, `card-request`, `closers`, `player-approvals-api`, `approval-ui` and `payment-links` tests.

Round 2 (PR #150). Migration `0035_payment_void.sql`: `plan_payments.voided_at`, `void_reason`.

1. Activation is recoverable: `activated_at` is written last, after the account is created and linked and every send step ran. The account and link steps are idempotent; each send (set-password email, letter, payer copy, WhatsApp copies, `account_created` event) is claimed once by its key `activation:<step>:<submission>` in `scheduled_sends`. A mailer failure releases that key. A retry (the next call, or the cron job's new `activations` step for plans unactivated 10 minutes after setup) finishes the rest and sends nothing twice.
2. Reject proof only touches a proof not yet recorded (`recorded_at IS NULL` in the lookup, the claim and the update). New funds-reviewer action Void recorded part (`void_payment`, with reason; button on /approvals/[id]): evidence event `payment_voided` is the claim; the part stops counting (`rejected_at`, `voided_at`, `void_reason`); the version moves. A second-payment void reopens a cleared overdue flag when the payment is short again (`overdue_reopened`); reminders already sent are not sent again (round 3, item 7). A first-payment void is refused once Funds received is ticked, with a message. A void is not shown to the player as a rejection.
3. The overdue stamp is the claim and re-checks in the same statement that the recorded second-payment total is below the second amount (and the status is Funds received), so a payment recorded after the job read the row is never flagged.
4. `first_funds_on` is the earliest qualifying funds date of the first payment's parts.
5. Resend invite (Users) for a player whose newest registration is new-flow uses the setup wording (`SETUP_INVITE_INTRO`), never "registration is approved". Legacy unchanged.
6. The evidence export adds the player-visible CV and video messages with text, actor and time: CV `own_failed` (rejection note) and `revision_requested`, video `files_missing` (missing-files message) and `revision` (player's revision request), besides the approvals.
7. `notHeldSql` holds only on the account's or contact's newest registration.
8. Approve split needs Awaiting payment, `flow_version = 2` and an undecided custom split; Proof checked needs Proof uploaded (first payment) or Funds received (second). Each writes the change and its evidence in one batch, the event being the claim.
9. In Card link sent only card parts count toward the total, the claim and the Funds received event (and in Record payment). A card request (and its approval) is refused once any bank transfer part is recorded.
10. Mail evidence stores the plain-text body only; the HTML is not stored, by design (same sentences, smaller rows).

Tests: `tests/payment-flow-review-fixes-2.test.ts` (one test per item); `payment-flow-cron.test.ts` counts include `activations`.

Round 3 (PR #150). Migration `0036_payment_flow_send_steps.sql`: `scheduled_sends.completed_at` (existing keys marked completed), `payment_plans.activation_attempts`, `activation_failed_at`.

1. Activation steps are claimed and completed apart (`sendSteps` in `payment-flow.ts`): a key is claimed by its insert and completed (`completed_at`) only after its send succeeded; a failed send deletes its own key. A key another call holds and has not completed is not done, so that call does not stamp. `activated_at` is written by one conditional statement that checks every expected step key is completed. A claim never completed and older than 10 minutes (the lease) is taken over by the next call or the job.
2. Activation job: least-tried, then oldest first (`activation_attempts`, `created_at`), each attempt counted. After 5 failures, or at once when the player's email belongs to a non-player account (`blocked`), the plan is no longer retried: `activation_failed_at`, an `activation_failed` evidence event (reason, attempts) and an in-app notice to the funds reviewers. A stuck plan does not stop the others in the same run.
3. Welcome: each delivery (player email, payer copy, `welcome_pack` event, WhatsApp, in-app notices) is a step `welcome:<step>:<submission>`; `welcome_sent_at` is stamped only when all are completed. The job's new `welcomes` step retries plans at Funds received for more than 10 minutes without `welcome_sent_at`, sending only the unfinished steps.
4. Record payment: the claim re-checks the recorded total this page read also when a proof waits, so a part voided (or recorded) in between makes it a 409. The overdue clear (event and stamp) is conditional on the recorded second-payment total after the write covering the second amount, in the same statement.
5. Payment screen: after a short recorded part the bank instructions show the remaining balance (EUR, and the local amount at the fixed rate, rounded up), for the first and the second payment.
6. Card request: the "no bank transfer part recorded" check is also in the request insert's WHERE.
7. Wording: after a second-payment void only the overdue flag reopens; reminders and flags already sent are not sent again (their keys stay claimed).

Tests: `tests/payment-flow-review-fixes-3.test.ts` (one test per item); `payment-flow-cron.test.ts` counts include `activationFailures` and `welcomes`.

Round 4 (PR #150). Migration `0037_payment_flow_welcome_attempts.sql`: `payment_plans.welcome_attempts`, `welcome_failed_at`.

1. Welcome Pack: the generator returns nothing on a failure. A welcome step that carries the pack (player email, payer copy, `welcome_pack` event, WhatsApp) then fails: its key is released, `welcome_sent_at` is not stamped and the `welcomes` job retries. No email goes out without the pack. Without a generator binding (tests) the steps go without a link.
2. Activation retries run in every new-flow status while `activated_at` is null (the split checks stay). A setup whose letter failed is finished after the player uploaded a proof or requested a card. Completed steps are not sent again.
3. WhatsApp requests in activation and welcome: `failed` and `no_contact` fail the step (retried); the staging or read-only `stubbed` result completes it.
4. Short first payment in Proof uploaded: the payment screen shows the bank details with the reference and the remaining balance (EUR and the local amount at the fixed rate) and takes one more proof. The server did not allow this before; the upload now accepts it in Proof uploaded while part is recorded, the total is short and no proof waits (the status stays, checked again in the insert).
5. "Retry setup emails" at /approvals/[id] (funds reviewers) after the activation job gave up: clears `activation_failed_at` and `activation_attempts` (event `activation_retried`) and runs the activation. The reviewer notice names the button.
6. Welcome retries: fewest attempts then oldest first, each counted; after 5, `welcome_failed_at`, a `welcome_failed` event and a notice to the funds reviewers. "Retry welcome" at /approvals/[id] clears both (event `welcome_retried`) and runs the welcome.

Tests: `tests/payment-flow-review-fixes-4.test.ts` (one test per item); `payment-flow-cron.test.ts` counts include `welcomeFailures`.

Round 5 (PR #150). No migration.

1. Reject a top-up proof: when part of the first payment is recorded, a rejected proof keeps Proof uploaded (part paid; Steps 1 to 5 stay open, as for a short payment). The player sees the reason and the remaining balance and sends a replacement; the reviewer records it. With nothing recorded, a rejected first proof still goes back to Awaiting payment (the status update checks the recorded total in the same batch). The payment screen tells a waiting proof from a recorded part: only a waiting proof stops an upload; any part still stops a card request, and a recorded bank part still refuses it on the server.
2. Payment hold on direct access: CV Review detail (`/cv-review/[contactId]`), its file (GET), the admin moves and the admin PDF upload answer 404 for a held player (new flow, before Funds received), as the queue leaves them out (`isHeld`, `readStaffCv`). Videos the same way: every staff action (`readState`: assign, reassign, files missing, final check, start, final, CapCut), the activity, the edit uploads (`editTarget`) and the staff file reads (`footageKeyFor`) answer 404. The player's own access is unchanged. The admin player page shows no CV Review link (Assets card, next action) while held.

Tests: `tests/payment-flow-review-fixes-5.test.ts` (one test per item; item 1 runs the full repro).

Round 6 (PR #150). No migration.

1. Unavailable mail in production: no mailer in production is a failed send (`email_failed`, reason `not_configured`), so the invite, letter and welcome steps are released and retried; the invite step completes in production only when sent. Outside production the mail guard's skip still completes on purpose.
2. Expiry wording: the 24-hour expiry reminder goes out on the expiry date or the day before, so it never says "tomorrow". The subject and text name the date ("Your FutXPerform offer ends on 18 November 2026") or say "today" when sent on that date in BUSINESS_TIME_ZONE. The closer flag body does the same ("within 24 hours" when no date is known).
3. Rejected top-up proof: in Proof uploaded with part recorded and the replacement proof rejected, the screen shows the reason and the amount still due beside the replacement upload ("Pay the rest"), with no "we're verifying" panel or heading.
4. Second due date: `first_funds_on` is set from the earliest valid (not voided) recorded part once the recorded parts cover the first amount (record payment), and cleared or moved when a part is voided; Funds received still stamps it.
5. WhatsApp `no_contact`: a failed try while the player has no GHL contact is not counted toward the 5 attempts (activation and welcome); the contacts job keeps retrying the link. After 24 hours without a contact the plan is given up with `reason: "no_contact"` and its own notice ("No GHL contact is linked...").
6. Late Acceptance Letter: once Funds received is set the letter, payer copy and WhatsApp letter steps complete as skipped (`letter_skipped` event, reason `funds_received`); nothing says "pay now" to a paid player.
7. Void the only recorded part: in Proof uploaded, a void that leaves nothing recorded and no proof waiting moves the status back to Awaiting payment in the same batch (the CASE of reject), so upload and the card rules apply again.

Tests: `tests/payment-flow-review-fixes-6.test.ts` (one test per item; item 7 has two).

Round 7 (PR #150). No migration.

1. GHL settings failure: `liveGhl` tells an intended stub (no GHL wired in, read-only GHL, settings missing outside production) from a failure (settings that cannot be read in production). On a failure the player stays unlinked (the contacts job retries) and the WhatsApp request answers `failed`, never a `skipped-` contact or a stubbed step; restored GHL links the contact and sends.
2. Reminders after a proof: the claim of each unpaid reminder and of the closer flag re-checks, in the claim statement itself, an unpaid status (Awaiting payment, Card requested, Card link sent), no proof waiting or recorded, no Funds received and the expiry date the job read. The second-payment reminders re-check Funds received, the second payment still short and no second proof waiting.
3. `no_contact` give-up timer: 24 hours from the first `no_contact` WhatsApp request of the setup (or welcome) templates since the last reviewer retry; without one, from the split approval or the plan's creation (Funds received for the welcome).
4. Missing contact and mail failures: `activatePlan` answers `failed_no_contact` and `welcomeDelivery` (behind `welcome`) answers `failed_no_contact` only when the WhatsApp request that found no contact was the only failed step. Only then is the attempt given back; a mail or Welcome Pack failure keeps counting to the 5-try cap with the mail wording. The count after the give-back is read back from the database.

Tests: `tests/payment-flow-review-fixes-7.test.ts` (item 2 has two tests); the round 6 item 5 test now moves the clock past 24 hours from the first try.

Round 8 (PR #150). No migration.

1. Read-then-claim races, fixed for every scheduled job. Each job reads a plan state value in the same statement as its row: the submission's status and version, the plan's amounts, split, card switch, dates and payer, every proof or payment part (upload, check, reject, void, record, amount) and every card request (action, first action, invoice, close). Each claim re-checks `state = the value read` in its own statement, so any write between the read and the claim (card request, decline, return, record, void, check, reject, new expiry date) cancels the send; the next run decides again. The value is computed, so no writer has to bump a counter. The plan is loaded fresh per row (no cache across jobs). Guards per job:

   | Job | Claim guard |
   |---|---|
   | Payer reminders 1d, 3d, expiry | unpaid status, no open or recorded proof, no Funds received, expiry date read, plan state |
   | Closer flag | as the reminders |
   | Expired card-link notice | open card request with an uncancelled invoice, plan state |
   | 24h proof-not-checked flag | proof not rejected, not checked, not recorded, status for its seq, plan state |
   | 3-day funds-not-received flag | proof not rejected, status for its seq, plan state |
   | 12h card-request flag | Card requested, request open, no first action, plan state |
   | Second-payment reminders | Funds received, split, second payment short, no second proof waiting, plan state |
   | Overdue flag (the stamp is the claim) | Funds received, not paid by card, second payment short, plan state |
   | Activation retry (the attempt is the claim) | not activated, not given up, not declined, custom split approved, new-flow status |
   | Welcome retry (the attempt is the claim) | Funds received, welcome not sent, not given up |
   | Reminder WhatsApp retry | the reminder's own guard (unpaid or second-payment), key still open |

2. `requestWhatsapp` reads the GHL settings once when no contact is linked: the link step answers why (`ghl_failed` or `no_contact`).
3. A reminder's WhatsApp copy has its own key (`<reminder key>:wa`), completed only when the request went. A failed copy is retried alone by the `whatsapp` job after the 10-minute lease, while the reminder's conditions still hold, for up to 24 hours (then a `whatsapp_given_up` event). The email is never resent. The closer flag has no WhatsApp copy.
4. An activation given up while the production GHL settings cannot be read records `reason: "ghl_unavailable"` with its own reviewer notice.

Tests: `tests/payment-flow-review-fixes-8.test.ts`: a race table (one test per job above: a write lands between the read and the claim, nothing is sent, the next run sends the right message or none; includes the split-to-card reminder, which next asks for €2,630, and the proof checked before the 24-hour flag), plus items 2 to 4.

### Local demo (plan 3)

From the repository root, with the encrypted env files and keys restored:

```sh
pnpm --filter @fxp/portal db:migrate:local
pnpm --filter @fxp/portal bootstrap:admin                     # once: a local admin
pnpm --filter @fxp/portal payments:seed --reviewer <admin email> --closer <admin or closer email> --password local-demo-pass
GHL_READ_ONLY=true pnpm dev:portal                             # http://localhost:3000
# Run the scheduled jobs once (twice sends nothing new):
curl -X POST -H "x-fxp-cron: $(cd apps/portal && pnpm exec dotenvx get SYNC_CRON_SECRET -f .env.production)" http://localhost:3000/api/payment-flow/cron
```

The seed turns the switch on (`payment_flow_v2 = on`), stores placeholder bank details and rates, and makes one player per state, `pay-<state>@example.test` with the given password: terms, awaiting-payment, awaiting-payment-split, expired, proof-uploaded, card-requested, card-link-sent, funds-received, funds-received-split, second-proof-uploaded, overdue. Each has a portal-only contact. The player opens `/player/payment` (Proof uploaded and later also `/player/home` and the steps); the admin opens `/approvals/seed-sub-<state>` and `/approvals/report`. `--clear` removes the players and the report rows. To turn the switch on without the seed: `wrangler d1 execute portal-db-local --local --command "INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES ('payment_flow_v2', 'on', datetime('now'), 'local') ON CONFLICT(key) DO UPDATE SET value = 'on'"` or `PAYMENT_FLOW_V2=on`.

Round 9 (PR #150). No migration.

- The `whatsapp` job closes a reminder's open WhatsApp copy instead of retrying it when the unpaid offer has expired (criterion 15), or when the second due date in the key no longer matches the plan's current second due date (a void moved it). Nothing is sent for such a copy. Test: `tests/payment-flow-review-fixes-9.test.ts`.
- The `whatsapp` retry reads the plan-state snapshot before it works out the amount, and its claim re-checks that snapshot (round 8's guard). A card request, record or void between the read and the claim cancels the try; the next run recomputes the amount and sends.

Round 10 (PR #150). No migration.

- The unpaid job (payer reminders, the closer expiry flag, the expired invoice flag) starts once the set-password email went out (`invite_sent_at`), not only after every setup step completed (`activated_at`). A failed letter or WhatsApp copy no longer silences them (criterion 15). Test: `tests/payment-flow-review-fixes-9.test.ts`.

Round 11 (PR #150, owner decision 19 Nov 2026). No migration.

- Criterion 3: the WhatsApp `set_password` message carries the same set-password link as the email (`setPasswordUrl` in the GHL message field). The owner accepted that the live 24-hour link is stored in GHL. `issueInvitation` hands the link out through `onLink` only when it is live (emailed, or printed locally). The link lives only in memory, so a WhatsApp retry in a later run issues a fresh invitation (new email, old link revoked) and sends that link. Outside production, a guard-refused address has no link and the step is skipped as the email is. The evidence log still never holds the link. Tests: `tests/payment-flow-contact.test.ts` (same link; retry with a fresh link).

Round 12 (PR #150). No migration.

- The WhatsApp `set_password` step never makes an invitation while the email step (`activation:invite:<id>`) is unfinished or held by another call, so no link being emailed is revoked and a failed email never leaves WhatsApp with a link the email step later replaces. In a later run it re-issues a link only when `whatsappReadiness` says GHL can deliver (`live`); otherwise it records the request without a link (stubbed, no contact or failed) and the normal retry and give-up rules apply, so a stuck WhatsApp sends no stream of set-password emails. Tests: `tests/payment-flow-contact.test.ts` (round 12).

Round 13 (PR #150). Migration `0038_payment_flow_invite_link.sql`: `payment_plans.invite_link`, `invite_id`.

- Invariant (owner decision 19 Nov 2026, criterion 3): the latest emailed set-password link and the link in the latest WhatsApp `set_password` request are the same live link; no retry sends a stream of emails; no link is revoked while it is being sent.
- The current live link is stored on the plan (`src/server/set-password-link.ts`). Every new-flow invitation writer stores it through `issueInvitation`'s `onLink` (setup's email step, the WhatsApp re-issue, Users > Resend invite for a player whose newest registration is new-flow). The write is conditional: only while that invitation is still open, so a slower writer whose link a newer invitation revoked cannot overwrite the newer link. The link is a secret: never logged, never in the evidence log or export, never selected into an admin API or page payload (`loadPlan` lists its columns).
- Every one of those writers, and the set-password WhatsApp request, holds the account's invitation lock (`scheduled_sends` key `invite_lock:<account>`, 10-minute lease). Setup's email step and the WhatsApp step are retried when it is held; Users > Resend invite answers 409 "A set-password link is being sent to this player right now" (`in_progress`).
- The WhatsApp step re-uses the stored link. If the player already used it (or the account is active) the step completes with a `whatsapp_skipped` event (`reason: password_set`) and no link-bearing message. If it is revoked or expired, a new link (one email) is issued at most once per activation call, only after the email step completed and when `whatsappReadiness` says `live`. A failed GHL request keeps the stored link, so the next retry re-uses it with no new email. When nothing could reach the player (stubbed, no contact, GHL failed) the request is recorded without a link; nothing leaves the portal then.
- `requestWhatsapp` takes a `stillValid` check that runs right before the first GHL write (after the contact and field reads); the set-password request re-reads the stored link there and cancels (failed, retried) when it is no longer live or was replaced.
- Users > Resend invite for a new-flow player stores the new link and, after the email, requests the WhatsApp `set_password` with it (best effort, recorded as usual).
- Residual windows: (1) between the `stillValid` check and GHL accepting the write (one HTTP round trip), a writer outside the lock (Users > Revoke, a legacy approval or import invitation) can revoke the link; the next locked writer's own WhatsApp request then carries its new link. (2) A lock older than the lease (a request hung over 10 minutes) can be taken over. (3) GHL processes the field write and the tag separately; two requests close together could reach the workflow out of order (unchanged from round 11).
- The round 11 test "the later retry issues a fresh link" is replaced: a retry now re-uses the live link. Tests: `tests/payment-flow-contact.test.ts` (round 13: writes rejected across 4 attempts give one email and the same link later; Users resend during setup's email is refused and nothing is revoked; an unlocked writer mid-email never leads to a revoked link in WhatsApp; ordinary resend updates WhatsApp; a used link sends nothing; export and review payload never hold the link).


Round 14 (PR #150). No migration.

- `requestWhatsapp` no longer ignores a failed tag removal: re-adding a tag that is still on the contact fires no "tag added" trigger, so the request now fails and is retried instead of being marked sent. Test: `tests/payment-flow-contact.test.ts` (round 14).
- Users → Resend sends the set-password WhatsApp only while the registration is not on hold (`rejected`); the email still goes.
- Kept on purpose: the invitation lock lease stays 10 minutes (a shorter lease could let another caller take over a send in progress). After Users → Revoke, an unfinished activation that retries sets the account back to invited and sends a new link; revoke a new-flow player by putting the registration on hold.

## Tests (acceptance criteria 1 to 20)

| AC | Test (node test runner unless noted) | Plan |
|---|---|---|
| 1 | `payment-plan.test.ts`: €2,500 gives €2,630 and €130; the server ignores a sent standard price; per-player price | 1 |
| 2 | `payment-plan.test.ts` split sums and default detection; `payment-flow-api.test.ts`: default split activates at once, custom split waits for approval | 1 |
| 3 | `payment-flow-api.test.ts`: setup creates the account, the invitation, the letter email with a PDF attachment, payer copy; custom split only after approval | 1 (WhatsApp 3) |
| 4 | `payment-flow-api.test.ts`: terms then payment; timestamp and version stored | 1 |
| 5 | `payment-plan.test.ts`: bank order, conversion rounding, 28-day text, approved date; `payment-flow-api.test.ts`: rate fixed on first show | 1 |
| 6 | `payment-flow-wording.test.ts`: letter copy verbatim with amounts; terms clause verbatim; no "extra" or "5% more"; no "card" outside allowed strings | 1 |
| 7 | `payment-plan.test.ts`: two players get different references | 1 |
| 8 | `payment-flow-api.test.ts`: valid proof sets `proof_uploaded`; invalid file refused and status unchanged; reject proof back to `awaiting_payment` | 1 (card part 2, second proof 3) |
| 9 | `payment-flow-api.test.ts`: in-app and email alert per proof | 1 (card 2) |
| 10 | `payment-flow-api.test.ts`: only a funds reviewer; short transfer blocked with amount due; method, amount, date stored | 1 (card 2) |
| 11 | `payment-flow-api.test.ts`: "You're in" and Welcome Pack to player and payer copy | 1 (WhatsApp, boards 2/3) |
| 12, 13 | `card-request.test.ts` | 2 |
| 14, 15, 16, 17 | `payment-flow-cron.test.ts` (runs every job twice, counts sends) | 3 |
| 18 | `payment-flow-api.test.ts`: export holds every in-scope event with times; `payment-flow-cron.test.ts`: overdue, flags, second payment events | 1 (card, WhatsApp, invoice events 2/3) |
| 19 | `payment-flow-report.test.ts` | 3 |
| 20 | `payment-flow-migration.test.ts`: rows, indexes, child tables kept; an old open link still uploads; old decision route refuses a new-flow record | 1 |

Plan verification: the server recalculates the price; bank details, references and file names never in logs (log capture test); direct route enforcement (`payment-flow-gate.test.ts`); old decision route refuses new-flow records.

Acceptance coverage (PR #150 audit, 19 Nov 2026): `apps/portal/tests/payment-flow-acceptance.test.ts` closes the sub-points the files above covered only in part, one test each: AC2 default split through the API (no approval wait), AC5 approved date on the payment screen, AC6 closer setup copy without "card" except the closer line, AC8 CV and footage kept after a reject, AC11 `youre_in` WhatsApp and items sent after Funds received on the boards, AC13 card request stops the split reminders, AC15 second payment payable after the offer expiry, AC16 `second_2d` and `second_due` once each, AC18 `cv_approved` and `video_done` in the export. Out of scope: AC18 messages from a separate payer (inbound replies are excluded by To confirm item 11). Human checks: AC10 bank reference matching, AC10/13 Shopify payment check, ops checklist.

## Risks

- The migration rebuilds `onboarding_submissions`. Back up D1 first. The migration test checks every row, index and child table.
- Every setup creates an account, also for players who never pay; gating keeps them on the payment screen.
- Duplicate check and closer tabs: the new statuses count as open registrations (`BLOCKING` in `onboarding.ts`).
