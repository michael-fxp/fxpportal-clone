import assert from "node:assert/strict";
import test from "node:test";
import { applyMigrationFile, openPortalDb } from "./portal-db";

/* Migration 0027: the stored login-to-contact link, backfilled from the staging provisioning audit events (PR #75). */
test("migration 0027 adds player_account_contacts and backfills provisioned player logins once", async () => {
  const { proxy, database } = await openPortalDb("0026_ghl_contact_copy.sql");
  try {
    const account = (id: string, role: string) => database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES (?,?,?,?,'active',1)").bind(id, id, `${id}@example.test`, role).run();
    await account("admin", "admin"); await account("p1", "player"); await account("p2", "player"); await account("closer", "closer");
    const audit = (id: string, action: string, affected: string, metadata: string, at: string) => database.prepare("INSERT INTO audit_events(id,actor_user_id,action,affected_user_id,metadata_json,created_at) VALUES (?, 'admin', ?, ?, ?, ?)").bind(id, action, affected, metadata, at).run();
    await audit("e1", "staging.player_credentials_created", "p1", JSON.stringify({ contactId: "c1", mustChangePassword: false }), "2026-11-01");
    await audit("e2", "staging.player_credentials_created", "p2", "{}", "2026-11-02");
    await audit("e3", "staging.player_credentials_created", "closer", JSON.stringify({ contactId: "c3" }), "2026-11-03");
    await audit("e4", "account.created", "p2", JSON.stringify({ contactId: "c4" }), "2026-11-04");
    await applyMigrationFile(database, "0027_player_account_contacts.sql");
    const rows = (await database.prepare("SELECT account_id, contact_id, created_by, created_at FROM player_account_contacts ORDER BY account_id").all()).results;
    assert.deepEqual(rows, [{ account_id: "p1", contact_id: "c1", created_by: "admin", created_at: "2026-11-01" }], "only a player's provisioning event with a contact id");
    // Running the backfill again is a no-op.
    const backfill = (await import("node:fs/promises")).readFile("migrations/0027_player_account_contacts.sql", "utf8");
    const insert = (await backfill).replace(/--[^\n]*/g, "").split(";").map(s => s.trim()).find(s => s.startsWith("INSERT"))!;
    await database.prepare(insert).run();
    assert.equal((await database.prepare("SELECT count(*) AS n FROM player_account_contacts").first<{ n: number }>())!.n, 1);
    await assert.rejects(database.prepare("INSERT INTO player_account_contacts(account_id,contact_id,created_by) VALUES ('p2','c1','admin')").run(), "one login per contact");
    await assert.rejects(database.prepare("INSERT INTO player_account_contacts(account_id,contact_id,created_by) VALUES ('ghost','c9','admin')").run(), "account must exist");
  } finally { await proxy.dispose(); }
});
