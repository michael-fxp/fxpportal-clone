import assert from "node:assert/strict";
import test from "node:test";
import { failureMessage, TOO_MANY_REQUESTS } from "../src/lib/http";

const res = (body: string, status = 500) => new Response(body, { status });

test("failureMessage uses the JSON error, short plain text, or the fallback", async () => {
  assert.equal(await failureMessage(res(JSON.stringify({ error: "Not allowed." }), 403), "x"), "Not allowed.");
  assert.equal(await failureMessage(res("Too many requests"), "x"), "Too many requests");
  assert.equal(await failureMessage(res(""), "Players could not be loaded."), "Players could not be loaded.");
});

test("failureMessage turns a bare 429 (the proxy's rate limit) into a try-again message, but keeps the portal's own 429 error", async () => {
  assert.equal(await failureMessage(res("", 429), "The message could not be sent. Try again."), TOO_MANY_REQUESTS);
  assert.equal(await failureMessage(res("<html><body>429</body></html>", 429), "x"), TOO_MANY_REQUESTS);
  assert.equal(await failureMessage(res(JSON.stringify({ error: "Too many attempts. Try again later." }), 429), "x"), "Too many attempts. Try again later.");
});

test("failureMessage never returns a platform HTML error page", async () => {
  const page = '<!DOCTYPE html><html><head><title>Worker exceeded resource limits</title></head><body><h1>Error 1102</h1></body></html>';
  assert.equal(await failureMessage(res(page, 503), "Players could not be loaded."), "Players could not be loaded.");
  assert.equal(await failureMessage(res("x".repeat(500)), "fallback"), "fallback");
});
