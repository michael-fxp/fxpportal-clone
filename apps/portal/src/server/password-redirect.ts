import { passwordFreeTarget } from "./password-query";

/** The prerendered pages with a password form. Their pages cannot read the query on the server, so `refusePasswordInUrl` moved here for them (issue #660, slice 6). */
const PASSWORD_PAGES = new Set(["/login", "/reset-password"]);

/**
 * Issue #660 (slice 6): a GET or HEAD of `/login` or `/reset-password` with a query parameter named like a password answers 307 to the same page without it and
 * without `email` (`passwordFreeTarget`, the rule `refusePasswordInUrl` keeps for the dynamic pages), from worker.ts before Next.js and the edge cache. The headers
 * are the ones Next.js sent for that page's `redirect()`: never stored by a cache, so neither the password nor the redirect is kept anywhere. Anything else returns null.
 * `next dev` does not run worker.ts, so there these two pages render with the password in the address. Relative imports only: worker.ts bundles this file outside Next.js.
 */
export function passwordRedirect(request: Request): Response | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const url = new URL(request.url);
  if (!PASSWORD_PAGES.has(url.pathname)) return null;
  const location = passwordFreeTarget(url.pathname, url.searchParams);
  if (location === null) return null;
  return new Response(null, {
    status: 307,
    headers: {
      location, "content-type": "text/html; charset=utf-8", "cache-control": "private, no-cache, no-store, max-age=0, must-revalidate",
      vary: "rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch",
    },
  });
}

/**
 * Issue #660 (slice 6): the password forms post to their own page (`PasswordForm`, method post) only when the browser submits before the page's script runs; the
 * script sends the form with fetch. Next.js answers 405 to a POST of a prerendered page, so worker.ts answers 303 to the same page (GET), without a password in the
 * query, as the dynamic page's render of the empty form did. The body (the password) is never read. A server action (`next-action` header) goes on to Next.js.
 */
export function formPostRedirect(request: Request): Response | null {
  if (request.method !== "POST" || request.headers.has("next-action")) return null;
  const url = new URL(request.url);
  if (!PASSWORD_PAGES.has(url.pathname)) return null;
  const location = passwordFreeTarget(url.pathname, url.searchParams) ?? `${url.pathname}${url.search}`;
  return new Response(null, { status: 303, headers: { location, "content-type": "text/html; charset=utf-8", "cache-control": "private, no-cache, no-store, max-age=0, must-revalidate" } });
}
