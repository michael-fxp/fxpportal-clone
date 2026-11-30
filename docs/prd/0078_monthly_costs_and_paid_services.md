# Plan: Paid services and cost controls before launch

Status: proposed (5 Nov 2026). Not built.

Source: Confluence [4 - Monthly Costs](https://chpecson.atlassian.net/wiki/spaces/SD/pages/5865480/4+-+Monthly+Costs).

Turn on the paid services the portal needs, then add limits and alerts so the bill stays near the projection. The main fix is Workers Paid, since the 10 ms CPU limit causes the 1102 errors.

Branch `feat/0078-cost_controls` for the code. Size medium. Step 1 should come first because it fixes the live error; it doesn't depend on any other plan.

## Projected cost

Prices and figures are from the Confluence page. Check them again when paying.

| Service | Before launch | After launch (about 600 players) |
|---|---|---|
| Workers | $5 | About $6 |
| D1 | $0 | $0 |
| R2 | $0-2.10 | About $2.10 |
| **Cloudflare total** | **About $5-7.10** | **About $8.10** |
| Vultr | $5 + tax | $5 + tax |
| **With Vultr** | **About $10-12.10 + tax** | **About $13.10 + tax** |
| Resend, if Pro is needed | + $20 | + $20 |

## Current state

Read from `origin/main` (5 Nov 2026).

- **CPU limit:** the staging portal hit error 1102, with the Worker over the 10 ms limit. The login page needs about 60-70 ms.
- **No limits set:** `apps/portal/wrangler.jsonc` has no `limits` setting.
- **Logs:** `observability` is on for staging and production, with no sampling set. New log pricing starts on 1 Dec 2026.
- **R2:** one private bucket per environment, `portal-files-*`, with no lifecycle rules in the repo. Check the live buckets.
- **Rate limits:** `withinRateLimit` (`src/server/onboarding.ts:65`) stores attempts in D1, so a blocked request still uses Worker time and a database write. A review on 5 Nov 2026 also noted public routes with no limit, including health. Re-check this list in step 7.
- **Vultr:** `0070` is written but not on `origin/main`, and it's proposed, not built. It assumes the server is a proxy that gives outbound calls one fixed IP address.
- **Resend:** the portal already sends mail with it, and staging has a mail guard (`0072`).
- **Account:** the Cloudflare move to the destination account still had secrets and access setup left on 5 Nov 2026. Upgrade the account that production will use.

## Scope

**In**

- Workers Paid, Vultr and Resend decisions and setup.
- Spending alerts.
- R2 lifecycle rule for raw footage.
- Log sampling before 1 Dec 2026.
- Review of pages that load whole player lists, and of public-route limits.
- A monthly check of actual costs against this plan.

**Out**

- Building raw uploads (`0076` phase 2).
- Moving away from Cloudflare, or choosing another email provider.

## Steps

| # | Step | Who | Type |
|---|---|---|---|
| 1 | Upgrade to Workers Paid | Owner pays; developer verifies | Dashboard |
| 2 | Set spending alerts | Owner | Dashboard |
| 3 | Set a CPU cap per request | Developer | Code |
| 4 | Decide on and apply the Vultr server | Owner decides; developer applies | `0070` |
| 5 | Set up Resend for launch | Owner decides; developer verifies | Dashboard |
| 6 | Set log sampling | Developer | Code |
| 7 | Close rate-limit gaps | Developer | Code |
| 8 | Review whole-list pages | Developer | Code |
| 9 | Add the R2 lifecycle rule | Developer | With `0076` phase 2 |
| 10 | Check real costs monthly | Owner or developer | Routine |

**1. Workers Paid**

Upgrade, deploy and confirm that the login page and other pages that failed no longer return 1102 on staging, then on production. CPU goes from 10 ms to 30 seconds by default. Memory stays at 128 MB.

**2. Spending alerts**

Set Cloudflare billing and usage alerts. Starting points: Workers above 10M requests or 30M CPU ms a month (the amounts included), and R2 above 150 GB (the planned amount).

**3. CPU cap**

A 30-second default lets a faulty page use a lot of CPU on each request. Measure real pages after step 1, then set `limits.cpu_ms` for each environment well above the slowest normal page. Don't guess the value before measuring.

**4. Vultr**

Confirm what the server is for, since `0070` assumes a fixed-IP proxy. Then build and apply `0070`, keeping its proxy password out of the repo. It costs $5 + tax a month and is needed before launch.

**5. Resend**

- Start on the free plan: 100 emails a day, 3,000 a month.
- Before launch, count expected email per day, including payment links, invitations, and the CV and video notifications from `0075` and `0076`.
- The daily limit is the likely problem, for example on a day with many approvals or reminders. Move to Pro at $20 a month if the expected peak gets close to 100.
- Make sure a failed send is visible to staff, not lost. Check what happens today when Resend refuses a message.

**6. Log sampling**

Set `head_sampling_rate` before 1 Dec 2026 only if usage is on track to pass 50 GB of ingestion or 10 GB-month of storage. Check real volume first, because the page expects $0 at launch and sampling can hide rare errors.

**7. Rate limits**

- List every public route and whether it has a limit.
- Stop bot traffic before it reaches the Worker where possible, using Cloudflare rules, because blocked requests inside the Worker still count.
- Keep `withinRateLimit` for per-user limits.
- Make sure `/api/health` does no costly work.

**8. Whole-list pages**

Find pages or APIs that load every player, then page or summarize them. `/api/players` already caps pages at 100 rows (`src/app/api/players/route.ts:13`). Check the dashboard and closer views, and measure CPU on staging with realistic data.

**9. R2 lifecycle**

Raw footage is the main cost risk. `0076` deletes it at approval. Add a lifecycle rule on `video-raw/` as a safety net, longer than the normal review time, so that it never removes footage still in use. See question 3.

**10. Monthly check**

Compare the real bill with this plan and update the Confluence page if it changes. Look into any result more than 50% above the projection.

## Questions for the owner

1. **Is Workers Paid already on, and on which account?** Recommended: upgrade the destination account as soon as it's the one serving production, or now if staging is failing there.
2. **What is the Vultr server for?** The Confluence page calls it a middleman server, and `0070` assumes a fixed-IP proxy. Please confirm.
3. **How long should the raw-footage safety rule wait?** Recommended: 60 days, which should allow for delays and the 3 revision requests. It needs a clear warning, as it deletes without asking.
4. **Who gets the spending alerts?** Recommended: the owner and one developer.
5. **What's the spending ceiling?** Recommended: investigate at $25 a month in total, about double the projection with Vultr.

## Done when

- The portal no longer returns 1102 on staging or production under normal use.
- Alerts are on, and at least one test alert or a confirmed setting has been checked.
- The Vultr and Resend decisions are recorded here, and each one is set up or closed.
- Every public route has a limit or a stated reason for none.
- The lifecycle rule is live when raw uploads go live.
- One month's real bill has been compared with this plan.

## Todo

- [ ] Answer the questions above
- [ ] Upgrade to Workers Paid and verify on staging, then production
- [ ] Set spending alerts
- [ ] Measure page CPU and set `limits.cpu_ms`
- [ ] Confirm the Vultr purpose and apply `0070`
- [ ] Count expected email and choose a Resend plan
- [ ] Check log volume before 1 Dec 2026 and set sampling if needed
- [ ] Audit public routes and close the rate-limit gaps
- [ ] Review whole-list pages
- [ ] Add the R2 lifecycle rule with `0076` phase 2
- [ ] Compare the first real bill with this plan
- [ ] Update `PLAN_STATUS.md`
