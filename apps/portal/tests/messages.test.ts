import assert from "node:assert/strict";
import test from "node:test";
import {
  MESSAGE_ERRORS, MESSAGE_MAX, PLAYER_TEAM_NAME, TEAM_NAME, audienceLabel, canAnnounce, canUseInbox, dayIn, dayLabel, isPlayer, messageClock, messageText, messageTime, parseAudience,
  playerChatItems, playerMessageClock, playerMessageTime, playerPreview, playerReceipt, readReceipt, staffChatItems, staffGroupChatItems, withDayLines,
} from "../src/lib/messages";
import { breadcrumbsFor, buildNav } from "../src/lib/nav";
import { playerNav } from "../src/lib/player-stage";
import { isConversationPage, isMessagesPage, playerTabs } from "../src/components/player-portal-shell";
import { playerConversationItems } from "../src/components/group-messages";
import {
  UNREAD_MAIL_SUBJECT, announcementsRoute, audienceOptions, inbox, inboxRoute, markPlayerRead, playerMessages, playerMessagesRoute, playerReadRoute, playerUnread, postAnnouncement,
  runMessageEmails, sendPlayerMessage, sendStaffMessage, staffReadRoute, staffThread, staffThreadRoute, staffUnread,
} from "../src/server/messages";
import type { Delivery } from "@fxp/portal-chat/protocol";
import type { Mail } from "../src/lib/approval-notice";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";
import { seedTestPriceList } from "./onboarding-fixtures";

/*
 * Issue #266: messaging. Access on the server for every read and write (a player never reaches another player's thread: 404; staff without access, closers, parents and
 * signed-out callers are refused), unread counts per side, notices, announcements resolved to exactly their group when posted, and the unread email throttle.
 */
