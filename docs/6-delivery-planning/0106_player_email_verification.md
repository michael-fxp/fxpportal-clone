# Plan: Player email verification at sign-up

Status: Built, not deployed (17 Nov 2026, portal 0.3.104). To confirm answered by the Senior Developer; the owner said build now, so Jaden's open question (see Decisions) does not block.

The client (Jaden) asks for a check of the player's email when the player signs up. The portal sends a one-time code to the email. The registration cannot continue until someone enters the correct code. A wrong email gets no code, so the portal asks for the email again. This stops the case where a mistyped email blocks all later mail (payment link, login invitation).

## Problem

- The player never types their own email in the portal. A closer or an admin types it on the Onboard Player form.
- Nothing checks that the address works. The first email to that address is the payment link (or, for a player who paid in full, the login invitation after approval).
- When the email is wrong, that first email goes to nobody or to a stranger. Nobody sees an error. The player waits, and the closer does not know why.
- The fix must catch the wrong email at the moment the closer enters it, not days later.

## Current state

Where "sign-up" happens for a player today (all files on `origin/main`, under `apps/portal/`):

1. **Onboard Player form** (`src/app/(app)/onboarding/page.tsx`, `src/components/onboarding-form.tsx`). Signed-in admin or closer only. The player email is `playerEmail` (an `EmailLookupField`, line ~163). With respondent "Guardian", a `guardianEmail` is also entered. There is no public player form now (the old public form from 0007 is gone; only its rows remain).
2. **Save** (`src/app/api/onboarding/route.ts` -> `src/server/onboarding.ts` `handleOnboarding`). Rate limit `withinRateLimit` (60 per hour per account, table `auth_rate_limits`). Duplicate check `findDuplicate` on `lower(player_email)`. Inserts `onboarding_submissions` as `awaiting_payment`, or `pending_review` when paid in full (approvers emailed). No GHL call on save. A correction (`from`, status `changes_requested`) is a new row and can change the email.
3. **Payment link** (`src/server/payment-links.ts` `issuePaymentLink`, `src/lib/payment-link.ts`). Sent by the closer or an admin to `player_email` (never the guardian email). 24-hour, one-time token. Player uploads a receipt at `/pay/<token>` (`src/app/(auth)/pay/[token]/page.tsx`, `src/app/api/pay/[token]/route.ts`). This is the first time the player touches the portal.
4. **Approval** -> `inviteApprovedPlayer` (`src/server/player-approvals-runtime.ts`, `src/server/player-invite.ts`, `src/lib/player-invite-mail.ts`, 24-hour link) -> `/accept-invite` sets the password.
5. **Better Auth** (`src/server/better-auth.ts`): email and password only, sign-up off, library rate limiter off, library mail callbacks off. No email OTP or magic link plugin is on. The portal keeps its own throttles (`src/server/account-auth.ts`, `auth_rate_limits`).
6. **Mail guard** (`src/lib/mail-guard.ts` `mailAllowed`): outside production only `delivered@resend.dev`, its `delivered+label@resend.dev` forms, and on staging the owner's `chpecson+label@gmail.com`. Subject prefix `[staging]`/`[local]`. All mail goes through Resend via the one mailer (`approvalMailer`). A local payment-link send returns the link in the response instead of email.

So the wrong email is entered at step 1 and found (if ever) after step 3.

## Scope

In:
- A "Send code" action next to the player email on the Onboard Player form, a code email, a code field, and a server check that the saved player email was verified.
- New table for codes, new migration.
- The same check on a correction when the email changes.
- A "Email verified" mark on the registration (approval review and player page).
- Tests (unit, route, e2e), user manual page update, PLAN_STATUS.

Out:
- Verification of the guardian email (no mail goes to it today). Possible later plan.
- Better Auth email OTP or magic link plugins (the code is for a registration, not a sign-in; see Approach).
- Changes to the payment link, `/pay`, approval or `/accept-invite` flows, except the "verified" mark.
- SMS or WhatsApp codes.
- Any GHL change.

## Approach

Recommended design (option 1A, 2A, 3A, 4A below). The names are proposals.

