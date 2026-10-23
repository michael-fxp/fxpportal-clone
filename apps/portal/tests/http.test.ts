import assert from "node:assert/strict";
import test from "node:test";
import { failureMessage } from "../src/lib/http";

const res = (body: string, status = 500) => new Response(body, { status });

test("failureMessage uses the JSON error, short plain text, or the fallback", async () => {
  assert.equal(await failureMessage(res(JSON.stringify({ error: "Not allowed." }), 403), "x"), "Not allowed.");
  assert.equal(await failureMessage(res("Too many requests"), "x"), "Too many requests");
  assert.equal(await failureMessage(res(""), "Players could not be loaded."), "Players could not be loaded.");
});

test("failureMessage never returns a platform HTML error page", async () => {
  const page = '<!DOCTYPE html><html><head><title>Worker exceeded resource limits</title></head><body><h1>Error 1102</h1></body></html>';
  assert.equal(await failureMessage(res(page, 503), "Players could not be loaded."), "Players could not be loaded.");
  assert.equal(await failureMessage(res("x".repeat(500)), "fallback"), "fallback");
});
