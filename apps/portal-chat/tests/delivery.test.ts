import assert from "node:assert/strict";
import test from "node:test";
import { deliver, tagOf } from "../src/delivery";
import type { RoomSocket } from "../src/delivery";
import type { Envelope, SocketTag } from "../src/protocol";

/*
 * Issue #375: the room's fan-out with fake sockets. A room holds no state in memory: each socket's tag is its hibernation attachment, so the sockets the runtime hands to a
 * freshly built room (after hibernation) are enough to deliver. Each room is its own set of sockets: a publish to one never reaches another.
 */
class FakeSocket implements RoomSocket {
  sent: string[] = [];
  constructor(private attachment: unknown, private broken = false) {}
  deserializeAttachment() { return this.attachment; }
  send(message: string) { if (this.broken) throw new Error("closing"); this.sent.push(message); }
}
const tag = (accountId: string, side: SocketTag["side"]) => ({ accountId, side });
const message = (author: string): Envelope => ({ to: "all", author, event: { type: "message", id: "m1", side: "player", sender: "Alice", body: "hi", createdAt: "2026-12-04T10:00:00Z" } });

test("a publish reaches every socket in the room and no socket of another room", () => {
  const roomA = [new FakeSocket(tag("player-a", "player")), new FakeSocket(tag("player-b", "player")), new FakeSocket(tag("staff-1", "staff"))];
  const roomB = [new FakeSocket(tag("player-c", "player"))];
  assert.equal(deliver(roomA, [message("player-a")]), 3);
  assert.deepEqual(roomA.map(socket => JSON.parse(socket.sent[0]).mine), [true, false, false]);
  assert.deepEqual(roomB[0].sent, [], "another room gets nothing");
});

test("side and account audiences; a bad attachment or a closing socket is skipped", () => {
  const player = new FakeSocket(tag("player-a", "player")), staff = new FakeSocket(tag("staff-1", "staff")), junk = new FakeSocket({ side: "admin" }), closing = new FakeSocket(tag("player-b", "player"), true);
  const sent = deliver([player, staff, junk, closing], [{ to: "staff", event: { type: "changed" } }, { to: "account:player-a", event: { type: "unread", count: 2 } }, { to: "player", event: { type: "deleted", id: "m1" } }]);
  assert.equal(sent, 3);
  assert.deepEqual(staff.sent.map(text => JSON.parse(text)), [{ type: "changed" }]);
  assert.deepEqual(player.sent.map(text => JSON.parse(text)), [{ type: "unread", count: 2 }, { type: "deleted", id: "m1" }]);
  assert.deepEqual(junk.sent, []);
  assert.equal(tagOf(junk), null);
  assert.equal(tagOf(new FakeSocket(null)), null);
});

test("a room built again after hibernation delivers from the attachments alone", () => {
  // The runtime keeps the sockets and their attachments; the object is new and has nothing in memory.
  const kept = [new FakeSocket(tag("player-a", "player")), new FakeSocket(tag("staff-1", "staff"))];
  const freshRoom = { getWebSockets: () => kept };
  assert.equal(deliver(freshRoom.getWebSockets(), [message("staff-1")]), 2);
  assert.deepEqual(kept.map(socket => JSON.parse(socket.sent[0]).mine), [false, true]);
});

test("an envelope with close sends its event, then closes only the sockets it reaches (a removed member), with the removed code", () => {
  const closed: [string, number | undefined][] = [];
  const socket = (accountId: string) => Object.assign(new FakeSocket(tag(accountId, "player")), { close(code?: number) { closed.push([accountId, code]); } });
  const removed = socket("player-a"), other = socket("player-b");
  assert.equal(deliver([removed, other], [{ to: "account:player-a", event: { type: "changed" }, close: true }]), 1);
  assert.deepEqual(closed, [["player-a", 4003]]);
  assert.deepEqual(other.sent, []);
});
