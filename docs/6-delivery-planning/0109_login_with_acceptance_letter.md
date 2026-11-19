# Plan: Player login with the Acceptance Letter, before payment

Status: built on `feat/0109-login_with_acceptance_letter` (portal 0.3.128), migration 0039, not merged, not deployed. Behind `payment_flow_v2`.

The contract is GitHub issue #152, which quotes Jaden. Code references are to `main` (`apps/portal/src/...`).

Scope: email and portal only. WhatsApp is not in this issue (see the Note at the end). The WhatsApp requests that plan 0108 already makes (`set_password`, `acceptance_letter`, reminders, `youre_in`) stay as they are on `main`. #152 does not change them, except where a shared function they call is renamed or split (they keep their current behaviour).

## Jaden's requirements (contract) and where each lands

| # | Jaden | Today on `main` | Work |
| --- | --- | --- | --- |
| J1 | Login goes out with the Acceptance Letter, during the call, not after payment; the account is created when the closer sends the letter | Account is created first in `activatePlan` (`server/payment-flow.ts:244`), before payment | none |
| J2 | "That same email carries the login": the Acceptance Letter email includes a "Set your password" button; this is the record | Two separate emails: set-password invite (`server/payment-flow.ts:255`) and the letter with only a `/login` link (`:308`, `lib/payment-flow-mail.ts:33`) | **Gap 1** |
| J3 | WhatsApp: the same link from the admin number | 0108 sends the stored link through the GHL `set_password` workflow (`server/set-password-link.ts`) | Out of scope, child issue |
| J4 | A link, not a password; works once; expires after 72 hours | Hashed token, older ones revoked, account `invited` with no password (`server/player-invite.ts:18-60`); used once when the password is set (`server/account-auth.ts:213-228`); **24 hours** (`lib/player-invite-mail.ts:10`) | **Gap 2** |
| J5 | Login page has a "send me a new link" button | Only "Forgot password?" (`components/login-form.tsx:41`) | **Gap 3** |
| J6 | Lore can resend it from admin | Users > Resend invite (`components/users-page.tsx:69` → `resendPlayerInvitation`, `server/player-invite.ts:143`); not on the approvals page Lore works from | **Gap 4** |
| J7 | Parents get their own invite to their own email, never a shared login | No parent account; the payer only gets email copies (`payerIsSeparate`, `server/payment-flow.ts:166`) | **Gap 5** |
| J8 | After payment is verified no new login is needed | True: Funds received sends no invite; the same account continues | none (test it) |
| J9 | Email: "You're in, go do Step 1" (the WhatsApp half is in the child issue) | Email "Sign in to the portal to follow each step" (`lib/payment-flow-mail.ts:50`) | **Gap 6** |
| J10 | Welcome Pack attached for the parent | Welcome Pack is a link in the player/payer emails (`server/payment-flow.ts:1134`) | **Gap 7** |

Since #151, the payment screen and "You're in" are step 1 of the player portal: `/player/payment` redirects to `/player/home?step=onboarding` (`app/(payment)/player/payment/page.tsx:7`), and Home renders them in step 1 (`app/(app)/player/home/page.tsx:26`).

## Gaps (the work)

1. **One email: the Acceptance Letter carries the login (J2).** At setup, send the player ONE email: the letter text, the Acceptance Letter PDF attached, and a primary "Set your password" button with the invite link. Drop the separate setup invite email for new-flow setup. Implementation: split today's `issueInvitation` (`server/player-invite.ts:48`), which issues a token and sends its own email, into `mintInvitation` (create the hashed token, revoke older open ones, store `invite_link`/`invite_id` on the plan, under the invite lock; no email) and the senders. `activatePlan` calls `getOrMintInvitation`: it reuses the plan's stored link while that invitation is still open and unexpired, otherwise mints a new one. It then sends `letterMail` with `{ setPasswordUrl }`. The stored link stays on the plan (`invite_link`) for any other reader. Evidence: one `email_sent` (template `acceptance_letter`, attachment listed, link redacted).
   Retries and failures: the letter checkpoint (`once("letter")`) stays. A letter that was sent is never sent again. A letter send that failed is retried with the current valid link (`getOrMintInvitation`), not a revoked one; a failed send does not revoke the link. A separate payer still gets the letter copy, without any login button. Resends (Gaps 3, 4) send the standard set-password email (not the letter again). The existing 0108 WhatsApp steps in `activatePlan` (`whatsapp_set_password`, `whatsapp_letter`) are not changed by #152; they must keep compiling against the split invite functions with their current behaviour.
