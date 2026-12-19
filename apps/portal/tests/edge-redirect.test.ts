import assert from "node:assert/strict";
import test from "node:test";
import { PRIVACY_URL } from "../src/lib/privacy";
import { edgeRedirect } from "../src/server/edge-redirect";

// Issue #660, slice 3: worker.ts answers /privacy with its 308 before Next.js.

const request = (path: string, method = "GET") => new Request(`https://portal.example${path}`, { method });

test("GET and HEAD of /privacy and /privacy/ answer 308 to the policy, with no body and an hour of cache; the query is dropped", async () => {
  for (const [path, method] of [["/privacy", "GET"], ["/privacy/", "GET"], ["/privacy", "HEAD"], ["/privacy?utm_source=email&x=1", "GET"]]) {
    const response = edgeRedirect(request(path, method));
    assert.ok(response, `${method} ${path}`);
    assert.equal(response.status, 308);
    assert.equal(response.headers.get("location"), PRIVACY_URL);
    assert.equal(response.headers.get("cache-control"), "public, max-age=3600");
    assert.equal(await response.text(), "");
  }
});

test("any other method or path goes on to Next.js (null)", () => {
  for (const method of ["POST", "PUT", "DELETE", "OPTIONS"]) assert.equal(edgeRedirect(request("/privacy", method)), null, method);
  for (const path of ["/", "/login", "/privacy-requests", "/privacy/x", "/privacyx", "/Privacy", "/api/player/privacy", "/terms?next=/privacy", "/_next/static/privacy"]) {
    assert.equal(edgeRedirect(request(path)), null, path);
  }
});
