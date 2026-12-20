import { hasSessionCookie } from "./session-cookie";

/**
 * Issue #660 (slice 6): the pages Cloudflare's cache in front of the Worker may keep (Workers Caching, `cache` in wrangler.jsonc). Each is prerendered at build
 * (`○ Static`, checked by scripts/bundle-budget.ts) and the same for every visitor: no session, no token, no theme (the head script reads the theme cookie).
 */
export const EDGE_CACHED_PAGES = ["/login", "/reset-password", "/terms"] as const;
const PAGES = new Set<string>(EDGE_CACHED_PAGES);

/**
 * The cache in front of the Worker stores any GET it may (a response with no Cache-Control for 2 hours, by Cloudflare's defaults) and its key has no cookie, so
 * every Worker response gets an explicit `cloudflare-cdn-cache-control` (the header that cache reads first; Cloudflare removes it before the browser). Only a
 * prerendered page in EDGE_CACHED_PAGES is stored; everything else is `no-store`. The key holds the Worker version, so a deploy starts from an empty cache.
 */
export const EDGE_CONTROL = "cloudflare-cdn-cache-control";
export const EDGE_STORE = "public, max-age=3600, stale-while-revalidate=86400";
export const EDGE_NO_STORE = "no-store";
/** What the browser gets for a stored page: it asks again on every load (and Cloudflare answers from the cache), so it never keeps an old build's page. */
export const BROWSER_CACHE = "public, max-age=0, must-revalidate";

/** Headers the Next.js router sends for an RSC (flight) request, whose body is not the page's HTML. */
const ROUTER_HEADERS = ["rsc", "next-router-prefetch", "next-router-state-tree", "next-router-segment-prefetch"];

/**
 * Whether Cloudflare may store this response for every visitor. The request: GET or HEAD of a page in EDGE_CACHED_PAGES with no query at all (a reset token, a
 * password, `_rsc`), no router header, no Authorization and no session cookie (a signed-in visit is served from the cache but never fills it). The response: 200
 * HTML with no Set-Cookie, and no `private`, `no-store` or `no-cache` from Next.js, which marks every page it renders per request that way, so a page that stops
 * being prerendered stops being stored.
 */
export function edgeCacheable(request: Request, response: Response): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  const url = new URL(request.url);
  if (!PAGES.has(url.pathname) || url.search !== "") return false;
  if (ROUTER_HEADERS.some(name => request.headers.has(name)) || request.headers.has("authorization") || hasSessionCookie(request.headers)) return false;
  if (response.status !== 200 || response.headers.has("set-cookie") || !/^text\/html/i.test(response.headers.get("content-type") ?? "")) return false;
  return !/\b(private|no-store|no-cache)\b/i.test(response.headers.get("cache-control") ?? "");
}

/**
 * Every Worker response with its edge cache directive (`edgeCacheable`). A stored page also gets BROWSER_CACHE and loses Server-Timing, which would report the
 * time of the request that filled the cache on every later answer from it. A socket upgrade (101) goes out as it came (it is never stored). The body is passed
 * through as a stream. Relative imports only: worker.ts bundles this file outside Next.js.
 */
export function withEdgeCachePolicy(request: Request, response: Response): Response {
  if (response.status === 101) return response;
  const headers = new Headers(response.headers);
  const store = edgeCacheable(request, response);
  headers.set(EDGE_CONTROL, store ? EDGE_STORE : EDGE_NO_STORE);
  if (store) { headers.set("cache-control", BROWSER_CACHE); headers.delete("server-timing"); }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
