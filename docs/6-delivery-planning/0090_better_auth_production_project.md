# 0090 Better Auth hosted project in production

Status: Built, not deployed. Branch `feat/0090-better_auth_production_project`, portal 0.3.65.

## Owner decision (11 Nov 2026)

Production gets the hosted Better Auth project too. This reverses plan 0081 Decision 13 (staging only) for production, and plan 0082's "staging only" for activity tracking and Sentinel. Production runs the `@better-auth/infra` plugin (dashboard events, the `/api/auth/dash/*` area, activity tracking, Sentinel when switched on) exactly as staging does, enabled by its own `BETTER_AUTH_API_KEY` (and `BETTER_AUTH_SENTINEL=on` for Sentinel) in the encrypted `.env.production`.

## What changed

- `src/server/better-auth-dash.ts`: `dashEnabled` (and so `sentinelEnabled`, `loadDash`, `loadSentinel`) allows `staging` and `production` (`DASH_ENVIRONMENTS`), each only with a non-empty key. A local run or an unknown environment never enables either plugin, whatever key is present.
- `src/server/auth.ts`: production reads `BETTER_AUTH_API_KEY` and `BETTER_AUTH_SENTINEL` like staging; a local run does not read them.
- `next.config.ts`: the production-build alias of `@better-auth/infra` to a throwing stub is gone, and `src/server/better-auth-infra-stub.ts` is deleted. Every build holds the package; the runtime check above is the gate.
- `.env.production`: a new `BETTER_AUTH_SECRET` (random, generated for production, never equal to staging's, encrypted with dotenvx). `BETTER_AUTH_API_KEY` is added later from the Better Auth dashboard (production project).
- Unchanged from plans 0081 and 0082: the `/api/auth` route allow-list, the same-origin check (only `/dash/*` skips it, gated by a vendor-signed JWT), the blocked invitation routes, the throttles, Sentinel observe-only with the same checks.

## Acceptance

1. `dashEnabled`: staging or production with a non-empty key is on; production or staging with no or blank key is off; `local`, unknown, a wrong-case name or no environment is off.
2. Production with the key: `loadDash` and (with `BETTER_AUTH_SENTINEL=on`) `loadSentinel` build the plugins; `/api/auth/dash/config` needs a vendor-signed token; the invitation routes are 404; sign-in answers `{ success: true }` with no token.
3. Production without the key, and a local run with it: `/api/auth/dash/config` is 404 and no Better Auth host is called.
4. `env-files.test.ts`: `BETTER_AUTH_SECRET` is required in `.env.production`; `BETTER_AUTH_API_KEY` and `BETTER_AUTH_SENTINEL` are optional there; staging's ciphertext differs from production's.
5. `next.config.ts` has no alias for the package.

These replace plan 0081 acceptance 34 and 35 and plan 0082 acceptance 2.

## Release and cutover (owner or orchestrator; not done in this PR)

1. Add `BETTER_AUTH_API_KEY` (production project) to `.env.production` with `pnpm exec dotenvx set BETTER_AUTH_API_KEY "<key>" -f .env.production`; optionally `BETTER_AUTH_SENTINEL on`.
2. Merge, then export production D1 as a backup (`wrangler d1 export` of the production database).
3. Release v0.3.65 to production.
4. `pnpm --filter @fxp/portal auth:cutover --env production` (dry run: counts only), then the same with `--yes`.
5. Verify `GET /api/health` answers `ready:true` with version 0.3.65 and `environment: production`, and that `/api/auth/dash/config` answers the dashboard (non-404) and the production project shows sign-in events.

## As built

As above. Tests: `tests/better-auth-dash.test.ts`, `tests/better-auth-sentinel.test.ts`, `tests/env-files.test.ts`.