### Flow (closer or admin on the form, player on the phone or in person)

1. The closer types the player email and clicks **Send code** (DS `Button`, under the field; notices under the button, per the alerts rule).
2. The portal emails a 6-digit code to that address: "Your FutXPerform code is 123456. It expires in 10 minutes. Give it only to your FutXPerform contact."
3. The player reads the code to the closer. The closer types it in **Verification code** (DS `Input`, `inputMode="numeric"`, `autoComplete="one-time-code"`) and clicks **Verify**.
4. Correct: the field shows "Email verified" (DS `Icon` `check-circle`) and the email field locks. **Change email** unlocks it and clears the verification.
5. Submit is disabled until verified (form hint: "Verify the player's email before you submit"). The server checks again.

If the email is wrong, no code arrives. The form text says: "No code? Check the address with the player, then use Change email or Resend code."

### Routes

- `POST /api/onboarding/email-code` `{ email }`. Signed-in active admin or closer, `requireSameOrigin`. Makes a code, stores its hash, emails it. Answers `{ id, resendAfter, expiresAt }`. Local run: also answers `{ code }` (never logged), same as the payment link.
- `POST /api/onboarding/email-code/verify` `{ id, code }`. Same actor only. Answers `{ verified: true, token }` or a plain error.
- `POST /api/onboarding` gets a new field `emailVerification` (the token). `handleOnboarding` refuses with 422 "Verify the player's email first." unless the token matches a verified row of the same actor, the same email (lower-cased), not expired (60 minutes after verify) and not used. The insert and the "used" mark go in one batch.

### Data model

Migration `0033_email_verifications.sql` (additive):

```
CREATE TABLE email_verifications (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,                -- lower-cased
  purpose TEXT NOT NULL,              -- 'onboarding'
  actor_user_id TEXT NOT NULL,
  code_hash TEXT NOT NULL,            -- HMAC-SHA256(secret, id || code)
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  verified_at TEXT,
  token_hash TEXT,                    -- hash of the token given after verify
  used_at TEXT,
  used_by_submission_id TEXT
);
CREATE INDEX idx_email_verifications_email ON email_verifications(email, created_at DESC);
ALTER TABLE onboarding_submissions ADD COLUMN player_email_verified_at TEXT;
```

Rows older than 7 days are deleted on each send (same pattern as `auth_rate_limits`).

### Security

- Code: 6 digits from `crypto.getRandomValues`, no modulo bias. Expires in 10 minutes. A new send makes the older open code for that email and actor invalid.
- Store only the HMAC of the code (key: `BETTER_AUTH_SECRET`, or a new `EMAIL_CODE_SECRET`; see Risks). Compare in constant time. Never log the code, the email or the token.
- 5 wrong attempts kill the code ("Too many wrong codes. Send a new code.").
- Resend cooldown 60 seconds per email. Limits with `withinRateLimit` (`auth_rate_limits`): 5 sends per email per hour, 30 sends per actor per hour, 30 verify attempts per actor per hour. Answer 429 with `retry-after`.
- No email enumeration: only signed-in staff can call the routes, and the send answer is the same for a known or unknown address. The duplicate-registration check stays where it is (on save), unchanged.
- Abuse and cost: sends are only from signed-in staff, capped as above, so the Resend volume stays small (free plan limit is 100 a day; expect under 20 a day).
- The verify token is single-use, tied to the actor and the email, and has a 60-minute life.

### Mail guard, staging and local

- The code email goes through the one mailer, so `mailAllowed` applies. On staging only the Resend test addresses and the owner's labelled Gmail aliases get a code; any other address answers 422 with `mailRefusalMessage` and makes no row. Subject gets `[staging]`.
- On `delivered@resend.dev` nobody can read the code. So staging QA uses the owner's `chpecson+label@gmail.com`, or the e2e uses a test-only read of the code (local run returns the code in the response).
- Local: no mail; the code comes back in the response and shows under the field as "Local run: code 123456".

### GHL impact

None. Saving a registration makes no GHL call today, and this plan adds none. On staging nothing is written to GHL.

