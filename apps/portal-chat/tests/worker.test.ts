import assert from "node:assert/strict";
import test from "node:test";
import { unstable_startWorker } from "wrangler";
import { DEV_SIGNING_KEY, PUBLISH_HEADER, TICKET_HEADER, TICKET_TTL_MS, signPublish, signTicket } from "../src/signing";

/*
 * Issue #375: the real Worker and ChatRoom in wrangler's local runtime (workerd), APP_ENV local, so the development key. Unsigned and expired upgrades are refused;
 * a publish reaches every socket of its room and no other room. Nothing leaves the machine.
 */
type Socket = { accept(): void; addEventListener(type: "message", listener: (event: { data: unknown }) => void): void; close(): void };
let worker: Awaited<ReturnType<typeof unstable_startWorker>>;
test.before(async () => { worker = await unstable_startWorker({ config: "wrangler.jsonc", dev: { server: { port: 0 }, inspector: false, persist: false, logLevel: "none" } } as Parameters<typeof unstable_startWorker>[0]); });
test.after(async () => { await worker?.dispose(); });

const upgrade = (ticket?: string) => worker.fetch("http://chat/connect", { headers: { upgrade: "websocket", ...(ticket ? { [TICKET_HEADER]: ticket } : {}) } });
async function open(conversation: string, accountId: string, side: "player" | "staff") {
  const response = await upgrade(await signTicket(DEV_SIGNING_KEY, { conversation, accountId, side }));
  assert.equal(response.status, 101);
  const socket = (response as unknown as { webSocket: Socket }).webSocket;
  const received: unknown[] = [];
  socket.addEventListener("message", event => received.push(JSON.parse(String(event.data))));
  socket.accept();
  return { socket, received };
}
async function publish(body: unknown) {
  const text = JSON.stringify(body);
  return worker.fetch("http://chat/publish", { method: "POST", headers: { "content-type": "application/json", [PUBLISH_HEADER]: await signPublish(DEV_SIGNING_KEY, text) }, body: text });
}
const until = async (check: () => boolean) => { for (let i = 0; i < 50 && !check(); i++) await new Promise(done => setTimeout(done, 20)); };

test("an unsigned, expired or wrongly signed upgrade is refused; anything else is not found", async () => {
  assert.equal((await upgrade()).status, 401, "unsigned");
  assert.equal((await upgrade(await signTicket(DEV_SIGNING_KEY, { conversation: "dm:p1", accountId: "p1", side: "player" }, Date.now() - 2 * TICKET_TTL_MS))).status, 401, "expired");
  assert.equal((await upgrade(await signTicket("another-key", { conversation: "dm:p1", accountId: "p1", side: "player" }))).status, 401);
  assert.equal((await worker.fetch("http://chat/publish", { method: "POST", body: "{}" })).status, 401, "unsigned publish");
  assert.equal((await worker.fetch("http://chat/")).status, 404);
});

test("a publish reaches every socket in its room and no other room", async () => {
  const alice = await open("group:g1", "player-a", "player"), staff = await open("group:g1", "staff-1", "staff"), other = await open("group:g2", "player-c", "player");
  const event = { type: "message", id: "m1", side: "player", sender: "Alice", body: "hi", createdAt: "2026-12-04T10:00:00Z" };
  const answer = await publish({ deliveries: [{ conversation: "group:g1", events: [{ to: "all", author: "player-a", event }] }] });
  assert.deepEqual(await answer.json(), { ok: true, delivered: 2 });
  await until(() => alice.received.length > 0 && staff.received.length > 0);
  assert.deepEqual(alice.received, [{ ...event, mine: true }]);
  assert.deepEqual(staff.received, [{ ...event, mine: false }]);
  await new Promise(done => setTimeout(done, 100));
  assert.deepEqual(other.received, [], "another room gets nothing");
  assert.equal((await publish({ deliveries: [{ conversation: "nope", events: [] }] })).status, 400);
  for (const { socket } of [alice, staff, other]) socket.close();
});
