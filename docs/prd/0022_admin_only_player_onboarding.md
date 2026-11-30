# Plan: Admin-only player onboarding

Move onboarding into the signed-in Players page and remove the public onboarding route.

Status: implemented (23 Oct 2026), not yet deployed. Verified with typecheck, lint, 95 portal and 38 design-system tests, and in a signed-in browser (admin, staff, signed out; desktop and 390 px; light and dark).

1. **Players tabs.** Add two top-level tabs in order: **Player Management** (default) and **Onboarding Player**. Keep existing player lists, status tabs, filters, and actions inside Player Management. Show Onboarding Player only to admins; preserve selected tab in the URL.
2. **Move the form.** Reuse the existing onboarding form inside Onboarding Player with the portal shell. Remove `src/app/(public)/onboarding/page.tsx` and its public entry links; `/onboarding` must no longer serve an anonymous form. Remove unused public-layout/bot-check wiring only where no longer needed.
3. **Protect submission.** Require an active admin session with completed first-password change on onboarding APIs, including uploads/receipt access. Enforce authorization server-side, same-origin checks, validation, upload limits, and private storage; hiding the tab is insufficient.
4. **Preserve workflow.** Keep submitted details, receipt handling, and pending-review behavior. Record the submitting admin and submission time. Submission must not bypass Jaden's Player Approvals decision or automatically admit a player to Player Management.
5. **Verify and document.** Test signed-out/staff rejection, direct API calls, admin submission, tab deep links, existing player actions, and pending-review persistence. Check desktop/mobile and light/dark layouts; update onboarding documentation to reflect admin-only entry.

**Done when:** Admins onboard players from Players → Onboarding Player, public access is removed, unauthorized requests fail, and Player Management continues working.

Update (plan 0026): closers may also onboard, from the sidebar item **Onboarding** at `/onboarding`. `handleOnboarding` accepts an active admin or closer who has finished the first password change; staff and everyone else are still refused. The Players tab itself stays admin-only.

## As built

- **Players:** `players/page.tsx` passes `admin` and the section to `PlayersSections` (`src/components/players-sections.tsx`). Admins get the tabs Player Management (default) and Onboarding Player; the choice is `?section=onboarding` and each section stays mounted once opened. Staff see no top-level tabs and `?section=onboarding` shows them the list.
- **Public route:** `(public)` group, its layout and `TurnstileWidget` are deleted. `/onboarding` is now a redirect page inside `(app)` to `/players?section=onboarding`: signed-out visitors go to sign in, nobody gets an anonymous form. The design-system `PublicLayout` stays (stories and tests use it).
- **API:** `handleOnboarding` checks same-origin, then an active admin who has changed the default password (401 signed out or inactive, 403 staff or default password), before reading the body. Turnstile, the honeypot and the per-IP limit are gone; the limit is now 60 per admin per hour. The receipt route was already admin or approver only.
- **Record:** migration `0009_onboarding_submitted_by.sql` adds `submitted_by_user_id` and `submitted_by_email`; time is `submitted_at`. Player Approvals shows "Submitted <time> by <name>" (or "via the public form" for older rows). Submissions still land as `pending_review`, with no GHL call.
- **Copy:** player-facing wording became admin wording (labels, consent, validation messages, confirmation with "Onboard another player").
- **Not done:** `TURNSTILE_*` are no longer used, so they need not be set in production. Drafts still live in the browser's `localStorage` (player details on an admin's device); say if you want them dropped. The privacy wording is still a placeholder. Production needs migration 0009, which the deploy applies.
