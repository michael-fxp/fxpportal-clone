variable "ssh_public_key" {
  description = "Public SSH key (one line) that may log in as root, e.g. the contents of ~/.ssh/id_ed25519.pub."
  type        = string

  validation {
    condition     = can(regex("^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(256|384|521)) [A-Za-z0-9+/=]+", var.ssh_public_key))
    error_message = "ssh_public_key must be one public key line, starting with ssh-ed25519, ssh-rsa or ecdsa-sha2-nistp*."
  }
}

variable "admin_cidrs" {
  description = "IPv4 CIDRs allowed to reach SSH (port 22), e.g. [\"203.0.113.7/32\"]. Everything else is denied."
  type        = list(string)

  validation {
    condition = length(var.admin_cidrs) > 0 && alltrue([
      for c in var.admin_cidrs : can(regex("^[0-9]{1,3}(\\.[0-9]{1,3}){3}/[0-9]{1,2}$", c)) && can(cidrhost(c, 0))
    ])
    error_message = "admin_cidrs must be a non-empty list of IPv4 CIDRs such as 203.0.113.7/32 (IPv6 is off on this server)."
  }
}

variable "region" {
  description = "Vultr region id. tlv = Tel Aviv (closest to Cyprus). Fallback: fra = Frankfurt."
  type        = string
  default     = "tlv"
}

variable "proxy_domain" {
  description = "Public hostname Caddy serves (HTTPS, Let's Encrypt). Its A record points at the server (GoDaddy, by hand)."
  type        = string
  default     = "portal.futxperform.dev"
}

variable "upstream_host" {
  description = "Production Worker hostname Caddy proxies to (Worker portal-production, workers.dev subdomain futxperform1)."
  type        = string
  default     = "portal-production.futxperform1.workers.dev"
}

variable "rate_limit_per_minute" {
  description = "Requests per minute allowed per client IP before Caddy answers 429. /_next/static/* does not count. Sized for an office of staff behind one IP (#533)."
  type        = number
  default     = 3000

  validation {
    condition     = var.rate_limit_per_minute >= 1 && floor(var.rate_limit_per_minute) == var.rate_limit_per_minute
    error_message = "rate_limit_per_minute must be a whole number of 1 or more."
  }
}

variable "caddy_version" {
  description = "Caddy release the bootstrap expects (with the caddy-ratelimit plugin). The download API serves the latest release; a different version is installed with a warning in the install log. See README, Caddy version."
  type        = string
  default     = "v2.11.9"

  validation {
    condition     = can(regex("^v2\\.[0-9]+\\.[0-9]+$", var.caddy_version))
    error_message = "caddy_version must look like v2.11.9."
  }
}
