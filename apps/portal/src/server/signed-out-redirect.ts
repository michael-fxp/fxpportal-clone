import { PASSWORD_NAME } from "./password-name";
import { hasSessionCookie } from "./session-cookie";

/**
 * Issue #660 (slice 7): `/change-password` with no session cookie answers its 307 to /login from the Worker entry (worker.ts), before Next.js. Next.js answers the same
 * status, Location and cache headers today (the page's `session()` is null without the cookie, then `redirect("/login")`, which drops any query), after a full page
 * render; this copy leaves out the HTML body and the CSS preload links, which a redirect never uses. Everything else returns null and goes on to Next.js unchanged:
 * a session cookie (the page checks the session), a method other than GET or HEAD, a router (RSC) request, a query with a password (the page strips it first,
 * `refusePasswordInUrl`), and any other path, `/change-password/` included (Next.js answers its own 308). `next dev` does not run worker.ts.
 * Relative imports only: worker.ts bundles this file outside Next.js.
 */
export function signedOutRedirect(request: Request): Response | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const url = new URL(request.url);
  if (url.pathname !== "/change-password" || hasSessionCookie(request.headers) || request.headers.has("rsc") || url.searchParams.has("_rsc")) return null;
  if ([...url.searchParams.keys()].some(name => PASSWORD_NAME.test(name))) return null;
  return new Response(null, {
    status: 307,
    headers: {
      location: "/login", "content-type": "text/html; charset=utf-8", "cache-control": "private, no-cache, no-store, max-age=0, must-revalidate",
      vary: "rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch",
    },
  });
}
