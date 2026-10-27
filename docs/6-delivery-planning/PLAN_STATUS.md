# Plan status

Last updated: 28 Oct 2026 (plan 0040 built, not committed: deploys are now local; plan 0039 deployed 28 Oct (commit 8612b1b, migration 0014 applied; approver emails off until MAIL_FROM is set); plan 0037 deployed 27 Oct (commit f0205b0, migration 0013 applied, backfill not run); plan 0038 built and deployed; plan 0034 deployed 27 Oct (commit 073e69b), first index pending; 26 Oct: deploy of 3e3a46d passed, which put 0027 and 0031 in prod; plan 0031 built; plan 0030 audit completed; plan 0027 built, not yet deployed; the closer-role deploy was the last one). Update the row here whenever a plan is implemented, and keep the plan's own `Status:` line in step.

**Status:** Done = built and checked as the plan describes. Partly = some of it built. Proposed = written, not built. Reference = a brief, checklist or progress log, not something to build.
**In prod:** the code is on `main` and was deployed: by the GitHub deploy workflow up to commit `8612b1b` (28 Oct 2026, its last successful run), and from plan 0040 on by `pnpm run deploy` on a developer machine (a push does not deploy). The local git tags `deployed/portal` and `deployed/search-engine` name the last deployed commit; `git log deployed/portal..HEAD` lists what is not live. "Not committed" means it exists only in the working tree.