### Code and docs to touch

- `src/server/email-verification.ts` (new): send, verify, consume. Pure parts unit-tested.
- `src/lib/email-code-mail.ts` (new): the mail, built with `email-layout.ts`.
- `src/app/api/onboarding/email-code/route.ts`, `.../verify/route.ts` (new).
- `src/server/onboarding.ts`: token check and consume in the insert batch; set `player_email_verified_at`.
- `src/components/onboarding-form.tsx`: Send code, code field, verified state, Change email; submit gating. DS parts only (`Button`, `Input`, `FormField`, `Icon`, `Alert`). Add icons to `icons.tsx` if missing.
- Approval review and player page: "Email verified" or "Email not verified" badge (DS `Badge`).
- `docs` user manual onboarding page and screenshot; portal version bump.

### UX states

| State | What the closer sees |
|---|---|
| Not sent | Send code (enabled when the email is valid) |
| Sending | Button loading |
| Sent | "Code sent to p***@example.com. It expires in 10 minutes." Code field and Verify. "Resend code in 60s" countdown. |
| Wrong code | "That code is not correct. 4 tries left." |
| Too many tries | "Too many wrong codes. Send a new code." |
| Expired | "This code has expired. Send a new code." |
| Rate limited | "Too many codes for this email. Try again later." |
| Mail refused (staging) | the guard message |
| Send failed | "The code could not be sent. Check the address and try again." |
| Verified | "Email verified", field locked, Change email link |
| Email changed | Verification cleared, back to Not sent |

## Tests

- Unit: code generation (6 digits, range), hash and compare, expiry, attempt limit, cooldown, rate limits, token single-use, different actor refused, different email refused.
- Route: send (200, 401, 403 player role, 422 guard, 429), verify (right, wrong, expired, dead), onboarding save without token 422, with token 200, token reuse 422, correction with a changed email needs a new token, correction with the same email still needs a token (see Q3).
- Migration test against the schema (`tests/better-auth-regression.test.ts` style).
- e2e `30-onboarding-form.spec.ts`: local run, send code, read code from the response, wrong code, right code, submit. Submit stays disabled before verify.
- Existing onboarding tests updated to verify first.

## Risks

- **Player not reachable live.** The closer types the email when the player is not on the call. Mitigation: Q1 option B (player self-verifies on `/pay`) or keep the code valid for longer. Ask Jaden how closers work.
- **Code lands in spam.** Mitigation: plain short mail from the same sender as the payment link; "Check spam" in the Sent state.
- **Code shared with the wrong person.** The mail says to give it only to the FutXPerform contact. The code only proves the address; it gives no sign-in.
- **Secret reuse.** Using `BETTER_AUTH_SECRET` for the HMAC couples two features. A new secret needs a deploy step on staging and production (human gate). Recommendation: derive a sub-key from `BETTER_AUTH_SECRET` with HKDF and a fixed label, so no new secret is needed.
- **Staging QA cannot read `delivered@resend.dev`.** Use the owner's labelled Gmail alias.
- **Slower onboarding.** About 30 seconds more per player.

## Todo

- [x] Migration `0033_email_verifications.sql`
- [x] `email-verification.ts` with unit tests
- [x] `email-code-mail.ts`
- [x] Send and verify routes with route tests
- [x] Token check in `handleOnboarding`; `player_email_verified_at`
- [x] Form UI and states
- [x] "Email verified" badge on approval review and player page
- [x] e2e update
- [x] Manual page, portal version, PLAN_STATUS
- [x] `pnpm run check` (QA on local and staging with the owner alias still to do)

## Acceptance

