import assert from "node:assert/strict";
import test from "node:test";
import { signedOutRedirect } from "../src/server/signed-out-redirect";

/*
 * Issue #660 (slice 7): worker.ts answers /change-password with no session cookie with the 307 to /login that Next.js answers today (status, Location with the query
 * dropped, cache-control, vary), before Next.js. Anything else goes on to Next.js unchanged (null).
 */
const request = (path: string, init: { method?: string; headers?: Record<string, string> } = {}) => new Request(`https://portal.example${path}`, init);

test("GET and HEAD of /change-password with no session cookie answer 307 to /login with no body, the query dropped, as Next.js does", async () => {
  for (const [path, method, cookie] of [
    ["/change-password", "GET", undefined], ["/change-password", "HEAD", undefined], ["/change-password?next=/x&a=1", "GET", undefined],
    ["/change-password", "GET", "fxp_theme=dark; other=1"], ["/change-password", "GET", "better-auth.session_tokenx=1"], ["/change-password", "GET", "fxp_session=old"],
  ] as const) {
    const response = signedOutRedirect(request(path, { method, headers: cookie ? { cookie } : {} }));
    assert.ok(response, `${method} ${path} ${cookie ?? ""}`);
    assert.equal(response.status, 307);
    assert.equal(response.headers.get("location"), "/login");
    assert.equal(response.headers.get("cache-control"), "private, no-cache, no-store, max-age=0, must-revalidate");
    assert.equal(response.headers.get("content-type"), "text/html; charset=utf-8", "so worker.ts adds Server-Timing");
    assert.equal(response.headers.get("vary"), "rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch");
    assert.equal(response.headers.get("set-cookie"), null);
    assert.equal(await response.text(), "");
  }
});

test("a session cookie under any of the library's names goes on to Next.js, which checks the session", () => {
  for (const cookie of ["better-auth.session_token=abc.def", "__Secure-better-auth.session_token=abc.def", "fxp_theme=dark; __Secure-better-auth.session_token=abc.def", "better-auth.session_token="]) {
    assert.equal(signedOutRedirect(request("/change-password", { headers: { cookie } })), null, cookie);
  }
});

test("other methods, router (RSC) requests, a password in the query and every other path go on to Next.js", () => {
  for (const method of ["POST", "PUT", "DELETE", "OPTIONS"]) assert.equal(signedOutRedirect(request("/change-password", { method })), null, method);
  assert.equal(signedOutRedirect(request("/change-password", { headers: { rsc: "1" } })), null, "rsc header");
  assert.equal(signedOutRedirect(request("/change-password?_rsc=abc")), null, "_rsc query");
  for (const query of ["?password=x", "?newPassword=x&z=1", "?PASSWORD=1", "?email=a@example.test&currentPassword=x"]) assert.equal(signedOutRedirect(request(`/change-password${query}`)), null, query);
  for (const path of ["/change-password/", "/change-passwordx", "/Change-Password", "/login", "/", "/settings", "/api/auth/change-password", "/login?next=/change-password"]) {
    assert.equal(signedOutRedirect(request(path)), null, path);
  }
});