const ORIGIN = "http://localhost:3000";
const request = (path: string, method = "GET", body?: unknown, origin = ORIGIN) =>
  new Request(`${ORIGIN}${path}`, { method, headers: { origin, host: "localhost:3000", "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const user = (id: string, role: string, patch: Record<string, unknown> = {}) => ({ id, role, status: "active", mustChangePassword: false, name: `${id} name`, ...patch });
const ADMIN = user("admin-1", "admin"), STAFF = user("staff-1", "staff"), CLOSER = user("closer-1", "closer"), PARENT = user("parent-1", "parent");
const ALICE = user("player-a", "player"), BOB = user("player-b", "player");
const T0 = Date.parse("2026-11-25T10:00:00Z"), MIN = 60_000;

async function seeded() {
  const opened = await openPortalDb(), { database } = opened;
  const add = (id: string, role: string, status = "active") => database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,must_change_password,is_player_approver,password_reset_required) VALUES (?,?,?,1,?,?,0,0,0)")
    .bind(id, `${id} name`, `${id}@example.test`, role, status).run();
  for (const [id, role] of [["admin-1", "admin"], ["admin-2", "admin"], ["staff-1", "staff"], ["closer-1", "closer"], ["player-a", "player"], ["player-b", "player"]]) await add(id, role);
  await add("admin-off", "admin", "disabled");
  return { ...opened, database, add };
}
const json = async (response: Response) => ({ status: response.status, body: await response.json() as Record<string, unknown> });
const notices = (database: D1Database, accountId: string) =>
  database.prepare("SELECT kind, title, href, read_at FROM notifications WHERE account_id = ? ORDER BY created_at, rowid").bind(accountId).all<{ kind: string; title: string; href: string; read_at: string | null }>().then(rows => rows.results);

test("text and groups are checked; only admins and staff use the inbox; only admins announce; parents and closers get nothing", () => {
  assert.deepEqual(messageText("  hi \r\n there "), { ok: true, text: "hi \n there" });
  assert.deepEqual(messageText("   "), { ok: false, error: MESSAGE_ERRORS.empty });
  assert.deepEqual(messageText(undefined), { ok: false, error: MESSAGE_ERRORS.empty });
  assert.equal(messageText("x".repeat(MESSAGE_MAX)).ok, true);
  assert.deepEqual(messageText("x".repeat(MESSAGE_MAX + 1)), { ok: false, error: MESSAGE_ERRORS.long });
  assert.deepEqual(parseAudience({ kind: "live" }), { kind: "live" });
  assert.deepEqual(parseAudience({ kind: "window", window: "2027-01" }), { kind: "window", window: "2027-01" });
  assert.equal(parseAudience({ kind: "window", window: "2027-03" }), null, "Early (01) or Mid (07) only");
  assert.deepEqual(parseAudience({ kind: "stage", stage: 3 }), { kind: "stage", stage: 3 });
  assert.equal(parseAudience({ kind: "stage", stage: 6 }), null);
  assert.equal(parseAudience({ kind: "everyone" }), null);
  assert.equal(audienceLabel("window", "2027-07"), "Players for Mid 2027 (Jun to Sep)");
  assert.equal(audienceLabel("stage", "2"), "Players at stage 2: Actively being presented");
  assert.equal(audienceLabel("live", null), "All live players");

  assert.ok(canUseInbox(ADMIN) && canUseInbox(STAFF));
  for (const who of [CLOSER, PARENT, ALICE, user("s", "staff", { status: "disabled" }), user("s", "staff", { mustChangePassword: true }), null]) assert.equal(canUseInbox(who), false, `${who?.role}: no inbox`);
  assert.ok(canAnnounce(ADMIN));
  for (const who of [STAFF, CLOSER, PARENT, ALICE]) assert.equal(canAnnounce(who), false, `${who.role}: no announcements`);
  assert.ok(isPlayer(ALICE) && !isPlayer(PARENT) && !isPlayer(user("p", "player", { status: "disabled" })));
  assert.equal(messageTime("2026-11-24T10:02:00Z"), "24 Nov, 10:02");
  assert.equal(messageTime("2026-11-24T10:02:00Z", "Asia/Manila"), "24 Nov, 18:02");
});

test("navigation: Messages is live for admins and staff with the team's unread count, never for closers; players get a Messages tab with their own count", () => {
  const item = (role: string, counts = {}) => buildNav({ role, hubs: [] }, counts).flatMap(group => group.items).find(entry => entry.label === "Messages");
  assert.deepEqual([item("admin", { unreadMessages: 3 })?.href, item("admin", { unreadMessages: 3 })?.badge, item("admin")?.disabled], ["/messages", 3, undefined]);
  assert.deepEqual([item("staff", { unreadMessages: 2 })?.href, item("staff", { unreadMessages: 2 })?.badge], ["/messages", 2], "staff see the team count too");
  assert.equal(item("staff", { unreadMessages: 0 })?.badge, undefined);
  assert.equal(item("closer"), undefined, "closers have no inbox");
  assert.equal(buildNav({ role: "staff", hubs: [] }, { pendingApprovals: 4 }).flatMap(group => group.items).some(entry => entry.badge === 4), false, "the approvals count stays the admins'");

  const tabs = (live: boolean, unread: number, path = "/player/home") => playerTabs(playerNav(live, { unread }), path);
  assert.deepEqual(tabs(true, 0).map(tab => tab.label), ["Home", "Market", "Opportunities", "Messages", "Me"]);
  assert.deepEqual(tabs(false, 0).map(tab => tab.label), ["Home", "Messages", "Me"], "a paid player not live yet has Messages too");
  assert.deepEqual(tabs(true, 5).find(tab => tab.label === "Messages"), { label: "Messages", href: "/player/messages", icon: "messages", current: false, badge: 5 });
  assert.equal("badge" in tabs(true, 0).find(tab => tab.label === "Messages")!, false, "no unread: no badge");
  assert.equal(tabs(false, 0, "/player/messages").find(tab => tab.current)?.label, "Messages");
  assert.deepEqual(playerNav(true), [{ items: [{ label: "Market", icon: "globe", href: "/player/market" }, { label: "Opportunities", icon: "briefcase", href: "/player/opportunities" }, { label: "Me", icon: "user", href: "/player/profile" }] }], "without messages the tabs are as before");

  assert.deepEqual(breadcrumbsFor("/messages"), [{ label: "Dashboard", href: "/" }, { label: "Messages" }]);
  assert.deepEqual(breadcrumbsFor("/messages/abc", "admin", "Alice"), [{ label: "Dashboard", href: "/" }, { label: "Messages", href: "/messages" }, { label: "Alice" }]);
});

test("a player writes to the team: the admins are told, staff see the unread thread; a staff reply reaches only that player, who reads it", async () => {
  const { proxy, database } = await seeded();
  try {
    const deps = { database, now: () => T0 };
    const sent = await sendPlayerMessage(deps, ALICE, { body: "  When is my video ready? " });
    assert.ok(sent.ok && sent.message.body === "When is my video ready?");
    assert.deepEqual(await sendPlayerMessage(deps, ALICE, { body: "x".repeat(2001) }), { ok: false, status: 400, error: MESSAGE_ERRORS.long });
    assert.equal(await staffUnread(database), 1);
    for (const id of ["admin-1", "admin-2"]) assert.deepEqual((await notices(database, id)).map(row => [row.kind, row.title, row.href]), [["message", "New message from player-a name", "/messages/player-a"]]);
    for (const id of ["admin-off", "staff-1", "closer-1", "player-b"]) assert.equal((await notices(database, id)).length, 0, `${id}: no notice`);
    assert.equal(await playerUnread(database, "player-a"), 0, "the player's own message is not unread for them");

    const reply = await sendStaffMessage({ database, now: () => T0 + MIN }, STAFF, "player-a", { body: "Next week." });
    assert.ok(reply.ok && reply.message.sender === "staff-1 name");
    assert.equal(await staffUnread(database), 0, "replying reads the thread for the team");
    assert.equal(await playerUnread(database, "player-a"), 1);
    assert.equal(await playerUnread(database, "player-b"), 0);
    assert.deepEqual((await notices(database, "player-a")).map(row => [row.kind, row.href]), [["message", "/player/messages"]]);
    assert.equal((await notices(database, "player-b")).length, 0);

    const alice = await playerMessages(database, "player-a");
    assert.deepEqual(alice.messages.map(row => [row.side, row.sender, row.body]), [["player", "You", "When is my video ready?"], ["staff", "FXP team", "Next week."]], "the player sees the FXP team, not the staff member's name");
    assert.deepEqual((await playerMessages(database, "player-b")).messages, [], "another player's thread is empty for Bob");
    const [row] = await inbox(database);
    assert.deepEqual([row.accountId, row.unread, row.lastSide, row.preview], ["player-a", false, "staff", "Next week."]);
    assert.equal(row.unreadCount, 0, "issue #419: a read thread has no unread count");

    await markPlayerRead({ database, now: () => T0 + 2 * MIN }, "player-a");
    assert.equal(await playerUnread(database, "player-a"), 0);
    assert.ok((await notices(database, "player-a")).every(notice => notice.read_at), "the message notices are read too");
    assert.deepEqual(await sendStaffMessage(deps, STAFF, "admin-1", { body: "hi" }), { ok: false, status: 404, error: "This player was not found." }, "only player accounts have threads");
    assert.deepEqual(await sendStaffMessage(deps, STAFF, "nobody", { body: "hi" }), { ok: false, status: 404, error: "This player was not found." });
  } finally { await proxy.dispose(); }
});

test("routes: a player reads and writes only their own thread; another player's thread is refused (403, as every staff API; the page is not found); closers, parents, signed-out and cross-origin calls are refused", async () => {
  const { proxy, database } = await seeded();
  try {
    const deps = { database, now: () => T0 };
    assert.equal((await playerMessagesRoute(request("/api/player/messages", "POST", { body: "Hi team" }), deps, ALICE)).status, 200);
    assert.equal((await playerMessagesRoute(request("/api/player/messages", "POST", { body: "Hi" }, "https://evil.example"), deps, ALICE)).status, 403, "cross-origin write");
    const bob = await json(await playerMessagesRoute(request("/api/player/messages"), deps, BOB));
    assert.deepEqual([bob.status, bob.body.messages], [200, []], "Bob's GET reads Bob's thread only");
    // A player addressing Alice's thread by id, read or write or mark read: refused, and nothing is written.
    assert.equal((await staffThreadRoute(request("/api/messages/player-a"), deps, BOB, "player-a")).status, 403);
    assert.equal((await staffThreadRoute(request("/api/messages/player-a", "POST", { body: "sneaky" }), deps, BOB, "player-a")).status, 403);
    assert.equal((await staffThreadRoute(request("/api/messages/player-a"), deps, ALICE, "player-a")).status, 403, "even their own, by id");
    assert.equal((await staffReadRoute(request("/api/messages/player-a/read", "POST", {}), deps, BOB, "player-a")).status, 403);
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM messages WHERE body = 'sneaky'").first<{ n: number }>())?.n, 0);

    for (const who of [CLOSER, PARENT]) {
      assert.equal((await inboxRoute(request("/api/messages"), deps, who)).status, 403, `${who.role}: inbox`);
      assert.equal((await staffThreadRoute(request("/api/messages/player-a"), deps, who, "player-a")).status, 403, `${who.role}: thread`);
      assert.equal((await playerMessagesRoute(request("/api/player/messages"), deps, who)).status, 403, `${who.role}: the player route`);
      assert.equal((await announcementsRoute(request("/api/messages/announcements"), deps, who)).status, 403, `${who.role}: announcements`);
    }
    assert.equal((await inboxRoute(request("/api/messages"), deps, null)).status, 401);
    assert.equal((await playerMessagesRoute(request("/api/player/messages"), deps, null)).status, 401);
    assert.equal((await inboxRoute(request("/api/messages"), deps, user("s", "staff", { status: "disabled" }))).status, 401);
    assert.equal((await playerReadRoute(request("/api/player/messages/read", "POST", {}), deps, PARENT)).status, 403);

    const inboxed = await json(await inboxRoute(request("/api/messages"), deps, STAFF));
    assert.deepEqual([inboxed.status, inboxed.body.unread, (inboxed.body.threads as { accountId: string }[]).map(row => row.accountId)], [200, 1, ["player-a"]]);
    const thread = await json(await staffThreadRoute(request("/api/messages/player-a"), deps, STAFF, "player-a"));
    assert.deepEqual([thread.status, (thread.body.player as { name: string }).name], [200, "player-a name"]);
    assert.equal((await staffThreadRoute(request("/api/messages/admin-1"), deps, STAFF, "admin-1")).status, 404, "a non-player account has no thread");
    assert.equal((await staffThreadRoute(request("/api/messages/x"), deps, ADMIN, "../x")).status, 404, "an odd id is not found");
    assert.equal((await staffReadRoute(request("/api/messages/player-a/read", "POST", {}), deps, STAFF, "player-a")).status, 200);
    assert.equal(await staffUnread(database), 0);
    assert.equal((await staffThreadRoute(request("/api/messages/player-a", "POST", { body: "" }), deps, ADMIN, "player-a")).status, 400);
    assert.equal((await staffThreadRoute(request("/api/messages/player-a", "POST", { body: "Hello" }), deps, ADMIN, "player-a")).status, 200);
  } finally { await proxy.dispose(); }
});

test("announcements reach exactly their group, resolved when posted; players read them and cannot post; staff cannot announce", async () => {
  const { proxy, database, add } = await seeded();
  try {
    await seedTestPriceList(database);
    const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
    await run(seedSettingsSql("2026-11-01T00:00:00Z"));
    await run(seedPlayerSql("funds_received", { passwordHash: "hash", now: "2026-11-18T02:00:00Z", offerExpiresOn: "2026-11-27" }));
    const live = "seed-pay-funds_received", submission = seedSubmissionId("funds_received"), at = "2026-11-18T02:00:00Z";
    // The new-flow player: live, window 1 January 2027. Alice: live by an admin stage (3). Bob: not live. A disabled live player gets nothing.
    await database.prepare("INSERT INTO payment_plan_extras(submission_id, profile_live_at) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at").bind(submission, at).run();
    await database.prepare(`INSERT INTO plan_pathway(submission_id, commitment, proven_spender, window1, window1_level, window1_why, window2_months, window2_level, window2_why, letter_version, created_at, updated_at)
      VALUES (?, 'undecided', 0, '2027-01', 'Semi Pro', 'why', 6, 'Mid-Level Pro', 'why', 'full', ?, ?)`).bind(submission, at, at).run();
    await database.prepare("INSERT INTO player_stages(account_id, stage, set_at) VALUES ('player-a', 3, ?)").bind(at).run();
    await add("player-off", "player", "disabled");
    await database.prepare("INSERT INTO player_stages(account_id, stage, set_at) VALUES ('player-off', 3, ?)").bind(at).run();
    const deps = { database, now: () => T0 };

    const options = await audienceOptions(database);
    assert.equal(options.live, 2);
    assert.deepEqual(options.windows, [{ value: "2027-01", count: 1 }]);
    assert.deepEqual(options.stages.map(row => row.count), [1, 0, 1, 0, 0], "the new-flow player is stage 1, Alice stage 3");

    const recipients = async (id: string) => (await database.prepare("SELECT account_id FROM announcement_recipients WHERE announcement_id = ? ORDER BY account_id").bind(id).all<{ account_id: string }>()).results.map(row => row.account_id);
    const all = await postAnnouncement(deps, ADMIN, { body: "Trials open next week.", audience: { kind: "live" } });
    assert.ok(all.ok && all.recipients === 2);
    assert.deepEqual(await recipients(all.id), [live, "player-a"].sort(), "live players only: not Bob, not the disabled player");
    const january = await postAnnouncement(deps, ADMIN, { body: "January group", audience: { kind: "window", window: "2027-01" } });
    assert.ok(january.ok);
    assert.deepEqual(await recipients(january.id), [live]);
    const stage3 = await postAnnouncement(deps, ADMIN, { body: "Stage 3", audience: { kind: "stage", stage: 3 } });
    assert.ok(stage3.ok);
    assert.deepEqual(await recipients(stage3.id), ["player-a"]);
    assert.deepEqual(await postAnnouncement(deps, ADMIN, { body: "Nobody", audience: { kind: "stage", stage: 5 } }), { ok: false, status: 409, error: MESSAGE_ERRORS.nobody });
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM announcements").first<{ n: number }>())?.n, 3, "an empty group stores nothing");
    assert.deepEqual(await postAnnouncement(deps, ADMIN, { body: "", audience: { kind: "live" } }), { ok: false, status: 400, error: MESSAGE_ERRORS.empty });

    assert.equal((await notices(database, "player-a")).filter(row => row.kind === "announcement").length, 2, "one notice per announcement received");
    assert.equal((await notices(database, "player-b")).length, 0);
    assert.equal(await playerUnread(database, "player-a"), 2);
    const alice = await playerMessages(database, "player-a");
    assert.ok(alice.announcements.every(row => !row.read), "unread until the player opens Messages");
    assert.deepEqual(new Set(alice.announcements.map(row => row.body)), new Set(["Trials open next week.", "Stage 3"]));
    assert.deepEqual((await playerMessages(database, "player-b")).announcements, []);

    // Bob goes live later: he does not see the older announcements.
    await database.prepare("INSERT INTO player_stages(account_id, stage, set_at) VALUES ('player-b', 1, ?)").bind(at).run();
    assert.deepEqual((await playerMessages(database, "player-b")).announcements, []);

    // Players cannot post into an announcement (or anywhere but their own thread); staff cannot announce.
    assert.equal((await announcementsRoute(request("/api/messages/announcements", "POST", { body: "reply", audience: { kind: "live" } }), deps, ALICE)).status, 403);
    assert.equal((await announcementsRoute(request("/api/messages/announcements", "POST", { body: "hi", audience: { kind: "live" } }), deps, STAFF)).status, 403);
    assert.equal((await announcementsRoute(request("/api/messages/announcements", "POST", { body: "hi", audience: { kind: "live" } }, "https://evil.example"), deps, ADMIN)).status, 403);
    const listed = await json(await announcementsRoute(request("/api/messages/announcements"), deps, STAFF));
    assert.equal((listed.body.announcements as unknown[]).length, 3, "staff read the list");
    const posted = await json(await announcementsRoute(request("/api/messages/announcements", "POST", { body: "Now Bob too", audience: { kind: "live" } }), deps, ADMIN));
    assert.deepEqual([posted.status, posted.body.recipients], [200, 3]);

    await markPlayerRead(deps, "player-a");
    assert.equal(await playerUnread(database, "player-a"), 0);
    assert.ok((await playerMessages(database, "player-a")).announcements.every(row => row.read));
  } finally { await proxy.dispose(); }
});

test("email: a staff message unread after 15 minutes sends one email, at most one an hour per thread, never for a read thread or a player message", async () => {
  const { proxy, database } = await seeded();
  try {
    const mails: Mail[] = [];
    const jobs = (ms: number) => runMessageEmails({ database, now: () => ms, baseUrl: "https://portal.example", mailer: async mail => { mails.push(mail); } });
    await sendPlayerMessage({ database, now: () => T0 - 30 * MIN }, ALICE, { body: "Hi" });
    assert.deepEqual(await jobs(T0 - 5 * MIN), { messageEmails: 0 }, "player messages are not emailed");
    await sendStaffMessage({ database, now: () => T0 }, STAFF, "player-a", { body: "Private details here" });
    assert.deepEqual(await jobs(T0 + 10 * MIN), { messageEmails: 0 }, "not yet 15 minutes");
    assert.deepEqual(await jobs(T0 + 16 * MIN), { messageEmails: 1 });
    assert.deepEqual([mails[0].to, mails[0].subject], ["player-a@example.test", UNREAD_MAIL_SUBJECT]);
    assert.match(mails[0].text, /https:\/\/portal\.example\/player\/messages/);
    assert.doesNotMatch(mails[0].html + mails[0].text, /Private details/, "the email carries no message text");
    assert.deepEqual(await jobs(T0 + 20 * MIN), { messageEmails: 0 }, "the same message is not emailed twice");

    await sendStaffMessage({ database, now: () => T0 + 30 * MIN }, STAFF, "player-a", { body: "Another" });
    assert.deepEqual(await jobs(T0 + 50 * MIN), { messageEmails: 0 }, "within the hour since the last email");
    assert.deepEqual(await jobs(T0 + 77 * MIN), { messageEmails: 1 }, "an hour later, still unread");

    await sendStaffMessage({ database, now: () => T0 + 140 * MIN }, STAFF, "player-a", { body: "Third" });
    await markPlayerRead({ database, now: () => T0 + 150 * MIN }, "player-a");
    assert.deepEqual(await jobs(T0 + 200 * MIN), { messageEmails: 0 }, "read: no email");
    assert.deepEqual(await runMessageEmails({ database, now: () => T0 + 400 * MIN, baseUrl: "https://portal.example" }), { messageEmails: 0 }, "without a mailer nothing is claimed");

    // Two runs at once send once.
    await sendStaffMessage({ database, now: () => T0 + 300 * MIN }, STAFF, "player-b", { body: "Hi Bob" });
    const results = await Promise.all([jobs(T0 + 320 * MIN), jobs(T0 + 320 * MIN)]);
    assert.equal(results[0].messageEmails + results[1].messageEmails, 1);
    // A failed send is logged and not retried.
    await sendStaffMessage({ database, now: () => T0 + 400 * MIN }, STAFF, "player-a", { body: "Fourth" });
    const quiet = console.error; console.error = () => undefined;
    try { assert.deepEqual(await runMessageEmails({ database, now: () => T0 + 420 * MIN, baseUrl: "https://portal.example", mailer: async () => { throw new Error("down"); } }), { messageEmails: 0 }); }
    finally { console.error = quiet; }
    assert.deepEqual(await jobs(T0 + 430 * MIN), { messageEmails: 0 });
  } finally { await proxy.dispose(); }
});

/* ---------- Issue #420: the staff chat pane ---------- */

test("issue #420: clock times, day lines in the viewer's zone (Today, Yesterday, a date) and the read receipt under the newest team message", () => {
  assert.equal(messageClock("2026-12-04T11:45:00Z", "Asia/Manila"), "19:45");
  assert.equal(messageClock("nope"), "");
  assert.equal(dayIn("2026-12-04T20:00:00Z", "Asia/Manila"), "2026-12-05", "the day in the zone, not in UTC");
  assert.deepEqual(["2026-12-04", "2026-12-03", "2026-12-01", "2025-12-31"].map(day => dayLabel(day, "2026-12-04")), ["Today", "Yesterday", "Dec 1, 2026", "Dec 31, 2025"]);
  assert.equal(dayLabel("2026-02-28", "2026-03-01"), "Yesterday", "across a month end");

  const now = Date.parse("2026-12-04T12:00:00Z");
  const lines = withDayLines([{ dateTime: "2026-12-01T09:00:00Z" }, { dateTime: "2026-12-01T10:00:00Z" }, { dateTime: "2026-12-03T23:30:00Z" }, { dateTime: "2026-12-04T08:00:00Z" }], "UTC", now);
  assert.deepEqual(lines.map(line => "divider" in line ? line.divider : "msg"), ["Dec 1, 2026", "msg", "msg", "Yesterday", "msg", "Today", "msg"]);
  assert.deepEqual(withDayLines([{ dateTime: "2026-12-03T23:30:00Z" }], "Asia/Manila", now).map(line => "divider" in line ? line.divider : "msg"), ["Today", "msg"], "23:30 UTC is the 4th in Manila");

  const messages = [
    { id: "m1", side: "staff" as const, createdAt: "2026-12-04T10:00:00Z" },
    { id: "m2", side: "player" as const, createdAt: "2026-12-04T10:05:00Z" },
    { id: "m3", side: "staff" as const, createdAt: "2026-12-04T11:45:00Z" },
  ];
  assert.deepEqual(readReceipt(messages, null), { id: "m3", seen: false }, "never read: Sent");
  assert.deepEqual(readReceipt(messages, "2026-12-04T11:44:59Z"), { id: "m3", seen: false }, "read before the newest team message: Sent");
  assert.deepEqual(readReceipt(messages, "2026-12-04T11:45:00Z"), { id: "m3", seen: true }, "read at the same moment: Seen");
  assert.equal(readReceipt([messages[1]], "2026-12-04T12:00:00Z"), null, "no team message: no receipt");
});

test("issue #420: the team's chat items: player on the left, team on the right, the name on every incoming message and on another staff member's, one receipt", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  const items = staffChatItems([
    { id: "a", side: "player", sender: "Ada", body: "Hi", createdAt: "2026-12-03T18:05:00Z" },
    { id: "b", side: "staff", sender: "Sam", body: "Hello", createdAt: "2026-12-04T11:40:00Z", mine: false },
    { id: "c", side: "staff", sender: "Me", body: "On it", createdAt: "2026-12-04T11:45:00Z", mine: true },
  ], "2026-12-04T11:50:00Z", "UTC", now);
  assert.deepEqual(items.map(item => "divider" in item ? item.divider : [item.id, item.mine, item.showSender, item.time, item.receipt ?? null]), [
    "Yesterday", ["a", false, true, "18:05", null], "Today", ["b", true, true, "11:40", null], ["c", true, false, "11:45", { seen: true, time: "11:50", dateTime: "2026-12-04T11:50:00Z" }],
  ]);
  const sent = staffChatItems([{ id: "c", side: "staff", sender: "Me", body: "x", createdAt: "2026-12-04T11:45:00Z", mine: true }], "2026-12-01T08:00:00Z", "UTC", now).at(-1);
  assert.deepEqual(sent && "receipt" in sent ? sent.receipt : null, { seen: false });
  const earlier = staffChatItems([{ id: "c", side: "staff", sender: "Me", body: "x", createdAt: "2026-12-02T11:45:00Z", mine: true }], "2026-12-03T08:00:00Z", "UTC", now).at(-1);
  assert.deepEqual(earlier && "receipt" in earlier ? earlier.receipt : null, { seen: true, time: messageTime("2026-12-03T08:00:00Z", "UTC"), dateTime: "2026-12-03T08:00:00Z" }, "seen on an earlier day: the day too");

  const group = staffGroupChatItems([
    { id: "g1", side: "player", sender: "Ada", body: "Hi", createdAt: "2026-12-04T09:00:00Z", mine: false, deleted: false },
    { id: "g2", side: "staff", sender: "Sam", body: "", createdAt: "2026-12-04T09:01:00Z", mine: false, deleted: true },
    { id: "g3", side: "staff", sender: "Me", body: "Yo", createdAt: "2026-12-04T09:02:00Z", mine: true, deleted: false },
  ], "UTC", now);
  assert.deepEqual(group.map(item => "divider" in item ? item.divider : [item.id, item.mine, item.showSender, item.deleted, item.canDelete]), [
    "Today", ["g1", false, true, false, true], ["g2", true, true, true, true], ["g3", true, false, false, true],
  ]);
});

test("issue #420: the staff thread carries the player's read time, marks the viewer's own messages, and the position and country from D1; the player's read reloads the team's open thread", async () => {
  const { proxy, database } = await seeded();
  try {
    await seedTestPriceList(database);
    const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
    await run(seedSettingsSql("2026-11-01T00:00:00Z"));
    await run(seedPlayerSql("funds_received", { passwordHash: "hash", now: "2026-11-18T02:00:00Z", offerExpiresOn: "2026-11-27" }));
    const seededPlayer = "seed-pay-funds_received";
    await database.prepare("UPDATE payment_plans SET profile_json = ? WHERE submission_id = ?").bind(JSON.stringify({ nationality: "Spanish", passports: "Portugal", positions: ["LW"] }), seedSubmissionId("funds_received")).run();

    const empty = await staffThread(database, "player-a", ADMIN.id);
    assert.deepEqual([empty?.player.position, empty?.player.country, empty?.playerReadAt, empty?.messages], [null, null, null, []], "no plan, no thread yet: the fields are left out");
    const known = await staffThread(database, seededPlayer, ADMIN.id);
    assert.ok(known?.player.position, "the plan's position");
    assert.match(known!.player.position!, /wing/i);
    assert.equal(known?.player.country, "Portugal", "the first passport as its country (issue #658: a stored nationality is not read)");

    await sendStaffMessage({ database, now: () => T0 }, ADMIN, "player-a", { body: "From me" });
    await sendStaffMessage({ database, now: () => T0 + MIN }, STAFF, "player-a", { body: "From Sam" });
    let thread = await staffThread(database, "player-a", ADMIN.id);
    assert.deepEqual(thread?.messages.map(message => [message.body, message.mine]), [["From me", true], ["From Sam", false]]);
    assert.equal(thread?.playerReadAt, null);
    const live: Delivery[] = [];
    await markPlayerRead({ database, now: () => T0 + 2 * MIN, publish: async deliveries => { live.push(...deliveries); } }, "player-a");
    thread = await staffThread(database, "player-a", ADMIN.id);
    assert.equal(thread?.playerReadAt, new Date(T0 + 2 * MIN).toISOString());
    assert.deepEqual(readReceipt(thread!.messages, thread!.playerReadAt), { id: thread!.messages[1].id, seen: true });
    assert.deepEqual(live, [{ conversation: "dm:player-a", events: [{ to: "staff", event: { type: "changed" } }] }], "only the team's view reloads; no text, no name");
    const announcementsOnly: Delivery[] = [];
    await markPlayerRead({ database, now: () => T0 + 3 * MIN, publish: async deliveries => { announcementsOnly.push(...deliveries); } }, "player-a", "announcements");
    assert.deepEqual(announcementsOnly, [], "reading only the announcements does not touch the thread");

    const routed = await json(await staffThreadRoute(request("/api/messages/player-a"), { database }, STAFF, "player-a"));
    assert.deepEqual((routed.body.messages as { mine: boolean }[]).map(message => message.mine), [false, true], "the route marks the caller's own messages");
    assert.equal(routed.body.playerReadAt, new Date(T0 + 2 * MIN).toISOString());
    const player = await json(await playerMessagesRoute(request("/api/player/messages"), { database }, ALICE));
    assert.doesNotMatch(JSON.stringify(player.body), /playerReadAt|staff-1 name|admin-1 name/, "the player's own view is unchanged: no read receipt, no staff name");
  } finally { await proxy.dispose(); }
});

/* ---------- Issue #563: the player's Messages screens ---------- */

test("issue #563: player times read \"Dec 15, 05:51 AM\" in the viewer's zone (the clock \"05:51 AM\" over a bubble); the team keeps \"15 Dec, 05:51\"", () => {
  assert.equal(playerMessageTime("2026-12-15T05:51:00Z", "UTC"), "Dec 15, 05:51 AM");
  assert.equal(playerMessageTime("2026-12-15T17:05:00Z", "UTC"), "Dec 15, 05:05 PM");
  assert.equal(playerMessageTime("2026-12-15T23:30:00Z", "Asia/Manila"), "Dec 16, 07:30 AM", "the viewer's zone moves the day");
  assert.equal(playerMessageClock("2026-12-15T05:51:00Z", "UTC"), "05:51 AM");
  assert.doesNotMatch(playerMessageTime("2026-12-15T05:51:00Z", "UTC"), /[\u202f\u00a0]/, "a plain space before AM/PM");
  assert.equal(playerMessageTime("not a date"), "");
  assert.equal(playerMessageTime("2026-12-15T05:51:00Z", "Not/AZone"), "Dec 15, 05:51 AM", "a bad zone falls back to UTC");
  assert.equal(messageTime("2026-12-15T05:51:00Z", "UTC"), "15 Dec, 05:51", "the staff format does not change");
});

test("issue #563: the player sees the team as FUTXPERFORM Team; staff screens keep FXP team", () => {
  assert.equal(PLAYER_TEAM_NAME, "FUTXPERFORM Team");
  assert.equal(TEAM_NAME, "FXP team");
  assert.equal(playerPreview("FXP team: Welcome aboard"), "FUTXPERFORM Team: Welcome aboard");
  assert.equal(playerPreview("You: Thanks"), "You: Thanks");
  assert.equal(playerPreview("Ask the team anything about your journey."), "Ask the team anything about your journey.");
  const rows = playerConversationItems([
    { key: "team", kind: "direct", id: "player-a", name: TEAM_NAME, preview: "FXP team: Hi", lastAt: "2026-12-15T05:51:00Z", unread: true, unreadCount: 1, href: "/player/messages/team" },
    { key: "group:g", kind: "group", id: "g", name: "Trial squad", preview: "FXP team: Welcome", lastAt: "2026-12-14T21:10:00Z", unread: false, unreadCount: 0, memberCount: 3, href: "/player/messages/groups/g" },
  ], "UTC");
  assert.deepEqual(rows.map(row => [row.kind, row.name, row.preview, row.time, row.meta]), [
    ["direct", "FUTXPERFORM Team", "FUTXPERFORM Team: Hi", "Dec 15, 05:51 AM", undefined],
    ["group", "Trial squad", "FUTXPERFORM Team: Welcome", "Dec 14, 09:10 PM", undefined],
  ]);
});

test("issue #563: the player's thread: day lines, the team as FUTXPERFORM Team, You on the right, and Seen or Sent under the player's newest message", () => {
  const now = Date.parse("2026-12-15T12:00:00Z");
  const messages = [
    { id: "1", mine: true, sender: "You", team: false, body: "Hi", createdAt: "2026-12-14T09:00:00Z" },
    { id: "2", mine: false, sender: "FXP team", team: true, body: "Hello", createdAt: "2026-12-14T09:30:00Z" },
    { id: "3", mine: true, sender: "You", team: false, body: "Thanks", createdAt: "2026-12-15T05:51:00Z", canDelete: true },
  ];
  const sent = playerChatItems(messages, "2026-12-14T09:30:00Z", "UTC", now);
  assert.deepEqual(sent.map(item => "divider" in item ? item.divider : [item.sender, item.mine, item.time, "receipt" in item ? item.receipt : null]), [
    "Yesterday", ["You", true, "09:00 AM", null], ["FUTXPERFORM Team", false, "09:30 AM", null], "Today", ["You", true, "05:51 AM", { seen: false }],
  ], "the team read before the newest message: Sent");
  const seen = playerChatItems(messages, "2026-12-15T05:53:00Z", "UTC", now).at(-1) as { receipt: unknown; canDelete?: boolean };
  assert.deepEqual(seen.receipt, { seen: true, time: "05:53 AM", dateTime: "2026-12-15T05:53:00Z" });
  assert.equal(seen.canDelete, true);
  const earlier = playerChatItems(messages.slice(0, 1), "2026-12-14T09:10:00Z", "UTC", now)[1] as { receipt: unknown };
  assert.deepEqual(earlier.receipt, { seen: true, time: "Dec 14, 09:10 AM", dateTime: "2026-12-14T09:10:00Z" }, "an earlier day names the day");
  assert.deepEqual(playerReceipt(messages.slice(0, 2), null), { id: "1", seen: true, at: "2026-12-14T09:30:00Z" }, "a team reply after it counts as seen (live, before a reload)");
  assert.deepEqual(playerReceipt([{ ...messages[0], deleted: true }], "2026-12-15T00:00:00Z"), null, "a deleted message has no receipt");
  assert.equal(playerReceipt(messages.slice(1, 2), null), null, "no message of the player's: no receipt");
});

test("issue #563: the Messages list and its conversations keep the top bar; only a conversation has the back link", () => {
  assert.ok(isMessagesPage("/player/messages") && isMessagesPage("/player/messages/team") && isMessagesPage("/player/messages/groups/g1"));
  assert.ok(!isMessagesPage("/player/home") && !isMessagesPage("/player/messages-old"));
  assert.ok(!isConversationPage("/player/messages") && isConversationPage("/player/messages/team") && isConversationPage("/player/messages/groups/g1"));
});

test("issue #563: the player's thread carries the team's read time (null until the team reads it), read only", async () => {
  const { proxy, database } = await seeded();
  try {
    await sendPlayerMessage({ database, now: () => T0 }, ALICE, { body: "Hi team" });
    assert.equal((await playerMessages(database, "player-a")).staffReadAt, null, "not read by the team yet");
    assert.equal((await staffReadRoute(request("/api/messages/player-a/read", "POST", {}), { database, now: () => T0 + 5 * MIN }, STAFF, "player-a")).status, 200);
    assert.equal((await playerMessages(database, "player-a")).staffReadAt, new Date(T0 + 5 * MIN).toISOString());
    const body = await json(await playerMessagesRoute(request("/api/player/messages"), { database, now: () => T0 + 6 * MIN }, ALICE));
    assert.equal(body.body.staffReadAt, new Date(T0 + 5 * MIN).toISOString(), "the GET answer has it");
    assert.equal((await playerMessages(database, "player-b")).staffReadAt, null, "no thread: null");
  } finally { await proxy.dispose(); }
});
