# Auth shell

Every signed-out screen of the portal is one shell (`AuthLayout` in the design system): the owner's photo and statement on the left and the brand, the card and the footer on the right from 1000 px of width, and a masthead, a 240 px photo band, the card and the footer under it. The screens are sign in, forgot password, set new password, set your password (invitation), change password, the three steps of activation (`/launch`) and the expired-or-used link. Each shows its answer (notice) directly under the action that asked, and what is wrong with a field on the field.

## Sub-features

- `auth-shell` the shared structure on every screen: the brand link `FUTXPERFORM`, the photo, the card as `main` (named for screen readers), the statement "Your pathway starts here." with Match Reels, Club Opportunities and Team Support, and the footer (Privacy Policy and the year). One `h1`: the card's title. No light/dark switch, dark only.
- `auth-signin` `/login`: Email address, Password with `Forgot password?` in its row, `Sign in`, "Or", `Send me a new link`. Empty fields give "Enter your email." and "Enter your password." on the fields. A wrong password is an alert "Couldn’t sign you in" under `Sign in`. `Send me a new link` posts the Email field: empty gives "Enter your email first." on Email, otherwise a status "If that login exists, a new link is on its way." under its own button.
- `auth-forgot` `/reset-password` with no token: Email address and `Send reset link`; the answer is a status "If that login exists, a reset link has been sent."
- `auth-reset` `/reset-password?token=…`: New password, Confirm password, `Set new password`. A short password or a mismatch is a field error; a refused or used token is an alert under the button.
- `auth-invite` `/accept-invite?token=…`: the card title is "<First name>, welcome to FUTXPERFORM", `Set password`. A new player or a parent of a player under 18 also has a Privacy Policy tick (issue #791): "I have read and agree to the Privacy Policy." (player 18 or over), "I am the player’s parent or guardian. …" (player under 18, or no date of birth) or "I am the parent or guardian. …" (parent login). `Set password` without it is a field error under the tick. A parent's invite with no linked player (removed, or the player is disabled) shows "This link is not connected to a player yet." and no form. Staff and partner invites and reset links have no tick; an invite link opened on `/reset-password?token=…` has it. Each tick is a row in `account_consents`. A used link answers "Invalid or expired link" under the button and opens `Send me a new link` below it.
- `auth-expired` `/accept-invite` with a dead token: the title "Link expired", the alert "Invalid or expired link", then Email for a new link and `Send me a new link`.
- `auth-change` `/change-password` for an account that must change its starting password (the one generated at its invite or reset, issue #900): `Save password`.
- `auth-launch` `/launch` (launch mode Pilot or Everyone): email → 6-digit code → password; "Send me a new code" waits 60 seconds; a wrong code is an alert under `Verify`.
- `auth-states` the states each screen can show: idle, busy (the button says what it is doing and is `aria-busy`), field error, server error, rate limited ("Too many attempts. Try again in 15 minutes."), link sent, link expired, offline ("You are offline. Check your connection and try again.").
- `auth-widths` the shell at 1440, 1280, 1024, 768, 390 and 320 px.

## How to get to it (user POV)

- Open any portal URL while signed out, or `/login`. The set-password link in a player's email opens `/accept-invite`; the reset email opens `/reset-password?token=…`; `/launch` is the activation page for imported players.
- `/change-password` shows after the first sign-in of an account that still has its starting password.
- Under 1000 px (a phone, a narrow window) the photo is a band under the brand and the statement is not shown.

## Driving it with Playwright

Preconditions:

- Baseline (README). Local: `launch.mjs` printed READY, then `pnpm --filter @fxp/portal verify:auth-seed` ran. It sets the launch mode to everyone, adds the player `auth-visual-change@example.test` that must change its password, and an open invite link `/accept-invite?token=` + `ab` × 32 for "Marcus Visual" (all made up, in the local D1 only, and it clears the local sign-in limits).
- Staging: `https://portal-staging.futxperform1.workers.dev`, read-only. The invite, change-password and launch steps need the seeded rows, so they do not run there. Staging holds the previous build until this change is deployed.

- **Whole walk (all sub-features).** `mise exec node@22.13.0 -- node .agent/skills/verify/walks/auth-shell.mjs` (`--target staging` for staging). It opens every screen at 390 and 1280 at 2x, takes the empty-field and real-server states, writes `<screen>-<state>-<width>.png` (2x), `.aria.txt` and `.log.json`, and prints one PASS or FAIL line per check. Local: 100 checks.
- **Privacy Policy tick (auth-invite).** `mise exec node@22.13.0 -- node .agent/skills/verify/walks/set-password-consent.mjs`, local only. It seeds its own `verify-791-*` accounts and links (safe to run again), sets the password as an adult player, a player under 18, a parent, a staff member, a partner and a reset, opens a parent's link with no player, and reads `account_consents` back.
- **Sign in (auth-signin).** `s.page.goto("/login")`, wait for hydration, click `getByRole("button", { name: "Sign in", exact: true })` empty, then fill `getByLabel("Email address")` and `getByLabel("Password", { exact: true })` with a wrong password: `getByRole("alert")` holds "Couldn’t sign you in", and its previous sibling is the `Sign in` button. `Send me a new link` is a button with a `status` right after it.
- **Field errors (auth-reset, auth-change).** Fill `getByLabel("New password", { exact: true })` and `getByLabel("Confirm password", { exact: true })` (on `/change-password` the second is "Confirm new password") with different values: the input has `aria-invalid="true"` and `aria-describedby` points at the `role="alert"` text.
- **States without a server answer (auth-states).** The screenshot spec stubs the network: `FUTXPERFORM_PORTAL_URL=http://localhost:3100 pnpm --filter @fxp/portal e2e:auth-visual` takes 48 pictures (14 tests) and compares them with the baselines in `apps/portal/e2e/05-auth-visual.spec.ts-snapshots`. `--update-snapshots` accepts a change.
- **Widths (auth-widths).** `page.setViewportSize({ width, height })` at 1440, 1280, 1024, 768, 390 and 320, then `capture(s, path, { fullPage: true })`. At 1000 px and over `.auth-statement` is visible; under it `.auth-shell__media` is 240 px high.
- **Proof.** Per screen, the idle capture and one error capture at 390 and at 1280, each 2560 or 780 px wide, with the ARIA snapshot and a log with no failed request except the real 401 on a wrong password.

Status: local, all sub-features proven on 2026-12-18 (the walk, 100 of 100 PASS at 390 and 1280; the 14 visual tests passed three runs in a row; the other four widths captured by hand). Staging is unproven: it runs the previous build, so the walk fails its shell checks there until the deploy.

## Gotchas

- Do not submit the seeded invite token with a good password in a walk: it uses the link up and `/accept-invite` then redirects to `/login`. Run `verify:auth-seed` again to restore it. The walk uses another well-formed token for the made-up refusal.
- The sign-in limit (15 minutes) answers 429 after a few wrong passwords or real sign-ins. The seed script clears it locally.
- A form submitted before React has hydrated posts natively (the forms use `method="post"`). Wait for `__reactProps` on the form, as the walk does, before clicking.
- The footer year comes from the server, so a picture taken in another year differs; the visual spec masks it.
- The photo is hidden in every visual baseline but the two sign-in idle ones; its box stays.
- Contrast (measured, from the tokens): dark text on the gold button 8.13:1 (12.25:1 on hover); gold links on the card 7.70:1; notice text 9.82:1; error title 5.36:1; focus ring on the card 11.61:1. The mockup's placeholder (#787166, 3.67:1) and field edge (#2a2622, 1.18:1) fail, so the shell uses `--muted` (6.44:1) and `--control-line` (3.74:1).
