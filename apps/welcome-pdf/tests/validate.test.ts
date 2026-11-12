import assert from "node:assert/strict";
import test from "node:test";
import { LIMITS, ValidationError, parseWelcomeValues } from "../src/validate";

const GOOD = { recipientName: "Ana Player", portalUrl: "https://portal.example/login", playerEmail: "ana.player@example.com", contact: "help@fut.example / +1 555 0100" };
const bad = (patch: Record<string, unknown>) => assert.throws(() => parseWelcomeValues({ ...GOOD, ...patch }), ValidationError, JSON.stringify(patch).slice(0, 80));

test("a good request is accepted and trimmed", () => {
  assert.deepEqual(parseWelcomeValues({ recipientName: " Ana Player ", portalUrl: " https://portal.example/login ", playerEmail: " ana.player@example.com ", contact: "  help  " }), { recipientName: "Ana Player", portalUrl: "https://portal.example/login", playerEmail: "ana.player@example.com", contact: "help" });
  assert.equal(parseWelcomeValues({ ...GOOD, playerEmail: "ana+tag@sub.example.co.uk" }).playerEmail, "ana+tag@sub.example.co.uk");
});

test("the portal address must be an https address without credentials and within the limit", () => {
  for (const portalUrl of ["http://portal.example/login", "http://localhost.evil.example/login", "http://127.0.0.1.evil.example/", "javascript:alert(1)", "portal.example", "ftp://portal.example", "https://user:pass@portal.example", "https://", "", "   ", 5, null, "https://x.example/" + "a".repeat(LIMITS.portalUrl)]) bad({ portalUrl });
});

test("a local run may use http on localhost or 127.0.0.1 and nothing else over http", () => {
  for (const portalUrl of ["http://localhost:3000/login", "http://127.0.0.1:3000/login"]) assert.equal(parseWelcomeValues({ ...GOOD, portalUrl }).portalUrl, portalUrl);
});

test("the email must look like an email address and fit; list, display-name and markup forms are refused", () => {
  for (const playerEmail of ["nope", "a@b", "a b@example.com", "a@@example.com", "<a@example.com>", "a@example.com, b@example.com", "Ana <a@example.com>", '"a"@example.com', "a@example.com\nBcc: x@y.test", "", 7, "a".repeat(LIMITS.playerEmail) + "@example.com"]) bad({ playerEmail });
});

test("the greeting name is one short line of text", () => {
  for (const recipientName of ["", "   ", "Ana\nPlayer", "a".repeat(LIMITS.recipientName + 1), 3, undefined]) bad({ recipientName });
});

test("the contact is one short line of text", () => {
  for (const contact of ["", "   ", "line one\nline two", "tab\there", "a".repeat(LIMITS.contact + 1), 3, undefined, ["help"]]) bad({ contact });
  assert.equal(parseWelcomeValues({ ...GOOD, contact: "a".repeat(LIMITS.contact) }).contact.length, LIMITS.contact);
});

test("only the four known fields: a missing one, an extra one and a body that is not an object are refused", () => {
  for (const key of Object.keys(GOOD)) assert.throws(() => parseWelcomeValues(Object.fromEntries(Object.entries(GOOD).filter(([name]) => name !== key))), ValidationError, key);
  bad({ extra: "x" });
  for (const body of [null, undefined, "text", 5, [], [GOOD]]) assert.throws(() => parseWelcomeValues(body), ValidationError);
});

test("an error names the field, never its value", () => {
  try { parseWelcomeValues({ ...GOOD, playerEmail: "secret person@example.com" }); assert.fail("should throw"); }
  catch (error) { assert.ok(error instanceof ValidationError); assert.doesNotMatch(error.message, /secret|example\.com/); assert.match(error.message, /playerEmail/); }
});
