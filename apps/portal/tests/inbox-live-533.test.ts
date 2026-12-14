import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { ChatEvent } from "@fxp/portal-chat/protocol";
import { createInboxHub, withMessagesBadge } from "../src/lib/inbox-live";
import { givesUp, runSocketLoop } from "../src/lib/chat-socket-loop";
import type { SocketLike, SocketState } from "../src/lib/chat-socket-loop";
import { SOCKET_CLOSE_REMOVED } from "../src/lib/messages";
import { createGroup, groupViewer, unreadRoute } from "../src/server/group-messages";
import type { RouteDeps } from "../src/server/group-messages";
import { sendPlayerMessage } from "../src/server/messages";
import { openPortalDb } from "./portal-db";

/*
 * Issue #533: live messages without the refresh storm. One inbox socket per page (the hub) moves the Messages badge and the lists from the event, with a light JSON count read
 * for "changed" and after a read, never router.refresh(); the socket stops after a 401 or 403 handshake; shell and list links do not prefetch; GET /api/chat/unread.
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/** Timers run by hand. */
function clock() {
  let next = 1;
  const due = new Map<number, { run: () => void; ms: number }>();
  return {
    timers: { set: (run: () => void, ms: number) => { const id = next++; due.set(id, { run, ms }); return id; }, clear: (id: never) => { due.delete(id); },
      every: (run: () => void, ms: number) => { const id = next++; due.set(id, { run, ms: -ms }); return id; }, stopEvery: (id: never) => { due.delete(id); } },
    /** The one-off timers waiting, by delay. */ pending: () => [...due.values()].filter(timer => timer.ms >= 0).map(timer => timer.ms),
    fire() { for (const [id, timer] of [...due]) if (timer.ms >= 0) { due.delete(id); timer.run(); } },
  };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test("hub: an 'unread' event sets the badge from its count with no request; listeners all get it from the one socket", async () => {
  const time = clock();
  let fetches = 0;
  const hub = createInboxHub({ initialUnread: 2, fetchCount: async () => { fetches++; return 9; }, timers: time.timers });
  const badge: number[] = [], list: ChatEvent[] = [], player: ChatEvent[] = [];
  hub.watchUnread(() => badge.push(hub.unread()));
  hub.subscribe(event => { list.push(event); });
  hub.subscribe(event => { player.push(event); });
  hub.emit({ type: "unread", count: 3 });
  time.fire(); await settle();
  assert.equal(hub.unread(), 3);
  assert.deepEqual(badge, [3]);
  assert.equal(fetches, 0, "the count came with the event");
  assert.deepEqual(list, [{ type: "unread", count: 3 }]);
  assert.deepEqual(player, list, "both listeners share the one hub (one socket)");
  hub.emit({ type: "message", id: "m1", side: "player", sender: "Alice", body: "hi", createdAt: "2026-12-11T10:00:00Z" });
  assert.equal(time.pending().length, 0, "a message event asks for nothing");
});

test("hub: 'changed' reads the count once (coalesced, light JSON), unless a listener reads it itself; an 'unread' event cancels a pending read", async () => {
  const time = clock();
  let fetches = 0;
  const hub = createInboxHub({ initialUnread: 5, fetchCount: async () => { fetches++; return 1; }, delay: 1000, timers: time.timers });
  hub.emit({ type: "changed" }); hub.emit({ type: "changed" }); hub.emit({ type: "changed" });
  assert.deepEqual(time.pending(), [1000], "three events, one scheduled read");
  time.fire(); await settle();
  assert.equal(fetches, 1);
  assert.equal(hub.unread(), 1);

  const off = hub.subscribe(event => event.type === "changed");
  hub.emit({ type: "changed" });
  assert.deepEqual(time.pending(), [], "the staff list's conversations answer carries the count");
  off();

  hub.refreshCount();
  hub.emit({ type: "unread", count: 4 });
  time.fire(); await settle();
  assert.equal(fetches, 1, "the event's count wins; no read");
  assert.equal(hub.unread(), 4);

  const failing = createInboxHub({ initialUnread: 7, fetchCount: async () => null, timers: time.timers });
  failing.emit({ type: "changed" }); time.fire(); await settle();
  assert.equal(failing.unread(), 7, "a failed read keeps the number");
  failing.setUnread(-3);
  assert.equal(failing.unread(), 0);
});

test("the Messages badge: only the Messages item changes, 0 removes the badge", () => {
  const groups = [{ label: "Work", items: [{ label: "Approvals", href: "/approvals", badge: 2 }] }, { label: "Inbox", items: [{ label: "Messages", href: "/messages", badge: 1 }] }];
  const live = withMessagesBadge(groups, "/messages", 6);
  assert.equal(live[0], groups[0], "other groups are untouched");
  assert.deepEqual(live[1].items, [{ label: "Messages", href: "/messages", badge: 6 }]);
  assert.equal(withMessagesBadge(groups, "/messages", 0)[1].items[0].badge, undefined);
});

/** A socket loop over fake sockets; `probeStatus` is what the plain GET answers. */
function loop(probeStatus: number | null) {
  const time = clock(), sockets: SocketLike[] = [], states: SocketState[] = [], events: string[] = [];
  let probes = 0, state: SocketState = "connecting";
  const stop = runSocketLoop({
    open: () => { const socket: SocketLike = { onopen: null, onmessage: null, onclose: null, send: () => undefined, close: () => undefined }; sockets.push(socket); return socket; },
    probe: async () => { probes++; return probeStatus; },
    onEvent: data => events.push(data),
    onState: update => { state = update(state); states.push(state); },
    timers: time.timers,
  });
  return { time, sockets, states, events, stop, probes: () => probes };
}

for (const status of [401, 403]) {
  test(`socket: a handshake refused with ${status} stops reconnecting for good`, async () => {
    const run = loop(status);
    run.sockets[0].onclose!({ code: 1006 });
    await settle();
    assert.equal(run.probes(), 1, "one plain GET to read the status a browser cannot see");
    assert.deepEqual(run.time.pending(), [], "no retry is scheduled");
    run.time.fire(); await settle();
    assert.equal(run.sockets.length, 1, "never reconnects");
    assert.equal(givesUp(status), true);
  });
}

test("socket: other failures keep the backoff (1 s, doubling); an open socket that drops retries without a probe; 4003 stops; messages reach the page", async () => {
  for (const status of [503, 404, 500, null]) {
    const run = loop(status);
    run.sockets[0].onclose!({ code: 1006 }); await settle();
    assert.deepEqual(run.time.pending(), [1000], String(status));
    run.time.fire();
    assert.equal(run.sockets.length, 2, `${status}: tries again`);
    run.sockets[1].onclose!({ code: 1006 }); await settle();
    assert.deepEqual(run.time.pending(), [2000], `${status}: doubles`);
    run.stop();
  }
  const run = loop(401);
  run.sockets[0].onopen!();
  run.sockets[0].onmessage!({ data: "pong" }); run.sockets[0].onmessage!({ data: '{"type":"changed"}' });
  assert.deepEqual(run.events, ['{"type":"changed"}']);
  run.sockets[0].onclose!({ code: 1006 }); await settle();
  assert.equal(run.probes(), 0, "a socket that was open was not refused");
  assert.deepEqual(run.time.pending(), [1000]);
  run.time.fire();
  run.sockets[1].onopen!();
  run.sockets[1].onclose!({ code: SOCKET_CLOSE_REMOVED }); await settle();
  assert.deepEqual(run.time.pending(), [], "removed from the group: stops");
  assert.deepEqual(run.states.filter((value, index, all) => value !== all[index - 1]), ["connecting", "open", "closed", "open", "closed"]);
});

test("no inbox event, message or read refreshes the page: badge and lists update from the shared socket", () => {
  const groups = read("src/components/group-messages.tsx"), inbox = read("src/components/staff-inbox.tsx"), messages = read("src/components/messages.tsx");
  const layout = read("src/app/(app)/layout.tsx"), provider = read("src/components/inbox-live.tsx");
  // The only router.refresh() left in the group screens is the fallback without a shared socket (messages_v2 off never renders them).
  assert.equal(groups.match(/router\.refresh\(\)/g)?.length, 1);
  assert.match(groups, /function useRefreshSoon\(\)[\s\S]*?router\.refresh\(\)[\s\S]*?useAfterRead\(useRefreshSoon\(\)\)/);
  assert.doesNotMatch(groups + inbox, /useChatSocket\("inbox"/, "no component opens its own inbox socket");
  assert.doesNotMatch(groups, /ChatBadgeListener/);
  assert.match(inbox, /useInboxEvents\(live,/);
  assert.match(groups, /useInboxEvents\(true,/);
  // The staff thread's read after a live message: the badge's light read, not a page refresh.
  assert.match(messages, /afterRead = useAfterRead\(serverRefresh\)/);
  assert.match(messages, /markRead\(`\/api\/messages\/\$\{encodeURIComponent\(id\)\}\/read`\)\) afterRead\(\)/);
  // One provider per page around each shell: the page's one inbox socket.
  assert.equal(layout.match(/<InboxLiveProvider /g)?.length, 2);
  assert.equal(provider.match(/useChatSocket\(/g)?.length, 2, "the provider's socket, and a fallback that opens only without a provider");
  // Issue #537: a page opens its own only without a provider, or once the provider's streamed state says messages_v2 is off; never while it is streaming.
  assert.match(provider, /useChatSocket\(own \? "inbox" : null/);
});

test("shell and list links do not prefetch", () => {
  assert.match(read("src/components/nav-link.tsx"), /<Link prefetch=\{false\} \{\.\.\.props\} ref=\{ref\}/);
  const shell = read("src/components/portal-shell.tsx"), player = read("src/components/player-portal-shell.tsx");
  assert.match(shell, /Link=\{NavLink as ShellLink\}/);
  assert.doesNotMatch(shell + player, /from "next\/link"/);
  assert.match(player, /<NavLink href=\{tab\.href\}/);
  for (const file of ["src/components/staff-inbox.tsx", "src/components/group-messages.tsx"]) assert.match(read(file), /link=\{\(item, content, props\) => <NavLink href=\{item\.href\}/, file);
  // QA of #541: the Archived and back links on /messages and the thread pages, and the /players page links, do not prefetch either.
  for (const file of ["src/components/staff-inbox.tsx", "src/components/group-messages.tsx", "src/components/players-page.tsx"]) assert.doesNotMatch(read(file), /from "next\/link"|<Link\b/, file);
});

const ORIGIN = "http://localhost:3000";
const user = (id: string, role: string, patch: Record<string, unknown> = {}) => ({ id, role, status: "active", mustChangePassword: false, name: `${id} name`, ...patch });
const ADMIN = user("admin-1", "admin"), STAFF = user("staff-1", "staff"), CLOSER = user("closer-1", "closer"), ALICE = user("player-a", "player", { name: "Alice Smith" });

test("GET /api/chat/unread: the team's count for staff, a player's own; signed out 401, no access 403, switch off 404", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    for (const who of [ADMIN, STAFF, CLOSER, ALICE]) await database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,must_change_password,is_player_approver,password_reset_required) VALUES (?,?,?,1,?,?,0,0,0)")
      .bind(who.id, who.name, `${who.id}@example.test`, who.role, "active").run();
    const deps: RouteDeps = { database, enabled: true, now: () => Date.parse("2026-12-11T10:00:00Z") };
    const ask = async (who: unknown, extra: RouteDeps = deps) => { const response = await unreadRoute(new Request(`${ORIGIN}/api/chat/unread`, { headers: { origin: ORIGIN } }), extra, who as never); return { status: response.status, body: await response.json() as { unread?: number } }; };
    assert.deepEqual(await ask(STAFF), { status: 200, body: { unread: 0 } });
    await sendPlayerMessage({ database, groups: true }, ALICE, { body: "Hello team" });
    await createGroup(deps, groupViewer(ADMIN)!, { name: "Squad", accountIds: ["player-a"] });
    assert.deepEqual(await ask(STAFF), { status: 200, body: { unread: 1 } });
    assert.deepEqual(await ask(ADMIN), { status: 200, body: { unread: 1 } });
    assert.equal((await ask(ALICE)).status, 200);
    assert.equal((await ask(null)).status, 401);
    assert.equal((await ask(CLOSER)).status, 403);
    assert.equal((await ask(STAFF, { ...deps, enabled: false })).status, 404);
  } finally { await proxy.dispose(); }
});

// QA of #541 (B1): Chrome throws "Illegal invocation" when setTimeout and friends run with `this` set to another object (a `{ set: setTimeout }` default). The stubs below
// throw the same way, so the default timers of the socket loop and of the hub must call them bare.
test("the default timers call the real ones bare (Chrome's Illegal invocation)", async () => {
  const names = ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] as const, real = Object.fromEntries(names.map(name => [name, globalThis[name]]));
  const calls: string[] = [];
  for (const name of names) (globalThis as Record<string, unknown>)[name] = function (this: unknown, ...args: unknown[]) {
    if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
    calls.push(name);
    return (real[name] as (...rest: unknown[]) => unknown).apply(globalThis, args);
  };
  try {
    const sockets: SocketLike[] = [];
    const stop = runSocketLoop({
      open: () => { const socket: SocketLike = { onopen: null, onmessage: null, onclose: null, send: () => undefined, close: () => undefined }; sockets.push(socket); return socket; },
      probe: async () => 503, onEvent: () => undefined, onState: () => undefined,
    });
    sockets[0].onclose!({ code: 1006 }); await settle();
    assert.ok(calls.includes("setTimeout"), "a refused socket schedules its retry (backoff)");
    stop();
    assert.ok(calls.includes("clearTimeout"));
    const opened = runSocketLoop({
      open: () => { const socket: SocketLike = { onopen: null, onmessage: null, onclose: null, send: () => undefined, close: () => undefined }; sockets.push(socket); return socket; },
      probe: async () => 503, onEvent: () => undefined, onState: () => undefined,
    });
    sockets.at(-1)!.onopen!();
    assert.ok(calls.includes("setInterval"), "the keepalive ping starts");
    opened();
    assert.ok(calls.includes("clearInterval"));
    let reads = 0;
    const hub = createInboxHub({ initialUnread: 3, fetchCount: async () => { reads++; return 0; }, delay: 1 });
    hub.refreshCount();
    await new Promise(resolve => real.setTimeout.call(globalThis, resolve, 20));
    assert.equal(reads, 1, "a read after marking read reaches GET /api/chat/unread");
    assert.equal(hub.unread(), 0);
    hub.refreshCount(); hub.stop();
  } finally { for (const name of names) (globalThis as Record<string, unknown>)[name] = real[name]; }
});
