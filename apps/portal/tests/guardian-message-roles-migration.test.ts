import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MessageThread } from "@fxp/design-system";
import { staffChatItems } from "../src/lib/messages";
import { inbox, staffThread } from "../src/server/messages";
import { applyMigrationFile, openPortalDb } from "./portal-db";

/*
 * Issue #604 (migration 0121, epic #606): who wrote a 1:1 message, and what each linked guardian has read. Messages from before it have no sender_role and read as the side that wrote
 * them with no repair: a player's message is a Player, the team's is staff, so Admin Messages shows the Player badge on every old player message.
 */
Object.assign(globalThis, { React });
const M0120 = "0120_opportunity_requested_by.sql", M0121 = "0121_guardian_message_roles.sql";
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
