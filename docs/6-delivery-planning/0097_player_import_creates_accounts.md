# Plan: Player import creates portal accounts

Status: built on `feat/0097-player_import_creates_accounts`, portal 0.3.89, not deployed.

Issue #94 (Lark notes, 12 Nov 2026). When a player is first imported from GHL, create their portal login: email = GHL contact email, password = the shared default (`Futxperform1234`), forced change at first sign-in. **Owner decision (Q1, 15 Nov 2026): no shared default password.** Imported players get a password-less `invited` account and the plan 0067 invite link mail; they set their own password at `/accept-invite`. Today an imported player has no login until the approval invite (plan 0067) or a staging-only provisioning call.

## Current state

- `apps/portal/src/server/player-import.ts` `applyImport`: seed and later imports; one `db.batch` of set-based JSON statements (`json_each`), 2 MB value guard (`APPLY_JSON_LIMIT`), then chunked GHL copies. Report: `added`, `refreshed`, `alreadyAdded`, `skipped`, `copied`.
- `player-import-email.ts` `applyEmailImport`: one contact, one batch.
- `player-sync.ts` `runSync`: nightly/cron add batch + chunked refresh.
- `staging-player-credentials.ts`: the account pattern: `account` row + `setPasswordStatement` + `player_account_contacts` + `onboarding_submissions.player_account_id` link + `audit_events`, in one batch; refuses an existing email (409) or contact link.
- `account-auth.ts`: staff invite = `status='invited'`, `must_change_password=1`, `DEFAULT_PASSWORD` hash; `sessionAllowed` lets an invited account in only while an `invitations` row is open (not accepted/revoked/expired). Change-password (`/change-password`, gated in `(app)/layout.tsx`) refuses the default and sets `active`.
- `player-invite.ts` (plan 0067): approval invite; `INSERT OR IGNORE` by email, then sets `invited`, `password_reset_required=1`, `must_change_password=0` and mails a link, never a password.
- `migrations/0027_player_account_contacts.sql`: one login per contact (unique `contact_id`).
- `default-password.ts`: `DEFAULT_PASSWORD` constant.
- Page `src/app/(app)/players/import/page.tsx`; API under `src/app/api/players/import/`.

## Scope

In: password-less account creation + 0067 invite mail on seed, later import and import by email; skip rules; report counts on `/players/import`; admin backfill / pending-invite button with dry run; audit; tests; docs.
Out: any shared/default password, `must_change_password`, nightly sync (`runSync`), changes to `/accept-invite`, the invite mail template or `INVITE_HOURS`, change-password UI, GHL writes, staff accounts, running anything in production (owner does it).

## Approach

Reuse check (0067): `issueInvitation(deps, account, {withPdf})` and `resendPlayerInvitation` are account-based; `/accept-invite` works off the token only. Only `inviteApprovedPlayer` needs a submission. So no change to 0067 code: a new contact-based caller is enough (small, in scope).

- New `src/server/player-accounts.ts`:
  - `accountStatements(database, rows, actor, now)`: set-based over a bound JSON list (`json_each`, as `applyImport`):
    1. `INSERT INTO account(id,name,email,emailVerified,role,status,password_reset_required,must_change_password)` = `(…,0,'player','invited',1,0)`, the exact shape `inviteApprovedPlayer` uses, for qualifying rows `WHERE NOT EXISTS` an account with that email (`COLLATE NOCASE`) and `NOT EXISTS` a `player_account_contacts` row for the contact. No credential row, no password, no hash. Existing accounts are never touched.
    2. `player_account_contacts` link for the accounts just created; `onboarding_submissions.player_account_id` set only where `ghl_contact_id` and lower email match and it is null (so a later 0067 approval sees `player_invite_already_handled` and does not mail twice).
    3. One `audit_events` row `players.accounts_created` with counts and contact ids (no emails).
  - `sendPendingInvites(deps, limit)`: picks **pending** accounts = `role='player'`, `status='invited'`, linked in `player_account_contacts`, and with **no `invitations` row at all**; for each calls 0067 `issueInvitation(deps, account, { withPdf: false })` sequentially, max `INVITE_BATCH = 25` per request. Returns `{ sent, refused, failed, notConfigured, remaining }`. An account that ever had an invitation (sent, failed, refused-and-revoked, expired) is never picked again: no double invite; those go through Users > Resend invite (0067).
  - Refused/not-configured: `issueInvitation` makes no invitation row then, so the account stays pending; to avoid re-trying a guard-refused address every run, the staging guard below keeps such accounts from being created at all.
