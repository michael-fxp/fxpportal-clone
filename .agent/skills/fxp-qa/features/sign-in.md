# Sign in

A user signs in with email and password on `/login` and lands on their role's home.

## Sub-features

- `signin-ok` valid credentials land on role home (admin → `/`).
- `signin-bad` wrong password shows an error and stays on `/login`.
- `signin-guard` an `(app)` route while signed out redirects to `/login`.

## How to get to it (user POV)

- Open any portal URL signed out; or `/login` directly.
- "Send me a new link" / "Forgot password?" links on the same card (send mail: not in no-key mode).

## Driving it with Playwright (proven)

Preconditions: baseline; throwaway admin exists.

- **Open.** `page.goto("http://localhost:3000/login")`. Card shows `SIGN IN`, Email address, Password; the brand `FUTXPERFORM` is above it (every signed-out screen: verify skill, `features/auth.md`).
- **Sign in.** Fill `input[name="email"]`, `input[name="password"]`, click `getByRole("button", { name: "Sign in" })`. `POST /api/auth/sign-in/email` 200; URL leaves `/login`, admin lands on `/` with sidebar `Dashboard`.
- **Proof.** Screenshot before submit and after landing; `log.json` has no 4xx/5xx.

## Gotchas

- Sign-in 500 + server log `DOTENV_PRIVATE_KEY is not set.` = launched with `pnpm dev` without key; restart via `dev-no-key.sh`.
- `waitForURL` timing out at 60 s = the POST failed; read the server log, not the page.
- Bottom-left "1 Insight" badge is Next dev tooling, not app UI.
