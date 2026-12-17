import assert from "node:assert/strict";
import { threadPlayer } from "../src/server/messages";
import test, { mock } from "node:test";
import { verifyPublish, verifyTicket, DEV_SIGNING_KEY, PUBLISH_HEADER, TICKET_HEADER } from "@fxp/portal-chat/signing";
import type { Delivery, Envelope } from "@fxp/portal-chat/protocol";
import {
  CONTACT_REFUSALS, DELETED_LABEL, GROUP_ERRORS, GROUP_MAX_MEMBERS, RECONNECT_MAX_MS, canManageGroups, contactKind, contactRefusal, firstName, groupName, reconnectDelay, reloadsWithSocket, senderLabel, startPoll,
} from "../src/lib/messages";
import { breadcrumbsFor } from "../src/lib/nav";
import { POLL_MS } from "../src/lib/notice-alerts";
import { chatPublisher, messagesV2On } from "../src/server/chat";
import { chatGate } from "../src/server/chat-gate";
import {
  GUARDIAN_MAIL_COPY, addMembers, ageOn, createGroup, deleteGroupMessage, deleteMessageRoute, groupAccess, groupReadRoute, groupThread, groupViewer, groupsRoute, markGroupRead, membersRoute,
  playerConversations, playerGroupRoute, playerGroupUnread, removeMember, sendGroupMessage, setMuted, socketRoute, staffConversations, staffGroupRoute,
} from "../src/server/group-messages";
import type { RouteDeps } from "../src/server/group-messages";
import { playerUnread, sendStaffMessage, staffUnread } from "../src/server/messages";
import { anonymisePlayer, exportPlayerData } from "../src/server/privacy";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";

/*
 * Issue #375: group chats and live messages. The pure parts (contact filter, sender label, backoff, switch), then the server rules on a local D1: access (a player outside a
 * group gets 404, a removed player 404, a muted player 403, staff with messages.inbox are allowed, closers, parents and partners are refused), the sender label a player
 * receives (never a staff name, also in what is published), one bell notice per group until read, the tombstone, the 200-player limit, the one guardian email per minor,
 * privacy export and anonymise, the socket ticket and the Worker-entry gate. With the switch off every group route answers 404 and #266 is unchanged (messages.test.ts).
 */
