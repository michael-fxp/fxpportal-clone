import assert from "node:assert/strict";
import test from "node:test";
import { applyMigrationFile, openPortalDb } from "./portal-db";

const M0111 = "0111_r3_settings_flags.sql", M0122 = "0122_support_messages.sql";

test("migration 0122: old messages read as no context, old threads as never nudged, and nothing else changes", async () => {
  const { proxy, database } = await openPortalDb(M0111);
  try {
    await database.batch([
      database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('p-1','Ana','ana@example.test','player','active',1)"),
      database.prepare("INSERT INTO message_threads(player_account_id, created_at, last_message_at, last_player_message_at) VALUES ('p-1','2026-12-01T10:00:00Z','2026-12-01T10:00:00Z','2026-12-01T10:00:00Z')"),
      database.prepare("INSERT INTO messages(id, player_account_id, sender_side, sender_account_id, body, created_at) VALUES ('m-1','p-1','player','p-1','Hello','2026-12-01T10:00:00Z')"),
    ]);
    await applyMigrationFile(database, M0122);
    assert.deepEqual(await database.prepare("SELECT body, context FROM messages WHERE id = 'm-1'").first(), { body: "Hello", context: null });
    assert.deepEqual(await database.prepare("SELECT last_player_message_at, staff_nudged_at FROM message_threads WHERE player_account_id = 'p-1'").first(), { last_player_message_at: "2026-12-01T10:00:00Z", staff_nudged_at: null });
    await database.prepare("INSERT INTO messages(id, player_account_id, sender_side, sender_account_id, body, created_at, context) VALUES ('m-2','p-1','player','p-1','Help','2026-12-01T10:05:00Z','payment-trouble')").run();
    assert.equal((await database.prepare("SELECT context FROM messages WHERE id = 'm-2'").first<{ context: string }>())?.context, "payment-trouble");
  } finally { await proxy.dispose(); }
});
