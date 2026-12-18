# Sign in

A user signs in with an email address and a password on `/login`, then lands on the home page of their role. A wrong password keeps them on `/login` with an error.

## Sub-features

- `signin-form` correct credentials in the form: an admin lands on `/` and a player lands on `/player/home` or on their gate screen.
- `signin-api` `POST /api/auth/sign-in/email` answers 200. `open()`, `shot.mjs`, `launch.mjs` and `doctor.mjs` sign in this way.
- `signin-bad` a wrong password shows the alert "Couldn’t sign you in" with "Check your email and password and try again." The page stays on `/login`.
- `signin-guard` a signed-out visit to an `(app)` route redirects to `/login`.

## How to get to it (user POV)

- Open any portal URL while signed out, or open `/login` directly.
- The "Forgot password?" and "Send me a new link" links on the same card send mail. In no-key mode the mail is captured or refused, not delivered.

## Driving it with Playwright

Preconditions:

- Baseline (README). Local accounts: `verify-admin@example.test` and `pay-<state>@example.test`, with the password from `admin.password`.

- **Open (signin-form).** `const s = await open({ width: 1280 })` (no `as`: signed out), then `s.page.goto("/login")`. The card shows `SIGN IN` (its heading) and the fields Email address and Password; the brand `FUTXPERFORM` is above it. Every signed-out screen and state is in [auth.md](./auth.md).
- **Sign in (signin-form).** Fill `input[name="email"]` and `input[name="password"]`, then click `getByRole("button", { name: "Sign in" })`. Wait with `page.waitForURL(u => !u.pathname.startsWith("/login"), { timeout: 60000 })`. The admin lands on `/` with the sidebar link `Dashboard`. `log.json` has no 4xx or 5xx.
- **Wrong password (signin-bad).** Use the same steps with a wrong password. `getByText("Couldn’t sign you in")` is visible and the URL is still `/login`.
- **Guard (signin-guard).** Run `shot.mjs /users out.png --width 1280` without `--as`. The log shows the final path `/login`.
- **Proof.** Capture the form before submit and the page after landing.

Status: `signin-api` is proven (2026-12-17: launch, doctor and every `--as` call). `signin-form` was proven by fxp-qa on 2026-12-15 on port 3000. `signin-bad` and `signin-guard` are unproven here.

## Gotchas

- A 500 on sign-in with `DOTENV_PRIVATE_KEY is not set.` in `server.log` means the server was started with `pnpm dev` and no key. Use `launch.mjs`, which starts no-key mode.
- API sign-in does not test the form. To verify a change to the login UI, drive the form.
- Each sign-in adds a session row. That is the only write that `doctor.mjs` makes.
- The bottom-left "Issues" or "1 Insight" badge is Next dev tooling, not part of the app.