2. **72-hour links for the new flow (J4).** New-flow setup and resend links expire after 72 hours; the email says "expires in 72 hours". Legacy (flow 1) invites keep 24 hours. "Works once" means used when the password is set (as today), so link scanners that open the page do not consume it.
3. **"Send me a new link" (J5).** A button on `/login` beside "Forgot password?" and on the `/accept-invite` "Invalid or expired link" answer. It opens an email field and posts to `POST /api/auth/new-link`. Same answer for every address ("If that login exists, a new link is on its way"), shown below the button.
4. **Admin resend from the approvals page (J6).** On `/approvals/[id]` (new-flow review), a "Resend login link" action for funds reviewers and admins, shown while the player (or parent) account is `invited`; Users > Resend invite stays. Permission: the funds-reviewer check (`isFundsReviewer`, an active admin with the reviewer flag) or any active admin. The same page has "Invite parent" when the registration has a guardian email and no parent is linked yet (for registrations set up before this ships, or after a failed parent setup): it runs the parent setup below with the same collision checks. Evidence `invite_resent` (actor, account, channel results; never the link).
5. **Parent invite (J7).** When the registration was filled in by a guardian (`answers.guardianEmail`, `server/guardian.ts:18-25`), the parent gets their own account and their own set-password link at setup, to their own email, in the same letter email pattern (Acceptance Letter attached, "Set your password" button). Never the player's account.
6. **"You're in. Go do Step 1" (J9, email).** The player email says "You're in. Go do Step 1" with a button to `/player/home?step=onboarding` (step 1 shows "You're in" and its Continue leads into the work steps). The `youre_in` WhatsApp is not changed by #152.
7. **Welcome Pack attached for the parent (J10).** The parent's "You're in" email carries the player's Welcome Pack PDF as an attachment: the same pack the player gets (its instructions are the player's steps), introduced in the email as "Your child's Welcome Pack is attached" so the parent can follow along. No parent-specific pack and no template change. Integration: the welcome-pdf Worker already makes the player's pack at Funds received and stores `welcome/<id>.pdf` in the portal's private bucket (`server/welcome-pdf.ts`); read those bytes from the bucket (`PORTAL_FILES`) by that id and attach them. Player and separate-payer emails keep the link. When the payer email equals the parent email, one email goes to that address: the parent version with the attachment. Each recipient has its own checkpoint, so a failed attachment retries that recipient only.

## One invitation policy (all entry points)

Shared primitives, used by every entry point under the existing per-account invite lock: `isLoginEligible(account)`, the cooldown check/record, `getOrMintInvitation` (reuse an open link) and `mintInvitation` (always a new link, older revoked).

Three kinds of send, kept apart:
- **Initial setup delivery** (Gap 1): the combined letter email, with `getOrMintInvitation`. Not a "send", so no cooldown is recorded and no extra invite email is sent.
- **Setup delivery retries** (Gap 1): a failed letter retried by the job, with `getOrMintInvitation`. No cooldown.
- **Deliberate resends**: "Send me a new link", Forgot password for an `invited` account, Users > Resend invite and approvals resend, through `sendLoginLink(account, reason)`: always `mintInvitation`, then the standard set-password email. The cooldown is recorded when the new link is minted, whether or not the send then fails, so a failing send cannot be used to send repeatedly; staff resends from admin skip the cooldown.

`sendLoginLink` rules:
- Eligible: an `invited` player or parent of a new-flow registration whose status is not `rejected` (implementation decision, not stated by Jaden: a registration on hold gets no fresh login; staff resend after reopening it). Offer expiry does not block a login: the payment screen already shows "Offer expired" and blocks the upload, and a player or parent who paid but never activated must always be able to get in.
- Active accounts (password already set) never get an invitation: the public routes send them the normal password-reset email instead, unchanged.
- Cooldown: one send per account per 10 minutes, checked and recorded inside the lock (atomic), so concurrent requests send once.
- Public routes (`new-link`, Forgot password): email normalised (trim, lower case) before throttling; 5 per email and 20 per IP per 15 minutes; the same answer for unknown, active, invited, ineligible, cooled-down, locked and failed sends.
- Each send revokes older open links and stores the new one on the plan (`invite_link` for the player, `parent_invite_link` for the parent).
- Forgot password for an `invited` account no longer mints the 7-day staff token (`server/account-auth.ts:89-96`); it uses `sendLoginLink`.

## Parent account (implementation decisions; Jaden asks only for "own invite, own email, never a shared login")

Minimum to make that work; anything more is out of scope for this plan.
- Role and link: `parent` added to `ROLES` (`lib/hubs.ts:2`) and the account table; `parent_links(parent_account_id, player_account_id)`.
- Setup per guardian email: no account → create an `invited` parent account, link it, send the parent letter email with its own link. Existing `invited` parent (another child) → link it and send a fresh link through `sendLoginLink` (the old one may have expired). Existing `active` parent → link it; no login email (they already have one). Existing `disabled` parent → do not link; flag to the admin. Email used by a staff, closer or player account, or equal to the player's email → refused, nothing linked, flagged to the admin.
- What a parent sees: one read-only page `/parent` listing each linked child's step-1 status (the same status line the player sees). Scope beyond the contract, kept to a minimum: no payment actions, no uploads, no CV or footage, no Welcome Pack browsing (the pack arrives by email, Gap 7).
- Authorisation: a parent session may use the authentication routes (sign in, sign out, set password, password reset, change password) and read `/parent`; every player API, staff or admin API and every other write answers 403; data of an unlinked child is never returned. Removing a link removes access at the next request.
- Activation lands on `/parent`; links last 72 hours; recovery (invited) and password reset (active) as in the policy above.
- Feature flag off (`payment_flow_v2`): no parent accounts are created; existing parents can still sign in to `/parent`.

