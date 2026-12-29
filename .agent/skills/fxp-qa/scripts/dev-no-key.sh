#!/usr/bin/env bash
# Start the portal dev server when DOTENV_PRIVATE_KEY_PRODUCTION is not available (cloud agents, fresh machines).
# Every .env.production name gets a plain local stand-in. dotenvx does not override variables already set, so no
# ciphertext reaches the app and no live integration is reachable: GHL goes to a dead localhost port, mail and
# payment keys are fake. Sign-in, local D1 and pages work; GHL sync, mail, payments, CV generator and search do not.
# GHL_STUB_BASE=http://127.0.0.1:<port> points GHL at a stub on this machine (a walk that needs GHL reads); any other host is refused.
# Usage (from repo root): [PORT=3000] [SYNC_CRON_SECRET=...] .agent/skills/fxp-qa/scripts/dev-no-key.sh   (foreground; run it detached). Next listens on PORT.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)/apps/portal"
if [ -n "${DOTENV_PRIVATE_KEY_PRODUCTION:-}" ] || [ -n "${DOTENV_PRIVATE_KEY:-}" ] || [ -f .env.keys ]; then
  echo "Key present: use 'pnpm dev' instead (live integrations, see SKILL.md Rules)." >&2; exit 1
fi
port=${PORT:-3000}
ghl=${GHL_STUB_BASE:-http://127.0.0.1:9}
[[ $ghl =~ ^http://127\.0\.0\.1:[0-9]+$ ]] || { echo "GHL_STUB_BASE must be http://127.0.0.1:<port>." >&2; exit 1; }
fake=fxp-qa-local-$(openssl rand -hex 16)
export APP_URL=http://localhost:$port BUSINESS_TIME_ZONE=Asia/Manila GHL_READ_ONLY=true \
  GHL_API_BASE=$ghl GHL_PRIVATE_TOKEN=$fake GHL_LOCATION_ID=local REQUIRED_CONTACT_TYPE=player GHL_PAGE_LIMIT=100 \
  SEARCH_ENGINE_TOKEN=$fake RESEND_API_KEY=$fake SYNC_CRON_SECRET=${SYNC_CRON_SECRET:-$fake} RESEND_MAIL_FROM=qa@localhost LETTER_MAIL_FROM=qa@localhost \
  BETTER_AUTH_SECRET=$(openssl rand -hex 32) BETTER_AUTH_API_KEY=$fake BETTER_AUTH_SENTINEL=off \
  CV_FORM_URL=http://localhost:$port/ \
  ZOHO_BOOKS_ENABLED=false AIRWALLEX_CLIENT_ID=$fake AIRWALLEX_API_KEY=$fake AIRWALLEX_WEBHOOK_SECRET=$fake \
  DEFAULT_INVITE_PASSWORD=$fake SUPPORT_CONTACT=qa@localhost CHAT_SIGNING_KEY=$(openssl rand -hex 32) MESSAGES_V2=false NEXT_TELEMETRY_DISABLED=1 CI=1 PORT=$port
exec pnpm dev </dev/null
