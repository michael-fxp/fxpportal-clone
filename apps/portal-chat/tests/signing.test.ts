import assert from "node:assert/strict";
import test from "node:test";
import { DEV_SIGNING_KEY, TICKET_TTL_MS, signPublish, signTicket, signingKey, verifyPublish, verifyTicket } from "../src/signing";

/* Issue #375: the portal signs each socket upgrade (conversation, account, side, expiry) and each publish; the Worker and the room refuse anything else. */
const KEY = "a".repeat(64), NOW = Date.parse("2026-12-04T10:00:00Z");
const TICKET = { conversation: "group:g1", accountId: "player-a", side: "player" as const };

test("a ticket signed with the key verifies until it expires, about 60 s", async () => {
  const header = await signTicket(KEY, TICKET, NOW);
  assert.deepEqual(await verifyTicket(KEY, header, NOW), { ...TICKET, expires: NOW + TICKET_TTL_MS });
  assert.ok(await verifyTicket(KEY, header, NOW + TICKET_TTL_MS - 1));
  assert.equal(await verifyTicket(KEY, header, NOW + TICKET_TTL_MS), null, "expired");
});

test("seeded and imported account ids with @, . or + verify (QA on PR #409); a | or a space in an id is refused", async () => {
  for (const accountId of ["local-player-qa375a@example.test", "import.player+1"]) {
    const ticket = { conversation: `dm:${accountId}`, accountId, side: "player" as const };
    assert.deepEqual(await verifyTicket(KEY, await signTicket(KEY, ticket, NOW), NOW), { ...ticket, expires: NOW + TICKET_TTL_MS });
  }
  for (const accountId of ["a|b", "a b"]) assert.equal(await verifyTicket(KEY, await signTicket(KEY, { conversation: "inbox:staff", accountId, side: "staff" }, NOW), NOW), null);
});

test("an unsigned, tampered, wrongly keyed or malformed ticket is refused", async () => {
  const header = await signTicket(KEY, TICKET, NOW);
  assert.equal(await verifyTicket(KEY, null, NOW), null, "unsigned");
  assert.equal(await verifyTicket(KEY, "", NOW), null);
  assert.equal(await verifyTicket("b".repeat(64), header, NOW), null, "another key");
  assert.equal(await verifyTicket(undefined, header, NOW), null, "no key: refuse");
  for (const [from, to] of [["group:g1", "group:g2"], ["player-a", "player-b"], ["|player|", "|staff|"]]) assert.equal(await verifyTicket(KEY, header.replace(from, to), NOW), null, `${from} changed`);
  const parts = header.split("|");
  assert.equal(await verifyTicket(KEY, [...parts.slice(0, 3), String(NOW + 10 * TICKET_TTL_MS), parts[4]].join("|"), NOW), null, "a later expiry breaks the signature");
  assert.equal(await verifyTicket(KEY, `${header}|x`, NOW), null);
  assert.equal(await verifyTicket(KEY, await signTicket(KEY, { ...TICKET, conversation: "room:x" }, NOW), NOW), null, "unknown conversation kind");
  assert.equal(await verifyTicket(KEY, await signTicket(KEY, TICKET, NOW, 10 * TICKET_TTL_MS), NOW), null, "too long a life");
});

test("a publish is signed over its exact body", async () => {
  const body = JSON.stringify({ deliveries: [] });
  const header = await signPublish(KEY, body, NOW);
  assert.equal(await verifyPublish(KEY, header, body, NOW), true);
  assert.equal(await verifyPublish(KEY, header, `${body} `, NOW), false, "another body");
  assert.equal(await verifyPublish("b".repeat(64), header, body, NOW), false);
  assert.equal(await verifyPublish(KEY, header, body, NOW + TICKET_TTL_MS), false, "expired");
  assert.equal(await verifyPublish(KEY, null, body, NOW), false, "unsigned");
  assert.equal(await verifyPublish(undefined, header, body, NOW), false);
});

test("the development key is used only when APP_ENV is local or unset; staging and production without a key refuse", () => {
  assert.equal(signingKey(" k1 ", "production"), "k1");
  assert.equal(signingKey(undefined, undefined), DEV_SIGNING_KEY);
  assert.equal(signingKey("", "local"), DEV_SIGNING_KEY);
  assert.equal(signingKey(undefined, " Local "), DEV_SIGNING_KEY);
  assert.equal(signingKey(undefined, "staging"), undefined);
  assert.equal(signingKey("  ", "production"), undefined);
});
