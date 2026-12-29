# FutXPerform Portal

Next.js portal on Cloudflare Workers, using D1, private R2 storage, Better Auth and GoHighLevel (GHL). Shared UI comes from [`@fxp/design-system`](../shared/design-system).

## Local setup

Requires Node 20.9+ and pnpm 10. Run from the repository root:

```sh
pnpm install --frozen-lockfile
pnpm --filter @fxp/portal db:migrate:local
pnpm --filter @fxp/portal bootstrap:admin
GHL_READ_ONLY=true pnpm dev:portal
```

Restore the encrypted environment files and obtain their private keys first. `bootstrap:admin` creates a local admin through an interactive, masked password prompt. Local migrations and bootstrap do not modify production.

Local development loads **production configuration** by default. Keep `GHL_READ_ONLY=true` for testing. Use the local stubs below when testing approvals or profile edits. Never submit the real embedded CV form during QA: its browser request goes directly to GHL.

## Configuration

Settings are committed as dotenvx ciphertext in `.env.production` and `.env.staging`. Private keys stay in gitignored `.env.keys` as `DOTENV_PRIVATE_KEY_PRODUCTION` and `DOTENV_PRIVATE_KEY_STAGING`. Never commit plaintext secrets or `.env.keys`.

- `dev`, `build` and `preview` use `.env.production`. Deployment selects `.env.<environment>`. Builds reject plaintext settings.
- Runtime lookup: Worker bindings/secrets → process environment → embedded ciphertext. Cloudflare decrypts with its `DOTENV_PRIVATE_KEY` secret.
- Avoid stale `.env.local` files, which Next.js can load. Do not use `.dev.vars` as the portal's normal configuration.
- After changing encrypted settings, re-encrypt and redeploy. Upload a replacement private key separately after rotation.

