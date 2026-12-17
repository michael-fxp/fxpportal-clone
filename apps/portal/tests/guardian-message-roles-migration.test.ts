import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MessageThread } from "@fxp/design-system";
import { staffChatItems } from "../src/lib/messages";
import { inbox, staffThread } from "../src/server/messages";
import { guardianThreadUnread } from "../src/server/guardian-reads";
import { listNotifications } from "../src/server/notifications";
import { applyMigrationFile, openPortalDb } from "./portal-db";

/*
 * Issue #604 (migration 0121, epic #606): who wrote a 1:1 message, and what each linked guardian has read. Messages from before it have no sender_role and read as the side that wrote
 * them with no repair: a player's message is a Player, the team's is staff, so Admin Messages shows the Player badge on every old player message.
 */
Object.assign(globalThis, { React });
const M0120 = "0120_opportunity_requested_by.sql", M0121 = "0121_guardian_message_roles.sql", M0122 = "0122_support_messages.sql";
const columns = async (database: D1Database, table: string) => (await database.prepare(`PRAGMA table_info(${table})`).all<{ name: string; notnull: number }>()).results.map(column => column.name);

test("migration 0121: a message from before it keeps its row, reads as a Player in the team's thread and inbox, and shows the Player badge with no repair", async () => {
  const { proxy, database } = await openPortalDb(M0120);
  try {
    await database.batch([
      database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('p-1','Ana Player','ana@example.test','player','active',1)"),
      database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('a-1','Ada Admin','ada@example.test','admin','active',1)"),
      database.prepare("INSERT INTO message_threads(player_account_id, last_message_at, last_player_message_at, last_staff_message_at, created_at) VALUES ('p-1','2026-11-02T10:05:00.000Z','2026-11-02T10:00:00.000Z','2026-11-02T10:05:00.000Z','2026-11-02T10:00:00.000Z')"),
      database.prepare("INSERT INTO messages(id, player_account_id, sender_side, sender_account_id, sender_name, body, created_at) VALUES ('m-1','p-1','player','p-1','Ana Player','Hello team','2026-11-02T10:00:00.000Z')"),
      database.prepare("INSERT INTO messages(id, player_account_id, sender_side, sender_account_id, sender_name, body, created_at) VALUES ('m-2','p-1','staff','a-1','Ada Admin','Hi Ana','2026-11-02T10:05:00.000Z')"),
    ]);
    assert.ok(!(await columns(database, "messages")).includes("sender_role"), "not before the migration");
    await applyMigrationFile(database, M0121);
    await applyMigrationFile(database, M0122); // the team thread reads messages.context (issue #438)
    assert.ok((await columns(database, "messages")).includes("sender_role"));
    assert.deepEqual((await database.prepare("SELECT id, sender_role FROM messages ORDER BY id").all()).results, [{ id: "m-1", sender_role: null }, { id: "m-2", sender_role: null }], "nothing is rewritten");

    const thread = await staffThread(database, "p-1", "a-1");
    assert.deepEqual(thread?.messages.map(message => [message.id, message.role, message.sender]), [["m-1", "player", "Ana Player"], ["m-2", "staff", "Ada Admin"]]);
    const html = renderToStaticMarkup(createElement(MessageThread, { variant: "chat", items: staffChatItems(thread!.messages, null, "UTC", Date.parse("2026-11-03T00:00:00Z")) }));
    assert.match(html, /Ana Player<span class="fxp-status fxp-status--neutral">Player<\/span>/, "an old player message shows the Player badge");
    assert.doesNotMatch(html, /Guardian/);
    assert.equal((html.match(/fxp-status--/g) ?? []).length, 1, "none on the team's own message");
    assert.equal((await inbox(database))[0].lastRole, "staff");
    await database.prepare("INSERT INTO messages(id, player_account_id, sender_side, sender_account_id, sender_name, body, created_at) VALUES ('m-3','p-1','player','p-1','Ana Player','Thanks','2026-11-02T10:10:00.000Z')").run();
    assert.equal((await inbox(database))[0].lastRole, "player", "an old player message as the newest one: the inbox row says Player");
  } finally { await proxy.dispose(); }
});

test("migration 0121: sender_role takes only player, guardian or staff; the read tables are keyed per guardian and cascade with the account", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await database.batch([
      database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('p-1','Ana','ana@example.test','player','active',1)"),
      database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('g-1','Pat','pat@example.test','parent','active',1)"),
    ]);
    await database.prepare("INSERT INTO message_threads(player_account_id, last_message_at, created_at) VALUES ('p-1','2026-11-02T10:00:00.000Z','2026-11-02T10:00:00.000Z')").run();
    const insert = (id: string, role: string) => database.prepare("INSERT INTO messages(id, player_account_id, sender_side, sender_role, body, created_at) VALUES (?, 'p-1', 'player', ?, 'x', '2026-11-02T10:00:00.000Z')").bind(id, role).run();
    await insert("ok-guardian", "guardian");
    await assert.rejects(() => insert("bad", "parent"));
    assert.deepEqual(await columns(database, "guardian_reads"), ["parent_account_id", "player_account_id", "messages_read_at"]);
    await database.prepare("INSERT INTO guardian_reads(parent_account_id, player_account_id, messages_read_at) VALUES ('g-1','p-1','2026-11-02T11:00:00.000Z')").run();
    await assert.rejects(() => database.prepare("INSERT INTO guardian_reads(parent_account_id, player_account_id, messages_read_at) VALUES ('g-1','p-1','2026-11-02T12:00:00.000Z')").run(), "one row per guardian and child");
    assert.deepEqual(await columns(database, "guardian_notice_reads"), ["parent_account_id", "notification_id", "read_at"]);
    await database.prepare("DELETE FROM account WHERE id = 'g-1'").run();
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM guardian_reads").first<{ n: number }>())?.n, 0, "the guardian's read rows go with the account");
  } finally { await proxy.dispose(); }
});