| Plan | Status | In prod | What is left |
|---|---|---|---|
| 0001 Onboarding design-system extraction | Done | Yes | None |
| 0002 Portal admin QA progress | Reference | n/a | Provider email, wider accessibility and cross-browser checks |
| 0003 Portal admin build plan | Reference | n/a | Superseded by 0006 and 0007 (single player/guardian role dropped) |
| 0004 Six-week delivery timeline | Reference | n/a | CV workflow and advanced filters not started |
| 0005 Design-system React rebuild | Done | Yes | None |
| 0006 Replace Better Auth | Done | Yes | Retire legacy storage |
| 0007 Admin / Staff roles and hub access | Done | Yes | Closer role added by 0026 |
| 0008 Dashboard home and sidebar | Done | Yes | Dashboard figures are still sample data |
| 0009 Player portal management | Partly | Yes | Window and Partners edits; live-GHL check of writes |
| 0010 Settings: change password | Done | Yes | None |
| 0011 Reset user password to default | Done | Yes | None |
| 0012 Sign-in sessions | Done | Yes | None |
| 0013 Dashboard dark mode | Done | Yes | None |
| 0014 Reusable component brochure | Done | Yes | None |
| 0015 Floating table of contents | Done | Yes | None |
| 0016 Players: mark complete and pause | Done | Yes | Not yet run against a live GHL contact |
| 0017 Public onboarding form | Done | Yes | Form is now admin-only (0022); GHL parts replaced by 0018 and 0025 |
| 0018 Player Approvals | Done | Yes | Live-GHL check and the open questions in the plan |
| 0019 Post-onboarding sections | Proposed | No | Everything |
| 0020 Two-source portal tasks (brief) | Reference | n/a | None; produced 0021 |
| 0021 Two-source delivery checklist | Partly | Partly | About 4 subtasks complete; the rest partial, pending or blocked |
| 0022 Admin-only player onboarding | Done | Yes | Drafts still in browser storage; privacy wording is a placeholder |
| 0023 Admin approver setting | Done | Yes | Not checked in a signed-in browser |
| 0024 Closer Management workspace | Proposed | No | Everything; name and defaults to confirm (the Closers hub is no longer given to staff, see 0031) |
| 0025 Approval: update or create the GHL contact | Done | Yes | First real approval is the owner's check; its field mapping is superseded by 0027 |
| 0026 Closer role | Done | Yes | Closer flow checked locally by requests only (no screenshots, no full submission); confirm migration 0011 on prod |
| 0027 Email lookup and trimmed GHL save | Done | Yes | Browser QA done locally against a fake GHL (26 Oct): lookup, picks, Guardian fields, trimmed approval write. Not checked: visuals at 390 px and in dark mode (no screenshots), the real Parent Email field name, component tests for the form wiring; not deployed |
| 0028 Week 3: Player Management (groups, positions, filters, visa) | Proposed | No | Everything; definitions and GHL field names to confirm |
| 0029 Portal Construction sections 2 to 11 | Proposed | No | Everything; open decisions are listed per section |
| 0030 Audit of Portal Base section 1 (Asset Creation / Onboarding) | Done | n/a | Audit complete (2 done, 1 partial, 4 legacy only, 4 missing); Done items checked against a fake GHL, not live. Asset statuses to live in D1 (decided); 9 build todos remain, open: keep writing GHL tags for delivery automations, one-time import |
| 0031 Closer Dashboard (admin and Closer role only) | Done | No |  Browser check was DOM readings only (no screenshots, no dark mode); migration 0012 not yet seen on production data; commissions, installments, invoices not tracked |
| 0032 Hub access on every user's detail page | Done | Yes | Browser check was DOM readings only (no screenshots, no dark mode or 390 px) |
| 0033 Closer page with Players and Onboarding tabs | Done | Yes | Not checked in a browser (no screenshots, dark mode or 390 px) |
| 0034 Portal search engine (contact autocomplete from a D1 copy of GHL contacts, Hono Worker with seed endpoint and hourly Queue refresh) | Done | Yes | Built and tested with fakes (59 engine, 184 portal, 43 design-system tests) and a local wrangler dev run; deployed 27 Oct (all three jobs passed, migration applied, `secrets:upload` done). Still needed: the first seed (admin `POST /api/search/seed`) or the next hourly cron, and a look at the form in a browser. Not checked: live GHL paging, live queues/cron/service binding, the workflow on GitHub, the form in a browser |
| 0035 Playwright test in production: onboarding form and Closer flow | Done | n/a | Run once in production (desktop and mobile, light and dark): all pass except 3 closer-only checks that skip because the closer login in the root .env is the admin's; 9 gaps listed as fixme. One PWTest row is left in production until `pnpm e2e:cleanup` is approved |
| 0036 Design-system Item component and a clearer Approve player dialog | Done | Yes | Checked in Storybook (1280 and 390 px, light and dark); the real dialog needs the Player Approver to open it, so not seen in the portal; Reject and Request changes unchanged |
| 0037 `payments` table: double-entry ledger for the Payment Agreement Logic (Full, Split with 28-day second payment, Custom with admin approval), payment history and Add payment on Player Detail | Done | Yes | Built with the recommended option of each of the 6 decisions (the owner has not answered them); 212 portal tests pass (28 new); checked locally in a browser by DOM readings only; migration 0013 runs with the deploy; backfill needs the owner's go-ahead (local dry run only); `e2e/60-payments.spec.ts` needs `E2E_PAYMENTS=1` after deploy; dashboard columns (step 8) are a follow-up | Deployed 27 Oct (f0205b0): migration 0013 applied to production (both tables exist, 0 rows); the payments routes answer 401 signed out. Production backfill dry run: 1 submission would be posted, 1 skipped (no currency or total price); `--yes` waits for the owner's go-ahead, so existing rows show an empty ledger until then.
| 0038 Approved Players: move Players under Player Approvals in the sidebar and rename it (menu, page title, breadcrumb; page `/approved-players`, `/players` redirects; API `/api/approved-players`) | Done | Yes | Tests, typecheck, lint and `next build` pass; Playwright specs run in production after the deploy (menu order, page, redirect, closer refused) and pass; the list is GHL Customers, not only portal-approved players (caveat in the plan) |
| 0039 Closer submission and admin approval (button wording, duplicate check, notification, dashboard columns, payment verification at approval) | Done | Yes | Built 27 Oct 2026, not committed or deployed: portal 234 tests (22 new), design system 53, typecheck, lint and build pass; migration 0014 (payment tick on decisions, duplicate-check index); **the approvers' email sends nothing until `MAIL_FROM` is set to a Resend-verified sender, and there was no existing Resend helper to reuse**; the UI and `e2e/70-approval.spec.ts` (`E2E_APPROVAL=1` after deploy) were not run in a browser; bell list not built | Deployed 28 Oct (8612b1b): migration 0014 applied, health ready; the approver email sends nothing until `MAIL_FROM` is set; audit passed with 4 low findings open (lost-race correction ledger, parallel emails, dialog note, ConfirmationPanel default text).
| 0040 Run the deploy pipeline locally and remove GitHub Actions (pre-push `pnpm test` hook, `pnpm run deploy` script, deploy tags) | Cancelled | No (local script) | Built 28 Oct 2026 with the recommended option of all 4 decisions, not committed: `scripts/deploy.ts` (+ `--dry-run`, `--all`), `.githooks/pre-push`, tags `deployed/portal` and `deployed/search-engine` at `8612b1b` (local), workflow deleted in the working tree (the removal takes effect when this is pushed), root `pnpm test` also runs design-system and script tests (portal 234, engine 59, design system 53, scripts 56). **No real deploy has been run** (dry runs and fakes only). Plain `pnpm deploy` is a pnpm built-in: use `pnpm run deploy`. Owner: delete the 2 GitHub secrets after the push, push the tags, say when to run the first real deploy | Audit 28 Oct: FAIL (1 High: a local portal build would bundle gitignored plaintext env files into the Worker; 1 Medium: a declined migration prompt still deploys); fix both before the first real deploy; see the audit report in the plan.
| 0041 CI local before push, GitHub Actions only deploys (pre-push `pnpm run check`, workflow without typecheck, lint and test, build before migrations) | Done | Yes | Built 28 Oct, not committed: `.githooks/pre-push` + `pnpm run check` (48 s, 346 tests), workflow is CD only, build before migrations; hook tested with a fake pnpm, not through a real push; replaces the cancelled 0040 | Pushed 28 Oct (784078d): the hook ran `pnpm run check` before the push (47 s) and the CD-only workflow succeeded (engine job 41 s, portal job 80 s, health ready); earlier run of 8612b1b took 70 s and 378 s.

Progress logs kept alongside the plans: `BROCHURE_PROGRESS.md` (0014), `SNOW_UI_PROGRESS.md` (reusable chart, card and dashboard components), `STORYBOOK_PROGRESS.md` (Storybook for the design system, done), `0015_floating_toc_progress.md` (0015).

Also shipped without a numbered plan: Players, Player Approvals and Partners are admin-only now that the Player Management and Affiliates hubs are gone (`893867e`), and the players list retries once and never shows a platform error page (`37d9520`).