## Schema: migration `0039_login_link.sql`

- Rebuild `account` to add `parent` to the role CHECK, preserving every column, index, foreign key and dependent table reference added since 0018 (credentials 0023, contact links 0027); tested on a copy of a populated local database.
- `parent_links` table; `payment_plans.parent_account_id`, `parent_invite_link`, `parent_invite_id`, `parent_invite_sent_at`.
- No backfill: registrations already past setup get no parent invite automatically; staff can trigger it from the approvals page.

## Acceptance criteria

1. Setup sends the player ONE email with the Acceptance Letter attached and a "Set your password" button. A retry never sends a second letter after a successful one, and every email sent carries the current valid link, never a revoked or expired one.
2. A new-flow link expires 72 hours after issue (the email says so); legacy links keep 24 hours.
3. A link sets the password once; afterwards it answers "Invalid or expired link" with "Send me a new link".
4. "Send me a new link" sends an eligible invited player a new email, and the older link stops working; the answer is identical for every address and every refusal reason.
5. Throttles answer 429 past the limits; the cooldown sends once for concurrent or repeated requests across all entry points.
6. Lore resends from `/approvals/[id]`; the log shows `invite_resent` without the link.
7. A guardian-filled registration sends the parent their own letter email with their own link; parent and player passwords never open each other's account; same-email and role collisions are refused and flagged; a parent session is read-only and scoped to linked children.
8. After Funds received: no invitation is created; the player gets the email "You're in. Go do Step 1" linking to step 1; the parent's email has the Welcome Pack PDF attached (a failed attachment is retried for that recipient only).
9. Legacy (flow 1) players keep today's behaviour.
10. Recovery works after the offer date and after Funds received for an `invited` player or parent; an active account gets the normal password reset.
11. The existing 0108 WhatsApp requests behave as on `main` (their tests still pass).

## Tests

- End to end (local D1): closer saves a guardian registration → one player letter email with the button → parent letter email with its own link → player sets the password before paying → step 1 payment, proof upload → Funds received → the same account continues → "You're in. Go do Step 1" email → parent email with the PDF attached (assert the attachment bytes are the stored PDF); no new invitation rows.
- Unit/integration: setup retries (failed letter, resend during partial setup) always carry the current link; second-child setup with an active, an invited-expired and a disabled parent; payer equal to parent gets one email; 72-hour and 24-hour expiry boundaries (fake clock); single use and concurrent consumption; `new-link` identical answers; throttles and the atomic cooldown across setup, new-link, Forgot password, Users and approvals; ineligible registrations send nothing; parent isolation (player, staff and unlinked-child APIs); collisions; retry deduplication per recipient; migration on a populated copy. The existing WhatsApp tests (`tests/payment-flow-contact.test.ts`, `tests/payment-flow-cron.test.ts`) stay green.
- Playwright: login → Send me a new link → alert under the button; expired accept-invite → new link.
- `pnpm run check` at the root.

## Rollout

- Behind `payment_flow_v2`; staging uses the GHL stub and the mail guard.
- Human tasks before production: back up D1 before migration 0039.

## Risks

- The public new-link endpoint is a spam vector and an account oracle: identical answers, throttles, atomic cooldown.
- Attaching the Welcome Pack depends on the welcome-pdf Worker; a failed fetch retries that recipient only and never blocks the player's messages.
- The 0108 WhatsApp `set_password` step reads the stored link and can re-issue one through the invite code that Gap 1 splits. The split must keep that path working (covered by the existing tests).

## Acceptance Letter: personalised fields

