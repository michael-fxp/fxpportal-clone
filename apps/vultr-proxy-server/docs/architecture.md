# Vultr proxy server: diagrams

Plan 0070 ([plan](../../../docs/prd/0070_vultr_proxy_server_opentofu.md), issue #383). Setup steps are in the [README](../README.md). Renders on GitHub and in editors with Mermaid.

## 1. Request flow (runtime)

```mermaid
flowchart LR
    user["Browser"]
    dns["GoDaddy DNS<br/>A record: portal.futxperform.dev"]
    fw["Vultr firewall<br/>22 admin IPs only<br/>80, 443 open"]
    caddy["Caddy on vc2-1c-1gb (Alpine Linux)<br/>Let's Encrypt HTTPS<br/>rate limit 3000 req/min per IP<br/>(/_next/static not counted)"]
    access["Cloudflare Access<br/>Bypass for VM IP only"]
    worker["Production Worker<br/>portal-production.futxperform1.workers.dev"]

    user -->|"1. resolve"| dns
    dns -->|"VM public IPv4"| user
    user -->|"2. HTTPS"| fw
    fw --> caddy
    caddy -->|"over limit"| r429["429 Too Many Requests"]
    caddy -->|"3. HTTPS, Host rewritten to workers.dev"| access
    access --> worker
    worker -->|"response"| caddy
    caddy -->|"response"| user
```

## 2. OpenTofu resources

```mermaid
flowchart TD
    subgraph inputs["Inputs: variables.tf and terraform.tfvars"]
        v1["ssh_public_key"]
        v2["admin_cidrs"]
        v3["region (tlv)"]
        v4["proxy_domain, upstream_host,<br/>rate_limit_per_minute, caddy_version"]
    end

    subgraph templates["Templates"]
        t1["Caddyfile.tftpl"]
        t2["bootstrap.sh.tftpl<br/>(Alpine shell script)"]
    end

    subgraph vultr["Vultr resources: main.tf"]
        os["data vultr_os<br/>Alpine Linux x64"]
        key["vultr_ssh_key"]
        grp["vultr_firewall_group"]
        r22["vultr_firewall_rule ssh<br/>one per admin CIDR"]
        r80["vultr_firewall_rule http 80"]
        r443["vultr_firewall_rule https 443"]
        vm["vultr_instance<br/>plan vc2-1c-1gb, backups disabled,<br/>no IPv6, no DDoS add-on"]
    end

    out["outputs.tf<br/>proxy_ip, ssh_command, test_curl,<br/>bootstrap_script"]

    v4 --> t1
    t1 -->|"caddyfile"| t2
    v4 -->|"caddy_version"| t2
    v1 --> key
    v2 --> r22
    v3 --> vm
    grp --> r22
    grp --> r80
    grp --> r443
    os --> vm
    key --> vm
    grp --> vm
    t2 -->|"user_data and bootstrap_script"| vm
    vm --> out
```

## 3. First boot (Alpine bootstrap script)

```mermaid
sequenceDiagram
    autonumber
    participant V as Vultr
    participant VM as VM (Alpine, bootstrap.sh)
    participant C as caddyserver.com download API
    participant L as Let's Encrypt

    V->>VM: Boot Alpine Linux x64 with user_data
    Note over V,VM: Needs cloud-init in the image (unverified).<br/>If not: run bootstrap_script over SSH
    VM->>VM: apk add curl, ca-certificates
    VM->>VM: sysctl: unprivileged ports from 0, create caddy user
    VM->>VM: Write Caddyfile and OpenRC service (supervise-daemon)
    alt Caddy of caddy_version with rate_limit already installed (re-run)
        VM->>VM: Keep it, skip the download
    else Not installed
        loop Up to 5 tries, backoff 15 s x n
            VM->>C: Download Caddy with caddy-ratelimit (latest release)
            C-->>VM: Binary
            VM->>VM: Check module http.handlers.rate_limit is present
            VM->>VM: Compare version with caddy_version, log WARNING if different
        end
    end
    VM->>VM: Daily apk upgrade cron, key-only SSH if a key was injected
    alt Download ok
        VM->>VM: Install /usr/local/bin/caddy
        VM->>VM: rc-update add caddy, rc-service caddy restart
        Note over VM,L: After the DNS record resolves,<br/>first HTTPS request triggers the certificate
        VM->>L: Request certificate for proxy_domain
        L-->>VM: Certificate (renewed automatically)
    else All 5 tries failed
        VM->>VM: Log FAILED to /var/log/caddy-install.log, caddy not started
        Note over VM: Fix by hand: build with xcaddy elsewhere, scp the binary
    end
```

## 4. Spin-up order (owner runs; the build runs nothing)

```mermaid
flowchart TD
    a["1. Vultr account, API key<br/>VULTR_API_KEY in .env, run ./tofu.sh"] --> b["2. Check vc2-1c-1gb is offered in tlv<br/>(else region fra)"]
    b --> c["3. Fill terraform.tfvars"]
    c --> d["4. ./tofu.sh init, ./tofu.sh plan<br/>one instance, backups disabled"]
    d --> e["5. ./tofu.sh apply, read proxy_ip"]
    e --> e2{"ssh: caddy-install.log<br/>ends with bootstrap done?"}
    e2 -->|"no"| e3["Run bootstrap_script over SSH<br/>(image may lack cloud-init)"]
    e3 --> e2
    e2 -->|"yes"| f["6. GoDaddy: A record portal -> proxy_ip"]
    f --> g["7. dig returns the IP, first HTTPS request gets the certificate"]
    g --> h["8. Test: curl -I https://portal.futxperform.dev/<br/>about 300 quick requests give 429"]
    h --> i{"APP_URL follow-up<br/>already shipped?"}
    i -->|"yes"| j["9. Cloudflare Access: Bypass proxy_ip/32,<br/>deny others"]
    i -->|"no"| k["Wait: restricting the Worker now<br/>breaks payment and email links"]
    k --> i
    j --> l["Done. Stop billing later with ./tofu.sh destroy"]
```
