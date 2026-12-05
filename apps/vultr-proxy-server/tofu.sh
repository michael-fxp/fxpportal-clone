#!/bin/sh
# Runs tofu with VULTR_API_KEY loaded from ./.env (gitignored), e.g. ./tofu.sh init, ./tofu.sh plan, ./tofu.sh apply, ./tofu.sh destroy.
# The Vultr provider reads VULTR_API_KEY from the environment; OpenTofu itself does not read .env files.
# It runs only the command you give it. apply and destroy still ask for "yes" unless you add -auto-approve yourself.
set -eu
cd "$(dirname "$0")"

if [ "$#" -eq 0 ]; then
  echo "Usage: ./tofu.sh <init|plan|apply|destroy|output|...> [options]" >&2
  exit 2
fi
if ! command -v tofu > /dev/null 2>&1; then
  echo "tofu not found: install OpenTofu 1.8 or later (brew install opentofu)" >&2
  exit 1
fi
if [ ! -f .env ]; then
  echo "Missing .env: cp .env.example .env and set VULTR_API_KEY" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1091
. ./.env
set +a
: "${VULTR_API_KEY:?VULTR_API_KEY is empty in .env}"
exec tofu "$@"
