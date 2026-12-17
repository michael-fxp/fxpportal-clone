import assert from "node:assert/strict";
import test from "node:test";
import { applyMigrationFile, openPortalDb } from "./portal-db";

/*
 * Issue #605 (migration 0120): `opportunity_requests.requested_by` names the account that sent a request (a guardian's own account when one sends it for their child). Requests from
 * before it have none and read as the player's own: the activity log shows them as the player's, as before.
 */
const M0111 = "0111_r3_settings_flags.sql", M0120 = "0120_opportunity_requested_by.sql";

test("migration 0120 adds a nullable requested_by; an existing request keeps its rows and reads as the player's", async () => {
  const { proxy, database } = await openPortalDb(M0111);
  try {
    await database.batch([
      database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('p-1','Ana','ana@example.test','player','active',1)"),
      database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('g-1','Pat Parent','pat@example.test','parent','active',1)"),
      database.prepare(`INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, created_at, updated_at) VALUES ('o-1','SE','Semi pro','ST','trial','2026-12-01','any','2026-11-01','2026-11-01')`),
      database.prepare(`INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, created_at, updated_at) VALUES ('o-2','PL','Semi pro','ST','trial','2026-12-02','any','2026-11-01','2026-11-01')`),
      database.prepare("INSERT INTO opportunity_requests(id, opportunity_id, account_id, created_at, status_at) VALUES ('r-old','o-1','p-1','2026-11-02T10:00:00Z','2026-11-02T10:00:00Z')"),
    ]);
    assert.ok(!(await database.prepare("PRAGMA table_info(opportunity_requests)").all<{ name: string }>()).results.some(column => column.name === "requested_by"), "not before the migration");
    await applyMigrationFile(database, M0120);
    const old = await database.prepare("SELECT account_id, requested_by FROM opportunity_requests WHERE id = 'r-old'").first<{ account_id: string; requested_by: string | null }>();
    assert.deepEqual(old, { account_id: "p-1", requested_by: null });
    await database.prepare("INSERT INTO opportunity_requests(id, opportunity_id, account_id, created_at, status_at, requested_by) VALUES ('r-new','o-2','p-1','2026-11-03T10:00:00Z','2026-11-03T10:00:00Z','g-1')").run();
    assert.equal((await database.prepare("SELECT requested_by FROM opportunity_requests WHERE id = 'r-new'").first<{ requested_by: string }>())?.requested_by, "g-1");
  } finally { await proxy.dispose(); }
});

test("the full migration chain ends with a nullable requested_by on opportunity_requests", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const column = (await database.prepare("PRAGMA table_info(opportunity_requests)").all<{ name: string; type: string; notnull: number }>()).results.find(item => item.name === "requested_by");
    assert.deepEqual([column?.type, column?.notnull], ["TEXT", 0]);
  } finally { await proxy.dispose(); }
});
