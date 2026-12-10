import { envValueSync } from "./runtime-env";

/** The http(s) origin of APP_URL, or undefined when it is unset or not an http(s) URL (a data: or other opaque URL has origin "null", which must never match). */
function appOrigin(appUrl: string | undefined): string | undefined {
  if (!appUrl?.trim()) return undefined;
  try {
    const url = new URL(appUrl.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Throws 403 unless the request's Origin is this request's own origin (from the Host header) or the origin of `appUrl`.
 * `appUrl` is server config (APP_URL), never taken from the request: production is served through a proxy domain that forwards to workers.dev and rewrites Host,
 * so the browser's Origin is APP_URL's origin while Host is workers.dev. Forwarded headers (X-Forwarded-Host, Forwarded) are never read.
 */
export function checkSameOrigin(request: Request, appUrl: string | undefined) {
  const origin = request.headers.get("origin");
  const url = new URL(request.url);
  // Next's internal URL can use localhost while the browser requested 127.0.0.1.
  // Host is the request authority; do not trust forwarded-host/origin overrides.
  const host = request.headers.get("host");
  let expected = url.origin;
  if (host) {
    try {
      const authority = new URL(`${url.protocol}//${host}`);
      if (authority.host !== host.toLowerCase() || authority.username || authority.password) {
        throw new Error("Invalid Host");
      }
      expected = authority.origin;
    } catch {
      throw new Response("Forbidden", { status: 403 });
    }
  }
  if (!origin) throw new Response("Forbidden", { status: 403 });
  if (origin === expected) return;
  const configured = appOrigin(appUrl);
  if (configured && origin === configured) return;
  throw new Response("Forbidden", { status: 403 });
}

/** APP_URL from the server settings; a setting that cannot be read counts as unset, so the check falls back to the Host check alone. */
function configuredAppUrl(): string | undefined {
  try { return envValueSync("APP_URL"); } catch { return undefined; }
}

/** True when `origin` is the origin of the configured APP_URL (for checks that compare an optional Origin header, such as read-only GETs). */
export function isAppOrigin(origin: string): boolean {
  const configured = appOrigin(configuredAppUrl());
  return configured !== undefined && origin === configured;
}

export function requireSameOrigin(request: Request) {
  checkSameOrigin(request, configuredAppUrl());
}
