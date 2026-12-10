import test from "node:test";
import assert from "node:assert/strict";
import { checkSameOrigin, requireSameOrigin } from "../src/server/security";
import { sameOrigin } from "../src/server/onboarding-contacts";

test("mutations require a matching Origin header",()=>{
 assert.throws(()=>requireSameOrigin(new Request("https://portal.test/api/users",{method:"PATCH"})),(error:unknown)=>error instanceof Response&&error.status===403);
 assert.throws(()=>requireSameOrigin(new Request("https://portal.test/api/users",{method:"PATCH",headers:{origin:"https://evil.test"}})),(error:unknown)=>error instanceof Response&&error.status===403);
 assert.doesNotThrow(()=>requireSameOrigin(new Request("https://portal.test/api/users",{method:"PATCH",headers:{origin:"https://portal.test"}})));
});
test("same-origin validation uses the incoming Host when Next normalizes the URL", () => {
 const request = (origin: string) => new Request("http://localhost:3000/api/auth/sign-in/email", {
  method: "POST", headers: { host: "127.0.0.1:3000", origin },
 });
 assert.doesNotThrow(() => checkSameOrigin(request("http://127.0.0.1:3000"), undefined));
 for (const origin of ["http://evil.test", "http://127.0.0.1:4000", "https://127.0.0.1:3000", "null", "http://localhost:3000"]) {
  assert.throws(() => checkSameOrigin(request(origin), undefined), (error: unknown) => error instanceof Response && error.status === 403);
 }
});

// Production is reached through a proxy domain (portal.futxperform.com) that forwards to workers.dev and rewrites Host. The browser's Origin is then the proxy domain while
// Host is workers.dev, so the origin of the configured APP_URL is accepted too. APP_URL is server config, never taken from the request.
const forbidden = (error: unknown) => error instanceof Response && error.status === 403;
const PROXY = "https://portal.futxperform.com", WORKER = "portal-production.futxperform1.workers.dev";
const viaProxy = (headers: Record<string, string>) => new Request(`https://${WORKER}/api/auth/sign-in/email`, { method: "POST", headers: { host: WORKER, ...headers } });

test("the origin of APP_URL is accepted when Host is the workers.dev address", () => {
 assert.doesNotThrow(() => checkSameOrigin(viaProxy({ origin: PROXY }), PROXY));
 assert.doesNotThrow(() => checkSameOrigin(viaProxy({ origin: PROXY }), `${PROXY}/some/path?x=1`), "only the origin of APP_URL counts");
 assert.doesNotThrow(() => checkSameOrigin(viaProxy({ origin: `https://${WORKER}` }), PROXY), "workers.dev itself still works");
});

test("with APP_URL set, foreign and missing origins are still refused", () => {
 for (const origin of ["https://evil.test", "http://portal.futxperform.com", "https://portal.futxperform.com:8443", "https://evil.portal.futxperform.com", "https://portal.futxperform.com.evil.test", "null"]) {
  assert.throws(() => checkSameOrigin(viaProxy({ origin }), PROXY), forbidden, origin);
 }
 assert.throws(() => checkSameOrigin(viaProxy({}), PROXY), forbidden, "no Origin");
});

test("forwarded headers are never trusted", () => {
 const forwarded = { "x-forwarded-host": "evil.test", "x-forwarded-proto": "https", forwarded: "host=evil.test;proto=https", "x-original-host": "evil.test" };
 assert.throws(() => checkSameOrigin(viaProxy({ origin: "https://evil.test", ...forwarded }), PROXY), forbidden);
 assert.throws(() => checkSameOrigin(viaProxy({ origin: "https://evil.test", ...forwarded }), undefined), forbidden);
 assert.throws(() => checkSameOrigin(viaProxy({ origin: PROXY, "x-forwarded-host": "portal.futxperform.com" }), undefined), forbidden, "a forwarded host does not stand in for APP_URL");
});

test("APP_URL unset, empty or invalid: the check is exactly the Host check", () => {
 for (const appUrl of [undefined, "", "   ", "not a url", "portal.futxperform.com", "javascript:alert(1)", "data:text/plain,x"]) {
  assert.throws(() => checkSameOrigin(viaProxy({ origin: PROXY }), appUrl), forbidden, String(appUrl));
  assert.throws(() => checkSameOrigin(viaProxy({ origin: "null" }), appUrl), forbidden, `${String(appUrl)} with Origin null`);
  assert.doesNotThrow(() => checkSameOrigin(viaProxy({ origin: `https://${WORKER}` }), appUrl), String(appUrl));
  assert.throws(() => checkSameOrigin(viaProxy({}), appUrl), forbidden, String(appUrl));
 }
});

test("an invalid Host is refused even when Origin matches APP_URL", () => {
 const request = new Request("https://portal.test/api/users", { method: "PATCH", headers: { host: "user:pass@portal.test", origin: PROXY } });
 assert.throws(() => checkSameOrigin(request, PROXY), forbidden);
});

test("requireSameOrigin reads APP_URL from the server settings", () => {
 const before = process.env.APP_URL;
 try {
  process.env.APP_URL = PROXY;
  assert.doesNotThrow(() => requireSameOrigin(viaProxy({ origin: PROXY })));
  assert.throws(() => requireSameOrigin(viaProxy({ origin: "https://evil.test" })), forbidden);
  delete process.env.APP_URL;
  assert.throws(() => requireSameOrigin(viaProxy({ origin: PROXY })), forbidden);
 } finally {
  if (before === undefined) delete process.env.APP_URL; else process.env.APP_URL = before;
 }
});

test("read-only form GETs also accept the origin of APP_URL, and nothing else", () => {
 const before = process.env.APP_URL;
 const get = (headers: Record<string, string>) => new Request(`https://${WORKER}/api/onboarding/contacts?email=a@example.com`, { headers: { host: WORKER, "sec-fetch-site": "same-origin", ...headers } });
 try {
  process.env.APP_URL = PROXY;
  assert.equal(sameOrigin(get({ origin: PROXY })), true);
  assert.equal(sameOrigin(get({})), true);
  assert.equal(sameOrigin(get({ origin: "https://evil.test" })), false);
  assert.equal(sameOrigin(get({ origin: PROXY, "sec-fetch-site": "cross-site" })), false);
  delete process.env.APP_URL;
  assert.equal(sameOrigin(get({ origin: PROXY })), false);
 } finally {
  if (before === undefined) delete process.env.APP_URL; else process.env.APP_URL = before;
 }
});
