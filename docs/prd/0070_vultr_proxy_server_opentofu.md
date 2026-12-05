# Plan: OpenTofu project, Vultr reverse proxy (`apps/vultr-proxy-server`)

Status: built, not applied. Files written 4 Nov 2026, never committed; recovered from a backup and committed for issue #383 (5 Dec 2026). **No `tofu plan/apply` run and no Vultr calls: the owner runs those.**

Static checks (5 Dec 2026, OpenTofu 1.13.11, provider `vultr/vultr` 2.34.0): `tofu fmt -check -recursive` and `tofu validate` pass; `.terraform.lock.hcl` committed with hashes for darwin and linux (arm64, amd64). The rendered bootstrap passes `sh -n` and `dash -n`; the rendered Caddyfile passes `caddy validate` (Caddy v2.11.9 with `caddy-ratelimit`), and the same `rate_limit` block in front of a local `reverse_proxy` gave 256 answers of 200, then 429 with `Retry-After`.

Changes from the 4 Nov build (issue #383): provider `~> 2.34`; `caddy_version` default `v2.11.9`; the Caddy download API ignores a version parameter and always builds the latest release, so the bootstrap compares the version it got with `caddy_version` (warning on a difference) and skips the download on a re-run when the wanted version is installed; Host header set to `upstream_host` itself (no `:443`); explicit `X-Forwarded-For`; idempotent key-only SSH (marker line, `sshd -t` before restart, old config restored on error); `caddy.log` owned by the `caddy` user; IPv4-only and SSH-key checks on the variables; `tofu.sh` usage and `tofu` checks; folder `.gitignore`; README rewritten with checks, go-live order, rollback, risks and costs.

One Vultr VM `vc2-1c-1gb` (~5 USD/month, **backups off**), region nearest Cyprus. Caddy reverse proxy to `portal-production.futxperform1.workers.dev`, 256 req/min limit. Flow: `portal.futxperform.dev` (GoDaddy A) -> VM Caddy -> Worker.

## Decisions (owner, 4 Nov 2026)

- Caddy + `mholt/caddy-ratelimit`, 256 req/min per client IP.
- Region `tlv` (Tel Aviv). Fallback `fra`; owner sets by hand after availability check.
- Ports 80/443 open to all. Auth = upstream's own (portal sign-in). No Caddy basic auth, no variable.
- Host `portal.futxperform.dev`, GoDaddy A record by hand.
- Cloudflare Access: Bypass policy for `<proxy_ip>/32`, others denied, by hand (not a WAF rule: `workers.dev` not owner's zone). Also closes direct `workers.dev` access.
- `vc2-1c-1gb` missing: README check only, owner picks plan/region by hand.
- Caddy download: pinned `caddy_version`, 5 retries with backoff, log `/var/log/caddy-install.log`; README fallback = `xcaddy` elsewhere + `scp` binary.
- `APP_URL` -> `https://portal.futxperform.dev` in encrypted `apps/portal/.env.production`: **follow-up plan**.

## Owner checks

- `vc2-1c-1gb` orderable + in `tlv` (sources disagree; one says VC2 25 GB discontinued 3 Oct 2025).
- Production Worker already behind Access? IP Bypass works on `workers.dev`? Test before relying.

## Scope

In: `apps/vultr-proxy-server/` with `versions.tf`, `variables.tf`, `main.tf`, `outputs.tf`, `bootstrap.sh.tftpl`, `Caddyfile.tftpl`, `terraform.tfvars.example`, `.env.example`, `tofu.sh`, `README.md`; `.gitignore` (`*.tfstate*`, `.terraform/`, `*.tfvars` except `.example`; commit `.terraform.lock.hcl`); `PLAN_STATUS.md` row.

Out: running `tofu`; Vultr account/API key; DNS record; Cloudflare policy; portal change (`APP_URL`, cookies); remote state; CI; reserved IP; snapshots, monitoring; staging Worker.

## Approach

- **Provider:** `vultr/vultr` `~> 2.x`, `required_version >= 1.8`, key `VULTR_API_KEY` in the gitignored `apps/vultr-proxy-server/.env`, loaded by the wrapper `tofu.sh` (OpenTofu does not read `.env`); `.env.example` committed with an empty value.
- **Instance:** `plan vc2-1c-1gb`, `region var.region` (`tlv`), Alpine Linux x64 (`data vultr_os`, name `Alpine Linux x64`), `backups = "disabled"` explicit, no schedule, `enable_ipv6 false`, `ddos_protection false`, `activation_email false`, label `fxp-portal-proxy`, `user_data` cloud-init, SSH key, firewall group.
- **Firewall:** default deny. 22 from `admin_cidrs`; 80, 443 from `0.0.0.0/0`. IPv4 only.
- **Bootstrap (Alpine, owner decision 5 Nov 2026):** `user_data` = POSIX shell script `bootstrap.sh.tftpl` (busybox ash, `apk`, OpenRC; no bash, systemd or ufw). Installs `curl`, `ca-certificates`; sysctl `ip_unprivileged_port_start=0` so the unprivileged `caddy` user binds 80/443; downloads prebuilt Caddy + plugin (`caddyserver.com/api/download?os=linux&arch=amd64&p=github.com/mholt/caddy-ratelimit`; `xcaddy` too heavy for 1 GB), 5 tries with backoff, to `/usr/local/bin/caddy`; OpenRC service `caddy` with `supervise-daemon` respawn; Caddyfile; daily `apk upgrade` cron; key-only SSH when a key was injected. No host firewall (Vultr firewall group only). Output `bootstrap_script` to re-run it by hand.
- **Caddyfile:** `order rate_limit before reverse_proxy`; site `{$proxy_domain}` (`.dev` = HTTPS only); `rate_limit` zone per `{http.request.remote.host}`, 256 events/1m (429 over); `reverse_proxy https://<upstream_host>` with `header_up Host {upstream_hostport}` (Workers route on Host), `X-Forwarded-Host`, `X-Forwarded-For`, SNI = upstream.
- **Variables:** `ssh_public_key`, `admin_cidrs`, `region`, `proxy_domain` (`portal.futxperform.dev`), `upstream_host` (`portal-production.futxperform1.workers.dev`), `rate_limit_per_minute` (256), `caddy_version`.
- **Outputs:** `proxy_ip`, `ssh_command`, `test_curl`, `bootstrap_script`.
- **State:** local, gitignored, no secrets.
- **Checks:** `tofu fmt -check`, `tofu init -backend=false`, `tofu validate` (no API key needed). Done 5 Dec 2026, see Status.

## Risks

- **Alpine image may have no cloud-init (unverified):** `user_data` then is ignored, `tofu apply` succeeds, VM has no Caddy. Mitigation: README step 6 checks `/var/log/caddy-install.log`; fallback `tofu output -raw bootstrap_script | ssh root@<ip> sh` (script is idempotent). Also verify `Alpine Linux x64` exists in `GET /v2/os` and that Vultr injects the SSH key into Alpine.
- Alpine = no host firewall, manual kernel reboots, fewer guides than Ubuntu; musl is fine for the static Caddy binary.

- **Single point of failure:** production behind one 1 GB VM. VM/Caddy down or cert lapse = portal down; with the IP restriction no other route. Mitigation: OpenRC `supervise-daemon` respawn, auto cert renewal, README rollback (lift Access restriction, `APP_URL` back to `workers.dev`). No HA.
- **Order:** links use `APP_URL` (`workers.dev`). Restricting the Worker to the VM IP before the `APP_URL` follow-up ships breaks payment/email links. Mitigation: ship `APP_URL` first, or restrict at the same time.
- **Rate limit:** per IP, in memory, resets on restart; players behind one NAT may get 429. Mitigation: `rate_limit_per_minute` variable; QA loads portal via proxy before go-live. Not DDoS protection.
- **Cloudflare Access** blocks VM: Bypass policy (above). Check first: `curl -I` the Worker from the VM; login redirect = policy needed.
- **VM IP changes** on destroy/recreate: Access policy breaks (production unreachable). README: update policy after any replacing `apply`.
- **Cookies/redirects** may use `workers.dev` host until `APP_URL` follow-up. Host/X-Forwarded-Host passed through.
- **Plan gone** in `tlv`: README check, manual choice (`fra` first).
- **Cost:** backups (~20% of plan) if toggled or snapshotted; extra IPv4; bandwidth > 1 TB.
- **Download API** down: pin + retry + README fallback. 1 GB RAM enough, no swap.

## Todo

- [x] Create files under `apps/vultr-proxy-server/`.
- [x] `.gitignore` entries.
- [x] README with spin-up steps below.
- [x] `PLAN_STATUS.md` row + `Status:` line.
- [x] `pnpm run check` at repo root before push.

## Spin-up steps (README; owner runs, not the build)

1. Vultr account + payment method. Account > API: enable, create key, restrict to your IP.
2. `brew install opentofu`; `cp .env.example .env`, set `VULTR_API_KEY`; run all commands as `./tofu.sh <cmd>`.
3. `curl -s https://api.vultr.com/v2/os | grep -i alpine`, then `curl -s https://api.vultr.com/v2/regions/tlv/availability -H "Authorization: Bearer $VULTR_API_KEY"` must list `vc2-1c-1gb`.
4. `cd apps/vultr-proxy-server && cp terraform.tfvars.example terraform.tfvars`; set `ssh_public_key`, `admin_cidrs` (your IP/32). Step 3 failed: `region = "fra"`, re-check.
5. `./tofu.sh init && ./tofu.sh plan`: one instance, `vc2-1c-1gb`, `backups = "disabled"`, `tlv`.
6. `./tofu.sh apply`; `./tofu.sh output proxy_ip`; `ssh root@<ip> cat /var/log/caddy-install.log` ends `bootstrap done`.
7. GoDaddy (My Products > `futxperform.dev` > DNS): `A`, `portal`, IP, TTL 600. Delete other `portal` A/AAAA/CNAME. No AAAA. CAA, if any, must allow `letsencrypt.org`. Wait for `dig +short portal.futxperform.dev` = IP; Caddy gets cert on first HTTPS request (keep 80/443 open).
8. Cloudflare Zero Trust: Access policy on production Worker, Bypass `<proxy_ip>/32`, deny others (after `APP_URL` follow-up, see Risks).
9. Test: `curl -I https://portal.futxperform.dev/`; ~300 fast requests -> 429.
10. Stop billing: `./tofu.sh destroy` (powered-off VM still billed).

Follow-up plan: `APP_URL=https://portal.futxperform.dev` in `apps/portal/.env.production` (`dotenvx encrypt -f .env.production`), redeploy production (a release).