![Acceptance Letter mock](https://github.com/futxperform/futxperform/blob/13785869913b54ececa1f8d0829d46ce466d0dba/docs/6-delivery-planning/assets/0109_acceptance_letter_mock.png?raw=true)


Source design: the Acceptance Letter mock (Daniel, Two Window Pathway, 13 Nov 2026). Highlighted parts are filled per player. "Exists" means the value is stored in the portal today (plan 0108 `LetterInput`, `apps/portal/src/lib/payment-flow-mail.ts:15`). "Partly" means some of it exists. "New" means the closer setup form must capture and save it. Fixed copy is in "Template notes", not in the table.

| # | Letter part | Example | Source | How the value is set | Status |
|---|---|---|---|---|---|
| 1 | Letter date | 13 November 2026 | Letter snapshot | New `letter_issued_on`, a date in the business time zone, saved in the letter snapshot before the first delivery attempt. See "Letter snapshot". `letter_sent_at` is not used: `activatePlan()` writes it only after the player email is sent (`apps/portal/src/server/payment-flow.ts:309`). `longDate()` format (`apps/portal/src/lib/payment-plan.ts:97`). Legacy letters too, see "Fallbacks" | New |
| 2 | Reference (header and payment table) | FXP-867JRS | Payment plan | The portal's random `FXP-XXXXXX` reference, generated at setup, one per plan, shown the same in both places. The mock's surname format (FXP-OKAFOR-4821) is not used (owner decision, 19 Nov 2026) | Exists |
| 3 | Headline name | DANIEL | Submission | `answers_json.firstName` read directly (`apps/portal/src/server/closers.ts:114`), trimmed, upper case. Blank falls back to PLAYER | Exists (needs direct read) |
| 4 | Strategy call date | Friday 13 November 2026 | Closer setup | Required. Defaults to today in the business time zone. Weekday derived from the date | New |
| 5 | Package | Two Window Pathway | Closer setup | `package` value with a letter-specific label for the intro and the pathway heading. `packageLabel()` gives only "One Window" or "Two Window" (`apps/portal/src/lib/payment-plan.ts:179-180`). The agreed windows stay required at setup (`apps/portal/src/lib/payment-plan.ts:218`). See "Template notes" for per-package copy | Partly: package exists, letter labels new |
| 6 | Your goal (quote) | "Play first team men's football abroad…" | Closer setup | Player's goal in their words, typed on the call | New |
| 7 | Where you are now | Semi pro lower (US college, NCAA Division II) | GHL + closer setup | See "Playing level (row 7)" | Partly: GHL field exists, lookup and confirm new |
| 8 | Target for first move | Semi professional first team football in Northern Europe | Closer setup | Target level and region | New |
| 9 | What the first move must achieve | Regular senior minutes and match footage… | Closer setup | One line, typed on the call | New |
| 10 | Why this pathway | "Your goal is two steps, not one…" | Closer setup | Required. Seeded from a per-package default text, closer can edit. The edited text is saved on the plan | New |
| 11 | Investment boxes + Selected badge | €2,500 full, €1,600 + €1,000 split | Payment plan, rendered into the letter snapshot | Full box: `bt_price_minor`. Split selected: `split_first_minor` + `split_second_minor` (after any required approval), caption from `secondDueText()` (`apps/portal/src/lib/payment-plan.ts:262`). Full selected: split box labelled as a quote, `defaultSplit()` amounts (`apps/portal/src/lib/payment-plan.ts:69`), caption "due 28 days after we receive your first payment" (`SPLIT_DAYS`, `apps/portal/src/lib/payment-plan.ts:74`). The mock's "when your profile assets are complete" caption is not used. Badge on `payment_option`. All amounts via `euro()` (`apps/portal/src/lib/payment-plan.ts:77`). No price book: the closer enters the price (`apps/portal/src/components/payment-setup-section.tsx:28`). Copies read the snapshot, see "Letter snapshot" | Partly |
| 12 | Amount now + second payment | €1,600 (first of two payments) | Payment plan, rendered into the letter snapshot | Full: `bt_price_minor`, no installment wording. Split: `split_first_minor` with "(first of two payments)" and `secondDueText()`. All via `euro()`. Copies read the snapshot | Exists (snapshot new) |
| 14 | Place held until | Tuesday 17 November 2026, 18:00 your time | Closer setup | Closer enters local date and time and confirms the player's IANA zone. Saved as a UTC deadline plus the zone. The deadline and zone used in the player's letter go into the snapshot. See "Validation", "Offer expiry" and "Letter snapshot" | Partly: date only (`offer_expires_on`, `apps/portal/src/lib/payment-plan.ts:223`). Time, zone and UTC deadline new |
| 17 | Case study name + text | Robert: Canada to the top division in New Zealand | Case study library + closer setup | See "Case study selection" | New |
| 18 | Case study link | Watch his story | Case study library | HTTPS URL saved with the chosen name and text | New |

Rows 13, 15, 16 and 19 are fixed copy. See "Template notes".

### Validation

- All new fields are saved at closer setup and checked on the server (like `validateSetup()`, `apps/portal/src/lib/payment-plan.ts:209`).
- Free text (rows 6-10): trimmed, whitespace-only rejected, server-side max length per field. The form uses the same limits. A pathway override (row 10) that is blank after trim is rejected, not saved.
- Rows 4, 6, 8, 9, 10: required.
- Row 4: a real `YYYY-MM-DD` date, not in the future in the business time zone (`todayIn()`, `apps/portal/src/lib/payment-plan.ts:107`).
- Row 7: closer must confirm the looked-up level or enter one. The bracketed detail may be blank after trim.
- Row 14: local date and time in the confirmed IANA zone must map to exactly one instant, in the future. Nonexistent (DST gap) or ambiguous (DST overlap) local times are rejected.
- Row 18: parsed as a URL, scheme must be `https:`.
- Tests: the PDF renders with every free-text field at its max length.

### Playing level (row 7)

- Data source: a new read-only server lookup. Not the suggestion endpoint: it searches the search index and returns only id, email and names (`apps/portal/src/server/search-engine.ts:15`, `:57`).
- Reuses the existing contact lookup's checks: admin or closer with a changed password, valid email, per-account rate limit (`handleContactLookup()`, `apps/portal/src/server/onboarding-contacts.ts:51`, `:53`, `:58`). Returns only Application Playing Level.
- Access: the intake view builds the Application collection only for admins (`staffOnly`, `apps/portal/src/lib/intake-fields.ts:39`, `:152`). Setup explicitly grants closers this one field, not the collection.
- The lookup calls `searchPlayersByEmail()` (exact email, player type only, `apps/portal/src/server/ghl.ts:133`). On exactly one match it calls `getPlayerContact()` (`apps/portal/src/server/ghl.ts:156`) and reads GHL "Application Playing Level" (`apps/portal/src/lib/intake-fields.ts:42`).
- Two or more matches: field starts blank and the closer must enter the level.
- Key: the current normalized player email (trimmed, lower case). In guardian mode suggestions fill the guardian email (`apps/portal/src/lib/contact-suggest.ts:30`, `:38`), so the picked suggestion is not the key.
- Player email changes: clear the confirmed value and start a new lookup. A late response for an earlier email is ignored.
- No match, empty value or GHL error: field starts blank. The closer's confirmed or typed value is saved.

### Offer expiry (row 14)

- Today the deadline is end of day in the business time zone (`offerExpired()`, `apps/portal/src/lib/payment-plan.ts:111`). It gates first payment and card (`apps/portal/src/server/payment-flow.ts:441`, `:497`, `:593`) and drives reminders and their keys (`apps/portal/src/server/payment-flow-jobs.ts:217-237`, `:407`).
- One effective deadline: the UTC deadline, or for old date-only plans (null UTC deadline) end of day in the business zone. Payment gates, portal (`apps/portal/src/components/payment-screen.tsx:37-38`), letter emails and reminder emails all use it. Reminder text shows it in the player's zone.
- Reminder guard: the claim guard (`unpaidGuard()`, `apps/portal/src/server/payment-flow-jobs.ts:79-81`) compares `offer_expires_on` today. Change it to compare the effective deadline, so a same-day time edit makes a stale email ineligible. The WhatsApp retry job that also uses it is covered by the child issue.
- Keys: the expiry reminder and flag keys hold the date (`:234-236`). They change to the effective deadline in a colon-free form (for example epoch seconds), so a time edit opens a new expiry email and flag. Colon-free because the 0108 WhatsApp retry job parses these keys by splitting on ":" (`:389`).
- The 1d and 3d emails stay one-time per plan (keys without a deadline), so a time edit does not resend them.
- Last-24-hour window: computed from the effective deadline, not the business-zone date (today `lastDay`, `:229`).
- Wording: timed offers replace "end of that day" (portal, `apps/portal/src/components/payment-screen.tsx:38`) and "ends at the end of" (reminder and closer flag emails, `apps/portal/src/lib/payment-flow-mail.ts:141`, `:169`) with the exact time and zone. Date-only plans keep the current wording.
- `invite_sent_at` is stamped when the combined letter email succeeds (today: set-password email, `apps/portal/src/server/payment-flow.ts:261`). Reminders start then (`apps/portal/src/server/payment-flow-jobs.ts:212`).
- Top-ups and second payments stay outside expiry gating, as today (`apps/portal/src/server/payment-flow.ts:593`).
- Held letter: the plan expired while the player letter step is still pending. The hold applies only then. Copies already started after a sent player letter finish as normal.
- One hold condition, used in both the activation job query (before `LIMIT 20`, `apps/portal/src/server/payment-flow-jobs.ts:329-331`) and the `activation_attempts` update (`:334-335`). A plan that expires between the two consumes no retry, and held plans cannot fill the batch.
- The send claim rechecks the effective deadline (with `ACTIVATABLE`, `apps/portal/src/server/payment-flow.ts:215`, `:235`).
- Funds received still closes pending letter steps as skipped through `paidSkip` (`apps/portal/src/server/payment-flow.ts:299-307`), held or not.
- Extension: the existing form and endpoint (`apps/portal/src/components/payment-plan-review.tsx:47`, `:214`, `apps/portal/src/app/api/approvals/[id]/expiry/route.ts`, `setOfferExpiry()`, `apps/portal/src/server/payment-flow.ts:1167`) change from a date to local date, time and IANA zone. Same validation as setup.
- The guarded write compares the previous effective deadline, not only the UTC column (today it compares `offer_expires_on`, `apps/portal/src/server/payment-flow.ts:1183-1186`). A date-only plan with a null UTC deadline can then be extended.
- After an extension a held plan is eligible again only if any required split approval is in place (`ACTIVATABLE`, `apps/portal/src/server/payment-flow.ts:215`).

### Letter snapshot (rows 1, 11, 12, 14)

- Before the first delivery attempt, save on the plan: issue date, UTC deadline, IANA zone and the rendered payment terms (rows 11-12 text and amounts).
- Refresh: under the send claim, if the deadline changed (an extension) and the previous player letter attempt definitively failed, rebuild the snapshot before the retry. Otherwise a retry would send the expired deadline.
- Order: email copies (payer, parent) wait until the player letter succeeds. Today the copy steps run after a failed letter (`apps/portal/src/server/payment-flow.ts:306-315`).
- Freeze: once the player letter succeeds, the snapshot is frozen. All copies and their retries render from it, not live plan data. An extension or a recorded first payment can change live data before a pending copy retries.
- Copies show the deadline with the explicit zone name (for example "18:00 Europe/London"), not "your time". Recipients may be in other time zones.

### Case study selection (rows 17-18)

- Route is a controlled key (fixed list), picked by the closer at setup. The server validates it on every save, even with no story selected.
- Allowed choices, the same in the picker and on the server: stories matching route and package, the package default, and "no case study". If neither a match nor a default exists, only "no case study" is offered.
- Library: each story has a route, a package and an optional package default flag. At most one default per package.
- Selection order:
  - One story matches route and package: preselected, closer can change it or choose "no case study".
  - Several match: the form lists them, closer picks one. No auto pick.
  - None match, package default exists: default preselected, closer can change it or choose "no case study".
  - None match, no package default: "no case study" only.
- Server: resolves the submitted story by id and rejects it unless it is one of the allowed choices and has a valid HTTPS URL (row 18 rule in "Validation").
- An explicit "no case study" is saved as such. The block is omitted and no default is applied.
- "Same route, same plan." is shown only when the story's route and package both match the plan. Otherwise the sentence is left out.
- The resolved name, text, URL and match result are copied onto the plan, so later library edits do not change resends or copies.

### Fallbacks

- Legacy plans (made before this change, missing any required new field) keep the plain letter (`letterLines()`, `apps/portal/src/lib/payment-flow-mail.ts:16-28`). Today it has no issue date and shows only a date for expiry (`:21`). Add the issue date and the zoned deadline.
- Row 1 on legacy plans: date of `letter_sent_at` in the business time zone, else the send date.
- Row 14 on legacy date-only plans: end of day in the business time zone, labelled with that zone, not "your time".
- Copies: see "Letter snapshot". Later extensions reach the player through the existing offer-change notice ("Your offer is open again", `apps/portal/src/server/payment-flow.ts:1190`), not a new letter.
- Row 3: PLAYER when the first name is blank.
- Row 7: the bracketed detail is left out when blank.
- Rows 17-18: see "Case study selection".

### Template notes

- Per-package fixed copy: "What's included" list and guarantee intro. The mock's text is Two Window only (two pushes, window one debrief, re targeted window two). One Window needs its own text. See Owner questions.
- Agreed windows: shown in the pathway intro line, after the package label (for example "Two Window Pathway, Summer 2027 and Winter 2027/28").
- Static: signature, footer. The footer drops the mock's "player report", "price book" and "current Two Window rates" wording. It keeps "Full terms: Networking Program Terms of Service".
- Row 13 Account details: the letter does not show bank details. It says "See your payment details in the portal", placed after the instruction to accept the Program Terms (same order as `apps/portal/src/lib/payment-flow-mail.ts:24`).
- Row 15 Guarantee wording: fixed text, awaiting approval. Must not go live until approved.
- Row 16 What counts as an opportunity: "One at the level we set together, tested against real club feedback in both directions. If clubs are interested, we push higher. If they need to see more, the target moves to where clubs are saying yes." Approved as written in the mock without the [Draft] tag (owner decision, 19 Nov 2026).
- Row 19 Next step 1: "Log in to your portal (details sent with this letter)". Matches issue #152 (login sent with the letter).
- Currency: letter amounts stay in EUR. The letter tells the player to see the local amount in the portal. The rate is fixed after the player accepts the terms (`fxCurrencyFor()`, `apps/portal/src/lib/payment-plan.ts:174`, `fx_rate`, `apps/portal/migrations/0033_post_onboarding_payment_flow.sql:91`).
- PDF: the case study link must be clickable. Text must render Unicode (names with accents, €). Long text must paginate or fit one page at the tested limits.

### Owner questions

1. Split price: the mock shows €1,600 + €1,000 = €2,600, €100 more than the €2,500 full price. The database requires the two amounts to add up to the bank transfer price (`apps/portal/migrations/0033_post_onboarding_payment_flow.sql:110`). Recommended default: keep the rule, so split total equals the full price, and fix the mock.
2. Who maintains the case study library (names, text, URLs, route and package tags)? Recommended default: admins, in the portal settings.
3. Letter package labels: confirm the exact text for each package. Recommended default: "One Window Pathway" and "Two Window Pathway".
4. Default "Why this pathway" text per package: owner to supply. Recommended default: the mock's text for Two Window, and no letter go-live for One Window until text is supplied.
5. "What's included" and guarantee intro per package: owner to supply. Recommended default: the mock's text for Two Window, One Window held until supplied.
6. Route keys for case studies: confirm the list. Recommended default: start from the routes of the existing stories (for example "North America to Oceania").
7. Free-text max lengths: confirm. Recommended default: 200 characters for rows 6-9, 400 for row 10, subject to the PDF one-page test.
8. Row 15 guarantee wording: awaiting approval.

## Note

WhatsApp is out of scope for this issue. It is specced in the child issue #155.


## Built (19 Nov 2026)

- Gap 1: `mintInvitation` / `issueInvitation` split (`server/player-invite.ts`); `getOrMintInvitation` and `sendLoginLink` (`server/login-link.ts`). `activatePlan` sends ONE player email (letter PDF + "Set your password", link from `getOrMintInvitation` under the invite lock; a failed send keeps the link, the retry re-uses it). The separate setup invite step is gone; `whatsapp_set_password` now waits for the `letter` step. A WhatsApp link renewal sends at most one email per stale link (`activation:renewal_email:<submission>:<stale invite id>`). A letter skipped after Funds received still sends the set-password email for an invited player.
- Gap 2: `NEW_FLOW_INVITE_HOURS = 72` for setup, resends, parent links; legacy keeps 24.
- Gap 3: `POST /api/auth/new-link` (one answer, 5/email and 20/IP per 15 min, email trimmed and lower-cased); `NewLinkForm` on /login and on the /accept-invite invalid answer. Forgot password for an invited new-flow player or parent goes through `sendLoginLink`.
- Gap 4: Logins card on `/approvals/[id]` (Resend login link, Resend parent login link, Invite parent), `POST /api/approvals/[id]/login` (`server/login-link-route.ts`), any active admin; evidence `invite_resent`. Users > Resend invite covers parents.
- Gap 5: role `parent`, `parent_links`, `server/parent-accounts.ts` (collisions flagged as `parent_flagged`), `setupParent` in `payment-flow.ts`, read-only `/parent`. Parent sessions are invisible to `api.getSession` unless `allowParent`; the (app) layout sends parents to /parent.
- Gap 6/7: player "You're in. Go do Step 1" with a button to `/player/home?step=onboarding`; parent "You're in" with the Welcome Pack bytes read from `PORTAL_FILES` (`welcome/<id>.pdf`), own step `youre_in_parent`; payer = parent gets one email (letter and You're in).
- Migration `0039_login_link.sql`: account rebuild (all children stashed, incl. credential 0023 and player_account_contacts 0027; lastActiveAt and is_funds_reviewer kept), `parent_links`, payment_plans parent columns. Tested on a copy of the populated local D1 and applied locally.
- Tests: `tests/login-link.test.ts`, `e2e/98-new-link.spec.ts`; existing tests updated to one setup email.

## Built: Acceptance Letter personalised fields (19 Nov 2026, portal 0.3.129)

- Worker: `apps/welcome-pdf` has a new `POST /letter` (`src/letter.ts`, `validate-letter.ts`, `render-letter.ts`, `LetterValues` in `types.ts`). Input: the letter values from the plan's snapshot, every date, amount and deadline already worded by the portal (JSON, up to 16 KB, known keys only, single-line text within limits, https case study link). Output: the PDF bytes (`200 application/pdf`); nothing is stored. Auth: the same as `/generate`, the portal's service binding `WELCOME_PDF` is the only caller (no public address). `/generate` is unchanged. Bytes, not a stored id, because the letter is an email attachment and every retry or copy renders again from the frozen snapshot.
- Portal side: `server/letter-pdf.ts` (`createLetterPdf`), `FlowDeps.letterPdf` (`payment-flow-runtime.ts`). Worker failure: in production the letter step fails and is retried; elsewhere (no Worker locally) the plain letter goes out.
- Migration `0040_acceptance_letter_fields.sql` (additive): `payment_plans` letter fields (rows 4, 6-10), route, chosen story copied onto the plan (name, text, URL, match), `offer_expires_time`, `offer_zone`, `offer_deadline_at` (UTC), `letter_issued_on`, `letter_snapshot_json`; table `case_studies` (route, package, https URL, at most one default per package). New columns NULL = legacy plan. Applied to the populated local D1.
- Rules in `lib/letter-fields.ts`: limits (200 rows 6-9, 400 row 10), validation (`validateLetterSetup`, called from `validateSetup` on client and server), `zonedInstant` (DST gap and overlap refused), `effectiveDeadlineMs`, `caseStudyChoices` / `resolveCaseStudy`, per-package copy, `buildSnapshot` / `valuesFor`.
- Rows: 1 `letter_issued_on` (business zone, saved before the first attempt; legacy: date of `letter_sent_at`, else the send date). 2 the plan reference in the header and the table. 3 `answers_json.firstName` trimmed, upper case, PLAYER when blank. 4 required, default today (business zone, page prop), not in the future, weekday derived. 5 "One Window Pathway" / "Two Window Pathway" plus the agreed windows. 6, 8, 9 required free text. 7 GHL Application Playing Level via `GET /api/onboarding/playing-level` (contact lookup checks, own rate limit, exact email, one match only, blank otherwise; email change clears and re-looks up, late answers ignored), closer must tick "I confirmed this level"; detail optional, no brackets when blank. 10 seeded from the package default, editable, blank rejected. 11 full box `bt_price_minor`, split box the plan's amounts with `secondDueText()`, or for pay in full a quote at `defaultSplit()` with the 28-day caption; Selected badge on `payment_option`; all via `euro()`. 12 amount now with "(first of two payments)" and the second payment line for split. 13 "See your payment details in the portal" after "Accept them in your portal"; no bank details. 14 local date, time and IANA zone at setup and on the extension form; one UTC instant in the future. 17-18 `GET /api/onboarding/case-studies`, preselection rules as specified, server re-validates on every save (route always), story copied onto the plan; "Same route, same plan." only for a route and package match; clickable link.
- Offer expiry: one effective deadline (`effectiveDeadlineMs`) for the payment gates, the payment screen ("Complete your payment before then" for timed offers), letters and reminders (exact time and zone in reminder and closer flag text). `unpaidGuard` compares the date and the UTC deadline. Expiry reminder and closer flag keys use the deadline in epoch seconds; an old date key for a date-only plan counts as already sent. 1d/3d keys unchanged. Last 24 hours from the effective deadline. WhatsApp retry job parses both key forms. Held letter: `HELD_LETTER_SQL` in the activation job query (before `LIMIT 20`) and its attempt update; the letter step rechecks the deadline. Extension endpoint and form take date, time and zone; the guarded write compares the previous date and UTC deadline; the notice names the new deadline.
- Letter snapshot: rebuilt from the live plan on every attempt while the player letter is unsent (so an extension reaches the retry), issue date kept; frozen once the player letter step completes. Payer and parent copies wait for the player letter and render from the frozen snapshot, with the deadline in the explicit zone ("18:00 Europe/London").
- Setup form: `components/letter-setup-section.tsx` (Acceptance Letter part; offer time and zone beside the expiry date). Manual: Onboarding, "Acceptance Letter fields (new payment flow)". Local seed: placeholder stories and letter fields on the Awaiting payment players (`seedLetterSql`).
- Tests: `apps/welcome-pdf/tests/letter.test.ts` (route, validation, every row, badge, link annotation, Unicode, max-length pagination), `apps/portal/tests/letter-fields.test.ts`, `apps/portal/tests/letter-delivery.test.ts` (setup save, story rules, snapshot, copy order and freeze, held letter, timed reminders and keys, old date key, lookups, migration 0040 on populated data).

### Deviations (personalised fields)

- Fonts: the Worker keeps the standard WinAnsi Helvetica (no font file or fontkit in the repo). Latin-1 accents and € draw as they are; other letters are drawn without their accent (ł as l, ș as s), anything else as "?".
- Row 15 guarantee wording (awaiting approval) is not in the letter; only the mock's approved intro sentence shows, Two Window only. One Window has no "What's included", guarantee intro or default pathway text until the owner supplies them (Owner questions 4 and 5); its letter renders without those blocks and the closer writes the pathway. The letter is not blocked for One Window: owner to decide.
- Case study library: no admin settings page (Owner question 2). Stories are added in D1 (`case_studies`); production starts empty, so only "No case study" is offered until stories exist. Route keys are a provisional list (Owner question 6).
- The "How to confirm" table drops the mock's Account name row (no bank details in the letter) and adds a Program Terms row. Text wordmark instead of the logo image, no handwritten signature image.
- Snapshot refresh rebuilds on every unsent attempt, not only after an extension and a definitive failure (same result, simpler; issue date kept).
- The WhatsApp letter copy still names the date (WhatsApp is #155). The expired-card-link flag key keeps the date for date-only plans.
- Strategy call date "today" comes from the page's business-zone date; the browser check uses it too.

## Deviations

- A parent session gets 401 (no session) from player/staff APIs rather than a uniform 403.
- Forgot password / new link for legacy (flow 1) and staff invited accounts keep today's behaviour (AC 9).
- An invited parent of a second child gets the standard set-password email, not a second letter; an active parent gets no email.
- A payer whose email equals the parent's gets no letter copy (the parent letter covers it).
- The on-hold rule now also stops Users > Resend invite for an on-hold new-flow player (409, reopen first).
- The e2e test checks the deployed portal; it was run against local only by hand.
