import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MessageThread, ThreadList } from "@fxp/design-system";
import type { Delivery } from "@fxp/portal-chat/protocol";
import { directConversation } from "../src/lib/inbox-rows";
import { senderBadge, staffChatItems } from "../src/lib/messages";
import { listNotifications, markGuardianNoticesRead, markNotificationsRead } from "../src/server/notifications";
import { playerMessagesRoute, playerReadRoute, inbox, markPlayerRead, runMessageEmails, sendPlayerMessage, sendStaffMessage, staffThread } from "../src/server/messages";
import { unreadRoute } from "../src/server/group-messages";
import { resolvePortalContext } from "../src/server/portal-context";
import type { PortalUser } from "../src/server/portal-context";
import type { SessionUser } from "../src/server/account-auth";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";

/*
 * Issue #604 (epic #606, #605 criterion 7): the team sees who wrote each message in the child's 1:1 thread (Player or Guardian), a guardian's message reaches the team's bell, and the
 * player and each linked guardian keep their own unread state for the thread and the bell. The guardian uses the player's Messages screens (`/player/messages/team`), so these
 * tests run the same routes and server functions those screens call, with a guardian from the real portal boundary (`resolvePortalContext`) on a local D1.
 */
Object.assign(globalThis, { React });
const ORIGIN = "http://localhost:3000", T0 = Date.parse("2026-11-20T10:00:00Z"), MIN = 60_000;
const at = (minutes: number) => new Date(T0 + minutes * MIN).toISOString();
const account = (id: string, name: string, role: string): SessionUser => ({ id, name, email: `${id}@example.test`, role, status: "active", emailVerified: 1, hubs: [], mustChangePassword: false, isPlayerApprover: false });
const ALEX = account("player-alex", "Alex Player", "player"), PAT = account("parent-pat", "Pat Parent", "parent"), OLA = account("parent-ola", "Ola Other", "parent");
const ADA = account("admin-ada", "Ada Admin", "admin"), BEN = account("admin-ben", "Ben Admin", "admin");
const request = (path: string, method = "GET", body?: unknown) =>
  new Request(`${ORIGIN}${path}`, { method, headers: { origin: ORIGIN, host: "localhost:3000", "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
type Thread = { messages: { body: string; sender: string; role: string; mine?: boolean }[]; unread: number };

/** Alex, linked to Pat and Ola (links made before every message), two admins. */
async function seeded() {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [], live: Delivery[] = [];
  for (const who of [ALEX, PAT, OLA, ADA, BEN]) {
    await database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,must_change_password,password_reset_required) VALUES (?,?,?,1,?,'active',0,0)").bind(who.id, who.name, who.email, who.role).run();
  }
  for (const parent of [PAT, OLA]) await database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id, created_at) VALUES (?, ?, '2026-11-01 00:00:00')").bind(parent.id, ALEX.id).run();
  const clock = { at: T0 };
  const deps = () => ({ database, now: () => clock.at, publish: async (deliveries: Delivery[]) => { live.push(...deliveries); } });
  const guardianFor = async (parent: SessionUser): Promise<PortalUser> => {
    const portal = await resolvePortalContext(async () => database, parent, ALEX.id);
    assert.equal(portal.kind, "context", JSON.stringify(portal));
    return (portal as Extract<typeof portal, { kind: "context" }>).context.player;
  };
  const player: PortalUser = { ...ALEX, actorId: ALEX.id, actorName: ALEX.name };
  const thread = async (who: PortalUser) => (await (await playerMessagesRoute(request("/api/player/messages"), deps(), who)).json()) as Thread;
  const read = async (who: PortalUser) => assert.equal((await playerReadRoute(request("/api/player/messages/read", "POST", {}), deps(), who)).status, 200);
  const after = (minutes: number) => { clock.at = T0 + minutes * MIN; };
  return { ...opened, database, sent, live, deps, guardianFor, player, thread, read, after };
}

test("a guardian's message is saved with their name and the Guardian role, reaches the player and the team, and rings the team's bell naming both", async () => {
  const s = await seeded();
  try {
    const pat = await s.guardianFor(PAT);
    await sendPlayerMessage(s.deps(), s.player, { body: "Alex here" }); // the player's own message first
    s.after(1);
    const sent = await playerMessagesRoute(request("/api/player/messages", "POST", { body: "Hello team, Pat here." }), s.deps(), pat);
    assert.equal(sent.status, 200);

    const row = await s.database.prepare("SELECT sender_side, sender_role, sender_account_id, sender_name FROM messages WHERE body = 'Hello team, Pat here.'").first();
    assert.deepEqual(row, { sender_side: "player", sender_role: "guardian", sender_account_id: PAT.id, sender_name: PAT.name });
    assert.equal((await s.database.prepare("SELECT sender_role FROM messages WHERE body = 'Alex here'").first<{ sender_role: string }>())?.sender_role, "player");

    // Everyone sees it at once: the team by name and role, the player by the guardian's name, the guardian as "You".
    const team = await staffThread(s.database, ALEX.id, ADA.id);
    assert.deepEqual(team?.messages.map(message => [message.sender, message.role]), [["Alex Player", "player"], ["Pat Parent", "guardian"]]);
    assert.deepEqual((await s.thread(s.player)).messages.map(message => [message.sender, message.role, !!message.mine]), [["You", "player", true], ["Pat Parent", "guardian", false]]);
    assert.deepEqual((await s.thread(pat)).messages.map(message => [message.sender, message.role, !!message.mine]), [["Alex Player", "player", false], ["You", "guardian", true]]);
    assert.deepEqual((await s.thread(await s.guardianFor(OLA))).messages.map(message => [message.sender, !!message.mine]), [["Alex Player", false], ["Pat Parent", false]], "another guardian sees Pat by name");

    // The bell: both admins, the guardian and the player named; the player-sent one is unchanged.
    const bell = async (id: string) => (await listNotifications(s.database, id, 50)).items.map(item => `${item.title} -> ${item.href}`);
    assert.deepEqual(await bell(ADA.id), ["New message from Pat Parent, guardian of Alex Player -> /messages/player-alex", "New message from Alex Player -> /messages/player-alex"]);
    assert.equal((await bell(BEN.id)).length, 2);
    assert.deepEqual(await bell(PAT.id), [], "nothing for the guardian's own account");

    // Live: the player's room gets one event, "mine" only for the guardian's own socket, named and typed as the guardian; no unread count goes to the player's side.
    const dm = s.live.filter(delivery => delivery.conversation === `dm:${ALEX.id}`).at(-1)!;
    assert.deepEqual(dm.events.map(envelope => [envelope.to, envelope.author, (envelope.event as { role?: string; sender?: string }).role, (envelope.event as { sender?: string }).sender]),
      [["player", PAT.id, "guardian", "Pat Parent"], ["staff", PAT.id, "guardian", "Pat Parent"]]);
    assert.ok(!s.live.some(delivery => delivery.conversation === `inbox:${ALEX.id}`), "no player-side unread push for a message from the player's own side");
  } finally { await s.proxy.dispose(); }
});

test("a guardian's message does not clear the player's unread or the team's Seen receipt; the player's own message still does", async () => {
  const s = await seeded();
  try {
    const pat = await s.guardianFor(PAT);
    await sendStaffMessage(s.deps(), ADA, ALEX.id, { body: "Welcome" });
    s.after(1);
    await sendPlayerMessage(s.deps(), pat, { body: "Pat replies" });
    assert.equal((await s.thread(s.player)).unread, 1, "the player has not read the team's message");
    assert.equal((await staffThread(s.database, ALEX.id, ADA.id))?.playerReadAt, null, "no Seen receipt from the player");
    assert.equal((await s.thread(pat)).unread, 0, "the guardian has read the thread by writing in it");
    s.after(2);
    await sendPlayerMessage(s.deps(), s.player, { body: "Alex replies" });
    assert.equal((await s.thread(s.player)).unread, 0);
    assert.equal((await staffThread(s.database, ALEX.id, ADA.id))?.playerReadAt, at(2));
  } finally { await s.proxy.dispose(); }
});

test("the team's thread and inbox: Player and Guardian badges on incoming messages and rows, none on the team's", async () => {
  const s = await seeded();
  try {
    const pat = await s.guardianFor(PAT);
    await sendPlayerMessage(s.deps(), s.player, { body: "From Alex" });
    s.after(1); await sendPlayerMessage(s.deps(), pat, { body: "From Pat" });
    s.after(2); await sendStaffMessage(s.deps(), ADA, ALEX.id, { body: "From the team" });

    const thread = (await staffThread(s.database, ALEX.id, BEN.id))!;
    const html = renderToStaticMarkup(createElement(MessageThread, { variant: "chat", items: staffChatItems(thread.messages, thread.playerReadAt, "UTC", T0 + 5 * MIN) }));
    const bubbles = html.split('<li ').slice(1);
    const plain = (bubble: string) => bubble.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    assert.match(bubbles.find(item => item.includes("From Alex"))!, /Alex Player<span class="fxp-status fxp-status--neutral">Player<\/span>/);
    assert.match(bubbles.find(item => item.includes("From Pat"))!, /Pat Parent<span class="fxp-status fxp-status--info">Guardian<\/span>/);
    const staff = bubbles.find(item => item.includes("From the team"))!;
    assert.doesNotMatch(staff, /fxp-status/, "no badge on the team's message");
    assert.doesNotMatch(plain(staff), /Player|Guardian/);

    let inboxRows = await inbox(s.database);
    const list = (rows: typeof inboxRows) => renderToStaticMarkup(createElement(ThreadList, { label: "Conversations", items: rows.map(item => { const conversation = directConversation(item);
      return { key: conversation.key, name: conversation.name, preview: conversation.preview, time: "", dateTime: conversation.lastAt, unreadCount: 0, href: conversation.href, badge: senderBadge(conversation.lastRole) }; }) }));
    assert.equal(inboxRows[0].lastRole, "staff");
    assert.doesNotMatch(list(inboxRows), /fxp-status/, "the team wrote last: no badge on the row");
    s.after(3); await sendPlayerMessage(s.deps(), pat, { body: "Pat again" });
    inboxRows = await inbox(s.database);
    assert.match(list(inboxRows), /Alex Player<\/span><span class="fxp-status fxp-status--info">Guardian<\/span>/);
    s.after(4); await sendPlayerMessage(s.deps(), s.player, { body: "Alex again" });
    inboxRows = await inbox(s.database);
    assert.match(list(inboxRows), /Alex Player<\/span><span class="fxp-status fxp-status--neutral">Player<\/span>/);
  } finally { await s.proxy.dispose(); }
});

test("a guardian whose link ended keeps their earlier messages with their name and the Guardian badge, and reads and writes nothing more", async () => {
  const s = await seeded();
  try {
    const pat = await s.guardianFor(PAT);
    await sendPlayerMessage(s.deps(), pat, { body: "Before the unlink" });
    await s.database.prepare("DELETE FROM parent_links WHERE parent_account_id = ?").bind(PAT.id).run();
    const portal = await resolvePortalContext(async () => s.database, PAT, ALEX.id);
    assert.notEqual(portal.kind, "context", "the boundary refuses an unlinked guardian");
    const team = (await staffThread(s.database, ALEX.id, ADA.id))!;
    assert.deepEqual(team.messages.map(message => [message.sender, message.role]), [["Pat Parent", "guardian"]]);
    assert.match(renderToStaticMarkup(createElement(MessageThread, { variant: "chat", items: staffChatItems(team.messages, null, "UTC", T0) })), /Pat Parent<span class="fxp-status fxp-status--info">Guardian<\/span>/);
    // A read or a count under the old link changes nothing and counts nothing.
    const readAt = () => s.database.prepare("SELECT messages_read_at FROM guardian_reads WHERE parent_account_id = ?").bind(PAT.id).first<{ messages_read_at: string }>().then(row => row?.messages_read_at);
    const before = await readAt();
    s.after(5); await sendStaffMessage(s.deps(), ADA, ALEX.id, { body: "Later" });
    await playerReadRoute(request("/api/player/messages/read", "POST", {}), s.deps(), pat);
    assert.equal(await readAt(), before, "a read under the old link changes nothing");
    assert.equal((await listNotifications(s.database, ALEX.id, 50, { guardian: PAT.id })).items.length, 0, "no notices through a link that ended");
    assert.equal(await markGuardianNoticesRead(s.database, PAT.id, ALEX.id, { all: true }, at(6)), 0);
  } finally { await s.proxy.dispose(); }
});

test("independent unread: the team's reply is unread for the player and each guardian, and each one's read clears only their own", async () => {
  const s = await seeded();
  try {
    const pat = await s.guardianFor(PAT), ola = await s.guardianFor(OLA);
    const counts = async () => [(await s.thread(s.player)).unread, (await s.thread(pat)).unread, (await s.thread(ola)).unread];
    assert.deepEqual(await counts(), [0, 0, 0]);
    s.after(1); await sendStaffMessage(s.deps(), ADA, ALEX.id, { body: "Reply one" });
    assert.deepEqual(await counts(), [1, 1, 1], "both the player and the guardians see it unread");

    s.after(2); await s.read(pat);
    assert.deepEqual(await counts(), [1, 0, 1], "Pat reads: the player's and Ola's stay unread");
    assert.equal((await staffThread(s.database, ALEX.id, ADA.id))?.playerReadAt, null, "the team's Seen receipt is the player's alone");
    s.after(3); await s.read(s.player);
    assert.deepEqual(await counts(), [0, 0, 1], "the player reads: Ola's stays");
    s.after(4); await sendStaffMessage(s.deps(), ADA, ALEX.id, { body: "Reply two" });
    assert.deepEqual(await counts(), [1, 1, 2], "a new reply is unread for the player and Pat again; Ola has now two unread");
    s.after(5); await s.read(ola);
    assert.deepEqual(await counts(), [1, 1, 0]);
    // The player reading first and a guardian reading later give the same independence the other way round.
    await s.read(s.player);
    assert.deepEqual(await counts(), [0, 1, 0]);
  } finally { await s.proxy.dispose(); }
});

test("independent bell: the child's notices are unread per guardian; a guardian's read never writes the child's read_at, and the player's read leaves the guardians' alone", async () => {
  const s = await seeded();
  try {
    s.after(1); await sendStaffMessage(s.deps(), ADA, ALEX.id, { body: "Hello" });
    await s.database.prepare("INSERT INTO notifications(id, account_id, kind, title, body, href, created_at) VALUES ('n-video', ?, 'video_ready', 'Your video is ready', NULL, '/player/home', ?)").bind(ALEX.id, at(2)).run();
    const unread = async (guardian?: string) => (await listNotifications(s.database, ALEX.id, 50, guardian ? { guardian } : {})).unread;
    assert.deepEqual([await unread(), await unread(PAT.id), await unread(OLA.id)], [2, 2, 2]);

    assert.equal(await markGuardianNoticesRead(s.database, PAT.id, ALEX.id, { all: true }, at(3)), 2);
    assert.deepEqual([await unread(), await unread(PAT.id), await unread(OLA.id)], [2, 0, 2], "Pat's read leaves the player's and Ola's");
    assert.equal((await s.database.prepare("SELECT COUNT(*) AS n FROM notifications WHERE account_id = ? AND read_at IS NOT NULL").bind(ALEX.id).first<{ n: number }>())?.n, 0, "the child's read_at is untouched");
    assert.equal(await markGuardianNoticesRead(s.database, PAT.id, ALEX.id, { all: true }, at(4)), 0, "reading again changes nothing");

    await markNotificationsRead(s.database, ALEX.id, { all: true }, at(5));
    assert.deepEqual([await unread(), await unread(PAT.id), await unread(OLA.id)], [0, 0, 2], "the player's read leaves Ola's");
    // A notice by id: only the ones of this child; another account's id changes nothing.
    await s.database.prepare("INSERT INTO notifications(id, account_id, kind, title, body, href, created_at) VALUES ('n-new', ?, 'video_ready', 'Another', NULL, '/player/home', ?)").bind(ALEX.id, at(6)).run();
    assert.equal(await markGuardianNoticesRead(s.database, OLA.id, ALEX.id, { ids: ["n-new", "no-such"] }, at(7)), 1);
    assert.deepEqual([await unread(PAT.id), await unread(OLA.id)], [1, 2], "the new notice is unread for Pat; Ola read it, and her two earlier ones are still unread");
    // Reading the thread reads its message notices for that guardian.
    await s.read(await s.guardianFor(OLA));
    assert.equal(await unread(OLA.id), 1, "the message notice is read; the video notice she has not opened stays unread");
  } finally { await s.proxy.dispose(); }
});

test("a guardian's unread on the Messages badge excludes group chats and uses their own read state; the player's count keeps both", async () => {
  const s = await seeded();
  try {
    const pat = await s.guardianFor(PAT);
    await s.database.batch([
      s.database.prepare("INSERT INTO message_groups(id, name, created_at, last_message_at, last_player_message_at) VALUES ('g-1','Under 18s',?,?,?)").bind(at(0), at(2), at(2)),
      s.database.prepare("INSERT INTO message_group_members(group_id, account_id, added_at) VALUES ('g-1', ?, ?)").bind(ALEX.id, at(0)),
      s.database.prepare("INSERT INTO group_messages(id, group_id, sender_account_id, sender_side, sender_name, body, created_at) VALUES ('gm-1','g-1','admin-ada','staff','Ada','Group hello',?)").bind(at(2)),
    ]);
    s.after(1); await sendStaffMessage(s.deps(), ADA, ALEX.id, { body: "Direct hello" });
    const route = { database: s.database, enabled: true };
    const count = async (who: PortalUser) => ((await (await unreadRoute(request("/api/chat/unread"), route, who)).json()) as { unread: number }).unread;
    assert.equal(await count(s.player), 2, "the player: the direct message and the group message");
    assert.equal(await count(pat), 1, "the guardian: the direct message only");
    await s.read(pat);
    assert.equal(await count(pat), 0);
    assert.equal(await count(s.player), 2, "and the player's count does not move");
    // The live push after the team's reply: the player's own count goes to the player's account; the guardians reload theirs.
    s.live.length = 0; s.after(3); await sendStaffMessage(s.deps(), ADA, ALEX.id, { body: "Second" });
    const inboxPush = s.live.find(delivery => delivery.conversation === `inbox:${ALEX.id}`)!;
    assert.deepEqual(inboxPush.events.map(envelope => [envelope.to, envelope.event.type]), [[`account:${ALEX.id}`, "unread"], ["player", "changed"]], "no group-inclusive count goes to a guardian's socket");
  } finally { await s.proxy.dispose(); }
});

test("no unread-message email goes to a guardian: only the player gets one, and a guardian's own message sends none", async () => {
  const s = await seeded();
  try {
    const pat = await s.guardianFor(PAT);
    await sendPlayerMessage(s.deps(), pat, { body: "Pat" });
    s.after(1); await sendStaffMessage(s.deps(), ADA, ALEX.id, { body: "Please read" });
    const sent: Mail[] = [];
    s.after(30);
    assert.deepEqual(await runMessageEmails({ ...s.deps(), mailer: async mail => { sent.push(mail); }, baseUrl: ORIGIN }), { messageEmails: 1 });
    assert.deepEqual(sent.map(mail => mail.to), [ALEX.email]);
    await markPlayerRead(s.deps(), ALEX.id);
  } finally { await s.proxy.dispose(); }
});
