# FUTXPERFORM Portal Admin

## Local setup

1. Install Node 20.9+ and pnpm 10.
2. Copy `.env.example` to `.env.local`; set a unique 32+ character `BETTER_AUTH_SECRET`. Use `dotenvx` to encrypt staging/production environment files. Do not create `.dev.vars` for this app.
3. From the repository root run `pnpm install --frozen-lockfile`, then `pnpm --filter @fxp/portal-admin db:migrate:local` and `pnpm dev:admin`.
4. Check the production-equivalent runtime with `pnpm preview:admin`; its `/api/health` endpoint must return `{ "ready": true }`.

## Local verification

Run these commands from the repository root after copying `.env.example` to `apps/portal-admin/.env.local` and setting a local-only 32+ character secret:

```sh
pnpm install --frozen-lockfile
pnpm --filter @fxp/portal-admin db:migrate:local
pnpm --filter @fxp/portal-admin bootstrap:admin
pnpm typecheck && pnpm lint && pnpm test && pnpm build
pnpm --filter @fxp/design-system preview
```

`bootstrap:admin` prompts for the email, display name and a masked password when attached to a terminal. Its local-fixture stdin format is three newline-delimited fields (email, display name, password); it verifies the D1 user and credential row before reporting success. Do not put real passwords in shell history, scripts, or committed files.

## Operations

- Apply reviewed additive migrations before each staging/production release: `wrangler d1 migrations apply <database> --env <staging|production>`.
- Generate binding types with `pnpm --filter @fxp/portal-admin cf-typegen` after modifying `wrangler.jsonc`.
- Bootstrap is interactive and takes no password argument: `pnpm --filter @fxp/portal-admin bootstrap:admin`. It also accepts protected local-fixture stdin only for automated local verification; use the interactive masked prompt for people.
- For secret upload, decrypt dotenvx values and pipe only the required allowlist JSON into `pnpm --filter @fxp/portal-admin secrets:upload | wrangler secret bulk --env production`. Never echo or commit the JSON.
- Rotate `BETTER_AUTH_SECRET` through the deployment secret mechanism, then revoke all sessions. Roll back application code only after confirming the schema remains backward compatible; migrations are not reversed automatically.

## Security model

Only active admin users can query or mutate users. The API rechecks role/status on every request; sensitive role changes delete sessions; the last active admin cannot be demoted or disabled. Under-16 `player_guardian` profiles require full guardian contact data on the server. Guardian contacts do not create another account or login.

## Email

The delivery adapter posts only to `MAIL_SINK_URL` in local development. Configure a real server-only delivery adapter and domain before enabling real email. No real message is sent by this project without that configuration.
