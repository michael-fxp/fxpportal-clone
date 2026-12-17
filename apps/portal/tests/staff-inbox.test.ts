import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { directConversation } from "../src/lib/inbox-rows";
import { breadcrumbsFor } from "../src/lib/nav";
import { createGroup, groupCandidates, groupViewer, markGroupRead, sendGroupMessage, staffConversations } from "../src/server/group-messages";
import { inbox, latestAnnouncement, markStaffRead, playerSearchRoute, searchPlayers, sendPlayerMessage, sendStaffMessage } from "../src/server/messages";
import { openPortalDb } from "./portal-db";

/*
 * Issue #419: the two-pane staff inbox. The unread count per conversation (the players' messages since the team last read it, for threads and groups; no schema change), the
 * read-only player search behind New message (admins and staff; active players only; messages_v2 on or off), the newest announcement for the Announcements row, and the shared
 * layout that frames /messages, /messages/<player>, /messages/groups/<group> and /messages/announcements for the team only.
 */
const ORIGIN = "http://localhost:3000";
const request = (path: string) => new Request(`${ORIGIN}${path}`, { headers: { origin: ORIGIN, host: "localhost:3000" } });
const user = (id: string, role: string, patch: Record<string, unknown> = {}) => ({ id, role, status: "active", mustChangePassword: false, name: `${id} name`, ...patch });
const ADMIN = user("admin-1", "admin", { name: "Ada Admin" }), STAFF = user("staff-1", "staff", { name: "Sam Staff" }), CLOSER = user("closer-1", "closer"), PARENT = user("parent-1", "parent");
const ALICE = user("player-a", "player", { name: "Alice Smith" }), BOB = user("player-b", "player", { name: "Bob Jones" });
const T0 = Date.parse("2026-12-04T10:00:00Z"), MIN = 60_000;
const at = (database: D1Database, minutes: number) => ({ database, now: () => T0 + minutes * MIN });

async function seeded() {
  const opened = await openPortalDb(), { database } = opened;
  const add = (id: string, role: string, name: string, status = "active", email = `${id}@example.test`) => database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,must_change_password,is_player_approver,password_reset_required) VALUES (?,?,?,1,?,?,0,0,0)")
    .bind(id, name, email, role, status).run();
  for (const who of [ADMIN, STAFF, CLOSER, PARENT, ALICE, BOB]) await add(who.id, who.role, who.name as string);
  await add("player-off", "player", "Alice Offline", "disabled");
  await add("player-pct", "player", "Percy 100% Fit", "active", "percy@example.test");
  return { ...opened, database };
}
const thread = async (database: D1Database, accountId: string) => (await inbox(database)).find(row => row.accountId === accountId)!;

test("a thread's unread count is the player's messages since the team last read it; reading or replying clears it", async () => {
  const { proxy, database } = await seeded();
  try {
    for (const [minute, body] of [[0, "Hi"], [1, "Are you there?"], [2, "My video is up"]] as const) assert.ok((await sendPlayerMessage(at(database, minute), ALICE, { body })).ok);
    assert.deepEqual([(await thread(database, "player-a")).unread, (await thread(database, "player-a")).unreadCount], [true, 3]);
    await markStaffRead(at(database, 3), STAFF, "player-a");
    assert.deepEqual([(await thread(database, "player-a")).unread, (await thread(database, "player-a")).unreadCount], [false, 0], "opening the thread reads it, as before");
    await sendPlayerMessage(at(database, 4), ALICE, { body: "One more" });
    assert.equal((await thread(database, "player-a")).unreadCount, 1, "only the messages after the read count");
    await sendStaffMessage(at(database, 5), STAFF, "player-a", { body: "Got it" });
    assert.equal((await thread(database, "player-a")).unreadCount, 0, "a reply reads the thread for the team");

    // The same row in the one list (messages_v2 on) and in the 30 s reload with the switch off.
    const row = directConversation(await thread(database, "player-a"));
    assert.deepEqual([row.key, row.kind, row.href, row.preview, row.unreadCount], ["dm:player-a", "direct", "/messages/player-a", "FXP team: Got it", 0]);
    const listed = (await staffConversations(database, groupViewer(STAFF)!)).find(item => item.key === "dm:player-a")!;
    assert.deepEqual(listed, row, "the server list builds the thread rows the same way");
  } finally { await proxy.dispose(); }
});

test("a group's unread count for the team is the players' messages since the team last read it; staff messages never count", async () => {
  const { proxy, database } = await seeded();
  try {
    const created = await createGroup(at(database, 0), groupViewer(ADMIN)!, { name: "Trial squad", accountIds: ["player-a", "player-b"] });
    assert.ok(created.ok);
    const id = created.id, group = async () => (await staffConversations(database, groupViewer(STAFF)!)).find(row => row.key === `group:${id}`)!;
    assert.equal((await group()).unreadCount, 0, "a new group has nothing unread");
    await sendGroupMessage(at(database, 1), groupViewer(ALICE)!, id, { body: "Hello" });
    await sendGroupMessage(at(database, 2), groupViewer(BOB)!, id, { body: "Hi all" });
    assert.deepEqual([(await group()).unread, (await group()).unreadCount], [true, 2]);
    await markGroupRead(at(database, 3), groupViewer(STAFF)!, id);
    assert.deepEqual([(await group()).unread, (await group()).unreadCount], [false, 0], "opening the group reads it");
    await sendGroupMessage(at(database, 4), groupViewer(STAFF)!, id, { body: "Welcome" });
    assert.equal((await group()).unreadCount, 0, "the team's own message is not unread");
  } finally { await proxy.dispose(); }
});