- Qualifying row (Q4): valid email (zod), unique within the batch and among player contacts, no existing account of any role/status with that email, program status not Paused/Dropped. Others counted in `accountsSkipped` by reason (`no_email`, `invalid_email`, `shared_email`, `has_account`, `status`, `guard`).
- Staging guard (Q6): outside production and local, a row qualifies only if `mailAllowed(environment, testRecipients, email)` (lib/mail-guard.ts) is true; else `guard`. Mail itself still goes through the one mailer + guard.
- Wiring (Q2): `applyImport` appends `accountStatements` to its existing batch (rows and accounts commit together); if D1 statement/2 MB limits would be exceeded, run them as a second idempotent batch after the commit (the `NOT EXISTS` guards make reruns safe). Then `sendPendingInvites(deps, INVITE_BATCH)` once. `applyEmailImport` same for one contact. `runSync` unchanged.
- Admin button on `/players/import` (Q3/Q7), admin role only: `POST /api/players/import/accounts` with `{ dryRun: true }` returns counts only (would create, would skip by reason, pending invites); `{ dryRun: false }` runs `accountStatements` over existing `player_contacts` (backfill) and one `sendPendingInvites` batch, and reports `remaining`; the admin presses again until 0. Bounded per request (Worker CPU/subrequests, Resend rate limit).
- Report: `ApplyReport` gains `accountsCreated`, `accountsSkipped` (by reason), `invitesSent`, `invitesPending`. Shown under the result with design-system `Alert` / existing summary list (alert below the button).
- Expired/unused invite: 0067 rules unchanged (24 h, single use, revoked on failure, Resend invite in Users).
- Later 0067 approval: submission already linked, so no second mail; if not linked (no match), `inviteApprovedPlayer` finds the `invited` account and only sends when no live invitation is open (0067 behaviour). Keep; add test.
- Logs: event names and counts only.
- Tests (vitest, portal): create on seed, later import, email import; account has no credential row, `must_change_password=0`; skip existing email (any role, password unchanged); skip shared/invalid/no email; skip Paused/Dropped; staging guard skip; rerun creates 0 and sends 0; batch cap 25 leaves `remaining`, next run sends rest, none twice; failed send not re-picked; dry run writes nothing; non-admin 403; invite link accepts and sets password; 0067 approval after import sends no duplicate.
- Docs: PLAN_STATUS row, portal version bump, players import doc if present. No migration expected.

## Risks

- Bulk real mail to players/minors' families: owner-run only, after staging QA, dry-run count first; bounded batches; staging guard.
- Mail rate limits / Worker limits: 25 invites per request, sequential; rest reported as pending.
- Partial run (crash mid-batch): accounts exist without invitation and stay pending, so the next press finishes them; never double-sends because selection requires no invitation row.
- 24 h link expiry on a bulk mail: unused links expire per 0067; staff use Resend invite. Accepted.
- Imported player gets the link mail without the Welcome PDF (`withPdf: false`); a later approval does not resend. Accepted; PDF stays an approval feature.
- Same email on two contacts (parent, two kids): skip both, report.
- Hard to undo: audit holds contact ids; never-activated `invited` accounts can be removed by a script if needed.

## Todo

- [x] Decisions from To confirm
- [x] `player-accounts.ts` statements + skip rules
- [x] Wire into `applyImport`, `applyEmailImport` (not `runSync`); `sendPendingInvites` in batches of 25
- [x] Report counts in API and `/players/import`
- [x] Staging guard
- [x] Admin backfill / pending-invite button with dry run
- [x] Tests listed above; `pnpm run check`
- [x] Version bump, PLAN_STATUS, docs

## Acceptance

