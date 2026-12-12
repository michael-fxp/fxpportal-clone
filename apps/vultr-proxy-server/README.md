# Vultr reverse proxy (plan 0070, issue #383)

OpenTofu project for one small Vultr server in front of the production portal Worker:

`portal.futxperform.dev` (GoDaddy A record) -> Vultr server, Caddy (HTTPS from Let's Encrypt, 3000 requests a minute per client IP, `/_next/static/*` not counted, 429 over the limit) -> `portal-production.futxperform1.workers.dev`

- Server: plan `vc2-1c-1gb`, Alpine Linux x64, region `tlv` (Tel Aviv, closest to Cyprus), backups off, no IPv6, no DDoS add-on. About 5 USD a month plus tax.
- Firewall: deny by default. Port 22 only from `admin_cidrs`. Ports 80 and 443 open to all. IPv4 only.
- No basic auth in Caddy. The portal's own sign-in is the auth.

This folder is not in the pnpm workspace. Nothing here runs from `pnpm`, a git hook or CI. **The owner runs every `tofu` command by hand.** Plan, diagrams: [`docs/prd/0070_vultr_proxy_server_opentofu.md`](../../docs/prd/0070_vultr_proxy_server_opentofu.md), [`docs/architecture.md`](docs/architecture.md).

## Files

| File | What it does |
|---|---|
| `versions.tf` | OpenTofu `>= 1.8`, provider `vultr/vultr` `~> 2.34` |
| `variables.tf` | `ssh_public_key`, `admin_cidrs`, `region`, `proxy_domain`, `upstream_host`, `rate_limit_per_minute`, `caddy_version` |
| `main.tf` | SSH key, firewall group and rules, the server |
| `outputs.tf` | `proxy_ip`, `ssh_command`, `test_curl`, `bootstrap_script` |
| `Caddyfile.tftpl` | Caddy config: rate limit, then reverse proxy |
| `bootstrap.sh.tftpl` | First-boot script for Alpine (busybox sh, `apk`, OpenRC). Safe to run again |
| `terraform.tfvars.example` | Copy to `terraform.tfvars` (gitignored) |
| `.env.example` | Copy to `.env` (gitignored), holds `VULTR_API_KEY` |
| `tofu.sh` | Runs `tofu` with `.env` loaded. OpenTofu does not read `.env` files |
| `.terraform.lock.hcl` | Provider version and hashes (committed) |

State is local (`terraform.tfstate`, gitignored, no secrets in it). Keep it: without it `./tofu.sh destroy` cannot find the server. `.env` is read as a shell file, so keep it to `NAME=value` lines you wrote yourself.

## Owner steps outside the code

1. **Vultr account and API key.** Add a payment method. Account > API: enable the API, create a key, restrict it to your IP.
2. **Plan and region.** If `vc2-1c-1gb` is not offered in `tlv`, use `fra` (Frankfurt). If the plan is gone in both, pick a plan by hand and change `plan` in `main.tf`.
3. **GoDaddy A record** for `portal` (spin-up step 10).
4. **Cloudflare Access Bypass policy** for `<proxy_ip>/32` on the production Worker (Go-live order, step 2). Use an Access policy, not a WAF rule: `workers.dev` is not your zone.
5. **`APP_URL` follow-up** (a separate plan): `APP_URL=https://portal.futxperform.dev` in the encrypted `apps/portal/.env.production` (`dotenvx encrypt -f .env.production`), then a production release.

## Spin up (with checks)

Run from `apps/vultr-proxy-server/`.

1. Install OpenTofu 1.8 or later: `brew install opentofu`.
2. `cp .env.example .env` and set `VULTR_API_KEY=`. Run every `tofu` command through the wrapper (`./tofu.sh init`, `./tofu.sh plan`, ...). For the `curl` checks, load the key in your shell: `set -a; . ./.env; set +a`.
3. **Check the OS image.** `curl -s https://api.vultr.com/v2/os | grep -o '"name":"Alpine Linux x64"'` must print the name. If the name differs, change it in `main.tf` (`data "vultr_os" "alpine"`).
4. **Check the plan in the region.** `curl -s https://api.vultr.com/v2/regions/tlv/availability -H "Authorization: Bearer $VULTR_API_KEY" | grep -o vc2-1c-1gb` must print `vc2-1c-1gb`. If not, try `fra` the same way and set `region = "fra"` in `terraform.tfvars`.
5. `cp terraform.tfvars.example terraform.tfvars`. Set `ssh_public_key` (your `.pub` file) and `admin_cidrs` (your public IP + `/32`, see `curl -4 -s https://ifconfig.me`).
6. `./tofu.sh init`, then `./tofu.sh plan`. **Check:** it creates exactly one `vultr_instance` with plan `vc2-1c-1gb`, `backups = "disabled"`, `enable_ipv6 = false`, `ddos_protection = false`, your region. Plus one SSH key, one firewall group and its rules.
7. `./tofu.sh apply` (type `yes`). Then `./tofu.sh output proxy_ip`.
8. **Check the bootstrap.** Wait 2 to 3 minutes, then `ssh root@<proxy_ip> tail -n 5 /var/log/caddy-install.log`. The last line must end with `bootstrap done`. Missing, empty or `FAILED`: see "Bootstrap did not run" below. Also check `ssh root@<proxy_ip> rc-service caddy status` shows `started`.
9. **Check that the server can reach the Worker:** `ssh root@<proxy_ip> curl -sI https://portal-production.futxperform1.workers.dev/`. A portal answer (200 or a redirect to the sign-in page) means no Access policy blocks it yet. A redirect to `cloudflareaccess.com` means an Access policy is already in front of the Worker: add the Bypass policy (Go-live order, step 2) before the next steps, but keep the `APP_URL` order in mind.
10. **DNS.** GoDaddy: My Products > `futxperform.dev` > DNS. Add type `A`, name `portal`, value `<proxy_ip>`, TTL 600. Delete any other `portal` A, AAAA or CNAME record. Add no AAAA record (IPv6 is off). If the domain has a CAA record, it must allow `letsencrypt.org`. **Check:** `dig +short portal.futxperform.dev` returns `<proxy_ip>`.
11. **HTTPS and the portal.** `curl -I https://portal.futxperform.dev/` returns the portal. Caddy gets the certificate on the first HTTPS request; the first call can take a few seconds.
12. **Rate limit.** `for i in $(seq 1 3050); do curl -s -o /dev/null -w '%{http_code}\n' https://portal.futxperform.dev/robots.txt; done | sort | uniq -c` shows about 3000 answers of `200` (or `3xx`) and the rest `429`; it must finish inside one minute, so run it with `xargs -P 20` if it is slower. The limit then clears within a minute. Requests to `/_next/static/*` never get 429.
13. **Portal QA through the proxy**, before any Access restriction: sign in, check cookies stay set, open a payment link and an email link.
14. **Go live** in the order below.

## Go-live order

Payment and email links use `APP_URL`, which is still the `workers.dev` address. If you restrict the Worker first, those links break.

1. Ship the `APP_URL` follow-up (production release) **first**, or at the same time as step 2.
2. Cloudflare Zero Trust > Access: on the production Worker, add a policy with action **Bypass** for `<proxy_ip>/32` and deny everyone else. Then check from your own machine that `https://portal-production.futxperform1.workers.dev/` is blocked, and that `https://portal.futxperform.dev/` still works.

## Rollback

If the server, Caddy or the certificate fails, the portal is down (single point of failure). To recover:

1. Lift the Cloudflare Access restriction on the production Worker.
2. Point `APP_URL` back at `https://portal-production.futxperform1.workers.dev` (encrypted `.env.production`, production release).
3. Players use the `workers.dev` address until the server is fixed.

## Day-to-day

- **Re-run the bootstrap** (for example after a change to the Caddyfile or Caddy version): `./tofu.sh output -raw bootstrap_script | ssh root@<proxy_ip> sh`, then check step 8 again. A `user_data` change in `tofu` can replace the server (new IP): check `./tofu.sh plan` for `must be replaced` before you apply, and prefer the re-run.
- **ufw on the server:** the Vultr Alpine image turns on `ufw` with only 22/tcp allowed. The bootstrap opens 80 and 443 in it. Check with `ufw status`.
- **Caddy:** `rc-service caddy status|restart|reload`, logs in `/var/log/caddy.log`. OpenRC `supervise-daemon` restarts Caddy 5 seconds after it stops. Certificates renew by themselves.
- **Updates:** `apk upgrade` runs daily through `crond` (log `/var/log/apk-upgrade.log`). Kernel updates need a manual `reboot`.
- **Server replaced** (`destroy` then `apply`, or any change that replaces it): the IP changes. Update the GoDaddy A record and the Access Bypass policy at once, or the portal is unreachable.
- **Stop billing:** `./tofu.sh destroy`. A powered-off server is still billed. Lift the Access restriction and do the rollback first.

## Bootstrap did not run

The Vultr Alpine image may not run cloud-init, so `user_data` can be ignored. `tofu apply` still succeeds, so always do step 8.

- The script is idempotent. Run it by hand: `./tofu.sh output -raw bootstrap_script | ssh root@<proxy_ip> sh`.
- If Vultr did not add your SSH key either, log in with the root password from the Vultr dashboard (View Console) and paste the script.
- The script sets key-only SSH only when `/root/.ssh/authorized_keys` exists, and it checks the new config with `sshd -t` before it restarts SSH.

## Caddy version

The script downloads a prebuilt Caddy with the `mholt/caddy-ratelimit` plugin from `caddyserver.com/api/download` (an `xcaddy` build is too heavy for 1 GB of RAM). It tries 5 times with a growing pause and logs each try to `/var/log/caddy-install.log`.

That API always builds the **latest** Caddy release; it ignores a version parameter (checked 5 Dec 2026). So `caddy_version` (default `v2.11.9`) is the version the script expects:

- On a re-run, a working Caddy of that version is kept and nothing is downloaded.
- If the download gives a different version, the script installs it and logs a `WARNING` with both versions. Check the release notes, then set `caddy_version` to match.
- To force an exact version, build it elsewhere with `GOOS=linux GOARCH=amd64 xcaddy build v2.11.9 --with github.com/mholt/caddy-ratelimit`, `scp` it to `/usr/local/bin/caddy` and `rc-service caddy restart`. The same is the fallback when all 5 downloads fail.

## Risks

- **Single point of failure:** production depends on one 1 GB server. See Rollback.
- **Alpine and cloud-init:** `user_data` may be ignored. See "Bootstrap did not run".
- **IP changes** when the server is replaced. The Access policy and DNS must follow.
- **Rate limit** is per IP and in memory, so it resets when Caddy restarts. Everyone behind one network (one public IP: an office of staff, a club's Wi-Fi, a mobile carrier) shares the limit. One page load is about 40 requests, most of them `/_next/static/*`, which is not counted; two staff screens on one IP made 442 requests in a minute (#533), so the old default of 256 gave staff 429s on message sends. The default is now 3000. Raise `rate_limit_per_minute` if people still get 429. It is not DDoS protection.
- **Plan availability:** `vc2-1c-1gb` may not be orderable in `tlv`; sources disagree, and one says the VC2 25 GB plan was discontinued on 3 Oct 2025. Steps 3 and 4 check it.
- **Cloudflare Access** in front of the Worker blocks the server until the Bypass policy exists (spin-up step 9 checks it).

## Costs

- About 5 USD a month plus tax for `vc2-1c-1gb` with backups off.
- Extra costs: backups (about 20% of the plan) if you turn them on or take snapshots in the dashboard; extra IPv4 addresses; bandwidth over 1 TB a month.
- A powered-off server is still billed. Only `./tofu.sh destroy` stops billing.
