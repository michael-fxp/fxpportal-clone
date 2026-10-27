import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { applyMigrationFile, openPortalDb } from "./portal-db";

const M0007 = "0007_onboarding_submissions.sql", M0008 = "0008_player_approvals.sql";

/** Rows as they existed before migration 0008: `received` status, a GHL contact ID on every row (the column was NOT NULL). */
async function seedLegacyRows(database: D1Database) {
  await database.prepare("INSERT INTO onboarding_submissions(id,created_at,player_email,guardian_email,ghl_contact_id,answers_json,files_json,status) VALUES (?,?,?,?,?,?,?,?)")
    .bind("legacy-a", "2026-10-01 09:00:00", "a@example.com", null, "ghl-a", '{"firstName":"A"}', '[{"key":"submissions/legacy-a/x.pdf","name":"a.pdf","size":10,"type":"application/pdf"}]', "received").run();
  await database.prepare("INSERT INTO onboarding_submissions(id,created_at,player_email,guardian_email,ghl_contact_id,answers_json,files_json,status) VALUES (?,?,?,?,?,?,?,?)")
    .bind("legacy-b", "2026-10-02T11:30:00.000Z", "b@example.com", "parent@example.com", "ghl-b", '{"firstName":"B"}', "[]", "received").run();
}

test("migration 0007 (unchanged) created the table with the GHL contact ID required and status received", async () => {
  const { proxy, database } = await openPortalDb(M0007);
  try {
    await assert.rejects(database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json) VALUES ('b','p@example.com','{}','[]')").run(), "a GHL contact ID was required before 0008");
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,ghl_contact_id,answers_json,files_json) VALUES ('a','p@example.com','c1','{}','[]')").run();
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id='a'").first<{ status: string }>())?.status, "received");
  } finally { await proxy.dispose(); }
});

test("migration 0008 is a rebuild that keeps every row, its data and its indexes, and maps received to pending_review", async () => {
  const { proxy, database } = await openPortalDb(M0007);
  try {
    await seedLegacyRows(database);
    const before = await database.prepare("SELECT id,created_at,player_email,guardian_email,ghl_contact_id,answers_json,files_json FROM onboarding_submissions ORDER BY id").all<Record<string, unknown>>();
    await applyMigrationFile(database, M0008);
    const after = await database.prepare("SELECT id,created_at,player_email,guardian_email,ghl_contact_id,answers_json,files_json,status,submitted_at,updated_at,version,decided_at,reviewed_by_user_id,decision_reason FROM onboarding_submissions ORDER BY id").all<Record<string, unknown>>();
    assert.equal(after.results.length, before.results.length, "no row lost");
    for (const [index, row] of before.results.entries()) {
      for (const key of Object.keys(row)) assert.equal(after.results[index][key], row[key], `${row.id} keeps ${key}`);
      assert.equal(after.results[index].status, "pending_review", `${row.id}: received becomes pending_review`);
      assert.equal(after.results[index].version, 1);
      assert.equal(after.results[index].decided_at, null);
      assert.equal(after.results[index].reviewed_by_user_id, null);
    }
    assert.equal(after.results[0].submitted_at, "2026-10-01T09:00:00Z", "a space-separated timestamp is made ISO");
    assert.equal(after.results[0].updated_at, "2026-10-01T09:00:00Z");
    assert.equal(after.results[1].submitted_at, "2026-10-02T11:30:00.000Z", "an ISO timestamp is kept as it is");
    const indexes = (await database.prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='onboarding_submissions' AND name NOT LIKE 'sqlite_%'").all<{ name: string }>()).results.map(row => row.name).sort();
    assert.deepEqual(indexes, ["idx_onboarding_submissions_created", "idx_onboarding_submissions_email", "idx_onboarding_submissions_status"]);
    const tables = (await database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'onboarding_%' ORDER BY name").all<{ name: string }>()).results.map(row => row.name);
    assert.deepEqual(tables, ["onboarding_decisions", "onboarding_submissions"], "no leftover rebuild table");
  } finally { await proxy.dispose(); }
});

test("after 0008 the GHL contact ID is nullable, pending_review is the default, and the decision rules hold in the database", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json) VALUES ('new','new@example.com','{}','[]')").run();
    const row = await database.prepare("SELECT status, ghl_contact_id, version FROM onboarding_submissions WHERE id='new'").first<{ status: string; ghl_contact_id: string | null; version: number }>();
    assert.deepEqual(row, { status: "pending_review", ghl_contact_id: null, version: 1 });
    await assert.rejects(database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status) VALUES ('bad','x@example.com','{}','[]','received')").run(), "the old status is no longer allowed");
    await assert.rejects(database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status) VALUES ('bad2','x@example.com','{}','[]','approved')").run(), "approved needs a GHL contact ID");
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status,ghl_contact_id) VALUES ('ok','y@example.com','{}','[]','approved','c9')").run();
    await assert.rejects(database.prepare("INSERT INTO onboarding_decisions(id,submission_id,decision,from_status,reason,actor_user_id,decided_at) VALUES ('d0','new','rejected','pending_review',NULL,'u1','2026-10-22T10:00:00Z')").run(), "a rejection needs a reason");
    await assert.rejects(database.prepare("INSERT INTO onboarding_decisions(id,submission_id,decision,from_status,reason,actor_user_id,decided_at) VALUES ('d1','new','rejected','pending_review','  ','u1','2026-10-22T10:00:00Z')").run(), "a blank reason is no reason");
    await assert.rejects(database.prepare("INSERT INTO onboarding_decisions(id,submission_id,decision,from_status,reason,actor_user_id,decided_at) VALUES ('d2','new','approved','pending_review',NULL,'u1','2026-10-22T10:00:00Z')").run(), "an approval records the GHL contact ID");
    await assert.rejects(database.prepare("INSERT INTO onboarding_decisions(id,submission_id,decision,from_status,reason,actor_user_id,decided_at) VALUES ('d3','missing','rejected','pending_review','Incomplete','u1','2026-10-22T10:00:00Z')").run(), "every decision points at a submission");
    await database.prepare("INSERT INTO onboarding_decisions(id,submission_id,decision,from_status,reason,actor_user_id,decided_at) VALUES ('d4','new','changes_requested','pending_review','Add a receipt','u1','2026-10-22T10:00:00Z')").run();
    const decisions = await database.prepare("SELECT COUNT(*) n FROM onboarding_decisions").first<{ n: number }>();
    assert.equal(decisions?.n, 1);
    const sql = (await readFile(resolve("migrations", M0008), "utf8")).replace(/--[^\n]*/g, "");
    assert.doesNotMatch(sql, /\bDELETE\b/i, "the migration never deletes rows");
  } finally { await proxy.dispose(); }
});