1. Seed or later import of a new player with a unique email: result shows "accounts created: 1, invites sent: 1"; the player receives the 0067 invite mail (link, no password); the link sets a password and they reach their player pages.
2. No account created by import has a password or `must_change_password=1`; no password appears in any mail, log or UI.
3. A contact whose email already has an account (player or staff, any status): skipped `has_account`; nothing about that account changes and no mail is sent.
4. No/invalid email, email shared by two contacts, or Paused/Dropped: no account; skipped with reason.
5. Import by email of a new contact creates one account and sends one invite.
6. Running the same import or the admin button again creates 0 accounts and sends 0 invites.
7. With more than 25 pending, one press sends 25 and shows the remaining count; repeated presses finish them; no account gets two invitations.
8. Admin button dry run shows counts and changes nothing; only admins can use it.
9. An unused invite expires after 24 h per 0067; Users > Resend invite sends a new link.
10. Approving that player later (0067) does not send a second invite.
11. On staging, a contact whose email the mail guard refuses gets no account (skipped `guard`).
12. Server logs show no email, token or link (local link print per 0067 excepted); no GHL write.

## Decisions

| # | Question | Choice | Reason |
|---|---|---|---|
| 1 | Password | (d) No password; 0067 invite link | Owner chose it (deviates from issue's `Futxperform1234`); no shared guessable password on minors' accounts. |
| 2 | Import paths | (a) Seed, later import, import by email; not nightly sync | Senior dev, owner's standing preference; sync stays unattended-safe with no bulk mail. |
| 3 | Backfill | (a) Admin button, dry-run count, human runs | Owner answer. |
| 4 | Skip rules | (a) Skip+report no/invalid/shared email, any existing account incl. staff, Paused/Dropped | Owner answer. |
| 5 | Tell players | (d) 0067 invite link mail, via one mailer + mail guard | Owner answer. |
| 6 | Staging | (a) Only mail-guard-allowed emails get accounts | Senior dev, owner's standing preference; keeps 0081. |
| 7 | Production run | (a) Owner runs after staging QA, chosen time, dry run first | Owner answer. |
| 8 | Default password storage | Moot | No default password (Q1). |

## To confirm

None; all decided.

## As built

- `apps/portal/src/server/player-accounts.ts`: `planAccounts` (skip rules, read only), `accountStatements` (set-based over one JSON list: account insert guarded by `NOT EXISTS` on email `COLLATE NOCASE` and on the contact link, link, submission link, one `players.accounts_created` audit with counts and contact ids), `sendPendingInvites` (0067 `issueInvitation`, `withPdf: false`, 25 per call), `accountsAfterImport`, `backfillAccounts`. No 0067 code changed, no migration.
- Wiring: the accounts run as a second idempotent batch right after the import commit (the plan's fallback), for the contacts that apply added only; a failure there never undoes the import and the report says `accountsError`. `applyEmailImport` only when the outcome is `added`. `runSync` unchanged.
- `ApplyReport` / email result gain `accountsCreated`, `accountsSkipped`, `invitesSent`, `invitesPending`; shown in the result alert.
- `POST /api/players/import/accounts` `{ dryRun }` (admins only, same origin) and the Player accounts card on `/players/import`: Check counts, Create accounts and send invites (confirm dialog).
- Skip `status` = D1 status `paused`. The portal has no Dropped status (only Onboarding, Active, Paused, Completed), so nothing else is skipped for status.
- A local run makes the invitation and prints the link (0067); it counts as `notSent`, not pending.
- Tests: `apps/portal/tests/player-accounts.test.ts` (7 tests).

## Retro

### Round 1

QA local 12/12 pass, no bugs; full portal suite 825 pass; staging 35 passed, 7 failed, 50 skipped, the same 7 old specs as earlier runs (none touch import or accounts).

- Near-miss: the issue asked for a shared default password; the owner chose 0067 invite links instead (Decision 1). Criteria and code follow the owner, but the issue text is stale. Carry forward: record owner deviations from the issue on the issue itself.
- Near-miss: Decision 4 named a "Dropped" status the portal does not have (only Onboarding, Active, Paused, Completed). Root cause: the plan took status names from the issue, not from D1. Carry forward: check status names against the schema while writing the plan.
- Local runs print the invite link instead of sending, so the result shows "Invites sent: 0" and counts the link as not sent. Expected, but criterion 6 reads as if mail goes out. Carry forward: name the local print case in criteria that count mail.
- Criteria 5, 7, 9, 10 and 11 passed via tests only (no GHL players, no throwaway staff login, no real mail locally). Real mail and the staging guard need the owner's staging run before production (Decision 7).

Fix list: No fixes needed. Minor: none. No deviation from scope.
