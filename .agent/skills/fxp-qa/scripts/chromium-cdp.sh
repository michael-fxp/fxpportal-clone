#!/usr/bin/env bash
# Linux/cloud stand-in for verify:helium's browser: Playwright Chromium on CDP port 9222, throwaway profile.
# Usage: chromium-cdp.sh start | stop
set -euo pipefail
STATE=/tmp/fxp-qa-chromium
case "${1:-}" in
  start)
    bin=$(ls -d "$HOME"/.cache/ms-playwright/chromium-*/chrome-linux*/chrome 2>/dev/null | tail -1 || true)
    [ -z "$bin" ] && bin=$(ls -d "$HOME"/.cache/ms-playwright/chromium_headless_shell-*/chrome-*/chrome-headless-shell 2>/dev/null | tail -1 || true)
    [ -z "$bin" ] && { echo "No Playwright Chromium: pnpm --filter @fxp/portal exec playwright install --with-deps chromium" >&2; exit 1; }
    curl -sf 127.0.0.1:9222/json/version >/dev/null && { echo "Port 9222 already in use by another browser: refusing (never drive someone else's profile)." >&2; exit 1; }
    profile=$(mktemp -d /tmp/chromium-verify-XXXXXX)
    "$bin" --headless=new --remote-debugging-port=9222 --user-data-dir="$profile" --no-first-run --disable-extensions --window-size=1440,900 about:blank >/dev/null 2>&1 &
    pid=$!; echo "$pid $profile" > "$STATE"
    for _ in $(seq 50); do
      kill -0 "$pid" 2>/dev/null || { rm -rf "$profile" "$STATE"; echo "Chromium exited during start" >&2; exit 1; }
      curl -sf 127.0.0.1:9222/json/version >/dev/null && ss -ltnp 2>/dev/null | grep ':9222 ' | grep -q "pid=$pid," && { echo "Chromium started (pid $pid), profile $profile"; exit 0; }
      sleep 0.2
    done
    echo "Chromium did not open port 9222" >&2; exit 1 ;;
  stop)
    [ -f "$STATE" ] || { echo "Nothing started"; exit 0; }
    read -r pid profile < "$STATE"
    kill "$pid" 2>/dev/null || true; sleep 0.5; rm -rf "$profile" "$STATE"
    echo "Chromium stopped, profile deleted." ;;
  *) echo "usage: $0 start|stop" >&2; exit 2 ;;
esac