const seedAccounts = (database: D1Database) => database.batch([
  database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('p-1','Ana Player','ana@example.test','player','active',1)"),
  database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('g-1','Pat Guardian','pat@example.test','parent','active',1)"),
  database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('a-1','Ada Admin','ada@example.test','admin','active',1)"),
  database.prepare("INSERT INTO message_threads(player_account_id, last_message_at, created_at) VALUES ('p-1','2026-06-02T10:05:00.000Z','2026-06-01T10:00:00.000Z')"),
]);

test("migration 0121: a guardian linked before it starts with nothing unread (messages and bell); a new staff reply is unread", async () => {
  const { proxy, database } = await openPortalDb(M0120);
  try {
    await seedAccounts(database);
    await database.batch([
      database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id, created_at) VALUES ('g-1','p-1','2026-01-01 00:00:00')"),
      database.prepare("INSERT INTO messages(id, player_account_id, sender_side, sender_account_id, sender_name, body, created_at) VALUES ('m-old','p-1','staff','a-1','Ada Admin','Old reply','2026-06-02T10:05:00.000Z')"),
      database.prepare("INSERT INTO notifications(id, account_id, kind, title, body, href, created_at) VALUES ('n-old','p-1','message','New message',NULL,'/player/messages','2026-06-02T10:05:00.000Z')"),
    ]);
    await applyMigrationFile(database, M0121);
    assert.equal(await guardianThreadUnread(database, "g-1", "p-1"), 0, "months of old replies are not unread");
    assert.equal((await listNotifications(database, "p-1", 50, { guardian: "g-1" })).unread, 0, "nor are the old bell notices");
    await database.batch([
      database.prepare("INSERT INTO messages(id, player_account_id, sender_side, sender_account_id, sender_name, body, created_at) VALUES ('m-new','p-1','staff','a-1','Ada Admin','New reply', strftime('%Y-%m-%dT%H:%M:%fZ','now','+1 minute'))"),
      database.prepare("INSERT INTO notifications(id, account_id, kind, title, body, href, created_at) VALUES ('n-new','p-1','message','New message',NULL,'/player/messages', strftime('%Y-%m-%dT%H:%M:%fZ','now','+1 minute'))"),
    ]);
    assert.equal(await guardianThreadUnread(database, "g-1", "p-1"), 1);
    assert.equal((await listNotifications(database, "p-1", 50, { guardian: "g-1" })).unread, 1);
  } finally { await proxy.dispose(); }
});

test("migration 0121: a link made after it uses its created_at, and a reply in the same second as the link compares right", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await seedAccounts(database);
    await database.batch([
      database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id, created_at) VALUES ('g-1','p-1','2026-11-20 10:00:00')"),
      database.prepare("INSERT INTO messages(id, player_account_id, sender_side, sender_account_id, body, created_at) VALUES ('m-before','p-1','staff','a-1','Before','2026-11-20T09:59:59.900Z')"),
      database.prepare("INSERT INTO messages(id, player_account_id, sender_side, sender_account_id, body, created_at) VALUES ('m-same','p-1','staff','a-1','Same second','2026-11-20T10:00:00.500Z')"),
    ]);
    assert.equal(await guardianThreadUnread(database, "g-1", "p-1"), 1, "only the reply after the link, even inside the link's second");
  } finally { await proxy.dispose(); }
});

test("migration 0121: a guardian's message from before it is marked Guardian; a player's own message stays unmarked", async () => {
  const { proxy, database } = await openPortalDb(M0120);
  try {
    await seedAccounts(database);
    await database.batch([
      database.prepare("INSERT INTO messages(id, player_account_id, sender_side, sender_account_id, sender_name, body, created_at) VALUES ('m-g','p-1','player','g-1','Pat Guardian','From Pat','2026-06-02T10:00:00.000Z')"),
      database.prepare("INSERT INTO messages(id, player_account_id, sender_side, sender_account_id, sender_name, body, created_at) VALUES ('m-p','p-1','player','p-1','Ana Player','From Ana','2026-06-02T10:01:00.000Z')"),
      database.prepare("INSERT INTO messages(id, player_account_id, sender_side, sender_account_id, sender_name, body, created_at) VALUES ('m-s','p-1','staff','a-1','Ada Admin','From Ada','2026-06-02T10:02:00.000Z')"),
    ]);
    await applyMigrationFile(database, M0121);
    await applyMigrationFile(database, M0122);
    assert.deepEqual((await database.prepare("SELECT id, sender_role FROM messages ORDER BY id").all()).results, [{ id: "m-g", sender_role: "guardian" }, { id: "m-p", sender_role: null }, { id: "m-s", sender_role: null }]);
    assert.deepEqual((await staffThread(database, "p-1", "a-1"))?.messages.map(message => [message.id, message.role]), [["m-g", "guardian"], ["m-p", "player"], ["m-s", "staff"]]);
  } finally { await proxy.dispose(); }
});