test("migration 0009 adds the submitting admin; rows from the public form keep it empty and nothing else changes", async () => {
  const { proxy, database } = await openPortalDb("0008_player_approvals.sql");
  try {
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json) VALUES ('old','p@example.com','{}','[]')").run();
    await applyMigrationFile(database, "0009_onboarding_submitted_by.sql");
    const row = await database.prepare("SELECT id,status,version,submitted_by_user_id,submitted_by_email FROM onboarding_submissions").first<Record<string, unknown>>();
    assert.deepEqual(row, { id: "old", status: "pending_review", version: 1, submitted_by_user_id: null, submitted_by_email: null });
  } finally { await proxy.dispose(); }
});

test("migration 0014 adds the approver's payment tick to decisions (older rows keep it empty) and an index for the duplicate check, and changes nothing else", async () => {
  const { proxy, database } = await openPortalDb("0013_payments.sql");
  try {
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status,ghl_contact_id) VALUES ('s1','P@Example.com','{}','[]','approved','c1')").run();
    await database.prepare("INSERT INTO onboarding_decisions(id,submission_id,decision,from_status,reason,actor_user_id,decided_at,ghl_contact_id) VALUES ('d-old','s1','approved','pending_review',NULL,'u1','2026-10-22T10:00:00Z','c1')").run();
    const before = await database.prepare("SELECT * FROM onboarding_decisions").first<Record<string, unknown>>();
    await applyMigrationFile(database, "0014_decision_payment_check.sql");
    const after = await database.prepare("SELECT * FROM onboarding_decisions WHERE id='d-old'").first<Record<string, unknown>>();
    assert.deepEqual(after, { ...before, payment_check: null }, "the old decision is unchanged and has no tick");
    await database.prepare("INSERT INTO onboarding_decisions(id,submission_id,decision,from_status,reason,actor_user_id,decided_at,ghl_contact_id,payment_check) VALUES ('d-new','s1','approved','pending_review',NULL,'u1','2026-10-23T10:00:00Z','c1',1)").run();
    await assert.rejects(database.prepare("INSERT INTO onboarding_decisions(id,submission_id,decision,from_status,reason,actor_user_id,decided_at,ghl_contact_id,payment_check) VALUES ('d-bad','s1','approved','pending_review',NULL,'u1','2026-10-23T10:00:00Z','c1',2)").run(), "the tick is 1 or empty");
    await assert.rejects(database.prepare("INSERT INTO onboarding_decisions(id,submission_id,decision,from_status,reason,actor_user_id,decided_at,ghl_contact_id,payment_check) VALUES ('d-zero','s1','approved','pending_review',NULL,'u1','2026-10-23T10:00:00Z','c1',0)").run(), "a stored 0 would read as an unticked approval");
    const plan = (await database.prepare("EXPLAIN QUERY PLAN SELECT s.id FROM onboarding_submissions s WHERE lower(s.player_email) = ? AND s.status IN ('pending_review', 'approved')").bind("p@example.com").all<{ detail: string }>()).results.map(row => row.detail).join(" ");
    assert.match(plan, /idx_onboarding_submissions_email_lower/, "the duplicate check can use the index");
    const sql = (await readFile(resolve("migrations", "0014_decision_payment_check.sql"), "utf8")).replace(/--[^\n]*/g, "");
    assert.doesNotMatch(sql, /\b(DELETE|DROP|UPDATE|TRIGGER)\b/i, "additive only, and no trigger (the test migrations split on the statement end)");
  } finally { await proxy.dispose(); }
});
