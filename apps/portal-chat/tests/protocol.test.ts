import assert from "node:assert/strict";
import test from "node:test";
import { STAFF_INBOX, dmConversation, frameFor, groupConversation, isConversation, parsePublish, playerInbox, reaches } from "../src/protocol";
import type { Envelope } from "../src/protocol";

/* Issue #375: who in a room gets an event, and what each socket is sent (never the author's account id). */
const PLAYER = { accountId: "player-a", side: "player" as const }, OTHER = { accountId: "player-b", side: "player" as const }, STAFF = { accountId: "staff-1", side: "staff" as const };

test("conversation names", () => {
  assert.deepEqual([dmConversation("p1"), groupConversation("g1"), STAFF_INBOX, playerInbox("p1")], ["dm:p1", "group:g1", "inbox:staff", "inbox:p1"]);
  for (const ok of ["dm:p1", "group:abc-1_2", "inbox:staff", "dm:local-player-qa375a@example.test", "inbox:import.player+1"]) assert.equal(isConversation(ok), true, ok);
  for (const bad of ["dm:", "room:x", "dm:a|b", "group:" + "x".repeat(129), "dm:a b", "dm:a:b", 5, null]) assert.equal(isConversation(bad), false, String(bad));
});

test("an envelope reaches everyone, one side or one account", () => {
  assert.ok(reaches("all", PLAYER) && reaches("all", STAFF));
  assert.ok(reaches("player", PLAYER) && !reaches("player", STAFF));
  assert.ok(reaches("staff", STAFF) && !reaches("staff", PLAYER));
  assert.ok(reaches("account:player-a", PLAYER) && !reaches("account:player-a", OTHER) && !reaches("account:player-a", STAFF));
});

test("each socket gets `mine` for a message with an author, and never the author's id", () => {
  const envelope: Envelope = { to: "player", author: "player-a", event: { type: "message", id: "m1", side: "player", sender: "Alice", body: "hi", createdAt: "2026-12-04T10:00:00Z" } };
  assert.deepEqual(JSON.parse(frameFor(envelope, PLAYER)), { ...envelope.event, mine: true });
  assert.deepEqual(JSON.parse(frameFor(envelope, OTHER)), { ...envelope.event, mine: false });
  assert.doesNotMatch(frameFor(envelope, OTHER), /player-a/);
  assert.deepEqual(JSON.parse(frameFor({ to: "all", event: { type: "deleted", id: "m1" } }, OTHER)), { type: "deleted", id: "m1" });
  assert.deepEqual(JSON.parse(frameFor({ to: "account:player-a", event: { type: "unread", count: 3 } }, PLAYER)), { type: "unread", count: 3 });
});

test("a publish body is checked", () => {
  const good = { deliveries: [{ conversation: "group:g1", events: [{ to: "staff", event: { type: "changed" } }, { to: "account:p1", event: { type: "unread", count: 1 } }] }] };
  assert.deepEqual(parsePublish(good), good);
  assert.deepEqual(parsePublish({ deliveries: [] }), { deliveries: [] });
  for (const bad of [null, {}, { deliveries: "x" }, { deliveries: [{ conversation: "x", events: [] }] }, { deliveries: [{ conversation: "dm:p1", events: [{ to: "everyone", event: { type: "changed" } }] }] },
    { deliveries: [{ conversation: "dm:p1", events: [{ to: "all", event: { type: "typing" } }] }] }, { deliveries: [{ conversation: "dm:p1", events: [{ to: "account:a|b", event: { type: "changed" } }] }] },
    { deliveries: Array.from({ length: 301 }, () => ({ conversation: "dm:p1", events: [] })) }]) assert.equal(parsePublish(bad), null, JSON.stringify(bad).slice(0, 80));
});
