# Plan: Activity tracking and Sentinel on staging (Better Auth)

Status: built and merged into `main` with plan 0081 (#34 and #35, 8 Nov 2026), not deployed to production; the next production release carries it unless gated.

Turn on the dashboard plugin's activity tracking and the Sentinel plugin from `@better-auth/infra` 0.4.27, on staging only. Production keeps neither, in its build or at runtime. The owner's task: "Enable tracking and Sentinel with Better Auth."

## Current state (from the pinned source, `better-auth` 1.7.18, `@better-auth/infra` 0.4.27)

- **Tracking** is `dash({ activityTracking })`, off in 0081. On, it adds `user.lastActiveAt` (here `account.lastActiveAt`) and writes it at each session create, and in an after hook on requests that aren't GETs (a portal `getSession` call has no request, so it counts) at most once per `updateInterval` (default 5 minutes). Writes go through `runInBackgroundOrAwait`, so through `ctx.waitUntil` here. Nothing new is sent; the vendor reads it back through the signed `/dash` endpoints (last active, online and retention stats). Pricing lists it on every plan.
- **Sentinel** is `sentinel()` from the same package. At a sign-in it awaits `POST /api/v1/security/check` (IP, path, email as typed, its config) before the password check; after a failed password it sends `track-failed-login` (email, IP, HMAC of the typed password keyed with the API key); after a success, `clear-failed-attempts`. Without the browser client there's no visitor ID, so challenges turn into allow and impossible travel and unknown device are skipped. Credential stuffing and velocity count per `ip:<ip>`.
- **It fails closed:** open on timeouts, 401, 403, 408, 429 and 5xx; any other 4xx (400, 402, 404) becomes "Access denied." for every sign-in. A before hook's throw skips every after hook, so a Sentinel block would also skip the portal's answer and its history row (`better-auth/dist/api/dispatch.mjs`).
- **Plan:** pricing says Starter has 1,000 security detections a month; the getting-started page and the dashboard say Sentinel needs Pro. What the vendor answers a Starter key is not documented; on staging it accepted one (**Verified on staging**, 1).
- On staging only `@example.test` addresses reach the library (0081, Decision 15), so Sentinel only ever sees made-up emails.

## Scope

- `dash()` with `activityTracking` on, interval 5 minutes; migration `0024` adds nullable `account.lastActiveAt`, applied everywhere.
- `sentinel()` behind `BETTER_AUTH_SENTINEL` (staging only, exactly `on`), every check log only, held to observe only by a portal wrapper.
- Plugin order `[dash, sentinel, fxp-sign-in-answer]`; the stub exports `sentinel` too; identification headers dropped before the library; any odd sign-in answer becomes the one 401.

Not in scope: production; the Sentinel browser client and proof of work; Sentinel's mail (unknown device, stale accounts); blocking of any kind; the DPA and minors question (0081, Decision 12).

## Approach

- `src/server/better-auth-dash.ts`: `sentinelEnabled` (staging, key, setting `on`), `loadSentinel` (dynamic import after the check, `sentinelHeaders: "modern"`, API timeout 1.5 s, KV timeout 1 s with no retry, `SENTINEL_SECURITY`), `observeOnly` (wraps each of Sentinel's before hooks: a throw is logged with path and status only, and dropped). `loadDash` turns on activity tracking.
- `SENTINEL_SECURITY`: credential stuffing, velocity, bot and suspicious IP on with action `log`; impossible travel, stale users, compromised password, free-trial abuse, email validation and email normalization off.
- `src/server/better-auth.ts`: plugins `[dash, sentinel, fxp-sign-in-answer]`; the portal's `hooks.before` (throttles, shape check) runs before any plugin, so a refused request never reaches Sentinel.
- `src/server/account-auth.ts`: drops Sentinel's identification and PoW headers on the way to the library; `oneAnswer` turns any sign-in answer other than 200, 401 or the portal's own 429 into the one 401, with a failure history row and no session cookie.
- `src/server/auth.ts` reads `BETTER_AUTH_SENTINEL` on staging only. `.env.staging` holds it, encrypted with dotenvx, set to `on`. A Worker variable of the same name overrides the file without a redeploy (`runtime-env.ts` reads bindings first).
- `src/server/better-auth-infra-stub.ts` exports a throwing `sentinel` beside `dash`; `next.config.ts` already aliases the package to it for every target but staging.

## Decisions

| # | Question | Decision | Why |
|---|---|---|---|
| 1 | Plan home | **Owner:** new plan 0082, its own PR, stacked on 0081's branch | Keeps 0081's review closed; this PR goes nowhere 0081 doesn't |
| 2 | Paid plan | **Owner:** free Starter only, every check log only. If the vendor rejects the key, switch Sentinel off and keep tracking | The owner's standing rule is the free plan |
| 3 | Blocking | **Owner:** log only on staging; nothing blocks | No browser client, and shared QA IPs would trip per-IP counts |
| 4 | Data sent to the vendor | **Owner:** accepted on staging: made-up `@example.test` emails, testers' IPs and user agents, an HMAC of each failed password (keyed with the API key, which the vendor holds, so it can test guesses against it) | Only made-up addresses reach the library on staging (0081, Decision 15) |
| 5 | Odd sign-in answers | **Owner:** a block or any answer other than 200 or 401 becomes the same 401, with the history row. The portal's own 429 throttle stays | One answer for the form; the 429 is the portal's, unchanged since 0081 |
| 6 | Fail-closed | **Owner:** a portal kill switch; Sentinel off unless the setting is `on`. **Senior Developer:** also the `observeOnly` wrapper, so with the switch on a vendor 400 or 402 still can't refuse anyone | Fits Decision 3 ("nothing blocks"); the switch alone needs someone to notice and flip it |
| 7 | Migration | **Owner:** normal additive nullable `lastActiveAt`, `0024`, applied everywhere | Production never writes it; no staging-only migration path exists |
| 8 | Header names | **Senior Developer:** `sentinelHeaders: "modern"`, and the portal drops both spellings of the identification headers | No client; a made-up header would otherwise make the Worker call KV |

## Risks

| Risk | Handling |
|---|---|
| Vendor rejects a Starter key with a 4xx, which the plugin fails closed on | `observeOnly` drops the refusal; tested for 400 and 402. Switch off to stop the calls |
| Detections quota (1,000 a month) used up by QA and e2e: every sign-in POST sends a metered `security_check` event | Log only, so nothing breaks; over-quota answer **unverified**. Switch off when not needed |
| Sign-in waits for the check | At most 1.5 s, then fail open (measured 1.53 s at the stand-in's timeout) |
| Password fingerprint to the vendor | Accepted (Decision 4); staging only, seed passwords only |
| A future package version changes hook shapes and the wrapper stops covering them | Pinned 0.4.27; the matrix test fails if a refusal gets through |
| Staging builds without 0081 | Unchanged from 0081: every other staging build must include 0081, and now this branch too while it's open |

## Acceptance

1. With `APP_ENV` other than staging, or no key, or `BETTER_AUTH_SENTINEL` missing, empty, `off` or anything but `on`, Sentinel isn't built and nothing calls `/api/v1/security/*`.
2. (Superseded by plan 0090: production runs both with its key.) Production, local and unknown environments refuse both plugins at runtime; a non-staging build resolves the package to the stub, whose `dash` and `sentinel` both throw. `.env.production` has no switch.
3. With the switch on, for each vendor answer (allow, block, `credential_stuffing_cooldown`, 402, 400, 429, 500, timeout): the right password gets 200 `{"success":true}` with a session cookie, a wrong one gets 401 `{"error":"Invalid email or password"}`, each writes one history row, and the throttle counts are as with Sentinel off.
4. What Sentinel is sent holds no password, no API key, only `@example.test` addresses, and an HMAC on failure.
5. A throttled sign-in (429) makes no Sentinel call; made-up identification headers cause no KV call.
6. Any other library answer on sign-in becomes the one 401 with a failure history row and no session cookie.
7. `lastActiveAt` is written at sign-in through the background handler, not again within 5 minutes, and once more after that; never in production or local.
8. 0081's acceptance 25, 34 and 41 still pass.

## Test plan

- Unit and route tests: `tests/better-auth-sentinel.test.ts` (fake vendor `fetch`), plus 0081's `better-auth-dash`, `better-auth-regression`, `account-auth`, `env-files` and `staging-data` tests.
- Built staging Worker: `tsx scripts/opennext.ts build --env staging` (no dotenvx key in the process), `wrangler dev` with a scratch config, scratch local D1 and scratch `.dev.vars` (made-up secret and key, `BETTER_AUTH_API_URL` and `BETTER_AUTH_KV_URL` at the stand-in), all under `sandbox-exec` allowing loopback only, DNS denied. A loopback stand-in answers `/api/v1/security/check` as told and logs every request.
- Staging (owner, later): see **Owner's staging step**.

## As built

Built 8 Nov 2026, portal 0.3.38.

- **Tests:** `better-auth-sentinel.test.ts`, 11 tests, pass: the switch truth table; acceptance 34 for both plugins; config is log only and the plugin order is `dash, sentinel, fxp-sign-in-answer`; the plugin as shipped answers 403 to a right password on a vendor 402 and 400 (why the wrapper exists); the 8-answer matrix with the switch on, off and unset; what is sent; throttle and headers; Decision 5's mapping (a dropped `session` table gives the 401 and a history row); `lastActiveAt` rate. 0081's suites (59 tests) pass unchanged.
- **Override tests, 8 Nov 2026, portal 0.3.39 (stacked on #35):** 13 tests. The matrix has 11 answers (adds `challenge`, `geo_blocked`, `rate_limited`) and checks the `config` sent and what the dashboard is told; plus the 423 unit test and the unwrapped-hooks test. See **Verified on staging**, 3.
- **Built staging Worker, loopback stand-in, sandboxed:** one made-up `seed-closer@example.test` account.

  | Vendor answer | Switch on: right / wrong | Switch off: right / wrong |
  |---|---|---|
  | allow | 200 / 401 | 200 / 401 |
  | block (`bot_detected`) | 200 / 401, refusal logged and dropped | 200 / 401 |
  | `credential_stuffing_cooldown` | 200 / 401, logged and dropped | 200 / 401 |
  | 402 | 200 / 401, plugin failed closed, dropped | 200 / 401 |
  | 400 | 200 / 401, failed closed, dropped | 200 / 401 |
  | 429 | 200 / 401, failed open | 200 / 401 |
  | 500 | 200 / 401, failed open | 200 / 401 |
  | timeout | 200 / 401 in 1.53 s, failed open | 200 / 401, no wait |

  Bodies always `{"success":true}` or `{"error":"Invalid email or password"}`. On: 2 checks, 1 `track-failed-login` and 1 `clear-failed-attempts` per answer, 8 "would have refused" logs (block, cooldown, 402, 400), no "sent as the one 401" (the wrapper kept every answer). Request bodies held no password and no key, and only `seed-closer@example.test`; the check carried `config, identifier, ip, path, requestId, visitorId` with no request or visitor ID, even when made-up identification headers were sent (0 KV calls). The 11th wrong password in 15 minutes got 429 and made no check. 16 history rows (8 success, 8 failure). `lastActiveAt` set at each sign-in, unchanged after 5 `get-session` reads, rewritten once when made older than 5 minutes. Off: 0 Sentinel calls, only the dash's events. The sandbox denied wrangler's own DNS lookup for `workers.cloudflare.com` (`ENOTFOUND`); every vendor call reached the stand-in, and neither the Worker log nor the last 30 minutes of the system log names `better-auth.com`.

## Owner's staging step

Needs 0081's staging prerequisites first (Workers Paid, secrets, gate 2). Then, on a staging build that includes both branches:
1. Apply migration `0024` to staging D1 (the deploy job runs migrations).
2. Sign the seed account in and out; check the dashboard the same day (1-day retention) for last active and for Security events.
3. Read the Worker log for `[Dash] Security check failed` on the first sign-in. If it shows a 4xx such as 402, the free key isn't accepted: set the Worker variable `BETTER_AUTH_SENTINEL=off` on `portal-staging` (or `dotenvx set BETTER_AUTH_SENTINEL off -f .env.staging` and redeploy), per Decision 2. Activity tracking stays on.
4. Note the detections count after any e2e run.

## Verified on staging

8 Nov 2026, `v0.3.38-staging` (health ready, 0.3.38), Sentinel on, dashboard project "FutXPerform Portal Staging" on Starter (free). Signed in only as `seed-closer@example.test` and `seed-admin@example.test`; `wrangler tail portal-staging` (env staging) ran throughout.

1. **The vendor accepts Sentinel on the free plan: yes.** First sign-in: 200 `{"success":true}` with cookie; no `[Dash] Security check failed` line and no wrapper "would have refused" line on any of the 6 sign-in POSTs (the tail showed no logs at all on them). Dashboard Sentinel tab: Allowed 1, Blocked 0, Challenged 0, "Checks passed", `/sign-in/email`, seed-closer, country Philippines.
2. **Passing checks count toward the 1,000 detections: yes, one per sign-in attempt, pass or fail.** Billing, Usage, "Security detection": 0 before; 1 after the first right sign-in; 4 after 3 more right sign-ins (seed-admin, all 200); 6 after 2 wrong passwords (seed-closer, both 401 `{"error":"Invalid email or password"}`, no cookie). `track-failed-login` and `clear-failed-attempts` added nothing beyond the one per check. "Audit log" went 1, 3, 9, 11 of 10k. So e2e and QA sign-ins use the quota one each.
3. **Can the dashboard override the log-only settings? On the free plan, no. On a paid plan, the vendor could, but it can't block the portal.**
   - **Free (Starter):** Sentinel's "Configure" opens Settings, Security, which shows only "Upgrade to use Advanced Security Policies ... available on Pro and Enterprise plans" with no controls, and the dashboard's own `GET /api/security/policies` answers 403 "This feature requires a plan upgrade". Nothing was changed in the dashboard, so nothing needed restoring.
   - **Paid (from the pinned source, not tried live):** every `/security/check` sends our `SENTINEL_SECURITY` as `config` (all `log`), but the plugin acts on the `action` the vendor returns and doesn't cap it by that setting (`@better-auth/infra` 0.4.27 `dist/index.mjs`: `checkSecurity`, `resolveAdmission`, `applyAdmission`), so a server-side policy could answer block or challenge. The portal still answers as with Sentinel off: `observeOnly` (`apps/portal/src/server/better-auth-dash.ts:56-78`) drops whatever the before hooks throw; a challenge with no visitor ID becomes allow inside the plugin (`resolveAdmission`), and the portal never gives it one (made-up identification headers are dropped); the after hook and `init()` database hooks that could refuse (stale users, impossible travel, free-trial abuse) are gated on our local `enabled: false`, so they never ask the vendor.
   - **Pinned by tests (portal 0.3.39, `tests/better-auth-sentinel.test.ts`):** the matrix adds `challenge`, `geo_blocked` and `rate_limited` and checks the `config` sent each time; the raw admission hook with a visitor ID throws the 423 proof-of-work error and `observeOnly` logs "would have refused /sign-in/email (423)" and returns `undefined`; with the fake vendor answering block to stale-user, impossible-travel and free-trial reserve, the unwrapped plugin with our settings signs in and signs up (200) and never asks them, while the same settings with those checks on give 403.
   - **The vendor's dashboard over-reports.** It is told "blocked" or "challenged" (a `security_signal` event, and a `security_check` event with that outcome) for sign-ins the portal let through, so on a paid plan with a policy its Blocked and Challenged counts are what Sentinel would have done, not what happened. The Worker log's "Sentinel would have refused" lines and the portal's sign-in history are the record of what happened.

Also seen: Worker wall time per sign-in POST 1.0 to 2.4 s with the awaited check (1.3 to 3.8 s seen by the client from the Philippines). Activity tracking's `lastActiveAt` in the dashboard wasn't checked.

## Retro

None yet.