| Setting | Purpose |
| --- | --- |
| `APP_URL`, `BUSINESS_TIME_ZONE` | Public portal URL and payment/business dates |
| `BETTER_AUTH_SECRET` | Required for built/deployed runtimes. Use a different secret per environment |
| `BETTER_AUTH_API_KEY` | Optional Better Auth dashboard integration in staging/production |
| `BETTER_AUTH_SENTINEL` | `on` enables observe-only checks. `off` disables them |
| `GHL_PRIVATE_TOKEN`, `GHL_LOCATION_ID` | Server-side GHL access |
| `REQUIRED_CONTACT_TYPE` | Player contact type. Defaults to Customer |
| `GHL_READ_ONLY` | Blocks server-side GHL writes. Always enforced on staging |
| `RESEND_API_KEY`, `RESEND_MAIL_FROM` | Email delivery. Sender must use a verified Resend domain |
| `SUPPORT_CONTACT` | Support details in player emails and Welcome PDFs |
| `SUPPORT_WHATSAPP` | Optional. WhatsApp support number (E.164): linked in the footer of the player emails (issue #177) and the "Message us" link on the payment screen (issue #180). Unset hides both |
| `DEFAULT_INVITE_PASSWORD` | The shared password of a newly invited staff account, and of one an admin resets to the default; admins see it on `/users` and `/users/new`, and the account must change it at first sign-in. Read with `envValueSync` in `src/server/default-password.ts`. Required (encrypted) in `.env.staging` and `.env.production`: preflight fails without it, and inviting, resetting and `/users` fail with a message naming the setting. It was hard-coded until v0.187.2 (and production showed it to signed-out visitors); `pnpm --filter @fxp/portal invited:count --env <env>` prints the count per status (invited, and active after an admin reset) and the ids of accounts still on it. |
| `CHAT_SIGNING_KEY` | Issue #375. HMAC key shared with the portal-chat Worker: signs the 60-second socket tickets and every publish. Required (encrypted) in `.env.staging` and `.env.production` (issue #527), the same value as in `apps/portal-chat/.env.<env>`. Set or rotate it only with `pnpm --filter @fxp/portal-chat signing-key:set --env <env> [--rotate]`, which nobody sees. A local run without it uses a fixed development key; staging or production without it serve no socket (pages poll every 30 seconds) and preflight fails. |
| `MESSAGES_V2` | Issue #375. `on` turns on group chats and live messages (same as the D1 setting `portal_settings.messages_v2` = `on`). Unset and no setting: #266 messages unchanged. |
| `CV_FORM_URL` | Legacy GHL CV form. No longer needed to choose Create CV with us (issue #164); removed in a later cleanup |
| `SEARCH_ENGINE_TOKEN` | Must match the search engine's token |
| `SYNC_CRON_SECRET` | Must match the contact-sync Worker's secret |
| `ZOHO_BOOKS_ENABLED` | Zoho Books switch (issue #217). Off unless `true`; unset or empty is off. Off: confirmed payments make no invoice record, no Zoho call and no retry (the invoice details are still collected). On without the four credentials: `zoho_enabled_unconfigured` is logged and the invoices wait. Staging stays read-only either way. Needs a redeploy |
| `ZOHO_BOOKS_CLIENT_ID`, `ZOHO_BOOKS_CLIENT_SECRET`, `ZOHO_BOOKS_REFRESH_TOKEN`, `ZOHO_BOOKS_ORGANIZATION_ID` | Zoho Books self-client OAuth (issue #176): the Confirmed Payment Invoices. Used only with `ZOHO_BOOKS_ENABLED=true`; without them the invoices wait |
| `ZOHO_BOOKS_API_BASE`, `ZOHO_ACCOUNTS_BASE` | The data centre's Books API and accounts addresses (https Zoho addresses only) |
| `ZOHO_BOOKS_ITEM_ID`, `ZOHO_BOOKS_VAT_TAX_ID`, `ZOHO_BOOKS_READ_ONLY` | Optional program item, the inclusive VAT tax for a VAT tick, and read-only (always on in staging) |

Run these from `apps/portal`:

```sh
pnpm env:encrypt                 # .env.production
pnpm env:encrypt:staging         # .env.staging
pnpm secrets:upload --env staging   # or production; uploads only DOTENV_PRIVATE_KEY
```

## Roles and access

| Role | Access |
| --- | --- |
| Admin | User management, players, imports, approvals, payments and all workspaces |
| Staff | Assigned workspaces. Highlight Editors is opt-in |
| Closer | Closer Dashboard, onboarding, own registrations, own read-only approvals and Settings |
| Player | Own profile, CV/video workflows and Settings |

APIs enforce role, status and ownership on every request. Writes require the same origin unless explicitly machine-authenticated. Player Approver is a separate flag assigned to active admins in User Details. The last active admin and last active approver are protected.

Admins have a User Manual at `/manual` (plans 0099, 0101, 0102): a table of manuals (User management, Onboarding, CV Review, Line library, Shortlist form, Referrals); a click on a row or on Open shows the manual in a modal, and `/manual?open=<id>` links to it. Text is ASD-STE100 Simplified Technical English. Content: [`src/data/manual/`](src/data/manual/) (`index.ts` is the registry). Update it when account rules or the onboarding flow change.

### Manual screenshots

The images are in `public/manual/<manual>/<name>.webp` (1280 by 800, quality 80). To capture them again, use a local D1 with made-up data only (move `.wrangler/state` aside, then `pnpm --filter @fxp/portal db:migrate:local`), and do these steps:

```sh
pnpm --filter @fxp/portal video:stub --manual-cv   # terminal 1: the GHL read stub, with the made-up CV players
GHL_API_BASE=http://127.0.0.1:4976 GHL_READ_ONLY=1 RESEND_API_KEY=disabled-local pnpm --filter @fxp/portal dev   # terminal 2
GHL_API_BASE=http://127.0.0.1:4976 VERIFY_PASSWORD=... pnpm --filter @fxp/portal manual:screenshots --seed     # terminal 3
```

The script accepts only a localhost URL, seeds with `--local` only, aborts every browser request that is not a GET (except the sign-in), blurs the default password, and renders the emails from the template functions to local files. It sends no email. It needs `cwebp` (`brew install webp`).

CV Review (plan 0102): `--seed` also makes one made-up player per CV status (`scripts/manual-cv-data.ts`) and puts a generated one-page sample PDF in the local R2 (`--local`). The script signs in as these players in separate browser contexts with the same block, and opens the sample PDF in the browser PDF viewer from a local file. Add `--manual cv-review` (or `user-management`, `onboarding`) to capture one manual only. Put your own `.wrangler/state` back after the capture.

API docs: `GET /docs` (admins only) serves the OpenAPI 3.1 spec, generated from the route files into `src/data/openapi.json`. A scheduled job regenerates it every night at 11 PM (Asia/Manila) and merges it to `main`; run `pnpm openapi` to refresh it sooner.

Roles/workspaces: [`src/lib/hubs.ts`](src/lib/hubs.ts). Navigation: [`src/lib/nav.ts`](src/lib/nav.ts).

## Core workflows

### Players and GHL

`/players` and player profiles primarily read D1 snapshots. `/players/import` seeds Players once from the uploaded workbook (the .xlsx export of From GHL players), then adds later players with Import by email only (issue #532). The status tabs (Active, Paused & Completed; Onboarding) decide who is added and with which status; Sheet1 gives the contact ID and every profile field, written into D1 with no player read from GHL. A Sheet1 column whose values do not fit its type (for example emails under Payment Status) refuses the whole file, naming the column; blank trailing headers are ignored. An Onboarding row with Status "VSL only" is added as Onboarding with the VSL only mark (`player_contacts.vsl_only`, migration 0109): Players shows a badge and a VSL only filter, and admins remove the mark on Player Detail (audited). Import by email needs the admin to pick the status; nothing is proposed from GHL. The 15-minute sync never adds players: it refreshes the name, email and GHL status of players already in D1 only; the profile copy changes only through Sync with GHL on Player Detail or an Import by email refresh. A player the seed or import by email adds gets a portal account without a password and the plan 0067 invite link email to set one (plan 0097; skipped: no, invalid or shared email, an existing account, Paused, and on staging any address the mail guard refuses). The sync creates no accounts. The Player accounts card on `/players/import` checks counts (changes nothing) and creates the missing accounts for players imported earlier, sending at most 25 invites per press.

When the Sheet1 export misses players that the status tabs name (the preview lists them as "No match in Sheet1"), fill the workbook before you seed: `pnpm exec dotenvx run -f .env.production -- tsx scripts/seed-workbook-fill.ts --in <workbook.xlsx> --out <filled.xlsx> [--decisions <decisions.json>]`. It looks each unmatched tab row up in GHL (read only), adds the contact to Sheet1 in the export's format and aligns the tab name with the GHL name. It takes a contact by itself only when one contact matches the name strongly; it lists every other row with its candidates, and the decisions file (`{ "<tab row name>": "<contact ID>" | null }`, null leaves the row out) settles it. A decision also overrides a row that matched a duplicate contact. The report gives the seed preview's counts per status and each row still left out with its reason. The input file is never changed; keep the workbooks and the decisions file out of the repo (personal data).

Imports and sync add eligible GHL contacts and refresh existing profiles **without changing existing portal statuses**. Activate, complete, pause, unpause and renew update D1 only. Pause requires a reason. Approvals and profile edits can write GHL in production.

Production sync runs daily at **02:30 Manila** through the private contact-sync Worker. Staging has no schedule. Admins can use **Sync now**. The cron endpoint uses `x-fxp-cron` authentication. An incomplete GHL read is refused. Failed refresh chunks can be retried. For known players the sync refreshes the names and email, and for players with no portal registration also the level and positions. The level is the one GHL maps to; only when GHL maps to none does the portal's level stay. A position field GHL has no value for stays as the portal has it. A player whose level and positions are as new as the sync's read of GHL, or newer, is left for the next run. A player changed while the sync was writing is worked out again, up to 3 times, and then the run ends as failed. A player whose write is too large also ends the run as failed, after the others are written. No sync, refresh, import by email or portal save writes to an anonymised player. Other profile fields change in the portal or with **Sync with GHL** on Player Detail. A level range set in the portal survives every refresh from GHL: only staff changing the level in the portal changes it (issue #876).

The `/players` list (issue #153, plan 0115) keeps its whole view in the URL: tab (All by default), search, filters, sort and page. `parsePlayerQuery` in `src/lib/player-query.ts` reads it for both the page and `GET /api/players`; unknown or bad values fall back to their defaults. The tabs show counts, Onboarding lists open flow 1 and flow 2 registrations, and each row's actions follow its own status. Export (`POST /api/players/export`, CSV of the visible columns) and Copy (`POST /api/players/copy`) take `{ query, ids? }`: the whole filtered set, or the selected rows that still match. Saved views (`/api/players/views`, table `player_views`, migration 0077) belong to one admin each, 20 at most.

`POST /api/webhooks/ghl/contact-sync` currently echoes valid JSON and returns 400 for invalid JSON. It does not update D1.

#### Referral links (issue #795)

Each Active or Completed player has a personal link, `/r/<code>`. It forwards to the GHL application form with `?referral_code=<code>`. For a player under 18, or with no date of birth on record, only the guardian sees the link.

- **Settings**: `REFERRAL_FORM_URL` and `REFERRAL_WEBHOOK_SECRET`. The form address must be the form's own GHL address, `https://<GHL host>/widget/form/<form ID>`: the portal takes the form ID from it and counts only submissions of that form. An address without a form ID counts as not set. While one of the two is not set, Home shows no link, and the webhook refuses every notice and records nothing. With only the form address set, `/r/<code>` forwards without the code. The contact sync is not used.
- **GHL token**: the private integration needs the read-only scope `forms.readonly`.
- **How an application arrives**: a GHL workflow waits 5 minutes and sends `{ "contact_id": "..." }` to `POST /api/webhooks/ghl/referral-application` with the secret in `x-fxp-referral-secret`. This is only a notice. The portal reads the contact's form submissions from GHL (read only) and stores one row in `referral_applications` for each submission with a code, under the submission's own ID. The code, email, phone and `applied_at` are those of the submission. A row is written once; only an erasure removes its email and phone.
- **Attribution**: decided as things were when the friend submitted the form. A row with `rejected_reason` is kept but not attributed. The order is `unknown_code`, `own_link`, `earlier_link`, `existing_player`, `existing_lead` (GHL added the contact more than 5 minutes before the submission, or the contact sent the form without a code before it), `referrer_not_eligible` (the referrer was not Active or Completed at that time, from the status history).
- **The first link wins, and credit never moves.** The first link is the earliest submission that the portal knows when it records one. If an even earlier submission arrives later from another contact, it is kept as `earlier_link`. The same friend is the same GHL contact, email or phone. Two phones are the same when they are equal, or when one ends with the other and the shorter has at least 8 digits (typed without its country).
- **A failed notice** (a 4xx or 5xx in the GHL execution log) is not recorded. Send it again within 30 days of the submission. The time of the notice changes nothing. The portal accepts 5 notices in 10 seconds, to stay under GHL's limit of 100 requests in 10 seconds; a 429 has `retry-after`.
- **A friend with no account** who asks for a copy or an erasure: see `docs/1-operations-and-portal-specs/data-retention.md`.
- **Who sees the referrer**: admins only, on Player Detail.

#### Referral rewards (issue #796)

A reward starts when the friend's plan is paid in full. The rules are in [`lib/referral-rewards.ts`](src/lib/referral-rewards.ts). The portal only shows and records rewards. It never pays, invoices or refunds anything.

- **Amounts**: €100 for one window, €150 for two. A later upgrade adds €50 once, when an admin records it as paid in full. A mistake can be undone.
- **Paid in full**: every instalment has recorded money of its own, and that money covers it or staff accepted it. No Revolut payment waits for its EUR amount. The `club_outreach_started_at` stamp is not used, because a void does not clear it.
- **The day it was paid**: the first moment at which the money covers the plan, in the order it arrived. A payment counts from the time it was recorded. If staff dated the money to an earlier day, it counts from the start of that day (UTC). A later small transfer does not move the day. A short payment that staff approved counts from the approval.
- **Cash or credit**: decided by the referrer's status on that day and then stored. Active is cash. Completed is credit. Paused or onboarding is held until the first change to Active (cash) or Completed (credit).
- **The 90 days**: a period starts with an application (`applied_at`) and lasts exactly 90 × 24 hours. Its last moment is just before the end. An application at the end starts the next period. A payment at the end is too late to count for the 5, but the friend still earns the normal amount.
- **5 friends in one period**: the kind of the fifth friend's reward decides the bonus. Cash gives €200 on top. Credit gives the next window free, and the five credit amounts are not given. Amounts of the five that were already cash stay owed. Each period gives one bonus.
- **Credit used before the free window**: the player pays back what they already used of the five credits, at most their price. After €400 of used credit, the free window costs €400. A used window closes only the reward parts that exist then. A later upgrade of a friend gives €50 of normal credit.
- **Paid again after a void**: a reward that was already paid out or used keeps its day, amount and kind. The new payment day decides whether the friend still counts for the 5.
- **Expiry**: credit and an unused free window end 12 months after they were earned. Cash does not expire.
- **To confirm**: when the friend is found only by a shared family contact, the reward does not count until an admin confirms it.
- **A void or a refund**: the referral stops counting. Cash that was already paid out stays recorded, and nothing is taken back. A void is seen from the payments. For a refund, an admin removes the reward.
- **Who is paid**: the parent, when the player was not proven to be 18 on the day the friend paid. This does not change at 18. The card shows the two amounts apart.
- **One price**: for a viewer who sees the referral card, the next window card and its message (#794) show the price after credit. Without the referral settings, or when the rewards cannot be read, they show the price without credit.
- **Load order**: `payment-flow.ts` imports `referral-rewards.ts`, so that module must import only leaf modules.

| Table | One row for | Written by |
| --- | --- | --- |
| `referral_rewards` | A friend whose plan was paid in full | The payment, or the next read if that failed |
| `referral_settlements` | Cash paid out, or credit or a window used | An admin |
| `membership_upgrade_payments` | A paid upgrade of a One Window plan (an undone one stays as history) | An admin |

The totals, the periods and the bonus are not stored. `readReferralStanding` works them out at each read. The admin functions are in [`server/referral-admin.ts`](src/server/referral-admin.ts). Their page is Referrals.

#### Referrals page (issue #797)

Admins open it at `/referrals` (permission `referrals.manage`). It shows what `readReferralStanding` says and works out no amount itself. An action only records. It never sends, takes or refunds money.

- **The list**: every application that has a referrer, the newest first, also one that is not paid yet. Without a filter, a page reads the standing of the referrers on that page only, 10 or 25 rows at a time.
- **Not counted**: each application that was not attributed, with its reason. It also lists the second application of a friend who applied twice with two emails.
- **One referrer**: `/referrals?referrer=<accountId>` has the totals, the friends, the bonus, the free windows, the actions and the history. The history shows who made each change, when, and the reason.
- **Actions**: `POST /api/referrals` takes `{ "action": "...", ... }` and calls the function behind it in `server/referral-admin.ts`. When something changed meanwhile, it answers 409. The page then says so and shows the new state. Each request must name what the admin saw: the plan (`submissionId`), the upgrade record (`paymentId`), the parents (`paidTo`) or the effect of a removal (`removal`).
- **Filters on the rewards**: SQL finds the referrers that can match, and the ledger decides. One request reads at most 50 referrers. When there are more, the page says so. A search also reads the referrers with a payment that has no reward yet.
- **Shared contact**: a reward found only by a shared contact names two people, who applied and who paid. A confirmation is for the payer that was shown.
- **Removal**: `removalOf` compares the ledger with and without the reward. The dialog shows what goes, what comes in its place, what changes on an open free window and what stays.
- **Who was paid**: the audit row of a cash payment keeps the account ids of the linked parents at that time. The history reads the names from these ids. With two linked parents, it says that one of them got the cash.
- **Without the referral settings**: the page still opens and shows what is stored.
- **Referred by, on Player Detail**: the player's own email comes before the contact, so a brother or sister on a shared contact never shows the other's referrer.

See [import/sync design](../../docs/prd/0083_ghl_contact_import_and_daily_sync.md), [`players-store.ts`](src/server/players-store.ts) and [contact-sync README](../ghl-contact-sync/README.md).

### Onboarding, approvals and payments

1. Admin or closer saves a registration as Awaiting payment. A Full plan with verified payment covering the price goes straight to Pending Approval.
2. Admin or submitting closer sends a one-time payment link.
3. Player uploads a receipt. Registration moves to Pending Approval.
4. A designated approver reviews the payment and approves, puts the registration On hold or requests changes.
5. Approval updates/creates the GHL contact and adds `pro_pathway`, then creates or links the player account and sends activation instructions and a Welcome PDF when available.

Payment links work until the place held date at 23:59 (never under `link_min_hours`, 72 by default) or `link_no_held_date_days` (30) with no held date, are single-use and are revoked by resend.

The admin or submitting closer can send a link when the unreported ledger balance is above zero. This balance is the price minus verified and Provisional payments. All statuses except On Hold qualify, including Approved. Without a ledger price, only Awaiting payment, Pending Approval and Changes requested qualify. A link stops working when the unreported balance reaches zero.

An Approved player's receipt upload keeps the registration Approved. It adds a Provisional payment for an admin to verify (plan 0095).

Receipts accept PDF, PNG, JPEG or WebP up to 10 MB. Extension, MIME type and file signature must agree. Files remain private in R2 and are served through authorized portal routes.

The double-entry ledger stores integer minor units. **Remaining balance = total price − verified payments**. Provisional receipts do not reduce it. Closers report payments on their own registrations. Admins verify, approve custom schedules and reverse verified entries. Posted ledger entries are reversed, never edited. Payment method is no longer collected.

Approval requires the explicit payment-check confirmation, even when ledger payments are verified. A failed player email does not undo an approval. Corrections create a replacement registration and invalidate its old payment link.

See [`player-approvals.ts`](src/server/player-approvals.ts), [`payment-links.ts`](src/server/payment-links.ts) and [`payments-ledger.ts`](src/server/payments-ledger.ts).

### Payment tolerance and payment tasks (issue #344, PR A)

- **Tolerance.** A payment up to the tolerance over or under the amount due counts as paid in full. The tolerance is `fx_tolerance_minor` in `portal_settings` (EUR minor units, 1500 = €15 when unset). It applies to Record payment, Funds received and the instalment advance (`received >= due - tolerance`). The tolerance that applies to one payment is the setting or half of that payment's amount due, whichever is smaller (`effectiveTolerance`), and a payment of €0 or less is never accepted: with a €100 tolerance, a €50 instalment accepts €25 but not €0.01. Within it but not exact, the button reads **Accept as paid in full** and an `fx_variance` event logs the difference. A later instalment accepted short keeps the shortfall in `payment_plans.next_due_allowance_minor`, so reminders, flags and email 30 treat it as paid.
- **Funds approver.** The `account.is_funds_approver` flag (Jaden), on a funds reviewer only, gives the `funds.approve` permission. Only the approver changes the tolerance and **Auto convert foreign payments** (`airwallex_auto_convert`, used by the Airwallex webhook, PR B) in Settings › Payment. Only the approver overrides a short payment, records refund or credit and adjusts the amount due. The server answers 403 to anyone else. The approver grants the flag on the user page. Removing the funds reviewer flag from an approver needs `funds.approve` too (403 otherwise), and neither flag can be removed from the last approver (409), so the portal always has one. The first approver comes from `pnpm --filter @fxp/portal funds-reviewer:bootstrap --email <admin> --env <env> --approver`.
- **Payment tasks** (`payment_tasks`, page `/payment-tasks`, count on the Dashboard and in the sidebar). More than the tolerance short opens a `short_payment` task. Email 28 is no longer automatic: **Request balance** (funds reviewers) sends it once. **Override** (approver, with a reason) accepts the payment as paid in full. More than the tolerance over: the player is paid in full and an `over_payment` task asks the approver to record **Refund** or **Keep as credit**, with a reason (no money moves). A `convert` task (PR B creates them) takes the EUR amount, records the deposit (`plan_payments.source = 'airwallex'`, `deposit_id`) and runs the same check. The player's screen shows "Balance due" only after Request balance.
- **Adjust amount due.** Before payment, the approver changes the amount due, with a reason. The limit is cumulative: the new amount stays within the tolerance of the agreed amount (version 1, or the latest Change plan version), however many adjustments are made (`agreedFirstDue`); a change past it, or no change, is refused (400). It makes a new plan version, letter and email 27 (as Change plan, #342). Bigger changes use Change plan with a custom amount.

See [`payment-tasks.ts`](src/server/payment-tasks.ts), `record_payment` and `funds_received` in [`payment-flow.ts`](src/server/payment-flow.ts), and `adjustAmountDue` in [`plan-change.ts`](src/server/plan-change.ts).

### Airwallex webhook: automatic payments (issue #344, PR B)

Money that lands in FXP's Airwallex account is matched to the player by the payment reference and recorded by itself. Set it up once per environment:

1. In Airwallex, open **Developer › Webhooks** and add a notification URL: `https://<portal host>/api/webhooks/airwallex` (staging uses the Airwallex demo account, production the live account).
2. Subscribe to two events: **`deposit.settled`** and **`conversion.settled`**. Other events are stored and ignored.
3. Airwallex shows the webhook's secret (`whsec_…`). Give it to a developer through the secret card, never in chat or email. It goes into `AIRWALLEX_WEBHOOK_SECRET` in the encrypted `apps/portal/.env.<environment>` (`dotenvx encrypt -f .env.<environment>`). Each environment has its own secret. Without it, every event is refused (503) and Airwallex retries.
4. The deposit and conversion calls use the same `AIRWALLEX_CLIENT_ID`, `AIRWALLEX_API_KEY` and `AIRWALLEX_BASE_URL` as the exchange rates. The key needs the scopes to read deposits and to create and read conversions.
5. **Auto convert foreign payments** (Settings › Payment, the funds approver only) stays **off** until the live test passes: Jaden sends $10 to $15 with a test reference, the conversion shows in Airwallex, the EUR balance goes up and the portal shows the EUR amount. While it is off, every foreign deposit becomes a convert task.

How it works:

- **Signature first.** The portal checks `x-signature` (HMAC-SHA256, hex, of `x-timestamp` followed by the raw body, with the secret) before it reads the body. A wrong signature, or a timestamp more than 5 minutes off, gets 401.
- **Once only.** Each event ID is stored once (`airwallex_events`) and each deposit once (`airwallex_deposits`). The portal answers 200 at once and handles the deposit after the answer; the 15-minute cron finishes anything left. A conversion uses the deposit ID as its `request_id`, so the same money is never converted twice. The payment row keeps the deposit ID (unique).
- **Matching.** The reference is read from the deposit, ignoring case and spaces (`fxp - qap ruf` reads `FXP-QAPRUF`). It must match exactly one player with a payment due (the first payment, or the next instalment). No "FXP" in the reference: logged only. An FXP reference that matches no one, or several: an **Unmatched deposit** task (Match to player, or Mark as handled). Unmatched money is never converted.
- **Held for a person.** Money for an expired offer, for a player paying by card link, or for an instalment not due yet (an instalment is due from 7 days before its due date) becomes a task and is never accepted or converted by itself. The task records it with the EUR amount, or marks it handled.
- **Conversion.** EUR goes straight to the tolerance check. Another currency is sold in full for EUR only when Auto convert is on; a conversion that fails, or is not settled within 24 hours, becomes a convert task.
- **Recording.** The EUR amount is recorded with `source = 'airwallex'` and no proof, with the same rules as Record payment (PR A): within the tolerance, Funds received or the instalment advance (welcome and "You're in" emails, the overdue flag cleared, email 30); more than it short, a short payment task; more than it over, paid in full and an over payment task. While deposit money waits for a person or a conversion, the payer's reminders stop. The evidence log gets one line, for example "USD 2,720.00 received, converted to €2,494.00, accepted within tolerance (-€6.00). Conversion …".
- **Zoho.** Nothing goes to Zoho Books from here (decision 9, `ZOHO_BOOKS_ENABLED` stays off). A payment is recorded only once its EUR amount is known.

See [`airwallex-deposits.ts`](src/server/airwallex-deposits.ts) and [`airwallex.ts`](src/server/airwallex.ts).

### Invoice details, VAT and Zoho Books (issue #176)

After **Send proof** (or, for a card payer, at the next sign-in after staff tick Funds received) the player sees only **Generate your Confirmed Payment Invoice**: full legal name, home address, invoice email and a required tick. No skip, no close; the details are read only after the submit. The work steps open after it; **CV information** and **Footage** open only when the first funds are confirmed **and** the details are in (pages and APIs).

Each confirmed receipt (`plan_payments` row: the first payment at Funds received, a second payment when recorded) gets one row in `plan_invoices`, keyed by the payment ID. It waits for the details and, on a Potential VAT offer, for the VAT reviewer's tick (Approvals, VAT tab; the `is_vat_reviewer` flag, granted by a funds reviewer). Then Zoho Books gets the contact, the invoice (found by its reference first, so a retry never duplicates), the payment and the PDF; the PDF goes to `invoices/<submission>/<payment>.pdf` in PORTAL_FILES and to the invoice email. VAT is tax inclusive, so the total is the amount received. The VAT state is Potential VAT when the offer's country or the billing country is in the EU. A payment voided after its invoice marks the invoice `void_pending` for a manual void in Zoho. See [`invoices.ts`](src/server/invoices.ts) and [`zoho-books.ts`](src/server/zoho-books.ts).

### Player CV and video

Players use Home at `/player/home`. Profile access is resolved from their session and linked contact, never a client-supplied player ID.

Issue #143: the player's Home at `/player/home` is a step wizard inside the portal shell (DS `WizardLayout` in `embedded` mode and `StepList`). `/player` redirects to `/player/home` and keeps the query. Five steps: Payment & approval, CV upload, Video highlights, Shortlist form (while `shortlist_v1` is on: the form's card, or what opens it) and Opportunities (locked, "Coming soon"). Step states come from D1 `onboarding_submissions.status`, `player_cvs.status` and `player_videos.status` (`src/lib/player-wizard.ts`). CV and video both open once onboarding is approved. A step where the team works shows a status panel and no Continue. `?step=<id>` selects a step; the old `?tab=cv|assets|video` still works. The steps are at the top of the players' sidebar, under the brand text FUTXPERFORM; the page shows only the selected step's content. The sidebar has no Home item and lists My profile above Settings. The portal shell holds the notifications bell. Step 1 says whether a payment link was sent, is still open or has expired. My profile (`/player/profile`) has Overview, Intake and Activity.

Before issue #143 the player's Home had five tabs (plan 0091): Overview, Intake, CV Upload, Video Highlights and Activity. CV Upload contained the CV card. Video Highlights showed one video on a read-only board, with player-specific step names. Its card opens a modal with submission, approval and revision controls. An empty board has a "Send your footage" button that opens the submission form.

The old `?tab=assets` link opens CV Upload. Highlight video and Transfermarkt links appear at the end of Overview's Player Information. Admins keep the Assets tab at `/players/<id>`.

- **CV:** upload a PDF up to 10 MB or choose **Create CV with us** (issue #164, plan 0112): a portal form in the CV Generator's sections, prefilled from GHL, that autosaves to D1 (`player_cv_answers`, revision checked) with the photo in R2 (`cvs/<contact>/answers-photo-<id>`). **Send to team** checks the required fields and moves the CV to For Review; admins get one in-app notice per submission (at submit, or at Funds received for a held player). **Send to team** also copies the form photo to a public R2 path (`cv-photos/<random uuid>.<ext>`, key in `player_cv_answers.public_photo_key`, served with no cookie by `/cv-photos/<file>`); replacing the photo, Anonymise and deleting the CV delete that copy. The portal makes no CV PDF (issue #695). On CV Review the admin reads the submitted answers and takes the **CV Generator link** (`https://futxperform.com/pages/admin-cv-generator-2026?cv=<answers as JSON>`, built on each page load for admins only): **Copy** it or **Open** it in a new tab, make the PDF in the generator and upload it. The photo in the link is the form's public copy; an older submission without one falls back to the photo on the player's GHL contact, and with neither the page says so. Request changes needs a note; a portal CV goes back to the player's form, a legacy (GHL form) CV keeps the admin's PDF resend. Video Highlights opens only after an approved CV or a legacy GHL CV link. Admins review at `/cv-review`, then the player approves or requests changes. CV revisions are unlimited. Only the current approved PDF has a public link for clubs and partners. Drafts and older versions do not open. In CV Review and on the player's CV tab the PDF opens in a modal (plan 0104, DS `PdfModal` with react-pdf); Approve unlocks once the PDF has loaded there. The pdf.js worker is copied to `public/pdfjs/` (git-ignored) by `scripts/copy-pdf-worker.mjs` on install, dev and build.
### Video workflow

Players submit photo or clip links. Admins review them at `/video`.

The admin board at `/video` and the editor board at `/video/editing` reload themselves every 5 minutes (plan 0100). A Refresh button at the top right counts down from 5:00. A click reloads at once. The count stops while a card modal or a drop confirm is open, or the tab is hidden, and reloads once afterwards if it ran out. A failed reload keeps the old cards and shows a notice under the button.

A video card opens a one-column modal (plan 0098): the status above the title, then Details, Media (photos, clips, final video and CapCut as thumbnails that open a preview), Actions and a scrolling list of recent activity, newest first.

1. **Next** assigns an eligible editor with the fewest open videos. Eligible editors are active staff with Highlight Editors access. Open videos include Ready for editing, Editing and Revision. Equal workloads use random selection. The initial request accepts no editor selection. Without an eligible editor, Next stays disabled and shows a Users access notice.
2. Admins can **Change editor** only in Ready for Editing, Editing or Revision. The choices exclude the current editor. A handover keeps the stage, assets, links, revisions and original 24–48-hour deadline.
3. Assigned editors work at `/video/editing`. They upload a final video (MP4, MOV or WebM, up to 2 GB) or supply its link. They must also supply a CapCut project ZIP (up to 500 MB) or link once per video (plan 0094). R2 multipart uploads use 50 MB parts under `videos/<contact>/edits/`.
4. Admins perform the final check before player review. Players can play the final video from Player Review onward. They never receive the CapCut item. A player can request up to three revisions. Each revision request notifies the assigned editor. Highlight editors have the notification bell.

Players can add forgotten clips with a revision request (plan 0096). They can upload multiple clips or provide a link. The same clip validation rules apply, with at most 10 clips per video. Editor and admin notifications, and the activity log, show how many clips were added.

Migration `0032_video_assignment_events.sql` adds nullable assignment fields to the audit records. Admins see the former and replacement editor names. Replacement editors see activity only from their handover onward. Legacy history keeps its existing fallback. Atomic writes reject stale ownership, stage changes or lost eligibility without recording false events. Editor views exclude contact details, payment details and private staff notes.

Video workflow changes currently send no email and write nothing to GHL. Reminders and final-link synchronization remain separate work.

Rules: [`cv.ts`](src/lib/cv.ts), [`video.ts`](src/lib/video.ts). Detailed [CV](../../docs/prd/0075_cv_upload_workflow.md) and [video](../../docs/prd/0076_video_highlights_workflow.md) plans.

### Support through Messages (issue #438)

Behind the D1 setting `support_messaging` (no env override, so it turns on and off with no deploy; off = support by email, as before). It does not depend on `messages_v2`.

```bash
pnpm exec wrangler d1 execute DB --local --command "INSERT INTO portal_settings (key, value, updated_at) VALUES ('support_messaging', 'on', datetime('now')) ON CONFLICT(key) DO UPDATE SET value = 'on'"
```

- **One decision** (`src/lib/support-target.ts`, `supportTarget(viewer, payment, setting)`): with the setting on, every "contact us" entry point of a signed-in player ("Speak to the team" on Released, "Having trouble paying?", the contacts card) opens `/player/messages/team?from=<screen>`. Signed-out, parent and staff viewers, the sign-in help, the privacy page, the club card contact and the email footer keep `onboarding@futxperform.com`.
- **Payment gate:** the team thread is the one page the gate lets through (`SupportThreadGate`, by path); a held player's view has only that thread and "Back to payment". The Messages list sends them to it. Groups, announcements and every other page stay held. The thread APIs never checked the gate.
- **Screen:** the link prefills one editable sentence and the first message stores the screen key (`messages.context`, migration 0122); the team reads "Sent from: payment screen".
- **Team:** the staff inbox tags a player the payment gate holds with "Payment pending"; the thread menu links to the registration. The 15-minute job (`runSupportNudges`) emails the support address once when a player message has had no team reply for 15 minutes, at most once an hour per thread (`message_threads.staff_nudged_at`); `MAIL_CAPTURE` keeps local runs from sending.

### Messages and group chats (issue #375)

Everything here is behind the `messages_v2` switch. Turn it on with `MESSAGES_V2=on` or in D1:

```bash
pnpm exec wrangler d1 execute DB --local --command "INSERT INTO portal_settings (key, value, updated_at) VALUES ('messages_v2', 'on', datetime('now')) ON CONFLICT(key) DO UPDATE SET value = 'on'"
```

With the switch off, Messages is the #266 one-to-one thread with a 30-second poll, unchanged.

- **Staff** `/messages`: one list of player threads and groups (Archived shows archived groups). Admins (`messages.groups`) create a group, add players one by one or by audience (at most 200), remove or mute members, rename and archive. Every inbox staff member sees every group and can delete any message.
- **Players** `/player/messages`: the FXP team thread pinned first, then their groups. In groups they cannot send phone numbers, emails or links, and can delete their own messages. A deleted message reads "Message deleted" for everyone.
- **Guardian email:** the first time a player under 18 is added to a group, their guardian gets one email (placeholder copy; never again for that player).
- **History** is D1 only (migration 0095). **Live delivery** is the `apps/portal-chat` app, deployed as the Workers `portal-chat-staging` and `portal-chat-production` (`portal-chat-local` in local dev), through the service binding `CHAT`: every stored write is published, and each open page holds one WebSocket. The portal's Worker entry `worker.ts` wraps the OpenNext handler and forwards `GET /api/chat/socket` upgrades to portal-chat once the route has checked the session and signed a ticket. Issue #533: a page shares one inbox socket between the Messages badge and the lists (no `router.refresh()` on live events; the badge reads `GET /api/chat/unread` when an event carries no count), a socket refused with 401 or 403 stops retrying. Smart Placement is off: in production and staging it added about 0.9 s per request and never moved the Worker (portal 0.172.1).
- **Without portal-chat** (plain `pnpm dev:portal`, or a failed publish) nothing breaks: the route answers 503, `chat_publish_failed` is logged and pages keep the 30-second poll.

Local live run: `pnpm preview:portal` (serves `worker.ts`) and `pnpm dev:chat` in a second terminal. Rules: [`messages.ts`](src/lib/messages.ts), [`group-messages.ts`](src/server/group-messages.ts), [`chat.ts`](src/server/chat.ts).

## Authentication and email

Better Auth handles sign-in/out and sessions at `/api/auth`. Its user model maps to `account`. Credentials map to `credential`. Public sign-up is disabled. Passwords use PBKDF2-SHA256 with 100,000 iterations. [`credentials.ts`](src/server/credentials.ts) owns password writes.

Sessions use signed HttpOnly, SameSite=Lax cookies, expire after seven days and do not slide. Account eligibility is checked on every request. Password changes revoke other sessions. Admin reset-to-default requires a change at the next sign-in. Standard staff invitations use the [default password](src/server/default-password.ts) and require a first password change. Player activation links let players choose their password.

Staging accepts real account/onboarding emails and keeps GHL read-only. Admin-only `POST /api/onboarding/player-credentials` creates a staging player login from a GHL contact with an explicit password-change setting. It refuses existing accounts and is unavailable outside staging. Real-email staging sign-ins bypass dashboard/Sentinel plugins.

**Outbound mail is guarded separately:** production can send normally. Local sends only to Resend test inboxes. Staging also permits the owner's labelled test aliases. Ordinary real player addresses remain blocked. See the exact allowlist in [`mail-guard.ts`](src/lib/mail-guard.ts). Missing mail settings prevent delivery. Preview templates without sending:

```sh
pnpm --filter @fxp/portal mail:preview
```

## Deployment and operations

- **Warning:** local development (`pnpm dev`, `pnpm build`, `pnpm preview`) reads `.env.production`. A local run can use the live Airwallex API and write to the production GHL location, unless you set `GHL_READ_ONLY=true` locally.
- **Worker memory (issue #545):** the Worker is one bundle (`handler.mjs`) and its isolate must stay under Cloudflare's 128 MB, or every request starts cold. Production builds use webpack (`next build --webpack`; `pnpm dev` keeps Turbopack), with one copy of each shared server module (`next.config.ts`). `pnpm run check` ends with `bundle:budget`, which builds the Worker as the deploy does (about 2 minutes) and fails when `handler.mjs` is over 25 MB or the server chunks hold near-copies again. It also fails when the first-load JS or CSS (gzip) of an `(auth)` route is over `AUTH_BYTE_BUDGET` in `scripts/bundle-budget.ts` (issue #660), read from the build's manifests. `pnpm --filter @fxp/portal bundle:budget --no-build --heap` checks the last build and prints the heap right after startup in local workerd. Route handlers read the session from `src/server/session-user.ts`, which has no other import.
- Staging and production have separate Workers, D1 databases and private R2 buckets. Resources must exist before deployment. Keep `portal-files-staging` and `portal-files-production` private.
- Apply migrations before deploying matching application code. Workflows deploy search/PDF services before the portal, then contact sync. See [staging](../../.github/workflows/deploy-staging.yml) and [production](../../.github/workflows/deploy-production.yml) workflows.
- Bump `apps/portal/package.json` for a release. A prerelease tagged `v<version>-staging` targets `staging`. A production release tagged `v<version>` targets `main`.
- Configure a 30-day R2 lifecycle rule for `welcome/`. The portal also refuses expired Welcome PDFs.
- Enable at least one active Player Approver, verify the Resend sender domain and validate GHL contact scopes/custom-field mappings before live approvals.
- Public `GET /api/health` checks D1 and authentication configuration. It returns readiness, package version, environment and `appUrl`, the origin of `APP_URL` (503 when unready). Settings also shows the version.
- Back up D1 before auth migrations. `auth:cutover --env <environment>` is dry-run by default. `--yes` applies it. Rollback requires compatible database and application versions.
- Seed tooling requires a random `STAGING_SEED_PASSWORD` of at least 32 characters. Keep it out of committed files.
- Staging-only tools: `staging:wipe`, `staging:seed`, `staging:check`. Writes require `--yes`. `staging:seed --fill-search --yes` fills the search copy through the portal API. The checker evaluates the seed-data baseline, so deliberate real staging records can fail its fake-data checks. Wipe removes staging data and files.

### Release runbook (issue #349)

Production address: https://portal.futxperform.com. A Caddy proxy on Vultr (`apps/vultr-proxy-server`) serves it and forwards to the production Worker at https://portal-production.futxperform1.workers.dev, which stays on workers.dev. Production `APP_URL`, and so email links, use https://portal.futxperform.com. `requireSameOrigin` accepts the origin of `APP_URL` as well as the request's own Host, so forms work through the proxy. Forwarded headers are never trusted. Cloudflare Access blocks the workers.dev address for everyone except the proxy, so the release checks, the deploy health check and the Playwright default all call https://portal.futxperform.com and expect `appUrl` to be the same address. Staging address: https://portal-staging.futxperform1.workers.dev, with no proxy. Its `APP_URL` is that address.

Paste the output of each command into the release notes. Each command takes `--env staging` or `--env production`.

**Release sequence** (PRD story 4c):

1. Encrypt the env changes into `.env.production` (for example `AIRWALLEX_WEBHOOK_SECRET` of the live webhook) and commit them **before** you tag. The build embeds the env file, so a later change needs a new release.
   When `CHAT_SIGNING_KEY` is new or rotated (issue #527, `signing-key:set`), keep this order: upload the portal-chat secret (`pnpm --filter @fxp/portal-chat secrets:upload --env production`, only for a new key pair), deploy portal-chat production, then release the portal. The release workflow already deploys portal-chat before the portal, so the separate deploy (`pnpm --filter @fxp/portal-chat run deploy --env production`) is optional: use it only to put the new key live before the release. Until both Workers hold the same key, sockets are refused and pages reload every 30 seconds.
2. Merge all changes to `main` with a version bump in `apps/portal/package.json`.
3. Fast-forward `staging` to that `main` commit. Publish the pre-release `v<version>-staging` with target `staging`.
4. On staging: run `release:preflight`, the full Playwright suite and `release:smoke`.
5. Run `release:rehearse` once on a separate export of the production database (see below).
6. On production: run `release:preflight`, then `release:backup`, then publish the release `v<version>` from `main`, then run `release:smoke`.

**Release time.** Start a production release not earlier than about 2 hours after 18:30 UTC, and not just before 18:30 UTC. Then the nightly contact sync of the old version does not run on the rebuilt schema, and the first on-hold purge runs about one day after the deploy.

**Commands:**

- **Preflight.** `pnpm --filter @fxp/portal release:preflight --env production [--mail-domain <domain>]`. It is read-only. It shows key names with `set` or `missing`, and never a value. It checks:
  - env key parity, and keys the code reads that neither env file has;
  - private checks, with `yes`, `no` or `not checked` only: `APP_URL`, Zoho on, the `SUPPORT_WHATSAPP` number, equal `SYNC_CRON_SECRET` and `SEARCH_ENGINE_TOKEN` across the apps, and the mail sender domain. It decrypts in memory, and only when the app's `.env.keys` is on your machine. Without the key, these checks show `not checked`;
  - the `DOTENV_PRIVATE_KEY` secret of each Worker, and the current version ID of the five Workers or "first deploy". Record the version IDs: rollback uses them;
  - the D1 databases, queues and R2 buckets, and the Time Travel retention rule (30 days on Workers Paid, 7 days on Free);
  - active admins (0 stops the release), rejected on-hold records older than 178 days (the owner decides before the release), and on staging the `ghl_staging_writes` switch (it must be off);
  - the live version and `appUrl`, the pending migrations, and the row count of each table.

  If the exit code is not 0, stop. Fix each `FAIL` row first.
- **Rehearsal** (story 34). Take a separate read-only export of the production database. Keep it encrypted, outside the repo. Run `pnpm --filter @fxp/portal release:rehearse --export <file.sql> --expect-pending 60`. It runs only on your machine. It loads the export into a new temporary folder, applies the migrations locally and compares the row counts of all tables. Only `player_contacts` can grow, through the `skipped-` backfill. It also checks the migration ledger and `country_regions`, then deletes the temporary folder. Do not release if it fails. Then delete the export.
- **Backup (hard gate).** `pnpm --filter @fxp/portal release:backup --env production --out <folder outside the repo>`, immediately before the release. It records a D1 Time Travel bookmark and makes a `wrangler d1 export` file for the portal database and the search engine database. It refuses a folder in the repo and sets mode 0600 on each file. The files hold personal data: keep them on an encrypted disk and delete them after the 48-hour watch. **If the backup fails, do not start the release.**
- **Release.** Publish the GitHub release. The workflow applies the migrations and deploys the five Workers in sequence. Its last job, `smoke`, checks health, version, `appUrl`, the sign-in page and the unsigned webhook (401). If the webhook secret is missing, the job gets 503 and fails.
- **Smoke check.** `cd apps/portal && pnpm exec dotenvx run -f .env.production -- pnpm release:smoke --env production`. It does the workflow checks again and sends one signed `smoke.check` event with a new ID. It expects 200 and `ignored: true`. A `duplicate` answer is a failure. On production it reads the latest search engine and contact sync runs. It also prints the 15-minute payment-jobs run as a step that you do by hand. On staging the cron checks show `skipped`. Without `dotenvx run`, the signed event is skipped. The secret is never printed.

**After a production release, in this sequence** (PRD testing decision "Production"):

1. The smoke check passes.
2. Set the roles (story 27): Lore and Jaden are active admins, then the funds reviewer and funds approver bootstraps, then the VAT reviewer and the Player Approver in the UI.
3. A funds reviewer enters the Payment settings (bank details, Revolut tag, video URLs). An admin uploads the Welcome Pack.
4. Turn on the D1 payment-flow switch in Settings.
5. Go or no-go. This is the last point where a Time Travel restore is allowed.
6. In the Airwallex dashboard, make sure that the webhook endpoint is enabled and not suspended. Create the offer of the test player (`FX_UNAVAILABLE` or `FX_NOT_CONFIGURED` means no-go). Then make the test payment in EUR, with auto convert off. Make sure that the invitation, the Acceptance Letter and the welcome email arrive and that their links open production. End with "keep as credit" or a refund, and clean up the GHL contact.

**48-hour watch.** One named person watches `/api/health` and Workers Logs for 48 hours after each production release. Recommended: the developer watches health and logs; Lore watches payments and approvals. Look for `on_hold_purged`, `welcome_pdf_*`, `airwallex_webhook_*`, `payment_jobs_unhandled`, `on_hold_purge_failed`, `payment_flow_setting_failed`, `on_hold_receipt_delete_failed`, `on_hold_purge_no_bucket`, `player_sync_cron_unhandled` and the send counts of the first 15-minute run. Confirm the daily 18:30 UTC contact sync.

### Rollback

Use the steps in this sequence (PRD story 33).

1. **Stop and drain.**
   - Cancel a running deploy run. Do not cancel while an "Apply D1 migrations" step (search engine or portal) runs: wait until it finishes or fails, then cancel.
   - Read `d1_migrations` on the database to see which files were applied. Make sure that all jobs stopped.
   - Temporarily remove the cron triggers of `ghl-contact-sync-<env>`. In Workers Logs, make sure that no sync run and no payment-jobs run is in progress.
2. **If deploy or health fails after the migrations** (most likely): re-run the failed jobs once, within 30 minutes. Applied migrations are skipped. If the deploy succeeds, the contact sync deploy sets both triggers again; confirm them in the trigger history. If it fails again, go to step 3. Until then, the old version stays live on the new schema (not tested).
3. **If the new code cannot go live:**
   1. Disable the live Airwallex webhook (the old version answers 404).
   2. Keep the contact sync triggers off. Triggers are not part of a Worker version, and the old version would run the full GHL sync on each `*/15` trigger.
   3. Roll back each Worker to the version ID from the preflight, in reverse deploy sequence: `ghl-contact-sync` first, then `portal`, then `welcome-pdf` and `portal-search-engine`. In each app folder, run `pnpm exec wrangler rollback <version id> --env <env>`. A Worker deployed for the first time (this release: `cv-info-redact-production`) has no earlier version: keep it. The workflow cannot deploy an old tag again (release only, no `workflow_dispatch`).
   4. Restore `portal-db-<env>` from the bookmark in the backup block: `cd apps/portal && pnpm exec wrangler d1 time-travel restore portal-db-<env> --bookmark=<bookmark> --env <env>`. Restore the search engine database only if it is damaged; its migrations only add to its schema.
   5. Check `/api/health`. After the health check passes, set the contact sync to daily only (`wrangler triggers deploy --env <env>` from a checkout of the old tag, or in the dashboard). Then check the trigger history.
4. **When a restore is allowed.** A D1 restore is valid only **before the first real registration or payment**: it removes every later write, including real deposits. After that, fix forward only.
5. **Not covered.** The backup does not include R2 files.

Contact suggestions use the private `SEARCH_ENGINE` service binding. Start it locally with `pnpm dev:search-engine`. Suggestions remain empty until the initial seed finishes. Admin API: `POST /api/search/seed`, `GET /api/search/status`. See [search engine README](../portal-search-engine/README.md) and [Welcome PDF README](../welcome-pdf/README.md).

## Verification

From the repository root:

```sh
pnpm run check          # typecheck, lint and tests; required before code pushes
pnpm build
pnpm preview:portal     # production-equivalent Worker runtime; requires an auth secret
```

The pre-push hook runs checks for code pushes. GitHub Actions handles deployment. After changing bindings, run `pnpm --filter @fxp/portal cf-typegen`.

Local fixtures/stubs: `video:player`, `video:seed`, `video:stub`, `verify:cv-seed`, `verify:cv-stub` (portal package scripts). They support local QA without changing real GHL data. See [`scripts/verify`](scripts/verify).

Playwright checks (`pnpm --filter @fxp/portal e2e:prod`) use gitignored root `.env` credentials. They can create `PWTest` registrations and provisional payments. Run them on staging only: set `FUTXPERFORM_PORTAL_URL=https://portal-staging.futxperform1.workers.dev` and the staging logins (the default address is production). Do not run them or `e2e:cleanup` on production: production gets only the release smoke check, staff login and one owner-run test payment. Never confirm real approvals, verification or reversals during QA. Feature checks use explicit `E2E_*` opt-ins. `e2e:cleanup` works on `portal-db` and `portal-files` only; use `--dry-run` first.

### Page speed (issue #536, PRD #535)

- Baseline: `pnpm --filter @fxp/portal perf:baseline --url <portal> [--runs 5] [--pages /players,/settings] [--player-id <contact id>]` loads the 10 pages of PRD #535 in a fresh desktop Chromium context per run and prints FCP, LCP, CLS, TTFB and the Server-Timing gate and total at p75 as a Markdown table (raw runs in `e2e/artifacts/perf/`). It signs in as test accounts only: on staging the seeded `seed-admin@example.test` and `seed-player-adult@example.test` with `STAGING_SEED_PASSWORD`; on production and locally `PERF_STAFF_EMAIL`/`PERF_STAFF_PASSWORD`, `PERF_PLAYER_EMAIL`/`PERF_PLAYER_PASSWORD` and `PERF_PLAYER_ID` must be set (no defaults, so a real player is never used). It only loads pages; its only write is the sign-in session, and it drops the page's web-vitals beacon.
- Signed-out pages (issue #660): `pnpm --filter @fxp/portal perf:auth --url <portal> [--budget] [--runs 5] [--routes /login,/terms] [--profiles desktop,mobile]` loads the 8 `(auth)` routes signed out, desktop (1280×800) and mobile (390×844, 1.6 Mbps, 150 ms RTT, CPU 4×), cold and warm, and prints FCP, LCP, CLS, TTFB, Server-Timing total, JS and CSS gzip, request count, the longest main-thread task (slice 5) and Google Fonts at p75 (raw runs in `e2e/artifacts/perf/`). `--budget` exits 1 when a value is over `AUTH_BUDGET` in `scripts/lib/perf-auth.ts`. On staging it fails only on JS, CSS, requests, the longest task (the measuring machine's CPU: run on an idle machine), Server-Timing, CLS and `edge`, and prints FCP, LCP and TTFB overruns as warnings, because the measuring machine's network sets those. `--suggest-budget <run.json>[,…]` prints new lines from saved runs (the upper median of the files' p75, +10%, with a floor). For a local run, build with `bundle:budget`, then serve the build on port 8787 with `scripts/preview-no-key.sh` (wrangler dev, no dotenvx key, plain stand-ins; `pnpm preview` needs the production key). It never signs in and drops the web-vitals beacon.
- Signed-out JS (issue #660, slice 5): `next.config.ts` sets `optimizePackageImports` for `@fxp/design-system` and `radix-ui`, and the design system's `sideEffects` lists only `*.css`, so a barrel import brings only the modules a page uses. `bundle:budget` fails when an `(auth)` route's own first-load JS (without Next's root main files, about 131 KB of react-dom and the App Router, the same on every page) is over 60 KB gzip (75 KB on `/pay/[token]`), or when it loads app-only code: Kanban, charts, DataTable, pdf or the full icon map (`AUTH_FORBIDDEN` in `scripts/bundle-budget.ts`).
- Static cache (issue #660): `public/_headers` (read by Workers static assets, not served) gives `/_next/static/*` and `/auth-hero-*` `cache-control: public, max-age=31536000, immutable`; every other asset keeps Cloudflare's `public, max-age=0, must-revalidate`. A rule may only match content-hashed files: the hero photo's names carry the first 8 hex of their SHA-256, and `tests/static-headers.test.ts` fails on any `public/` file a rule matches whose name does not match its bytes. `/privacy` answers its 308 in worker.ts (`src/server/edge-redirect.ts`) before Next.js; `next dev` gets the same redirect from `next.config.ts`.
- Dynamic auth routes (issue #660, slice 7): `/change-password` with no session cookie (`src/server/session-cookie.ts`, the rule `getSession` uses) answers its 307 to `/login` in worker.ts (`src/server/signed-out-redirect.ts`) before Next.js; with a cookie, a password in the query, an RSC request or another method it goes to Next.js. `/pay/<token>` makes 2 D1 calls: the rate limit (its count and sweep in one batch) and the link with its ledger in one batch. `/launch` keeps the launch mode it read for 30 s per isolate (`launchPageOpen`); the `/api/launch/*` routes read it on every call.
- Static auth pages and the edge cache (issue #660, slice 6): `/login`, `/reset-password` and `/terms` are prerendered (`○ Static`; `bundle:budget` fails otherwise). The root layout reads no cookie: `THEME_INIT_SCRIPT` sets the theme from the `fxp_theme` cookie before first paint, and each route group outside `(auth)` wraps its pages in `CookieThemeProvider`. The reset link (`/reset-password?token=…`) is rewritten to `/reset-password/link` (next.config.ts), which reads the token per request. worker.ts strips a password from the query of `/login` and `/reset-password` with a 307, and answers a form post to them (a submit before the script ran; Next.js answers 405 to a POST of a prerendered page) with a 303 to the page (`src/server/password-redirect.ts`; `next dev` does neither). Workers Caching (`cache` in wrangler.jsonc) is Cloudflare's cache in front of the Worker; worker.ts gives every response a `cloudflare-cdn-cache-control` (`src/server/edge-cache.ts`), so only those 3 pages, asked for with no query, no session cookie and no router header, are stored, and a HIT never runs the Worker. A deploy starts from an empty cache (the version is in the key). On staging, `pnpm perf:auth --url https://portal-staging.futxperform1.workers.dev --budget` shows `cf-cache-status` per row and fails when a warm load of the 3 pages is not a HIT on 3 in 4 runs. The 80 ms warm TTFB of #660 needs a nearby colo; from the Philippines (HKG) one round trip is about 66 ms, so the staging TTFB lines are warnings.
- Web-vitals: the `(app)` layout's `WebVitalsReporter` sends FCP, LCP, CLS, TTFB and INP for those 10 pages to `POST /api/web-vitals`, which stores route pattern, metric, value and time in `web_vitals` (no user or account id; 30 days kept). p75 for the last 7 days: `wrangler d1 execute portal-db-production --env production --remote --command "SELECT route, metric, COUNT(*) AS n FROM web_vitals WHERE recorded_at >= datetime('now','-7 days') GROUP BY route, metric"`, then read the 75th value per group.
- `Server-Timing`: worker.ts adds `gate;dur=…` (the `(app)` layout's session, role and redirect gates) and `total;dur=…` (request to response headers) to page and RSC responses. `next dev` does not run worker.ts, so use `opennextjs-cloudflare build` and `wrangler dev` to see it locally.
