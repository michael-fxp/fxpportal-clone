import assert from "node:assert/strict";
import test from "node:test";
import { OFFLINE_TEXT, authFailure, browserOffline, tooManyText, waitSeconds } from "../src/lib/auth-answer";

const server = { title: "Couldn’t sign you in", text: "Check your email and password and try again." };

test("no answer at all is the offline notice, at the action that asked", () => {
  assert.deepEqual(authFailure("signin", "offline", server), { at: "signin", tone: "error", text: "You are offline. Check your connection and try again." });
  assert.equal(OFFLINE_TEXT, "You are offline. Check your connection and try again.");
});

test("a 429 names the wait in whole minutes, from the Retry-After header or the body's retryAfter", () => {
  const fromHeader = new Response("{}", { status: 429, headers: { "retry-after": "900" } });
  assert.deepEqual(authFailure("signin", fromHeader, server), { at: "signin", tone: "error", title: "Too many attempts", text: "Too many attempts. Try again in 15 minutes." });
  assert.equal(authFailure("code", { status: 429, retryAfter: 61 }, server).text, "Too many attempts. Try again in 2 minutes.", "rounded up");
  assert.equal(authFailure("code", { status: 429, retryAfter: 45 }, server).text, "Too many attempts. Try again in 1 minute.", "never 0 and singular for 1");
  assert.equal(authFailure("code", { status: 429, retryAfter: 120, headers: { get: () => "900" } }, server).text, "Too many attempts. Try again in 2 minutes.", "the body wins over the header");
});

test("a 429 with no usable wait says a few minutes", () => {
  for (const response of [new Response("{}", { status: 429 }), new Response("{}", { status: 429, headers: { "retry-after": "soon" } }), new Response("{}", { status: 429, headers: { "retry-after": "-3" } })]) {
    assert.equal(tooManyText(response), "Too many attempts. Try again in a few minutes.");
    assert.equal(waitSeconds(response), undefined);
  }
  assert.equal(waitSeconds(new Response("{}", { status: 429, headers: { "retry-after": "30" } })), 30);
});

test("any other refusal is the form's own server error, whatever the status", () => {
  for (const status of [400, 401, 403, 500, 502]) assert.deepEqual(authFailure("signin", new Response("{}", { status }), server), { at: "signin", tone: "error", ...server });
  assert.deepEqual(authFailure("link", { status: 500 }, { text: "Try again." }), { at: "link", tone: "error", text: "Try again." }, "no title unless the form gives one");
});

test("the browser is offline only when it says so; with no navigator (the server) it is not", () => {
  assert.equal(browserOffline(), false);
  const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  try {
    Object.defineProperty(globalThis, "navigator", { value: { onLine: false }, configurable: true });
    assert.equal(browserOffline(), true);
    Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
    assert.equal(browserOffline(), false);
  } finally {
    if (original) Object.defineProperty(globalThis, "navigator", original); else delete (globalThis as { navigator?: unknown }).navigator;
  }
});
