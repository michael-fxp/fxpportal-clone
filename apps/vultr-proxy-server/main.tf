locals {
  name = "fxp-portal-proxy"

  caddyfile = templatefile("${path.module}/Caddyfile.tftpl", {
    proxy_domain          = var.proxy_domain
    upstream_host         = var.upstream_host
    rate_limit_per_minute = var.rate_limit_per_minute
  })

  bootstrap = templatefile("${path.module}/bootstrap.sh.tftpl", {
    caddyfile     = chomp(local.caddyfile)
    caddy_version = var.caddy_version
  })
}

# Check the exact name first (README step 3): curl -s https://api.vultr.com/v2/os | grep -i alpine
data "vultr_os" "alpine" {
  filter {
    name   = "name"
    values = ["Alpine Linux x64"]
  }
}

resource "vultr_ssh_key" "admin" {
  name    = local.name
  ssh_key = var.ssh_public_key
}

# Default deny: Vultr firewall groups drop everything a rule does not allow.
resource "vultr_firewall_group" "proxy" {
  description = local.name
}

resource "vultr_firewall_rule" "ssh" {
  for_each = toset(var.admin_cidrs)

  firewall_group_id = vultr_firewall_group.proxy.id
  protocol          = "tcp"
  ip_type           = "v4"
  subnet            = element(split("/", each.value), 0)
  subnet_size       = tonumber(element(split("/", each.value), 1))
  port              = "22"
  notes             = "ssh admin"
}

resource "vultr_firewall_rule" "http" {
  firewall_group_id = vultr_firewall_group.proxy.id
  protocol          = "tcp"
  ip_type           = "v4"
  subnet            = "0.0.0.0"
  subnet_size       = 0
  port              = "80"
  notes             = "http (certificate challenge, redirect to https)"
}

resource "vultr_firewall_rule" "https" {
  firewall_group_id = vultr_firewall_group.proxy.id
  protocol          = "tcp"
  ip_type           = "v4"
  subnet            = "0.0.0.0"
  subnet_size       = 0
  port              = "443"
  notes             = "https"
}

resource "vultr_instance" "proxy" {
  label             = local.name
  hostname          = local.name
  plan              = "vc2-1c-1gb"
  region            = var.region
  os_id             = data.vultr_os.alpine.id
  ssh_key_ids       = [vultr_ssh_key.admin.id]
  firewall_group_id = vultr_firewall_group.proxy.id
  user_data         = local.bootstrap # needs cloud-init in the Alpine image: see README

  # Cost: no backups (they add about 20% of the plan price), no IPv6, no DDoS add-on, no activation email.
  backups          = "disabled"
  enable_ipv6      = false
  ddos_protection  = false
  activation_email = false
}
