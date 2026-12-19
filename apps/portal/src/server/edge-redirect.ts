import { PRIVACY_URL } from "../lib/privacy";

/**
 * Issue #660, slice 3: `/privacy` answers its 308 from the Worker entry (worker.ts), before the OpenNext handler, so the redirect costs no Next.js render
 * (0.205.0 rendered the `(auth)` layout for it). GET and HEAD of `/privacy` and `/privacy/` only; the query is dropped, as before. Any other request returns null and
 * goes on to Next.js unchanged. `next dev` does not run worker.ts; there the same redirect comes from `redirects` in next.config.ts.
 * Relative imports only: worker.ts bundles this file outside Next.js.
 */
const PRIVACY_PATHS = new Set(["/privacy", "/privacy/"]);

export function edgeRedirect(request: Request): Response | null {
  if ((request.method !== "GET" && request.method !== "HEAD") || !PRIVACY_PATHS.has(new URL(request.url).pathname)) return null;
  // One hour of browser cache: a later change of PRIVACY_URL reaches every visitor within the hour (a 308 with no cache-control can be kept for good).
  return new Response(null, { status: 308, headers: { location: PRIVACY_URL, "cache-control": "public, max-age=3600" } });
}