const ORIGIN = "http://localhost:3000";
const request = (path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}${path}`, { method, headers: { origin: ORIGIN, host: "localhost:3000", "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
const user = (id: string, role: string, patch: Record<string, unknown> = {}) => ({ id, role, status: "active", mustChangePassword: false, name: `${id} name`, ...patch });
const ADMIN = user("admin-1", "admin", { name: "Ada Admin" }), STAFF = user("staff-1", "staff", { name: "Sam Staff" }), CLOSER = user("closer-1", "closer"), PARENT = user("parent-1", "parent"), PARTNER = user("partner-1", "partner");
const ALICE = user("player-a", "player", { name: "Alice Smith" }), BOB = user("player-b", "player", { name: "Bob Jones" }), CARL = user("player-c", "player", { name: "Carl Diaz" });
const T0 = Date.parse("2026-12-04T10:00:00Z"), MIN = 60_000;
const viewer = (who: ReturnType<typeof user>) => groupViewer(who)!;

async function seeded() {
  const opened = await openPortalDb(), { database } = opened;
  const add = (id: string, role: string, name: string, status = "active") => database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,must_change_password,is_player_approver,password_reset_required) VALUES (?,?,?,1,?,?,0,0,0)")
    .bind(id, name, `${id}@example.test`, role, status).run();
  for (const who of [ADMIN, STAFF, CLOSER, PARENT, ALICE, BOB, CARL]) await add(who.id, who.role, who.name as string);
  await add("player-off", "player", "Off Player", "disabled");
  return { ...opened, database, add };
}
const notices = (database: D1Database, accountId: string) =>
  database.prepare("SELECT kind, title, href, read_at FROM notifications WHERE account_id = ? ORDER BY created_at, rowid").bind(accountId).all<{ kind: string; title: string; href: string; read_at: string | null }>().then(rows => rows.results);
/** A publisher that records what would be sent. */
function recorder() {
  const sent: Delivery[] = [];
  return { sent, publish: async (deliveries: Delivery[]) => { sent.push(...deliveries); } };
}

test("contact filter: phones in many formats, emails, social links and handles are refused with the reason; dates, times, scores, years and plain text pass", () => {
  for (const text of ["call me on +44 7700 900123", "my number 07700900123", "0044 (0)20 7946 0958", "+1-202-555-0143", "202.555.0143 anytime", "ring 555 0143 22", "0917 123 4567"]) assert.equal(contactKind(text), "phone", text);
  for (const text of ["mail me at alice.smith@gmail.com", "ALICE@EXAMPLE.CO.UK", "alice (at) gmail dot com"]) assert.equal(contactKind(text), "email", text);
  for (const text of ["https://wa.me/447700900123", "add me instagram.com/alice", "t.me/alice", "join chat.whatsapp.com/abc", "snapchat.com/add/alice", "www.instagr.am/alice"]) assert.equal(contactKind(text), "link", text);
  for (const text of ["follow @alice_10", "IG: @alice.smith", "(@futbolista)"]) assert.equal(contactKind(text), "handle", text);
  for (const text of ["Trials on 2026-12-04 at 10:30", "born 04/12/2008", "we won 3-1 and 2-0", "January 2027 window", "I scored 12 goals in 25 games", "See you at 9:00", "@", "email the team", "a.b c", "Hi all!"]) assert.equal(contactKind(text), null, text);
  assert.equal(contactRefusal("call 07700900123"), CONTACT_REFUSALS.phone);
  assert.equal(contactRefusal("hello"), null);
});

test("names, labels and limits: a player never sees a staff name; players see other players by first name and themselves as You; staff see real names", () => {
  const staffSender = { side: "staff" as const, accountId: "staff-1", staffName: "Sam Staff", playerName: null };
  const bobSender = { side: "player" as const, accountId: "player-b", staffName: "Bob Jones", playerName: "Bob Jones" };
  assert.deepEqual(senderLabel({ side: "player", accountId: "player-a" }, staffSender), { label: "FXP team", team: true });
  assert.deepEqual(senderLabel({ side: "staff", accountId: "admin-1" }, staffSender), { label: "Sam Staff", team: false });
  assert.deepEqual(senderLabel({ side: "player", accountId: "player-a" }, bobSender), { label: "Bob", team: false });
  assert.deepEqual(senderLabel({ side: "player", accountId: "player-b" }, bobSender), { label: "You", team: false });
  assert.deepEqual(senderLabel({ side: "staff", accountId: "staff-1" }, bobSender), { label: "Bob Jones", team: false });
  assert.equal(firstName("  "), "Player");
  assert.deepEqual(groupName("  January   intake "), { ok: true, name: "January intake" });
  assert.deepEqual(groupName("x".repeat(61)), { ok: false, error: GROUP_ERRORS.name });
  assert.deepEqual(groupName(""), { ok: false, error: GROUP_ERRORS.name });
  assert.ok(canManageGroups(ADMIN));
  for (const who of [STAFF, CLOSER, PARENT, PARTNER, ALICE, user("a", "admin", { status: "disabled" })]) assert.equal(canManageGroups(who), false, who.role);
  assert.deepEqual([null, 1000, 2000, 4000, 8000, 16000, 30000].map(previous => reconnectDelay(previous)), [1000, 2000, 4000, 8000, 16000, 30000, RECONNECT_MAX_MS], "1 s, doubling, at most 30 s");
  assert.equal(ageOn("2008-12-05", T0), 17); assert.equal(ageOn("2008-12-04", T0), 18); assert.equal(ageOn(null, T0), null);
  assert.deepEqual(breadcrumbsFor("/player/messages/team").slice(1), [{ label: "Messages", href: "/player/messages" }, { label: "FXP team" }]);
  assert.deepEqual(breadcrumbsFor("/player/messages/groups/g1", "player", "Trial squad").slice(1), [{ label: "Messages", href: "/player/messages" }, { label: "Trial squad" }]);
});

test("the switch: MESSAGES_V2=on, or portal_settings messages_v2 = on; anything else is off", async () => {
  const { proxy, database } = await seeded();
  try {
    assert.equal(await messagesV2On(database, undefined), false);
    assert.equal(await messagesV2On(database, " ON "), true);
    await database.prepare("INSERT INTO portal_settings(key, value, updated_at) VALUES ('messages_v2', 'off', ?)").bind(new Date(T0).toISOString()).run();
    assert.equal(await messagesV2On(database, "yes"), false);
    await database.prepare("UPDATE portal_settings SET value = 'on' WHERE key = 'messages_v2'").run();
    assert.equal(await messagesV2On(database, undefined), true);
  } finally { await proxy.dispose(); }
});

test("access: a player outside the group or removed gets 404, a muted player 403; staff are allowed; closers, parents and partners are refused; the switch off is 404", async () => {
  const { proxy, database } = await seeded();
  try {
    const live = recorder(), deps: RouteDeps = { database, enabled: true, now: () => T0, publish: live.publish, signingKey: DEV_SIGNING_KEY };
    const created = await createGroup(deps, viewer(ADMIN), { name: "January intake", accountIds: ["player-a", "player-b", "player-off", "admin-1", "nobody"] });
    assert.ok(created.ok && created.added === 2, "only active players are added");
    const id = created.ok ? created.id : "";
    const route = (who: unknown, method = "GET", body?: unknown, enabled = true) => playerGroupRoute(request(`/api/player/messages/groups/${id}`, method, body), { ...deps, enabled }, who as never, id);

    assert.equal((await route(ALICE)).status, 200);
    assert.equal((await route(CARL)).status, 404, "not a member: as if it did not exist");
    assert.equal((await route(CARL, "POST", { body: "let me in" })).status, 404);
    assert.equal((await playerGroupRoute(request("/api/player/messages/groups/nope"), deps, ALICE, "nope")).status, 404);
    assert.equal((await route(ALICE, "GET", undefined, false)).status, 404, "switch off");
    for (const who of [CLOSER, PARENT, PARTNER, STAFF, ADMIN]) assert.equal((await route(who)).status, 403, `${who.role}: not a player route`);
    assert.equal((await route(null)).status, 401);

    // Staff with the inbox read and post in every group; closers, parents, partners and players are refused the staff routes; managing needs messages.groups.
    assert.equal((await staffGroupRoute(request(`/api/messages/groups/${id}`), deps, STAFF, id)).status, 200);
    for (const who of [CLOSER, PARENT, PARTNER, ALICE]) assert.equal((await staffGroupRoute(request(`/api/messages/groups/${id}`), deps, who, id)).status, 403, `${who.role}: staff route`);
    assert.equal((await staffGroupRoute(request(`/api/messages/groups/${id}`, "PATCH", { name: "x" }), deps, STAFF, id)).status, 403, "staff cannot rename");
    assert.equal((await groupsRoute(request("/api/messages/groups", "POST", { name: "Mine" }), deps, STAFF)).status, 403, "staff cannot create");
    assert.equal((await membersRoute(request(`/api/messages/groups/${id}/members`, "POST", { accountIds: ["player-c"] }), deps, STAFF, id)).status, 403, "staff cannot add");
    assert.equal((await staffGroupRoute(request(`/api/messages/groups/${id}`), { ...deps, enabled: false }, STAFF, id)).status, 404, "switch off");
    assert.equal((await groupsRoute(request("/api/messages/groups", "POST", { name: "X" }, { origin: "https://evil.example" }), deps, ADMIN)).status, 403, "cross-origin write");

    // Muted: reads, cannot post (403). Staff mute; unmuted posts again.
    assert.equal((await membersRoute(request(`/api/messages/groups/${id}/members`, "PATCH", { accountId: "player-b", muted: true }), deps, STAFF, id)).status, 200, "staff mute");
    assert.equal((await playerGroupRoute(request(`/api/player/messages/groups/${id}`, "POST", { body: "hello" }), deps, BOB, id)).status, 403);
    assert.equal((await playerGroupRoute(request(`/api/player/messages/groups/${id}`), deps, BOB, id)).status, 200, "a muted player still reads");
    assert.ok((await setMuted(deps, viewer(STAFF), id, "player-b", false)).ok);
    assert.equal((await playerGroupRoute(request(`/api/player/messages/groups/${id}`, "POST", { body: "back" }), deps, BOB, id)).status, 200);

    // Contact details from a player: 400 with the reason; the same text from staff is fine.
    const phone = await playerGroupRoute(request(`/api/player/messages/groups/${id}`, "POST", { body: "text me 07700 900123" }), deps, ALICE, id);
    assert.deepEqual([phone.status, (await phone.json() as { error: string }).error], [400, CONTACT_REFUSALS.phone]);
    assert.ok((await sendGroupMessage(deps, viewer(STAFF), id, { body: "Office: 020 7946 0958" })).ok, "staff messages are not checked");

    // Removed: 404 at once, history included, and the open socket is closed by the room.
    live.sent.length = 0;
    assert.equal((await membersRoute(request(`/api/messages/groups/${id}/members?accountId=player-b`, "DELETE"), deps, ADMIN, id)).status, 200);
    assert.equal((await route(BOB)).status, 404);
    assert.equal(await groupAccess(database, id, viewer(BOB)), null);
    const close = live.sent.flatMap(delivery => delivery.events.map(event => ({ conversation: delivery.conversation, ...event }))).find(event => event.close);
    assert.deepEqual(close, { conversation: `group:${id}`, to: "account:player-b", event: { type: "changed" }, close: true });
    assert.equal((await removeMember(deps, viewer(ADMIN), id, "player-b")).ok, false, "removing twice: not in the group");

    // Archived: read only for everyone.
    assert.equal((await staffGroupRoute(request(`/api/messages/groups/${id}`, "PATCH", { archived: true }), deps, ADMIN, id)).status, 200);
    assert.deepEqual(await sendGroupMessage(deps, viewer(ALICE), id, { body: "hi" }), { ok: false, status: 409, error: GROUP_ERRORS.archived });
    assert.deepEqual(await sendGroupMessage(deps, viewer(STAFF), id, { body: "hi" }), { ok: false, status: 409, error: GROUP_ERRORS.archived });
    assert.equal((await staffConversations(database, viewer(STAFF))).some(row => row.kind === "group"), false, "hidden from the list");
    assert.deepEqual((await staffConversations(database, viewer(STAFF), { archived: true })).map(row => [row.name, row.archived]), [["January intake", true]], "unless the Archived filter is on");
    assert.equal((await playerConversations(database, viewer(ALICE))).some(row => row.kind === "group"), false);
  } finally { await proxy.dispose(); }
});

test("what a player receives, stored and live, never carries a staff name; one bell notice per group until read; delete leaves a tombstone", async () => {
  const { proxy, database } = await seeded();
  try {
    const live = recorder();
    const at = (minutes: number) => ({ database, now: () => T0 + minutes * MIN, publish: live.publish });
    const created = await createGroup(at(0), viewer(ADMIN), { name: "Trial squad", accountIds: ["player-a", "player-b", "player-c"] });
    const id = created.ok ? created.id : "";
    for (const who of ["player-a", "player-b", "player-c"]) assert.deepEqual((await notices(database, who)).map(row => [row.kind, row.title]), [["group_added", "You were added to the group Trial squad"]]);

    live.sent.length = 0;
    const welcome = await sendGroupMessage(at(1), viewer(STAFF), id, { body: "Welcome, everyone" });
    assert.ok(welcome.ok && welcome.message.sender === "Sam Staff" && !welcome.message.team);
    const room = live.sent.find(delivery => delivery.conversation === `group:${id}`)!;
    const forPlayers = room.events.find(event => event.to === "player")!, forStaff = room.events.find(event => event.to === "staff")!;
    assert.equal((forPlayers.event as { sender: string }).sender, "FXP team");
    assert.doesNotMatch(JSON.stringify(forPlayers), /Sam/, "the player view of the event has no staff name");
    assert.equal(forPlayers.author, "staff-1", "the room turns the author into `mine` and never sends it on");
    assert.equal((forStaff.event as { sender: string }).sender, "Sam Staff");

    await sendGroupMessage(at(2), viewer(BOB), id, { body: "Hi from Bob" });
    await sendGroupMessage(at(3), viewer(STAFF), id, { body: "Second" });
    // Alice has not read: still one group notice (opened by the first message), and three unread messages.
    const messageNotices = async (who: string) => (await notices(database, who)).filter(row => row.kind === "group_message");
    assert.deepEqual((await messageNotices("player-a")).map(row => row.title), ["New messages in Trial squad"], "one per group until read");
    assert.equal(await playerGroupUnread(database, "player-a"), 3);
    assert.equal(await playerUnread(database, "player-a", { groups: true }), 3);
    assert.equal(await playerUnread(database, "player-a"), 0, "without the switch the #266 count is unchanged");
    assert.deepEqual((await messageNotices("player-b")).map(row => !!row.read_at), [true, false], "posting read the group for Bob (his notice closed); the next staff message opened a new one");
    assert.equal(await staffUnread(database, { groups: true }), 0, "the team's reply after Bob's message read the group for the team");

    const alice = await groupThread(database, (await groupAccess(database, id, viewer(ALICE)))!, viewer(ALICE));
    assert.deepEqual(alice.messages.map(row => [row.sender, row.team, row.mine]), [["FXP team", true, false], ["Bob", false, false], ["FXP team", true, false]]);
    assert.doesNotMatch(JSON.stringify(alice), /Sam Staff|Jones/, "no staff name and no surname for a player");

    // Reading closes the notice; the next message opens a new one.
    await markGroupRead(at(4), viewer(ALICE), id);
    assert.equal(await playerGroupUnread(database, "player-a"), 0);
    assert.ok((await notices(database, "player-a")).every(row => row.read_at), "the group's notices are read");
    await sendGroupMessage(at(5), viewer(CARL), id, { body: "Carl here" });
    assert.deepEqual((await messageNotices("player-a")).map(row => !!row.read_at), [true, false], "a new notice after reading");
    await sendGroupMessage(at(6), viewer(CARL), id, { body: "and again" });
    assert.equal(await staffUnread(database, { groups: true }), 1, "a player wrote after the team last read: one unread group");
    assert.equal((await staffConversations(database, viewer(STAFF)))[0].unread, true, "unread first in the team's list");
    // Issue #419: the two-pane inbox shows how many: Carl's two messages since the team's last post read the group (staff messages never count).
    assert.equal((await staffConversations(database, viewer(STAFF)))[0].unreadCount, 2, "the group's unread count for the team");
    assert.equal((await messageNotices("player-a")).length, 2, "still one open notice");

    // Delete: the author deletes their own (another player cannot: 403), staff delete any; the row stays as "Message deleted" for every member.
    const carls = (await groupThread(database, (await groupAccess(database, id, viewer(CARL)))!, viewer(CARL))).messages.filter(row => row.mine);
    const base = { database, enabled: true, now: () => T0 + 7 * MIN, publish: live.publish } satisfies RouteDeps;
    assert.equal((await deleteMessageRoute(request(`/api/player/messages/groups/${id}/messages/${carls[0].id}`, "DELETE"), base, BOB, id, carls[0].id, "player")).status, 403);
    live.sent.length = 0;
    assert.equal((await deleteMessageRoute(request(`/api/player/messages/groups/${id}/messages/${carls[0].id}`, "DELETE"), base, CARL, id, carls[0].id, "player")).status, 200);
    assert.deepEqual(live.sent, [{ conversation: `group:${id}`, events: [{ to: "all", event: { type: "deleted", id: carls[0].id } }] }]);
    assert.ok((await deleteGroupMessage(base, viewer(STAFF), id, carls[1].id)).ok, "staff delete any message");
    assert.ok((await deleteGroupMessage(base, viewer(STAFF), id, carls[1].id)).ok, "twice is fine");
    const stored = await database.prepare("SELECT body, deleted_at, deleted_by FROM group_messages WHERE id IN (?, ?) ORDER BY created_at").bind(carls[0].id, carls[1].id).all<{ body: string; deleted_at: string; deleted_by: string }>();
    assert.deepEqual(stored.results.map(row => [row.body, !!row.deleted_at, row.deleted_by]), [["", true, "player-c"], ["", true, "staff-1"]], "the rows stay, the text is gone");
    const view = await groupThread(database, (await groupAccess(database, id, viewer(ALICE)))!, viewer(ALICE));
    assert.deepEqual(view.messages.filter(row => row.deleted).map(row => row.body), ["", ""]);
    const list = await playerConversations(database, viewer(ALICE));
    assert.equal(list.find(row => row.kind === "group")!.preview, `Carl: ${DELETED_LABEL}`);
    assert.equal(list.find(row => row.key === "team")!.name, "FXP team", "the thread with the team is always in the list");

    // The read route works for a member and is 404 for anyone else.
    assert.equal((await groupReadRoute(request(`/api/player/messages/groups/${id}/read`, "POST", {}), base, ALICE, id, "player")).status, 200);
    await removeMember(base, viewer(ADMIN), id, "player-c");
    assert.equal((await groupReadRoute(request(`/api/player/messages/groups/${id}/read`, "POST", {}), base, CARL, id, "player")).status, 404);
  } finally { await proxy.dispose(); }
});

test("members: at most 200, added by window or stage once, only active players; the guardian of a minor gets one email, ever", async () => {
  const { proxy, database, add } = await seeded();
  try {
    const mails: Mail[] = [];
    const deps = { database, now: () => T0, mailer: async (mail: Mail) => { mails.push(mail); }, baseUrl: "https://portal.test" };
    // Alice is 16 with a guardian on file; Bob is 17 by date of birth with a guardian; Carl is an adult with a guardian.
    const guardian = async (account: string, dob: string, required: number, email: string) => {
      await database.prepare("INSERT INTO player_profiles(id,user_id,date_of_birth,guardian_required) VALUES (?,?,?,?)").bind(`pp-${account}`, account, dob, required).run();
      await database.prepare("INSERT INTO guardian_contacts(id,player_profile_id,name,email,phone,relationship) VALUES (?,?,?,?,?,?)").bind(`gc-${account}`, `pp-${account}`, "Gail Parent", email, "5550100", "parent").run();
    };
    await guardian("player-a", "2010-01-01", 1, "gail@example.test");
    await guardian("player-b", "2009-06-01", 0, "bob-parent@example.test");
    await guardian("player-c", "2000-01-01", 0, "carl-parent@example.test");
    const one = await createGroup(deps, viewer(ADMIN), { name: "One", accountIds: ["player-a", "player-b", "player-c"] });
    assert.deepEqual(mails.map(mail => [mail.to, mail.subject]), [["gail@example.test", GUARDIAN_MAIL_COPY.subject], ["bob-parent@example.test", GUARDIAN_MAIL_COPY.subject]]);
    assert.match(mails[0].text, /Alice has been added to a group chat/);
    assert.doesNotMatch(mails[0].text, /Bob|One/, "no other member and no group name in the email");
    await createGroup(deps, viewer(ADMIN), { name: "Two", accountIds: ["player-a"] });
    assert.equal(mails.length, 2, "one email per minor, ever");
    assert.ok(one.ok);

    // The limit: 200 players. Going over refuses the whole add.
    const ids: string[] = [];
    for (let index = 0; index < GROUP_MAX_MEMBERS; index++) { const id = `bulk-${index}`; ids.push(id); await add(id, "player", `Bulk ${index}`); }
    const big = await createGroup({ database, now: () => T0 }, viewer(ADMIN), { name: "Big", accountIds: ids.slice(0, 199) });
    assert.ok(big.ok && big.added === 199);
    const bigId = big.ok ? big.id : "";
    assert.deepEqual(await addMembers({ database, now: () => T0 }, viewer(ADMIN), bigId, { accountIds: ["bulk-199", "player-a"] }), { ok: false, status: 409, error: GROUP_ERRORS.full });
    assert.deepEqual(await addMembers({ database, now: () => T0 }, viewer(ADMIN), bigId, { accountIds: ["bulk-199", "bulk-0"] }), { ok: true, added: 1, guardianEmails: 0 }, "players already in are skipped");
    assert.deepEqual(await addMembers({ database, now: () => T0 }, viewer(ADMIN), bigId, { accountIds: ["player-off"] }), { ok: false, status: 400, error: GROUP_ERRORS.nobody }, "a disabled account is not a candidate");
    assert.deepEqual(await addMembers({ database, now: () => T0 }, viewer(ADMIN), bigId, { audience: { kind: "nobody" } }), { ok: false, status: 400, error: "Choose who gets the announcement." });

    // Seeded and imported accounts have ids that are not UUIDs (QA on PR #409): they can still be added.
    await add("local-player-dee@example.test", "player", "Dee Seeded");
    const seededGroup = await createGroup({ database, now: () => T0 }, viewer(ADMIN), { name: "Seeded", accountIds: ["local-player-dee@example.test"] });
    assert.ok(seededGroup.ok && seededGroup.added === 1);
    // The staff 1:1 thread finds that player too, also from a still-encoded route segment.
    assert.equal((await threadPlayer(database, encodeURIComponent("local-player-dee@example.test")))?.accountId, "local-player-dee@example.test");
    assert.equal(await threadPlayer(database, "%E0%A4%A"), null, "a broken encoding is not found");
    // Players asked for but none valid: an error, and no empty group is left behind.
    const before = (await database.prepare("SELECT COUNT(*) AS n FROM message_groups").first<{ n: number }>())!.n;
    assert.deepEqual(await createGroup({ database, now: () => T0 }, viewer(ADMIN), { name: "Nobody", accountIds: ["player-off"] }), { ok: false, status: 400, error: GROUP_ERRORS.nobody });
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM message_groups").first<{ n: number }>())!.n, before);
  } finally { await proxy.dispose(); }
});

test("privacy: the export has the player's own group messages only; anonymise takes them out of every group and clears their messages, leaving tombstones", async () => {
  const { proxy, database, files } = await seeded();
  try {
    const deps = { database, now: () => T0 };
    const created = await createGroup(deps, viewer(ADMIN), { name: "Squad", accountIds: ["player-a", "player-b"] });
    const id = created.ok ? created.id : "";
    await sendGroupMessage(deps, viewer(ALICE), id, { body: "Alice's own words" });
    await sendGroupMessage(deps, viewer(BOB), id, { body: "Bob's words" });
    const exported = await exportPlayerData(database, "player-a", T0);
    assert.deepEqual(exported?.groupMessages, [{ group: "Squad", body: "Alice's own words", sentAt: new Date(T0).toISOString(), deletedAt: null }]);
    assert.doesNotMatch(JSON.stringify(exported), /Bob's words/);

    await database.prepare("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES ('req-1', 'player-a', 'open', ?)").bind(new Date(T0).toISOString()).run();
    await anonymisePlayer({ database, files, now: () => T0 + MIN }, "req-1", { id: "admin-1" });
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM message_group_members WHERE account_id = 'player-a'").first<{ n: number }>())?.n, 0);
    const row = await database.prepare("SELECT body, sender_name, deleted_at, deleted_by FROM group_messages WHERE sender_account_id = 'player-a'").first<{ body: string; sender_name: string | null; deleted_at: string; deleted_by: string }>();
    assert.deepEqual(row, { body: "", sender_name: null, deleted_at: new Date(T0 + MIN).toISOString(), deleted_by: "admin-1" });
    const bob = await groupThread(database, (await groupAccess(database, id, viewer(BOB)))!, viewer(BOB));
    assert.deepEqual(bob.messages.map(message => [message.deleted, message.body]), [[true, ""], [false, "Bob's words"]], "the conversation still reads in order");
  } finally { await proxy.dispose(); }
});

test("the socket ticket: signed for the session's own rooms only; an upgrade that reaches the route is 503; the Worker entry forwards a signed upgrade without the cookie", async () => {
  const { proxy, database } = await seeded();
  try {
    const deps: RouteDeps = { database, enabled: true, now: () => T0, signingKey: DEV_SIGNING_KEY };
    const created = await createGroup(deps, viewer(ADMIN), { name: "Squad", accountIds: ["player-a"] });
    const id = created.ok ? created.id : "";
    const ticket = async (who: unknown, c: string, extra: RouteDeps = deps, headers: Record<string, string> = {}) => {
      const response = await socketRoute(request(`/api/chat/socket?c=${encodeURIComponent(c)}`, "GET", undefined, headers), extra, who as never);
      return { status: response.status, body: await response.json() as { ticket?: string; conversation?: string } };
    };
    const own = await ticket(ALICE, `group:${id}`);
    assert.equal(own.status, 200);
    assert.deepEqual(await verifyTicket(DEV_SIGNING_KEY, own.body.ticket, T0), { conversation: `group:${id}`, accountId: "player-a", side: "player", expires: T0 + 60_000 });
    assert.equal(await verifyTicket(DEV_SIGNING_KEY, own.body.ticket, T0 + 61_000), null, "expired after about 60 s");
    assert.equal((await ticket(ALICE, "inbox")).body.conversation, "inbox:player-a");
    assert.equal((await ticket(STAFF, "inbox")).body.conversation, "inbox:staff");
    assert.equal((await ticket(ALICE, "dm:player-a")).status, 200);
    assert.equal((await ticket(ALICE, "dm:player-b")).status, 404, "another player's thread");
    assert.equal((await ticket(BOB, `group:${id}`)).status, 404, "a group Bob is not in");
    assert.equal((await ticket(ALICE, "inbox:staff")).status, 404, "the team's room");
    assert.equal((await ticket(STAFF, "dm:player-b")).status, 200);
    assert.equal((await ticket(STAFF, "dm:admin-1")).status, 404, "not a player");
    for (const who of [CLOSER, PARENT, PARTNER, user("x", "player", { mustChangePassword: true })]) assert.equal((await ticket(who, "inbox")).status, 403, who.role);
    assert.equal((await ticket(null, "inbox")).status, 401);
    assert.equal((await ticket(user("y", "player", { status: "disabled" }), "inbox")).status, 401);
    assert.equal((await ticket(ALICE, "inbox", { ...deps, enabled: false })).status, 404, "switch off");
    assert.equal((await ticket(ALICE, "inbox", { ...deps, signingKey: undefined })).status, 503, "no key (staging or production without CHAT_SIGNING_KEY): no socket");
    assert.equal((await ticket(ALICE, "inbox", deps, { upgrade: "websocket" })).status, 503, "an upgrade that reaches Next.js (next dev): the client keeps the 30 s reload");

    // The Worker entry: only the socket upgrade is taken; it asks the portal route, then forwards the upgrade with the ticket and nothing of the browser's but the upgrade headers.
    const upgrade = new Request(`${ORIGIN}/api/chat/socket?c=inbox`, { headers: { upgrade: "websocket", connection: "Upgrade", "sec-websocket-key": "abc", "sec-websocket-version": "13", cookie: "session=secret" } });
    const seen: Request[] = [], forwarded: { url: string; headers: Headers }[] = [];
    const portal = async (inner: Request) => { seen.push(inner); return socketRoute(inner, deps, ALICE as never); };
    const chat = { fetch: async (url: string, init: RequestInit) => { forwarded.push({ url, headers: new Headers(init.headers) }); return new Response(null, { status: 200 }); } } as unknown as Fetcher;
    assert.equal(await chatGate(new Request(`${ORIGIN}/api/messages`), chat, portal), null, "anything else goes to Next.js");
    assert.equal(await chatGate(new Request(`${ORIGIN}/api/chat/socket?c=inbox`), chat, portal), null, "a plain GET goes to Next.js");
    assert.equal((await chatGate(upgrade.clone(), chat, portal))!.status, 200);
    assert.equal(seen[0].headers.get("upgrade"), null, "the portal route sees a plain GET");
    assert.equal(seen[0].headers.get("cookie"), "session=secret", "with the session");
    assert.equal(forwarded[0].url, "https://portal-chat/connect");
    assert.equal(forwarded[0].headers.get("cookie"), null, "no cookie goes to the chat Worker");
    assert.equal(forwarded[0].headers.get("sec-websocket-key"), "abc");
    assert.equal((await verifyTicket(DEV_SIGNING_KEY, forwarded[0].headers.get(TICKET_HEADER), T0))?.conversation, "inbox:player-a");
    const notMember = new Request(`${ORIGIN}/api/chat/socket?c=${encodeURIComponent(`group:${id}`)}`, { headers: { upgrade: "websocket", "sec-websocket-key": "abc" } });
    const refused = await chatGate(notMember, chat, async inner => socketRoute(inner, deps, BOB as never));
    assert.equal(refused!.status, 404, "a refusal from the portal route is returned as is");
    assert.equal((await chatGate(upgrade.clone(), undefined, portal))!.status, 503, "no CHAT binding (local dev without the Worker)");
    assert.equal((await chatGate(upgrade.clone(), { fetch: async () => { throw new Error("down"); } } as unknown as Fetcher, portal))!.status, 503);
  } finally { await proxy.dispose(); }
});

test("publishing: signed for the chat Worker; a failure or a missing binding only logs chat_publish_failed; a 1:1 staff reply goes out as FXP team to the player", async () => {
  const logged: string[] = [], original = console.error;
  console.error = (line: unknown) => { logged.push(String(line)); };
  try {
    const calls: { url: string; init: RequestInit }[] = [];
    const ok = { fetch: async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response("{}", { status: 200 }); } };
    const deliveries: Delivery[] = [{ conversation: "dm:player-a", events: [{ to: "all", event: { type: "changed" } }] }];
    await chatPublisher(ok, DEV_SIGNING_KEY, { now: () => T0 })(deliveries);
    assert.equal(calls[0].url, "https://portal-chat/publish");
    const headers = new Headers(calls[0].init.headers);
    assert.equal(await verifyPublish(DEV_SIGNING_KEY, headers.get(PUBLISH_HEADER), String(calls[0].init.body), T0), true);
    await chatPublisher(ok, DEV_SIGNING_KEY)([{ conversation: "dm:player-a", events: [] }]);
    assert.equal(calls.length, 1, "nothing to send: no call");
    await chatPublisher(undefined, DEV_SIGNING_KEY)(deliveries);
    await chatPublisher(ok, undefined)(deliveries);
    await chatPublisher({ fetch: async () => { throw new Error("down"); } }, DEV_SIGNING_KEY)(deliveries);
    await chatPublisher({ fetch: async () => new Response("no", { status: 401 }) }, DEV_SIGNING_KEY)(deliveries);
    assert.deepEqual(logged.map(line => JSON.parse(line)), Array(4).fill({ event: "chat_publish_failed" }), "the event name only");
  } finally { console.error = original; }

  const { proxy, database } = await seeded();
  try {
    const live = recorder();
    await sendStaffMessage({ database, now: () => T0, publish: live.publish, groups: true }, STAFF, "player-a", { body: "Your video is ready" });
    const dm = live.sent.find(delivery => delivery.conversation === "dm:player-a")!;
    const toPlayer = dm.events.find(event => event.to === "player") as Envelope;
    assert.equal((toPlayer.event as { sender: string }).sender, "FXP team");
    assert.doesNotMatch(JSON.stringify(toPlayer), /Sam/);
    assert.deepEqual(live.sent.find(delivery => delivery.conversation === "inbox:player-a")?.events, [{ to: "account:player-a", event: { type: "unread", count: 1 } }]);
  } finally { await proxy.dispose(); }
});

// Issue #527, AC6: with portal-chat down, a message still sends and is stored; the publish only logs (the page side is the next test).
test("portal-chat down: the send succeeds and the message is stored; the failed publish only logs chat_publish_failed", async () => {
  const logged: string[] = [], original = console.error;
  console.error = (line: unknown) => { logged.push(String(line)); };
  const { proxy, database } = await seeded();
  try {
    const down = chatPublisher({ fetch: async () => { throw new Error("portal-chat down"); } }, DEV_SIGNING_KEY);
    const sent = await sendStaffMessage({ database, now: () => T0, publish: down, groups: true }, STAFF, "player-a", { body: "Sent while the chat Worker is down" });
    assert.equal(sent.ok, true);
    const row = await database.prepare("SELECT body FROM messages WHERE player_account_id = ? ORDER BY created_at DESC LIMIT 1").bind("player-a").first<{ body: string }>();
    assert.equal(row?.body, "Sent while the chat Worker is down");
    assert.deepEqual(logged.map(line => JSON.parse(line)), [{ event: "chat_publish_failed" }]);
  } finally { console.error = original; await proxy.dispose(); }
});

// Issue #527, AC6: the page side. While the socket is not open (portal-chat down: it stays connecting or closed), the pages' poll loop reloads every 30 s; once open it stops.
test("portal-chat down: the page reloads every 30 seconds while the socket is not open, and not while it is open or the tab is hidden", () => {
  assert.deepEqual((["off", "connecting", "closed", "open"] as const).map(reloadsWithSocket), [true, true, true, false]);
  mock.timers.enable({ apis: ["setInterval"] });
  try {
    let loads = 0, socket: "connecting" | "closed" | "open" = "connecting", visible = true, onVisible = () => {};
    const stop = startPoll(() => { loads++; }, () => reloadsWithSocket(socket), { visible: () => visible, listen: tick => { onVisible = tick; return () => { onVisible = () => {}; }; } }, POLL_MS);
    mock.timers.tick(POLL_MS - 1);
    assert.equal(loads, 0, "not before 30 s");
    mock.timers.tick(1);
    assert.equal(loads, 1, "a reload at 30 s while the socket is connecting");
    socket = "closed";
    mock.timers.tick(POLL_MS);
    assert.equal(loads, 2, "and every 30 s after, the socket refused or dropped");
    visible = false;
    mock.timers.tick(POLL_MS);
    assert.equal(loads, 2, "not while the tab is hidden");
    visible = true; onVisible();
    assert.equal(loads, 3, "back on the tab: at once");
    socket = "open";
    mock.timers.tick(3 * POLL_MS);
    assert.equal(loads, 3, "the live socket replaces the reload");
    stop();
    socket = "closed";
    mock.timers.tick(POLL_MS);
    assert.equal(loads, 3, "stopped with the page");
  } finally { mock.timers.reset(); }
});

test("issue #563: a group's thread carries the team's read time for the player's Seen receipt", async () => {
  const { proxy, database } = await seeded();
  try {
    const at = (minutes: number) => ({ database, now: () => T0 + minutes * MIN });
    const created = await createGroup(at(0), viewer(ADMIN), { name: "Trial squad", accountIds: ["player-a", "player-b"] });
    const id = created.ok ? created.id : "";
    await sendGroupMessage(at(1), viewer(ALICE), id, { body: "Hello all" });
    const before = await groupThread(database, (await groupAccess(database, id, viewer(ALICE)))!, viewer(ALICE));
    assert.equal(before.staffReadAt, null);
    await markGroupRead(at(3), viewer(STAFF), id);
    const after = await groupThread(database, (await groupAccess(database, id, viewer(ALICE)))!, viewer(ALICE));
    assert.equal(after.staffReadAt, new Date(T0 + 3 * MIN).toISOString());
    await markGroupRead(at(4), viewer(ALICE), id);
    assert.equal((await groupThread(database, (await groupAccess(database, id, viewer(ALICE)))!, viewer(ALICE))).staffReadAt, new Date(T0 + 3 * MIN).toISOString(), "a player's read is not the team's");
  } finally { await proxy.dispose(); }
});