1. On the Onboard Player form, Submit is disabled until the player email is verified; the hint says so.
2. Send code with a valid email shows "Code sent", a code field and a 60-second resend countdown. Resend is disabled during the countdown.
3. On staging, Send code to `chpecson+qa@gmail.com` delivers a `[staging]` email with a 6-digit code within one minute.
4. On staging, Send code to any other address shows the guard message and no email goes.
5. A wrong code shows "That code is not correct" with the tries left. After 5 wrong codes the code is dead and the form asks for a new one.
6. A code older than 10 minutes shows "This code has expired".
7. The right code shows "Email verified" and locks the email field. Change email clears it and Submit is disabled again.
8. A registration submitted after verification saves as before (Awaiting payment or Pending Approval), and the approval review shows "Email verified".
9. A direct POST to `/api/onboarding` without a valid token is refused with 422 and saves nothing. The same token cannot save a second registration.
10. A correction that changes the player email needs a new verification.
11. A player account cannot call the code routes (403). A signed-out request gets 401.
12. The 6th code for one email within an hour is refused with "Too many codes".
13. No code, email address or token appears in the Worker logs.
14. Nothing is written to GHL by these steps on staging.
15. Existing registrations still show and work; they show "Email not verified" (or nothing, per Q4).

## Rollout

1. Migration on local, then staging (`wrangler d1 migrations apply`).
2. Deploy to staging (human gate). QA with the owner's alias.
3. Tell closers (short note and manual page) before production.
4. Production deploy and migration (owner only). No feature flag needed; if mail is down, closers cannot submit, so keep the admin override in Q3 in mind.

## To confirm

**Q1. Where does the verification happen?** (header: "Verify where")
- A. On the Onboard Player form: the portal emails a code to the player, the player reads it to the closer, the closer types it in. Catches a wrong email at the moment it is typed. (Recommended)
- B. On the payment link page: the player confirms a code before the receipt upload. Too late: a wrong email never gets the payment link.
- C. At activation (`/accept-invite`): the player proves the email when setting the password. Too late: a wrong email never gets the invitation.
- D. A confirm link: the form sends a "Confirm this is your email" link; the registration waits until the player clicks it. No live call needed, but the closer finds out later.

**Q2. Code, magic link, or both?** (header: "Code or link")
- A. 6-digit code only, typed by the closer. Works on a call; simple. (Recommended)
- B. Confirm link only. The player clicks; the form updates. Needs the player at an inbox; the closer waits or comes back.
- C. Both in one email: code for a live call, link for later. More states and tests.
- D. Better Auth email OTP plugin. Built for sign-in, not for a staff form; turns on library mail and parts we keep off.

**Q3. What waits until the email is verified?** (header: "Blocks what")
- A. Saving the registration: Submit stays disabled, and the server refuses an unverified save. Nothing goes on with a bad email. (Recommended)
- B. Sending the payment link: the registration saves, but the payment link and approval wait for verification.
- C. Approval only: the approver sees "Email not verified" and cannot approve.
- D. Nothing blocks: a warning badge only.

**Q4. Existing registrations and players with no verification?** (header: "Old players")
- A. No backfill: old rows stay "not verified" and nothing changes for them; the badge shows only on new rows. (Recommended)
- B. Mark all old rows as verified when the payment link was sent and the receipt came back (proof the address works).
- C. Mark old rows "Email not verified" and let a closer or admin send a code from the player page.
- D. Ask all unactivated players to verify by email now.

## Decisions (Senior Developer, 17 Nov 2026)

| Q | Answer | Reason |
|---|---|---|
| Q1 Verify where | **A. Onboard Player form** | Only option that catches a wrong email when it is typed. B and C come after the first email, so a wrong address never reaches them. D tells the closer too late. |
| Q2 Code or link | **A. 6-digit code only** | Fits a live call. One state machine, fewer tests. Better Auth OTP (D) turns on library mail that we keep off. |
| Q3 Blocks what | **A. Saving the registration** | Client wants nothing to continue with a bad email. The server check stops a bypass of the disabled button. |
| Q4 Old players | **A. No backfill** | Old rows already got mail or failed in the past; changing them is out of scope. A send-code action on the player page (C) can be a later plan. |

Open question for Jaden (no build until answered): is the player always on the call or in person when a closer fills in the form? If no, change Q2 to C (code and confirm link in one email) so the closer can save a draft and the player confirms later. The rest of the plan stays the same.

Next: when Jaden answers, set status to Approved and build with `/fxp-full-stop`.
