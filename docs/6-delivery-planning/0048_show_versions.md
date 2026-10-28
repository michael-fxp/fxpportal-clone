# Plan: Show the app version on Settings and the health checks

Shows the portal version (from `apps/portal/package.json`) on the Settings page, adds it to the portal's `/api/health`, and gives the search engine Worker (`apps/portal-search-engine`) a health check endpoint that reports its own version (from `apps/portal-search-engine/package.json`).

Status: built and deployed, 28 Oct 2026 (commit 8aa8b89, GitHub run 40636675039: engine job 39 s, portal job 79 s, `/api/health` returns `{"ready":true,"version":"0.1.0"}`); decisions made (see **Decisions**).

```mermaid
flowchart LR
  PkgP["apps/portal/package.json<br/>version"] --> Lib["src/lib/version.ts<br/>APP_VERSION"]
  Lib --> Settings["Settings page<br/>About card"]
  Lib --> HealthP["GET /api/health<br/>{ ready, version }"]
  PkgE["apps/portal-search-engine/package.json<br/>version"] --> HealthE["GET /health (bearer token)<br/>{ ready, version }"]
```

## Current state (from the code)

- Both packages are at `"version": "0.1.0"` and nothing reads it.
- The Settings page (`src/app/(app)/settings/page.tsx`, a server component) has the Appearance, Change password and Sign-in sessions cards.
- `GET /api/health` (`src/app/api/health/route.ts`, public) answers `{"ready":true}` after `SELECT 1` on D1, or 503 `{"ready":false}`. The deploy workflow's health step greps for `"ready":true`.
- The search engine has **no health endpoint**: its Hono app (`src/app.ts`) has no public address, applies the bearer token to every route (`*`) and serves only `/suggest`, `/status` and `/seed`.
- The portal tsconfig has `resolveJsonModule`; the engine tsconfig does not.

## Design

1. **Portal version helper:** `src/lib/version.ts` exports `APP_VERSION` read from `../../package.json` (default import, `.version`). One place for the Settings page and the health route.
2. **Settings page:** a small **About** card at the bottom: "FutXPerform Portal" and "Version 0.1.0" (design-system `Card`, same headings and muted text as the other cards). Visible to every signed-in user; nothing about the engine.
3. **Portal health:** a pure `healthBody(ready)` in `src/lib/version.ts` returns `{ ready, version }` with `ready` first, so the workflow's `"ready":true` grep keeps working; 503 keeps `{ ready: false, version }`.
4. **Engine health:** `GET /health` in `src/app.ts`, behind the same bearer token as every route (decided), answers `{ ready, version }` with `Cache-Control: no-store`: `ready` is true when `SELECT 1` on D1 works, else 503 `{ ready: false, version }`. The version comes from `package.json` (add `resolveJsonModule` to the engine tsconfig); wrangler bundles the JSON. The engine README endpoint table and the file's header comment ("three routes") are updated to four.
5. **Version bumps:** the number only changes when someone edits `package.json`; nothing here bumps it automatically. Both start at 0.1.0; raise it by hand (or `pnpm version`) when a release is meant to be told apart.
6. **Unchanged:** the deploy workflow, the routes `/suggest`, `/status` and `/seed`, the service binding, auth and data. No migration.

## Todo

- [x] `src/lib/version.ts` (+ unit test of `healthBody`: ready true and false, `ready` is the first key, version is the package version).
- [x] Settings About card (+ markup test that the version shows).
- [x] `/api/health` uses `healthBody`.
- [x] Engine: tsconfig `resolveJsonModule`, `GET /health` (+ tests with the existing fake D1: 200 with the version, 503 when the database fails, 401 without the token), README, header comment.
- [x] Playwright (read only; typechecked and linted, run after the deploy): Settings shows the About card with the version from `apps/portal/package.json`; `GET /api/health` returns `ready: true` and a version string (extend `e2e/10-access.spec.ts` or the dashboard spec as fits).
- [x] Docs: portal README (Settings, health), `PLAN_STATUS.md` row. `pnpm run check`; deploy through the normal push.

**Done when:** Settings shows the portal version, `/api/health` returns `{ ready, version }` and the deploy health step still passes, and the engine answers `GET /health` with its version only with the token.

## Decisions (made 28 Oct 2026)

| Question | Decision | Why |
|---|---|---|
| Engine health endpoint | New `GET /health` behind the bearer token | Keeps "every route needs the token"; the Worker is only reachable through the service binding anyway |
| Settings content | Portal version only | What was asked; engine version stays on its health check |
| Portal `/api/health` | Also reports `{ ready, version }` | A deploy can be verified by version; the workflow grep keeps working |

## As built

- `src/lib/version.ts` (`APP_VERSION`, `healthBody`), `tests/version.test.ts` (version, `healthBody` with `ready` first, the serialized `{"ready":true,` prefix the workflow greps for, and the About card markup).
- The About card is its own component, `src/components/about-card.tsx` (`AboutCard({ version })`), so the markup can be tested without the page; the Settings page renders it last with `APP_VERSION`.
- `/api/health` returns `healthBody(true)` (200) or `healthBody(false)` (503); the serialized body is `{"ready":true,"version":"0.1.0"}`.
- Engine: `resolveJsonModule` in the tsconfig, `GET /health` in `src/app.ts` (behind the bearer token, `no-store`, `SELECT 1` on D1, 503 with `ready: false` and the version if it throws), three tests in `tests/app.test.ts` (200 with the version, 503 with a failing database, 401 without the token) and `/health` added to the existing all-routes 401 and wrong-method 404 tests; README table and the header comment of `app.ts` now say four routes.
- `e2e/10-access.spec.ts`: signed out, `GET /api/health` is 200 with `ready: true` and the package version; any signed-in user's Settings shows the About card with that version. The spec reads `apps/portal/package.json` with `readFileSync` (the e2e tsconfig has no `resolveJsonModule`). Typechecked and linted, not run (production only, after the deploy).
- Checked: `pnpm run check` passes; `opennextjs-cloudflare build --env production` succeeds and the bundle contains the package JSON; `wrangler deploy --dry-run --outdir` for the engine bundles with the JSON import and `/health`.
- Deviations: none from the design. The JSON import bundles the whole portal `package.json` (name, scripts, dependency list) into the server bundle, as the design's default import does; it is never sent to the browser. The build also rewrote `apps/portal/tsconfig.tsbuildinfo` (tracked); `next-env.d.ts` was restored.

## To confirm

- Nothing open.
