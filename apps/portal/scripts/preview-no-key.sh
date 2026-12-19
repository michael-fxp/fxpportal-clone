#!/usr/bin/env bash
# Issue #660: serve the last Worker build (.open-next, from `pnpm bundle:budget`) on http://localhost:${PORT:-8787} for `pnpm perf:auth`, with no dotenvx key.
# Every setting gets a plain local stand-in, as in .agent/skills/fxp-qa/scripts/dev-no-key.sh: GHL goes to a dead port, mail and payment keys are fake, D1 is the
# local portal-db-local (run `pnpm db:migrate:local` first). Signed-out pages work; nothing reaches a live service. Usage (Node 22): scripts/preview-no-key.sh
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -n "${DOTENV_PRIVATE_KEY_PRODUCTION:-}" ] || [ -n "${DOTENV_PRIVATE_KEY:-}" ] || [ -f .env.keys ]; then echo "A dotenvx key is present: this preview is for no-key runs only." >&2; exit 1; fi
[ -f .open-next/worker.js ] || { echo "No Worker build: run pnpm bundle:budget first." >&2; exit 1; }
port=${PORT:-8787}; fake=perf-local-$(openssl rand -hex 16)
settings=(APP_URL=http://localhost:$port GHL_READ_ONLY=true GHL_API_BASE=http://127.0.0.1:9 GHL_PRIVATE_TOKEN=$fake GHL_LOCATION_ID=local REQUIRED_CONTACT_TYPE=player
  GHL_PAGE_LIMIT=100 SEARCH_ENGINE_TOKEN=$fake RESEND_API_KEY=$fake SYNC_CRON_SECRET=$fake RESEND_MAIL_FROM=qa@localhost LETTER_MAIL_FROM=qa@localhost
  BETTER_AUTH_SECRET=$(openssl rand -hex 32) BETTER_AUTH_API_KEY=$fake BETTER_AUTH_SENTINEL=off CV_FORM_URL=http://localhost:$port/ CV_GENERATOR_URL=http://localhost:$port/
  CV_PHOTO_SIGNING_KEY=$(openssl rand -hex 32) ZOHO_BOOKS_ENABLED=false AIRWALLEX_CLIENT_ID=$fake AIRWALLEX_API_KEY=$fake AIRWALLEX_WEBHOOK_SECRET=$fake
  DEFAULT_INVITE_PASSWORD=$fake SUPPORT_CONTACT=qa@localhost CHAT_SIGNING_KEY=$(openssl rand -hex 32) MESSAGES_V2=false)
vars=(); for setting in "${settings[@]}"; do vars+=(--var "${setting%%=*}:${setting#*=}"); done
exec node_modules/.bin/wrangler dev --port "$port" --ip 127.0.0.1 "${vars[@]}" </dev/null
