# Plan: Send payment link from Approvals; Payment method leaves the product; Welcome PDF by worker

Status: built, not deployed (3 Nov 2026, portal 0.3.6); decisions made (see **Decisions**). See **As built**. Branch `feat/0067-send_payment_link_from_approvals`.

Follow the Admin to Player flowchart: onboarding, admin sends a one-time payment link, player pays and uploads the receipt, admin verifies and approves, player gets the Welcome PDF and an activation link by email, player logs in. On top of it: **Payment method** is removed everywhere, **Send payment link** sits on the Approvals detail page (new **Awaiting payment** tab), and a small **welcome-pdf** Worker makes the Welcome PDF and gives back a public R2 link. Email goes out through the Resend key already in `apps/portal`, from staging too.

Flowchart (task image, text): Admin/Closer: Player from Onboarding -> Admin: Send One Time Payment Link -> Player: Pay via Payment link and upload receipt -> Admin: Verification of payment and approval -> Player: Welcome PDF with credentials through email -> Player: Login to Player Portal.

Plans 0059 (PR #1) and 0063 (PR #5) are **superseded by this plan**: nothing of them is merged. Their code and docs stay on their branches as reference only (`git show origin/feat/0063-player-details-payment-link:docs/6-delivery-planning/0063_player_details_and_payment_link_flow.md`, same for 0059 `..._player_portal_login_automation.md`); the build ports by hand what is listed under **Rebuilt** below, under main's names (`/approvals`, `/onboarding`, `/players`, `/api/approvals`). Rows for 0059 and 0063 in `PLAN_STATUS.md` say "Superseded by 0067"; the owner closes PR #1 and PR #5 after this merges.

## Current state

On main (portal 0.3.5, latest migration `0014_decision_payment_check.sql`):

- Form: `apps/portal/src/components/onboarding-form.tsx` (line ~222 `PaymentChannelField`, required; a required **Payment receipt** dropzone); rules in `src/lib/onboarding.ts` (`paymentChannel: oneOf(PAYMENT_CHANNEL_VALUES, ...)` line ~95, default `""`, clean-up line ~245); `src/server/onboarding.ts`; `src/app/api/onboarding/route.ts`. Page `/onboarding` (plan 0065).
- Where the method shows: `src/lib/payments.ts` `openingPlan` (line ~233, `method: answers.paymentChannel`), `src/lib/player-approvals.ts` (line ~123, review row **Payment method**), `src/components/payments-card.tsx` (ledger **Method** column line ~107 and a **Method** select in the add-payment dialog line ~190), `src/server/payments.ts` (`method` in the entry schema and `PAYMENT_CHANNEL_VALUES` check, lines ~71, ~87), `payments-ledger.ts`/`payments-backfill.ts` pass `method` through. `payments.method` is a nullable TEXT column (`0013_payments.sql`).
- Approvals: `/approvals`, `/approvals/[id]`, API `/api/approvals` (0065); queue holds `pending_review`, `approved`, `changes_requested`, `rejected`. Closers see only their own rows, read only (0053). Admin decides with the "I verified the actual payment" tick (0039).
- Mail: `server/approval-notice.ts` (`resendMailer`), `approval-notice-runtime.ts` (`approvalMailer()` reads `RESEND_API_KEY` and `MAIL_FROM` through `envValue`). `MAIL_FROM` is set nowhere, so no email goes out even with a key. Nothing emails the player. `src/cloudflare.d.ts` already declares both.
- Accounts: roles `admin`, `staff`, `closer` (`lib/hubs.ts`). Main already has `invitations` and `auth_tokens` (hash only, expiry), `/accept-invite`, `createAccountAuth`, `/api/users/[id]/invitation` (resend) for staff. No `player` role, no payment link, no Welcome PDF.
- Env: `tests/env-files.test.ts` requires an exact key list per file and asserts staging has no `RESEND_API_KEY` or `MAIL_FROM` ("staging sends no email", 0055). The working tree has uncommitted edits to `apps/portal/.env.production` and `.env.staging` (staging gained a key line; values not read). Staging data is a copy of production (0055), so it holds real players' addresses.
- Apps: `apps/portal`, `apps/portal-search-engine` (called through service binding `SEARCH_ENGINE`), `apps/shared`.

**Migration numbers:** 0015 (PR #1), 0016 (PR #2, plan 0060 invoices, still alive), 0017 (PR #5) belong to other branches. 0067 uses **0018 and 0019**. Because 0059 and 0063 are not merged, 0015 and 0017 stay unused; gaps are fine (the build checks how the deploy applies migrations). If main moves first, take the next free numbers.

## Scope

In:

- Remove **Payment method** from the form, rules, pay page, review row and ledger (display and entry); remove the receipt field from the form (the player uploads it).
- **Rebuilt** from main, minimal: payment link + `/pay/<token>` + `awaiting_payment`; `player` role + activation link on approval.
- **Send / Resend payment link** on the Approvals detail page (admin), new **Awaiting payment** tab; closers keep Send/Resend on their own player page.
- New `apps/welcome-pdf` Worker: Welcome PDF to a public R2 bucket, link returned.
- Approval email: activation link + PDF link; staging sends real email under a guard.
- Env, env-files test and plan 0055 text for staging email.

Out: invoices (0060); Player Details rename (0063); Resend webhook and delivered/bounced tracking (0059); invitation status columns in Users and Approved Players; the Player Profile & Onboarding Form (the `/player` page is a plain landing); Resend domain and DNS; Google Doc sync (the template is a copy); production deploy or release; GHL changes; other roles' flows; changing approve, reject, request-changes rules; committing `.env.*` files.

## Approach

**1. Base (Q1): rebuild from main.** One branch from main, no merge of PR #1 or #5.

*Rebuilt, payment link (0063 design, steps 3 to 6):*
- Migration `0019_awaiting_payment_and_payment_links.sql`: `onboarding_submissions` rebuilt (as 0008 and 0063's 0017 did, dependent tables stashed and restored) with `awaiting_payment` in the status CHECK; new `payment_links` (id, submission_id, `token_hash` UNIQUE, optional https-only `payment_url`, created_by_user_id, created_at, `expires_at`, sent_at, send_error, used_at, revoked_at; partial unique index: one open link per submission). Existing rows unchanged.
- Rules (0063): 32 random bytes, SHA-256 only stored, **24 hours**, **ends on receipt upload**, **resend revokes the old link**, one open link per submission, generic "no longer valid" for bad/used/expired/revoked, rate limited, token never logged, email failure leaves no open link.
- Pages and routes: `(auth)/pay/[token]` (no sign-in; player details read only, receipt dropzone, consent line), `POST /api/pay/[token]`, shared file-rule helper `lib/receipt.ts` (type, size, first bytes: the same checks as today's form upload), `components/pay-form.tsx`, design-system `PaymentLinkDialog` (in `modal.tsx`, optional https **Pay now** URL), `components/payment-link-button.tsx`.
- The form saves a submission **without receipt** as `awaiting_payment`; `POST /api/onboarding` no longer takes a receipt part.

*Rebuilt, activation link (0059 design, items 1 to 5, minimum):*
- Migration `0018_player_role.sql`: `account` rebuilt (0011 pattern) with `player` in the role CHECK; `invitations` gains `sent_at`, `send_error`; `onboarding_submissions.player_account_id`. The `player` role **is** needed: the only other way to a login is the `staff` or `closer` role, which would grant hubs or closer pages (default-deny needs its own role). `player`: in `ROLES`, not in `MANAGED_ROLES` (no manual invite), no hubs, 403 on every admin, Users, Players, Approvals, Onboarding route, lands on `/player`.
- `server/player-invite.ts`: an `afterApproval` hook runs after the D1 decision commits (background, failure swallowed): create the `player` account for the submission email (`invited`, no password) or reuse it, claim the submission with a conditional update (approving twice sends once), create the one-time token with main's existing `auth_tokens`/`invitations` code (hash only, **24 hours**, older open ones revoked), link `APP_URL/accept-invite?token=...`.
- Accept: main's `/accept-invite` flow; for a `player` it signs in and redirects to `/player` (plain landing, text only).
- Recovery: main's Users **Resend invite** (`/api/users/[id]/invitation`) is extended to `player` accounts; it revokes older links and sends a new link-only email (no new PDF).
- *Left out:* Resend webhook and `RESEND_WEBHOOK_SECRET`, delivered/bounced/complained, `message_id`, status column in Users and Approved Players, 0059's "production only" mailer rule (replaced by the guard in part 5).
- Local run only (`APP_ENV` local): the activation link and payment link are shown in the console/response so the flow can be tried; never in staging or production.

**2. Payment method (Q2): removed everywhere. No migration for this part.**
- Form: delete the `PaymentChannelField` block (and with it **Open payment provider**) and the receipt dropzone; remove `paymentChannel` from the rules (`lib/onboarding.ts`) and `cleanAnswers` drops it, so new submissions never hold it. Plan, price, amount paid, other payment fields stay.
- Pay page: no method field.
- Review row: delete **Payment method** from `lib/player-approvals.ts`.
- Ledger: `openingPlan` and the add-payment path stop setting `method` (the entry gets `null`); delete the **Method** column in `payments-card.tsx`, the **Method** select in its dialog, and `method` plus the `PAYMENT_CHANNEL_VALUES` check in `server/payments.ts`. Nothing replaces it (smallest change: a payment row is identified by date, amount, type and note). The `payments.method` column stays in D1, nullable and unused, so old rows keep their stored value and no table is rebuilt; a later plan can drop it. Old `answers` JSON keeps its `paymentChannel` key, unseen.
- Delete `PAYMENT_CHANNELS`, `PAYMENT_CHANNEL_VALUES`, `paymentChannelLabel` from the portal when no longer used. The design-system `PaymentChannelField` is left in place (stories).
- The only place the player learns where to pay is the optional **Pay now** URL in the send dialog and the email text.

**3. Approvals (Q3): new tab.**
- `awaiting_payment` is listed in Approvals as an **Awaiting payment** tab (admin and closers see it, closers own rows only). Not in the sidebar pending badge (stays `pending_review`). No decision controls; a decision on it is a 409 before GHL is touched.
- Detail page `player-approval-detail.tsx`: for `awaiting_payment`, `pending_review` (wrong receipt) and `changes_requested` the admin header shows **Send payment link** / **Resend payment link** (dialog above). Receipt section says "No receipt yet" until the player uploads.
- One shared send function behind `POST /api/approvals/[id]/payment-link` (admin only, same-origin check as the other routes) and `POST /api/closers/players/[id]/payment-link` (admin, or the submitting closer for their own player; another closer's id is not found). Closers see no button on Approvals.
- Icon: Phosphor through the design-system `Icon`; add `link` or `paper-plane-tilt` to `apps/shared/design-system/src/components/icons.tsx` if missing.

**4. Credentials, Welcome PDF and R2 link (Q4).**
- The approval email contains: first name, **the activation link** (one time, 24 hours, the player sets their own password), **a link to the Welcome PDF in the body**, who to contact. **No password, no attachment.** "Attached to the email" is read as the link in the email body (closest fit; a public R2 object cannot be attached by link, and an attachment would not need R2). Sent after the D1 commit, once, never blocks the decision (failure logged by event name only). If the PDF step fails, the email still goes with the activation link only and `welcome_pdf_failed` is logged.
- **Worker, not a module.** New `apps/welcome-pdf` (`welcome-pdf`, deployed as `welcome-pdf-staging` / `welcome-pdf-production`), called from the portal through service binding `WELCOME_PDF` exactly like `SEARCH_ENGINE` (`workers_dev: false`, `preview_urls: false`, no route; the binding is the only caller, so no bearer token). Reason: it is what was asked ("a worker"), it keeps the write binding to the public bucket out of the portal, and it keeps PDF code out of the OpenNext bundle. Cost: one more deploy unit (the workflows deploy it before the portal, like the engine), one more bucket per environment.
- Contract: `POST /generate` with `{ portalUrl, playerEmail, contact }` returns `{ url }`. It validates (https `portalUrl`, email shape, lengths), renders, writes `welcome/<32 random hex>/FUTXPERFORM-Welcome-Guide.pdf` to its R2 binding (`WELCOME_FILES`), returns `PUBLIC_BASE_URL + "/" + key`. Logs event names only, never the email.
- Rendering: **pdf-lib** (pure JS, works on Workers, no browser binding or paid plan). Standard Helvetica fonts (WinAnsi); a character outside it fails validation and counts as a PDF failure. Layout: A4, wrapped paragraphs, bullets, a rule line, page breaks, footer.
- Template: `apps/welcome-pdf/src/welcome-template.md`, taken verbatim from `/tmp/fxp-welcome-source.md` (the "Welcome PDF" tab; the "For Approval" tab is ignored; if the file is gone, take it again from the Google Doc tab). Mapping from the source: `# ` title, `### ` subtitle, `## 01 | ...` section headings, plain paragraphs, `(bold)`/`(italic)` markers become `**bold**`/`*italic*`, the inline "- " items in section 07 become bullets, `-----` becomes a rule, the closing block is centered. The source gives text, heading levels and bold/italic only (no fonts or colours), so the PDF follows its structure and emphasis, not its exact look; colours come from the design-system brand tokens.
- Placeholders replaced at render time: `[Insert Portal Link]` = `APP_URL` of that environment (sign-in page, the build checks which path); `[Player Email]` = the approved submission's player email (the login email); `[Insert Contact Information]` = new setting **`SUPPORT_CONTACT`**, plain text such as an email and phone, read through `envValue` (encrypted env file or Worker variable), supplied by the owner. Any of the three left unreplaced, or `SUPPORT_CONTACT` unset, means no PDF (`welcome_pdf_not_configured`), never a PDF with `[...]` in it.
- Public bucket: **a separate bucket from `portal-files`** (which stays private and holds receipts): `portal-welcome-staging` and `portal-welcome-production` (local top level uses wrangler's local R2 and no public URL, so no PDF link locally). The owner enables public access and gives `PUBLIC_BASE_URL` (a custom domain is recommended for production; `r2.dev` is rate limited and meant for development), which goes in the Worker's `vars`.
- Privacy of that object: it holds the player's email, the portal address and the support text, nothing else (no name, phone, program or payment data). Protection: 128-bit random key in the path, object not listable through the public address, one object per approval, link only in the email, and an R2 lifecycle rule that deletes objects after **30 days** (owner sets it; the link in the email then stops working). Anyone with the link can read the email address in it.

**5. Resend and env (Q5): staging sends real email.**
- Key path unchanged: `RESEND_API_KEY` and `MAIL_FROM` reach the Worker through `src/cloudflare.d.ts` (already declared; the build adds `WELCOME_PDF?: Fetcher`, `SUPPORT_CONTACT?`, `MAIL_TEST_RECIPIENTS?`) and `envValue` (binding or secret, then `process.env`, then the embedded encrypted `.env.<environment>` decrypted with the `DOTENV_PRIVATE_KEY` secret). `approvalMailer()` is reused for the approver notice, payment-link and approval emails. Resend key: the one already in `apps/portal`.
- **Staging has its own `MAIL_FROM`** (a staging sender on the verified domain), and the mailer adds a `[staging]` subject prefix outside production.
- **Guard (added; check):** outside production (`APP_ENV` staging or local) the mailer sends only to addresses listed in **`MAIL_TEST_RECIPIENTS`** (comma separated exact addresses, case-insensitive, in the encrypted `.env.staging`, set by the owner). Unset or empty means nothing is sent. Staging still sends real email, to a real address the owner picks (a `+` address or their own inbox, used as the test player's email); it cannot reach a real player from the production copy by mistake. Same guard covers a local run, which loads the production dotenvx file and would otherwise reach Resend. A refused send gives a clear message ("Staging only emails the test addresses the owner lists"), the link is not left open, and nothing else changes. Production sends to anyone. Applied in the one mailer function, so it covers the approver notice too.
- **Env-files test** (`tests/env-files.test.ts`): delete the "staging sends no email" assertion; keep the required lists; add an **optional** list per file (portal production: `MAIL_FROM`, `SUPPORT_CONTACT`; portal staging: `MAIL_FROM`, `MAIL_TEST_RECIPIENTS`, `RESEND_API_KEY`, `SUPPORT_CONTACT`) that may be present or absent, must be ciphertext when present; assert `MAIL_TEST_RECIPIENTS` is staging only (like `GHL_READ_ONLY`). Optional means the PR is green both before and after the owner commits the files.
- **Plan 0055 text:** line ~56 ("no `MAIL_FROM`"), ~91 ("email is off (`MAIL_FROM` unset)") and ~138 ("no email are what keep it private") are changed to say staging sends email since plan 0067, to `MAIL_TEST_RECIPIENTS` only, with its own `MAIL_FROM`.
- **Env files are the owner's:** `apps/portal/.env.production` and `.env.staging` are committed by the owner in their own commit, after checking they are dotenvx-encrypted (`dotenvx encrypt -f .env.<environment>`); never in this PR and never by an agent. The agents do not read or print their values. The build touches neither file.

**6. Tests and docs.** Add: form without Payment method or receipt (old rows still render), pay page (valid, used, expired, revoked, wrong bytes, rate limit), resend revokes old link, `awaiting_payment` in Approvals list and detail (admin button, closer none), admin route (403 others, 409 on a decided row, 503 without `MAIL_FROM`, refused outside the guard), approval creates one `player` account and one email (twice sends once), player role scoping, ledger without method, mailer guard (production, staging listed, staging unlisted, local), env-files test, welcome-pdf Worker (validation, no leftover placeholder, key pattern, public URL, no log of email, smoke: output starts `%PDF`) and the portal client (Worker failure still sends the activation link). No test reaches the network (fake mailer, fetch guard). Adjust e2e `20`, `30`, `40`, `70`, `75`. Update the portal README, a README for `apps/welcome-pdf`, deploy workflows (deploy `welcome-pdf` before the portal), `wrangler.jsonc` (`WELCOME_PDF` binding in all three blocks), `PLAN_STATUS.md`, portal version bump.

## Risks

- Real email from staging while staging holds a copy of production players. Mitigation: the `MAIL_TEST_RECIPIENTS` guard fails closed; staging and local never email an unlisted address.
- Public R2 object holds the player's email. Mitigation: separate bucket, random key, no listing, minimal content, 30-day lifecycle; leaked link exposes one email address. A bucket with public access must never be the receipts bucket.
- Rebuilding instead of merging: 0059 and 0063 carried tested code (webhook, status columns, wide test suites) that is not ported; the ported parts can drift from the reference. Mitigation: port against the reference branches, copy their test cases, `pnpm run check` after each part.
- Two table-rebuild migrations (`account`, `onboarding_submissions`) with foreign keys. Mitigation: follow 0011, 0008 and 0063's 0017; test the whole chain from empty.
- `player` role is a new access class: any role check that defaults to allow is a hole. Mitigation: default-deny tests on every admin, Users, Players, Approvals and Onboarding route.
- Activation link lives 24 hours and there is no delivery tracking; a missed email needs the admin's **Resend invite**. Mitigation: kept as the recovery path.
- No email until `MAIL_FROM`, a verified domain and `SUPPORT_CONTACT` exist (and the PDF needs the public bucket). Mitigation: clear "Email is not set up" message; owner Todo; email still goes without the PDF link if only the PDF is unavailable.
- Third deploy unit and two new buckets per environment. Mitigation: owner creates buckets before the deploy; workflows order the deploys.
- A payment link is a bearer token: leaks let someone upload a receipt. Mitigation: hash only, 24 hours, single use, generic message, rate limit, never logged.
- PDF look only approximates the Google Doc (text and emphasis, not fonts or colours). Owner reviews a sample before production.

## Todo

- [ ] Owner: Resend domain verified; `MAIL_FROM` (production) and a staging `MAIL_FROM`; `SUPPORT_CONTACT`; `MAIL_TEST_RECIPIENTS` (staging); public R2 buckets `portal-welcome-staging` and `portal-welcome-production` created, public access on, `PUBLIC_BASE_URL` given, 30-day lifecycle rule; encrypted env files committed by the owner in their own commit.
- [x] Migrations `0018_player_role.sql`, `0019_awaiting_payment_and_payment_links.sql`; test the chain from empty.
- [x] Form and rules: drop Payment method and receipt; review row; ledger display and entry; clean-up of unused channel helpers.
- [x] Payment link: server, `/pay/<token>`, `lib/receipt.ts`, `PaymentLinkDialog`, send button, closer route.
- [x] Approvals: `awaiting_payment` tab, count rules, detail page, shared send function, `POST /api/approvals/[id]/payment-link`, Phosphor icon.
- [x] Player role, approval hook, activation email, `/accept-invite` to `/player`, Resend invite for players.
- [x] `apps/welcome-pdf` Worker, template from `/tmp/fxp-welcome-source.md`, `SUPPORT_CONTACT`, binding, workflows, README.
- [x] Mailer guard, `[staging]` prefix, env-files test, plan 0055 text, `cloudflare.d.ts`.
- [x] Tests, e2e 20/30/40/70/75, portal README, `PLAN_STATUS.md` (0067; 0059 and 0063 superseded), version bump, `pnpm run check`.
- [x] PR (no co-author, no `.env.*` file).
- [ ] `/fxp-verify-behavior` with screenshots uploaded (after the PR; QA).
- [ ] Owner: close PR #1 and PR #5 after merge.

## Acceptance

1. The onboarding form (`/onboarding`) has no **Payment method** and no receipt field and saves without them; the saved submission shows **Awaiting payment**. No **Payment method** appears on the pay page, the review page or the ledger (no column, no select).
2. As admin, **Approvals** has an **Awaiting payment** tab listing it; the sidebar pending badge does not count it; the detail page shows **Send payment link**, "No receipt yet" and no approve, reject or request-changes controls (a decision call gives 409).
3. **Send payment link** emails the player a `/pay/<token>` link. From staging it is delivered only to an address in `MAIL_TEST_RECIPIENTS` (subject starts `[staging]`); any other address gives the clear refusal message and leaves no open link; with nothing listed staging sends nothing.
4. Opening the link without signing in shows the player's details read only and the receipt upload; a valid upload moves the submission to Pending Approval; reusing the link shows the generic "no longer valid" message.
5. The detail page then shows the receipt; the admin can approve with the payment tick, reject or request changes as before.
6. **Resend payment link** revokes the old link: the old URL says "no longer valid", the new one works.
7. Approving emails the player once (approving twice sends once): a one-time activation link and a link to the Welcome PDF in the body, no password, no attachment. The PDF opens without signing in, has the Welcome text and formatting of the template, the portal address, the player's login email and the support contact, and no `[...]` placeholder. The player opens the activation link, sets a password and reaches `/player`.
8. If the PDF Worker fails, the email still goes with the activation link; if the email fails, the approval stands.
9. A closer sees no Send button on Approvals (read only, own rows); on their own player page they can send and resend for their own player only; another closer's id gives not found. A `player` gets 403 on every admin, Users, Players, Approvals and Onboarding route.
10. No token, receipt name, activation link or email address appears in logs (a local run excepted for the links).
11. `tests/env-files.test.ts` passes before and after the owner commits the env files; no `.env.*` file is part of the PR; plan 0055 no longer says staging sends no email; `pnpm run check` passes; the verify report covers form, Approvals tab, detail button, pay page (desktop and 390 px), approval, the PDF and the activation, with screenshots on the PR.

## To confirm

None; all answered.

## Decisions

Answered at gate 1 (3 Nov 2026).

| Question | Decision | Why |
|---|---|---|
| 1. Base | **(c) Rebuild** only what is needed from main; 0059 and 0063 superseded | Human's choice. Rebuilt: payment link and `awaiting_payment` (0063 design, 24 h, ends on upload, resend revokes); `player` role and one-time activation link (0059 design, minimum). Left out: webhook, delivery tracking, Player Details rename, static PDF attachment |
| 2. Payment method | **(b) Everywhere**: form, pay page, review row, ledger method | Human's choice. Ledger method: stop writing and showing it, keep the nullable column, no migration |
| 3. Approvals | **(a) New Awaiting payment tab**; admin sends there; closers keep Send on their own player page | Human's choice |
| 4. Credentials | **Activation link plus Welcome PDF made by a welcome-pdf Worker, public R2 link in the email body, no password.** Closest option (a), but the PDF is generated, not a supplied file. **fits feedback, check** | Free text. Worker is a separate app with a service binding (as asked, like the search engine); pdf-lib renders; "attached" read as a link in the body; template and three placeholders from app values; `SUPPORT_CONTACT` is a new owner-set setting |
| 5. Resend and env | **(b) Staging sends real email**, own staging `MAIL_FROM`, env-files test and plan 0055 text changed; env files committed by the owner. Added guard `MAIL_TEST_RECIPIENTS` outside production. **guard: fits feedback, check** | Human's choice; the guard stops the production copy of players being emailed from staging or a local run |

## As built

Built 3 Nov 2026 on `feat/0067-send_payment_link_from_approvals` (portal **0.3.6**), from `origin/main`. Nothing deployed, no Cloudflare resource created, no real email sent, GHL never touched. `pnpm run check`: portal 370 tests, portal-search-engine 70, welcome-pdf 30, design-system 97, all green. The owner's prerequisites (Todo, first item) are listed in the PR and in the READMEs.

What was built, against the plan:

- **Migrations** `0018_player_role.sql` (`account` rebuilt with `player`; `invitations.sent_at` and `send_error`; `onboarding_submissions.player_account_id`) and `0019_awaiting_payment_and_payment_links.sql` (`onboarding_submissions` rebuilt with `awaiting_payment`, `payment_links`). Tested from empty with the migration helper and with the real `wrangler d1 migrations apply --local` on a fresh state directory. D1 applies the unapplied files in name order, so the gap 0015 to 0017 is fine. A developer whose local D1 already has the superseded `0015`/`0017` applied (from the 0059 and 0063 branches) gets "duplicate column name: sent_at" on 0018 and needs a fresh local database.
- **Payment method removed** from the form, the rules (`withDefaults` also drops the key from old answers so an old row can still be corrected and resent), the pay page, the review row and the ledger (display, entry and the API body: `method` is a 400 now). `PAYMENT_CHANNELS`, `PAYMENT_CHANNEL_VALUES` and `paymentChannelLabel` are deleted from the portal; `payments.method` stays, nullable. The receipt rules moved to `lib/receipt.ts`. The form button reads **Save registration** (it no longer submits for approval) and its confirmation says **Saved, awaiting payment** with a **Send the payment link** button.
- **Payment link:** `lib/payment-link.ts`, `server/payment-links.ts` (`issuePaymentLink`, `sendLink`, `readPayLink`, `uploadReceipt`), `/pay/<token>`, `POST /api/pay/<token>`, `PaymentLinkDialog` (design system, `modal.tsx`, with its story and test), `PaymentLinkButton`. Rules as in the plan; **an email failure revokes the new link** (the plan's "email failure leaves no open link"); a refused or unconfigured send creates no link at all.
- **Approvals:** the **Awaiting payment** tab (after Pending), admin button **Send / Resend payment link** on the review page, "No receipt yet", `POST /api/approvals/<id>/payment-link` (admin only, closer 403) and `POST /api/closers/players/<id>/payment-link` (admin or the submitting closer; another closer's id 404), both through the one `sendLink`. A closer's read-only review page of an awaiting row links to their player page instead. Not in the sidebar badge; decisions on it are 409 before GHL.
- **Player role and approval email:** `player` in `ROLES`, not in `MANAGED_ROLES`, no hubs, `/player` plain landing, 403 on every API route that is not public (a test scans `src/app/api`). `server/player-invite.ts` `inviteApprovedPlayer` runs after the approval commits, creates or reuses the account, claims the submission with a conditional update and sends one email: activation link (24 h), Welcome PDF link, contact; no password, no attachment. Users **Resend invite** works for players (link only).
- **Welcome PDF Worker** `apps/welcome-pdf`: `POST /generate`, pdf-lib, standard Helvetica fonts, A4, template `src/welcome-template.md` (embedded as `src/template-text.ts` by `pnpm run template:embed`, a test fails on drift), public R2 bucket `WELCOME_FILES`, `PUBLIC_BASE_URL` per environment in `wrangler.jsonc` (empty until the owner sets it; empty means no PDF). Bundle checked with `wrangler deploy --dry-run` (860 KiB, 223 KiB gzip) and run in workerd with `wrangler dev` (a real answer and a 400). Deploy workflows run it before the portal. The portal reads `SUPPORT_CONTACT` and calls it through `WELCOME_PDF`; a Worker failure still sends the activation link.
- **Mail guard** (`lib/mail-guard.ts`, enforced in `resendMailer`): outside production only `MAIL_TEST_RECIPIENTS`; `[staging]` / `[local]` subject prefix; fails closed. Covers the approver notice, the payment link and the approval email. Env-files test: optional mail settings, `MAIL_TEST_RECIPIENTS` staging only, the "staging sends no email" assertion removed; `tests/build-target.test.ts` no longer forbids `RESEND_API_KEY` in the staging bundle. Plan 0055's text changed in the three places the plan names.
- **Tests:** `payment-links`, `payment-link-ui`, `receipt`, `mail-guard`, `player-invite`, `player-access`, `awaiting-payment-migration` (portal) and `template`, `validate`, `render`, `index`, `wrangler-config` (welcome-pdf); the older tests were adjusted. e2e `20`, `30`, `40`, `70`, `75` and `support/page.ts` adjusted for the new form and tab (not run: they need a deployed portal; the spec 70 tests that need a receipt run only on a Pending row). `/fxp-verify-behavior` is for QA.

Deviations and choices the plan left open (all flagged in the PR):

- **The guard is stricter than the human's "Staging sends real email"**: it refuses every address not listed in `MAIL_TEST_RECIPIENTS`, so a local run and staging cannot reach a real player. To drop it, list the real addresses, or change `mailAllowed` in `src/lib/mail-guard.ts` to return true for staging.
- **The local run is guarded too** and its subject prefix is `[local]` (the plan names `[staging]` for "outside production").
- **The public PDF link exposes the player's email**; mitigations are the 128-bit random key, a separate bucket, no listing, one object per approval, minimal content, the owner's 30-day lifecycle rule.
- **The PDF look is approximated from text only.** The bold and italic spans are my reading of the source's `(bold)` and `(italic)` markers (no end markers there): the italic closing sentence, the bold sentence in section 03, **Deemed Approved** in section 06, the italic sentence in section 01. The owner reviews a sample before production. A previewer that substitutes fonts shows bold as regular; the file names Helvetica-Bold.
- **My Players has no Awaiting payment tab** (0063 had one); closers see awaiting rows in All Players and in their Approvals tab, and send from the player page. **Edit price and Add payment stay off for awaiting rows** (`PRICE_EDIT_STATUSES` and `PAYABLE_STATUSES` are unchanged): an admin cannot correct the price until the receipt is in.
- **Not built, as planned:** invoices (0060), the Player Details rename (0063), the Resend webhook and delivery tracking (0059), invitation status columns, the Player Profile & Onboarding Form, Resend domain and DNS, Google Doc sync, any deploy, any GHL change, committing `.env.*` files.
