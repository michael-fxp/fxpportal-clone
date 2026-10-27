# Plan: Playwright test in production for the Onboarding form and the Closer flow

Tests the scenario from [Portal Construction](https://docs.google.com/document/d/1m0I15Zif4G3VDHY-NGladEHJVCTADUEoP23UuIm7uWk/edit?tab=t.0), section 1 (Onboarding Form) and "Portal Update: Closer Registration & Player Onboarding Workflow" (Closer tab, dashboard, registration form, GHL search and autofill), against `https://portal-production.futxperform1.workers.dev` as the test closer (Christian P Closer) and, optionally, an admin. Built on `0026` (closer role), `0031`/`0033` (Closer Dashboard, tabs), `0027` and `0034` (contact suggestions).

Status: built (27 Oct 2026). Decisions made the same day (see **Decisions**); see **As built** at the end for the first production run and what is still open. Playwright lives in `apps/portal` (`playwright.config.ts`, `e2e/`).

**Production rules.** The test writes real rows, so it is run by hand, never by CI or a schedule.
- It only **submits**: the submission lands in Player Approvals as Pending. It never approves, rejects or requests changes, because approval writes the contact to the **live GHL account**.
- Every record is recognizable: first name `PWTest`, last name = run id, email `chpecson+pwtest-<runid>@gmail.com`. No real player's data is used.
- Credentials come from the git-ignored root `.env` (plaintext, never committed): the admin pair `FUTXPERFORM_PORTAL_EMAIL` and `FUTXPERFORM_PORTAL_PASSWORD` already there, plus `FUTXPERFORM_CLOSER_EMAIL` and `FUTXPERFORM_CLOSER_PASSWORD` for the test closer, and optional `FUTXPERFORM_PORTAL_URL`; the config loads that file, so nothing is committed. Traces and videos are off for the sign-in step (they would record the password); failures keep screenshots only.
- Cleanup is a script (`wrangler d1 execute ... --remote` plus the R2 receipts for those ids) that lists and then deletes submissions whose `player_email` starts `chpecson+pwtest-`. The tests never delete anything; the script runs only after you say so in chat.

## What each requirement becomes

| Requirement | Test | Expected today |
|---|---|---|
| Closer has own login; Closer tab for closers and admins only | Sign in as the closer, land on `/closers`; nav shows Closers and Settings only; `/users`, `/players` and `/player-approvals` refuse; signed-out API calls answer 401 | Pass |
| Dashboard columns and tabs | Players and Onboarding tabs; columns Player Name, Program, Total Price, Amount Paid, Remaining Balance, Registration Status, Actions; status tabs and counts | Pass; Next Payment Due and Invoice Status are "not tracked yet" |
| Closers see only their own players | Table has no Closer column; tab total equals `/api/closers/players` total; another closer's player id answers 404 | Pass |
| "Add New Player" button opens the registration form | Click the icon button (label "Add New Player"); the Onboarding tab opens | Pass |
| Required: first name, last name, WhatsApp (with country code), email, program | Press Submit for Admin Approval (called Submit until plan `0039`) with the form empty: every required field shows an inline error and focus moves to the first | Pass |
| "Player or Guardian?" and the matching email fields | Choose Player: only the player's email; choose Guardian: Parent Email appears and is required | Pass |
| GHL search and autofill | Type 2+ letters in first name or email; after the 1 second pause suggestions appear; nothing is filled until one is picked; a pick fills first name, last name and email | Pass (index from `0034`); uses a known contact prefix from `FUTXPERFORM_KNOWN_CONTACT_PREFIX` |
| Submit for Admin Approval, then track status | Fill with test data, attach a small PNG receipt, tick consent: confirmation with a reference; the row appears on Players as Pending Approval (Pending until plan `0039`) with program, total, paid and remaining balance; the player page shows the summary and no receipt link | Pass |
| Admin sees all closers' records | As admin (`FUTXPERFORM_PORTAL_EMAIL`): the new row is in the Closers table (Closer column and filter) and in Player Approvals as Pending Approval; the test stops there | Pass |
| Details added or updated in GHL on submit | **Not testable here**: by decision (`0022`, `0027`) GHL is written at approval only. Covered by unit tests with a fake GHL; a real check needs one owner-approved approval of a `PWTest` contact | Out of scope |

**Known gaps from the scenario** are written as `test.fixme` with the requirement as the title, so they show up in the report without failing it: Next Payment Due and Invoice Status values, commissions, "Create New Player" choice in the dropdown, duplicate check against existing portal records (built in plan `0039`, tested in `e2e/70-approval.spec.ts`), masked email or phone to tell similar names apart, saving the selected GHL Contact ID on the submission, "Edit Pending Submission" (only returned submissions can be corrected today), and Registration Status "Rejected" wording (today Pending, Approved, Changes requested, Rejected).

## Todo

- [x] **Decided** (see **Decisions**).
- [ ] Owner signs in as the test closer once, changes the default password, and adds `FUTXPERFORM_CLOSER_EMAIL` and `FUTXPERFORM_CLOSER_PASSWORD` to the root `.env`.
- [x] Add `@playwright/test` to `apps/portal`, `playwright.config.ts` (`baseURL` from `FUTXPERFORM_PORTAL_URL`, loading the root `.env`, one worker, no retries, screenshots on failure, trace off), and `e2e/` with a `setup` project that signs in and saves `storageState` (never committed).
- [x] Add a small PNG receipt fixture and a helper that makes the run id and the test identity.
- [x] Write the specs from the table: access, dashboard, add-player flow, validation, player/guardian, autofill, submit and track, admin (skipped if the admin variables are missing).
- [x] Add the `test.fixme` cases for the known gaps.
- [x] Add `e2e:prod` and `e2e:cleanup` scripts (cleanup prints the matching ids and asks before deleting; run only on your word) and a README section: how to run, what it writes, how to clean up.
- [x] Run at 1280 px and at 390 px, light and dark (read-only specs in every combination; the submission once, at 1280 px light). Screenshots are kept for failures only (`e2e/artifacts`, git-ignored). **Cleanup not run yet: waiting for your word.**
- [x] Update `PLAN_STATUS.md`, the README and this plan's results.

**Done when:** one run against production passes the whole table above (fixme cases reported, not failing), leaves only `PWTest` submissions in Pending, and the cleanup removes them.

## Decisions

| Question | Decision | Why |
|---|---|---|
| Admin credentials | `FUTXPERFORM_PORTAL_EMAIL` and `FUTXPERFORM_PORTAL_PASSWORD` from the root `.env` | Already in the git-ignored file; the admin spec only reads |
| Closer credentials | The existing test closer (Christian P Closer); the owner changes the default password once and adds `FUTXPERFORM_CLOSER_EMAIL` and `FUTXPERFORM_CLOSER_PASSWORD` to the root `.env` | Tests the real closer account and its isolation; no other account is touched |
| Prove the GHL write | No: submit only, stop at Pending | Nothing is written to live GHL; the write stays covered by unit tests with a fake GHL, and only the Player Approver can decide anyway |
| Cleanup | I run `e2e:cleanup` after you say so | Deleting production rows stays a deliberate step, with the ids listed first |

## To confirm

- Nothing open except the closer's password: add the two closer variables to the root `.env` once the default password is changed.

## As built

- **Where:** `apps/portal/playwright.config.ts` and `apps/portal/e2e/`: `auth.setup.ts` (signs in once per role, saves the sessions in `e2e/.auth`, git-ignored), `10-access`, `20-dashboard`, `30-onboarding-form`, `35-suggestions`, `40-submit`, `50-admin`, `90-gaps` (9 `test.fixme`), and `support/` (root `.env` loader, accounts, test identity, form helpers). Scripts: `pnpm e2e:prod` and `pnpm e2e:cleanup` (`--dry-run`, `--yes`). Typecheck and lint cover `e2e/`.
- **Run:** `pnpm e2e:prod` from `apps/portal` (`--project=desktop` or `--project=mobile`; `E2E_SCHEME=dark` for dark mode). Projects: `desktop` 1280 px, `mobile` 390 px (read-only: no submission and no admin check of it).
- **Closer login:** the `FUTXPERFORM_CLOSER_*` values in the root `.env` currently hold the **admin's** email and password. The setup reads the role from the account menu, reports it, and does not use them as a closer, so the three closer-only checks (landing page and menu, admin pages refused, own rows only) **skip**. The form specs run as the admin instead. Put the real test closer's details (`chpecson+closer@gmail.com`) in those two variables to run them.
- **Sign-in limit:** the portal allows 10 sign-in attempts per email in 15 minutes. The setup reuses a session younger than 20 minutes (`E2E_FRESH_LOGIN=1` forces a sign-in) and does not sign the same account in twice.
- **First production run (27 Oct 2026):** desktop light and dark and mobile light and dark: signed-out API and page checks, dashboard (tabs, columns, counts agree with the API, Closer column and filter for the admin, Add New Player, old `/onboarding` address), empty-submit errors, Player/Guardian fields, the three Program options, suggestions from first name, last name and email (nothing filled until a pick) all pass. The submission (one `PWTest` row as the admin, Pending, `USD 1,200` total, `USD 500` paid, `USD 700` remaining), its player page without a receipt link, and the admin's views of it (Closers table, Player Approvals) pass.
- **Left in production:** one Pending submission, `chpecson+pwtest-6ae05a01@gmail.com`, plus its receipt. Remove it with `pnpm e2e:cleanup` after you say so.
- **Not covered:** the GHL write (by decision), the three closer-only checks until the closer login is set, and the 9 gaps above. Real contacts appear in the suggestion test, so it keeps no screenshots.
