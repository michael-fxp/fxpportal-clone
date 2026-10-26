import assert from "node:assert/strict";
import test from "node:test";
import { applyMigrationFile, openPortalDb } from "./portal-db";

const M0011 = "0011_closer_role.sql";
const ACCOUNT_TABLES = ["session", "invitations", "auth_tokens", "player_profiles", "guardian_contacts", "audit_events", "legacy_credentials", "sign_in_sessions", "user_hub_access"];

/** One row in every table that points at `account`, as they stood after migration 0010. */
async function seed(database: D1Database) {
  const run = (sql: string, ...values: unknown[]) => database.prepare(sql).bind(...values).run();
  await run("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password,is_player_approver) VALUES ('admin-a','Ada','ada@example.test','admin','active',1,'h',0,0,1)");
  await run("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password,is_player_approver) VALUES ('staff-a','Sam','sam@example.test','staff','active',1,'h',0,0,0)");
  await run("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password,is_player_approver) VALUES ('invited-a','Ivy','ivy@example.test','staff','invited',0,NULL,1,1,0)");
  await run("INSERT INTO user_hub_access(user_id,hub) VALUES ('staff-a','closers'), ('staff-a','recruitment')");
  await run("INSERT INTO session(id,expiresAt,token,userId) VALUES ('s-admin','2099-01-01T00:00:00.000Z','tok-admin','admin-a'), ('s-staff','2099-01-01T00:00:00.000Z','tok-staff','staff-a')");
  await run("INSERT INTO invitations(id,user_id,expires_at) VALUES ('inv-ivy','invited-a',datetime('now','+7 days'))");
  await run("INSERT INTO auth_tokens(token_hash,account_id,kind,expires_at,created_at) VALUES ('hash-ivy','invited-a','invite',9999999999,1)");
  await run("INSERT INTO audit_events(id,actor_user_id,action,affected_user_id) VALUES ('aud-1','admin-a','user.updated','staff-a')");
  await run("INSERT INTO sign_in_sessions(id,account_id,location,device,ip_address,created_at,status) VALUES ('sis-1','staff-a','Manila, Philippines','Chrome - Windows','203.0.113.5','2026-10-20T01:00:00.000Z','success')");
  await run("INSERT INTO player_profiles(id,user_id,date_of_birth) VALUES ('pp-1','staff-a','2010-01-01')");
  await run("INSERT INTO guardian_contacts(id,player_profile_id,name,email,phone,relationship) VALUES ('gc-1','pp-1','Gail','gail@example.test','5550100','parent')");
  await run("INSERT INTO legacy_credentials(id,accountId,providerId,userId,password) VALUES ('lc-1','admin-a','credential','admin-a','old-hash')");
}

/** Every row of each table that points at `account`, plus the account columns that exist before 0011. Sorted, so order does not matter. */
async function snapshot(database: D1Database) {
  const out: Record<string, string[]> = {};
  for (const table of ACCOUNT_TABLES) out[table] = (await database.prepare(`SELECT * FROM ${table}`).all()).results.map(row => JSON.stringify(row)).sort();
  out.account = (await database.prepare("SELECT id,name,email,emailVerified,role,status,password_hash,password_reset_required,must_change_password,is_player_approver,createdAt,updatedAt FROM account").all()).results.map(row => JSON.stringify(row)).sort();
  return out;
}
const indexes = async (database: D1Database) => (await database.prepare("SELECT name,tbl_name FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%' ORDER BY name").all<{ name: string; tbl_name: string }>()).results.map(row => `${row.name} on ${row.tbl_name}`);

test("migration 0011 rebuilds account for the closer role and keeps every row, hub row, index and column", async () => {
  const { proxy, database } = await openPortalDb("0010_player_approver.sql");
  try {
    await seed(database);
    const before = await snapshot(database), indexesBefore = await indexes(database);
    assert.equal(before.session.length, 2); assert.equal(before.user_hub_access.length, 2); assert.equal(before.sign_in_sessions.length, 1);
    await applyMigrationFile(database, M0011);
    assert.deepEqual(await snapshot(database), before, "every child row survives with its values, sign-in history keeps its account, and both account flags are unchanged");
    assert.deepEqual(await indexes(database), indexesBefore, "the same named indexes exist on the same tables");
    const columns = (await database.prepare("SELECT name,\"notnull\" nn,dflt_value dflt FROM pragma_table_info('account') WHERE name IN ('must_change_password','is_player_approver')").all<{ name: string; nn: number; dflt: string }>()).results;
    assert.deepEqual(columns.sort((a, b) => a.name.localeCompare(b.name)), [{ name: "is_player_approver", nn: 1, dflt: "0" }, { name: "must_change_password", nn: 1, dflt: "0" }]);
    assert.equal((await database.prepare("SELECT count(*) n FROM sqlite_master WHERE name LIKE '_stash%'").first<{ n: number }>())?.n, 0, "no stash table is left behind");
    assert.equal((await database.prepare("PRAGMA foreign_key_check").all()).results.length, 0);
  } finally { await proxy.dispose(); }
});

test("after 0011 a closer is a valid role, the flags keep their CHECK and defaults, and the account's rows still cascade", async () => {
  const { proxy, database } = await openPortalDb("0010_player_approver.sql");
  try {
    await seed(database);
    await applyMigrationFile(database, M0011);
    await database.prepare("INSERT INTO account(id,name,email,role) VALUES ('closer-a','Cy','cy@example.test','closer')").run();
    assert.deepEqual(await database.prepare("SELECT role,status,must_change_password,is_player_approver FROM account WHERE id='closer-a'").first(), { role: "closer", status: "invited", must_change_password: 0, is_player_approver: 0 });
    await assert.rejects(database.prepare("INSERT INTO account(id,name,email,role) VALUES ('coach-a','Co','co@example.test','coach')").run(), "unknown roles are still refused");
    await assert.rejects(database.prepare("UPDATE account SET is_player_approver=2 WHERE id='staff-a'").run(), "the approver flag is still 0 or 1");
    await assert.rejects(database.prepare("DELETE FROM account WHERE id='staff-a'").run(), "an audit event still blocks the delete, as before the rebuild");
    await database.prepare("DELETE FROM audit_events WHERE id='aud-1'").run();
    await database.prepare("DELETE FROM account WHERE id='staff-a'").run();
    assert.equal((await database.prepare("SELECT count(*) n FROM user_hub_access WHERE user_id='staff-a'").first<{ n: number }>())?.n, 0, "hub rows cascade with their account");
    assert.equal((await database.prepare("SELECT count(*) n FROM session WHERE userId='staff-a'").first<{ n: number }>())?.n, 0, "sessions cascade with their account");
    assert.equal((await database.prepare("SELECT account_id FROM sign_in_sessions WHERE id='sis-1'").first<{ account_id: string | null }>())?.account_id, null, "sign-in history is kept and unlinked, as before");
  } finally { await proxy.dispose(); }
});
