terraform {
  required_version = ">= 1.8"

  required_providers {
    vultr = {
      source  = "vultr/vultr"
      version = "~> 2.34"
    }
  }
}

# Auth: VULTR_API_KEY from the environment. ./tofu.sh loads it from the gitignored .env. Never put the key in a .tf file.
provider "vultr" {}