test("New message searches active players by name or email for admins and staff only; nothing else is searched or written", async () => {
  const { proxy, database } = await seeded();
  try {
    assert.deepEqual((await searchPlayers(database, "alice")).map(row => [row.accountId, row.name, row.email]), [["player-a", "Alice Smith", "player-a@example.test"]], "a disabled player is not offered");
    assert.deepEqual((await searchPlayers(database, "PLAYER-B@")).map(row => row.accountId), ["player-b"], "by email, any case");
    assert.deepEqual(await searchPlayers(database, "a"), [], "two characters at least");
    assert.deepEqual(await searchPlayers(database, "Ada"), [], "staff and admins are not players");
    assert.deepEqual((await searchPlayers(database, "100%")).map(row => row.accountId), ["player-pct"], "% is a plain character");
    assert.deepEqual(await searchPlayers(database, "%%"), [], "and does not match everyone");
    // Issue #637: D1 refuses a LIKE pattern over 50 bytes. The term is cut at 60 characters, so 60 is the longest that reaches the query.
    const long = "alice".padEnd(60, "x");
    assert.deepEqual(await searchPlayers(database, long), [], "a long term matches nobody and is not an error");
    assert.deepEqual(await searchPlayers(database, `${"a".repeat(50)}${"b".repeat(70)}`), [], "and a term over the cut is cut, not refused");
    await database.prepare("UPDATE account SET email = ? WHERE id = 'player-b'").bind(`${"b".repeat(55)}@example.test`).run();
    assert.deepEqual((await searchPlayers(database, `${"B".repeat(55)}@example.test`)).map(row => row.accountId), ["player-b"], "a 68-character email finds its player, any case");
    assert.deepEqual((await groupCandidates(database, `${"B".repeat(55)}@example.test`)).map(row => row.accountId), ["player-b"], "the group member picker too");
    assert.deepEqual(await groupCandidates(database, long, "no-group"), [], "and a long term matches nobody there");

    for (const who of [ADMIN, STAFF]) {
      const response = await playerSearchRoute(request("/api/messages/players?q=bob"), { database }, who);
      assert.deepEqual([response.status, ((await response.json()) as { players: { accountId: string }[] }).players.map(row => row.accountId)], [200, ["player-b"]], who.role);
    }
    for (const who of [CLOSER, PARENT, ALICE]) assert.equal((await playerSearchRoute(request("/api/messages/players?q=bob"), { database }, who)).status, 403, `${who.role}: refused`);
    assert.equal((await playerSearchRoute(request("/api/messages/players?q=bob"), { database }, null)).status, 401);
    assert.equal((await playerSearchRoute(request("/api/messages/players?q=bob"), { database }, user("s", "staff", { status: "disabled" }))).status, 401);
  } finally { await proxy.dispose(); }
});

test("the Announcements row shows the newest announcement, or nothing before the first one", async () => {
  const { proxy, database } = await seeded();
  try {
    assert.equal(await latestAnnouncement(database), null);
    const add = (id: string, body: string, createdAt: string) => database.prepare("INSERT INTO announcements(id,audience,body,author_name,recipient_count,created_at) VALUES (?,'live',?,'Ada Admin',0,?)").bind(id, body, createdAt).run();
    await add("a1", "Trials open", "2026-12-01T09:00:00Z");
    await add("a2", "Window dates set", "2026-12-03T09:00:00Z");
    assert.deepEqual(await latestAnnouncement(database), { body: "Window dates set", createdAt: "2026-12-03T09:00:00Z" });
  } finally { await proxy.dispose(); }
});

test("one two-pane layout frames every staff Messages page; a player or a closer gets the page alone, which refuses them as before", () => {
  const source = (path: string) => readFileSync(new URL(`../src/app/(app)/messages/${path}`, import.meta.url), "utf8");
  const layout = source("layout.tsx");
  assert.match(layout, /const user = await appPage\(\);\n  if \(!canUseInbox\(user\) \|\| can\(user, "player\.self"\)\) return children;/, "no list for anyone without the inbox");
  assert.match(layout, /<StaffMessagesShell /);
  // Issue #540: the archived groups are not read with the page; the list reads them when ?archived=1 opens. The lists stream (no await before the frame).
  assert.doesNotMatch(layout, /archived: true/, "the layout no longer reads the archived groups");
  assert.doesNotMatch(layout, /await (Promise\.all|staffConversations|inbox|latestAnnouncement)/, "the lists and the newest announcement stream");
  const shell = readFileSync(new URL("../src/components/staff-inbox.tsx", import.meta.url), "utf8");
  assert.match(shell, /useEffect\(\(\) => \{ if \(archived\) \{ setRows\(null\); void load\(\); \} \}, \[archived, load\]\);/, "?archived=1 reads the archived groups when it opens");
  assert.match(shell, /\/api\/messages\/conversations\$\{archived \? "\?archived=1" : ""\}/, "from the conversations API (messages_v2 on)");
  assert.match(shell, /<Suspense fallback=\{<ThreadListSkeleton /, "a placeholder shaped like the list");
  assert.match(source("page.tsx"), /if \(!canUseInbox\(await appPage\(\)\)\) redirect\("\/forbidden"\);/);
  for (const page of ["[accountId]/page.tsx", "groups/[groupId]/page.tsx", "announcements/page.tsx"]) {
    const text = source(page);
    assert.match(text, /if \(can\(user, "player\.self"\)\) notFound\(\);/, `${page}: not found for a player`);
    assert.match(text, /if \(!canUseInbox\(user\)\) redirect\("\/forbidden"\);/, `${page}: forbidden without the inbox`);
  }
  assert.deepEqual(breadcrumbsFor("/messages/announcements", "admin", "Announcements").map(crumb => crumb.label), ["Dashboard", "Messages", "Announcements"]);
});
