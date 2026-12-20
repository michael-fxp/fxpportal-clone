import assert from "node:assert/strict";
import test from "node:test";
import { BROWSER_CACHE, EDGE_CACHED_PAGES, EDGE_CONTROL, EDGE_NO_STORE, EDGE_STORE, edgeCacheable, withEdgeCachePolicy } from "../src/server/edge-cache";

/*
 * Issue #660 (slice 6): Cloudflare's cache in front of the Worker keys on path and query only (no cookie) and stores what a response allows, so worker.ts gives every
 * response an explicit directive. Only a prerendered /login, /reset-password or /terms, asked for with no query, no session and no router header, is stored.
 */
const request = (path: string, init: { method?: string; headers?: Record<string, string> } = {}) => new Request(`https://portal.example${path}`, init);
/** What OpenNext sends for a prerendered page (the values of the local build). */
const PRERENDERED = { "content-type": "text/html; charset=utf-8", "cache-control": "s-maxage=31536000", "x-nextjs-prerender": "1", "server-timing": "total;dur=12" };
const page = (headers: Record<string, string> = PRERENDERED, status = 200) => new Response("<!DOCTYPE html><html></html>", { status, headers });
const RENDERED = { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-cache, no-store, max-age=0, must-revalidate" };

test("the 3 prerendered pages are stored for everyone when asked for plainly (GET or HEAD, no query), and the browser always asks again", async () => {
  assert.deepEqual([...EDGE_CACHED_PAGES], ["/login", "/reset-password", "/terms"]);
  for (const path of EDGE_CACHED_PAGES) for (const method of ["GET", "HEAD"]) {
    for (const headers of [{}, { cookie: "fxp_theme=light" }, { cookie: "fxp_theme=dark; other=1" }, { "user-agent": "x", accept: "text/html" }]) {
      const response = withEdgeCachePolicy(request(path, { method, headers }), page());
      assert.equal(response.headers.get(EDGE_CONTROL), EDGE_STORE, `${method} ${path} ${JSON.stringify(headers)}`);
      assert.equal(response.headers.get("cache-control"), BROWSER_CACHE);
      assert.equal(response.headers.get("server-timing"), null, "a stored page would repeat the filling request's server time");
      assert.equal(response.headers.get("content-type"), "text/html; charset=utf-8");
      assert.equal(response.status, 200);
    }
  }
  assert.equal(await withEdgeCachePolicy(request("/login"), page()).text(), "<!DOCTYPE html><html></html>", "the body passes through");
  assert.match(EDGE_STORE, /^public, max-age=\d+/);
  assert.doesNotMatch(EDGE_STORE, /s-maxage|private/);
});

test("a session, a token or any query, a router request or Authorization never fills the cache", () => {
  const notStored = (path: string, headers: Record<string, string> = {}, method = "GET") => {
    assert.equal(edgeCacheable(request(path, { method, headers }), page()), false, `${method} ${path} ${JSON.stringify(headers)}`);
    assert.equal(withEdgeCachePolicy(request(path, { method, headers }), page()).headers.get(EDGE_CONTROL), EDGE_NO_STORE);
  };
  for (const cookie of ["better-auth.session_token=abc.def", "__Secure-better-auth.session_token=abc.def", "fxp_theme=dark; __Secure-better-auth.session_token=x"]) notStored("/login", { cookie });
  for (const query of ["?token=abc", "?token=", "?password=x", "?email=a%40example.test", "?_rsc=1x2y", "?next=/x", "?a"]) for (const path of EDGE_CACHED_PAGES) notStored(`${path}${query}`);
  for (const header of ["rsc", "next-router-prefetch", "next-router-state-tree", "next-router-segment-prefetch"]) notStored("/terms", { [header]: "1" });
  notStored("/login", { authorization: "Bearer x" });
  for (const method of ["POST", "PUT", "DELETE", "OPTIONS", "PATCH"]) notStored("/login", {}, method);
});

test("a response that is not a plain prerendered page is never stored, even on those paths", () => {
  const notStored = (response: Response, why: string) => {
    assert.equal(edgeCacheable(request("/login"), response.clone()), false, why);
    const out = withEdgeCachePolicy(request("/login"), response);
    assert.equal(out.headers.get(EDGE_CONTROL), EDGE_NO_STORE, why);
    assert.equal(out.headers.get("cache-control"), response.headers.get("cache-control"), `${why}: the browser's header is left as it was`);
  };
  notStored(page(RENDERED), "rendered per request (Next.js marks it private, no-store)");
  for (const cacheControl of ["private, max-age=60", "no-store", "no-cache", "public, no-cache", "PRIVATE"]) notStored(page({ ...PRERENDERED, "cache-control": cacheControl }), cacheControl);
  notStored(page({ ...PRERENDERED, "set-cookie": "better-auth.session_token=x; HttpOnly" }), "Set-Cookie");
  for (const status of [201, 206, 301, 302, 307, 308, 404, 500, 503]) notStored(page(PRERENDERED, status), String(status));
  notStored(page({ ...PRERENDERED, "content-type": "text/x-component" }), "RSC payload");
  notStored(page({ ...PRERENDERED, "content-type": "application/json" }), "JSON");
  notStored(new Response(null, { status: 200, headers: { "cache-control": "s-maxage=31536000" } }), "no content type");
});

test("every other response gets no-store at the edge, its own headers kept (Cloudflare would otherwise store a GET with no Cache-Control for 2 hours)", async () => {
  for (const [path, response] of [
    ["/", page(RENDERED)], ["/player/home", page(RENDERED)], ["/accept-invite?token=x", page(RENDERED)], ["/launch", page(RENDERED)], ["/pay/abc", page(RENDERED)],
    ["/change-password", new Response(null, { status: 307, headers: { location: "/login" } })],
    ["/api/health", new Response("{}", { headers: { "content-type": "application/json" } })],
    ["/api/settings", new Response("{}", { headers: { "content-type": "application/json", "set-cookie": "a=b" } })],
    ["/favicon.webp", new Response("x", { headers: { "content-type": "image/webp", "cache-control": "public, max-age=31536000, immutable" } })],
    ["/privacy", new Response(null, { status: 308, headers: { location: "https://example.test/privacy", "cache-control": "public, max-age=3600" } })],
    ["/reset-password/link", page(PRERENDERED)], ["/login/", page(PRERENDERED)], ["/Login", page(PRERENDERED)], ["/terms/x", page(PRERENDERED)],
  ] as const) {
    const before = [...response.headers].filter(([name]) => name !== EDGE_CONTROL);
    const out = withEdgeCachePolicy(request(path), response);
    assert.equal(out.headers.get(EDGE_CONTROL), EDGE_NO_STORE, path);
    for (const [name, value] of before) assert.equal(out.headers.get(name), value, `${path}: ${name} kept`);
    assert.equal(out.status, response.status, path);
  }
  const body = withEdgeCachePolicy(request("/api/health"), new Response('{"ok":true}', { headers: { "content-type": "application/json" } }));
  assert.equal(await body.text(), '{"ok":true}');
});

test("a socket upgrade (101) goes out untouched", () => {
  const upgrade = { status: 101, headers: new Headers({ upgrade: "websocket" }) } as unknown as Response;
  assert.equal(withEdgeCachePolicy(request("/api/chat/socket", { headers: { upgrade: "websocket" } }), upgrade), upgrade);
});
