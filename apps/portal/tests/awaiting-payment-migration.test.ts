import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { applyMigrationFile, openPortalDb } from "./portal-db";

const M0018 = "0018_player_role.sql", M0019 = "0019_awaiting_payment_and_payment_links.sql";

/** One submission in every old status, with a decision, two ledger entries and an installment pointing at them, as they stand after migration 0018. */
async function seed(database: D1Database) {
  const run = (sql: string, ...values: unknown[]) => database.prepare(sql).bind(...values).run();
  const submission = (id: string, status: string) => run("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,guardian_email,ghl_contact_id,answers_json,files_json,status,version,reviewed_by_user_id,decided_at,decision_reason,submitted_by_user_id,submitted_by_email,resubmitted_from,player_account_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    id, "2026-10-20T09:00:00.000Z", "2026-10-20T09:00:00.000Z", "2026-10-21T09:00:00.000Z", `${id}@example.test`, id === "s-rejected" ? "parent@example.test" : null, status === "approved" ? "ghl-1" : null, `{"firstName":"${id}"}`,
    `[{"key":"submissions/${id}/a.png","name":"a.png","size":10,"type":"image/png"}]`, status, 3, status === "pending_review" ? null : "admin-1", status === "pending_review" ? null : "2026-10-21T09:00:00.000Z",
    status === "rejected" ? "Not enough" : null, "closer-1", "closer-1@example.test", id === "s-changes" ? "s-pending" : null, id === "s-approved" ? "acct-1" : null);
  await submission("s-pending", "pending_review"); await submission("s-approved", "approved"); await submission("s-changes", "changes_requested"); await submission("s-rejected", "rejected");
  await run("INSERT INTO onboarding_decisions(id,submission_id,decision,from_status,reason,actor_user_id,decided_at,ghl_contact_id,payment_check) VALUES ('d-1','s-approved','approved','pending_review',NULL,'admin-1','2026-10-21T09:00:00.000Z','ghl-1',1)");
  for (const side of [["debit", "receivable"], ["credit", "sales"]]) {
    await run("INSERT INTO payments(id,entry_id,side,account,amount_minor,currency,submission_id,entry_type,actor_user_id,entry_key,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)", `p-${side[0]}`, "e-1", side[0], side[1], 120000, "USD", "s-approved", "price", "closer-1", "open-price:s-approved", "2026-10-20T09:00:00.000Z");
  }
  await run("INSERT INTO payment_installments(id,submission_id,revision,seq,due_date,amount_minor,requires_approval,created_by_user_id,created_at) VALUES ('i-1','s-approved',1,1,'2026-11-20',60000,0,'closer-1','2026-10-20T09:00:00.000Z')");
}
const dump = async (database: D1Database, table: string) => (await database.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all()).results.map(row => JSON.stringify(row));
const indexNames = async (database: D1Database, table: string) => (await database.prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name=? AND name NOT LIKE 'sqlite_%' ORDER BY name").bind(table).all<{ name: string }>()).results.map(row => row.name);

test("migration 0019 rebuilds onboarding_submissions with the new status: every row, its columns, its indexes and the tables that point at it are kept, and no existing row becomes awaiting_payment", async () => {
  const { proxy, database } = await openPortalDb(M0018);
  try {
    await seed(database);
    const tables = ["onboarding_submissions", "onboarding_decisions", "payments", "payment_installments"];
    const before = Object.fromEntries(await Promise.all(tables.map(async table => [table, await dump(database, table)])));
    const indexesBefore = Object.fromEntries(await Promise.all(["onboarding_submissions", "payments"].map(async table => [table, await indexNames(database, table)])));
    assert.equal(before.onboarding_submissions.length, 4); assert.equal(before.payments.length, 2);
    await applyMigrationFile(database, M0019);
    for (const table of tables) assert.deepEqual(await dump(database, table), before[table], `${table} is unchanged`);
    for (const table of Object.keys(indexesBefore)) assert.deepEqual(await indexNames(database, table), indexesBefore[table], `${table} keeps its indexes`);
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM onboarding_submissions WHERE status = 'awaiting_payment'").first<{ n: number }>())?.n, 0, "existing rows keep their status");
    assert.deepEqual((await database.prepare("SELECT status FROM onboarding_submissions ORDER BY id").all()).results.map(row => (row as { status: string }).status), ["approved", "changes_requested", "pending_review", "rejected"]);
    const leftovers = (await database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND (name LIKE '\\_stash%' ESCAPE '\\' OR name LIKE '%\\_new' ESCAPE '\\')").all()).results;
    assert.deepEqual(leftovers, [], "no stash or rebuild table is left behind");
    // The children still point at the rebuilt table.
    assert.deepEqual((await database.prepare("PRAGMA foreign_key_list(payments)").all<{ table: string }>()).results.map(row => row.table), ["onboarding_submissions"]);
    assert.deepEqual((await database.prepare("PRAGMA foreign_key_check").all()).results, [], "no row points at a missing submission");
  } finally { await proxy.dispose(); }
});

test("after 0019 a submission can be awaiting_payment, an unknown status is still refused, and the approved rule holds", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status) VALUES ('a','a@example.test','{}','[]','awaiting_payment')").run();
    await assert.rejects(database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status) VALUES ('b','b@example.test','{}','[]','paid')").run(), "only the five statuses");
    await assert.rejects(database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status) VALUES ('c','c@example.test','{}','[]','approved')").run(), "approved still needs a GHL contact ID");
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json) VALUES ('d','d@example.test','{}','[]')").run();
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id='d'").first<{ status: string }>())?.status, "pending_review", "the default is unchanged");
  } finally { await proxy.dispose(); }
});

test("payment_links keeps only the token's hash, needs a submission, allows an https payment URL only, and at most one link per submission is open", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status) VALUES ('s1','a@example.test','{}','[]','awaiting_payment'), ('s2','b@example.test','{}','[]','awaiting_payment')").run();
    const columns = (await database.prepare("PRAGMA table_info(payment_links)").all<{ name: string }>()).results.map(row => row.name).sort();
    assert.deepEqual(columns, ["created_at", "created_by_user_id", "expires_at", "id", "payment_url", "revoked_at", "send_error", "sent_at", "submission_id", "token_hash", "used_at"], "a token column does not exist: only the hash");
    const link = (id: string, submission: string, hash: string, url: string | null = null) => database.prepare("INSERT INTO payment_links(id,submission_id,token_hash,payment_url,created_by_user_id,created_at,expires_at) VALUES (?,?,?,?,'u1','2026-10-29T10:00:00.000Z','2026-10-30T10:00:00.000Z')").bind(id, submission, hash, url).run();
    await link("l1", "s1", "h1", "https://pay.example.test/x");
    await assert.rejects(link("l2", "s1", "h2"), "a second open link for the same submission");
    await assert.rejects(link("l3", "s2", "h1"), "a token hash is unique");
    await assert.rejects(link("l4", "missing", "h4"), "a link points at a submission");
    await assert.rejects(link("l5", "s2", "h5", "http://pay.example.test/x"), "http is refused");
    await assert.rejects(link("l6", "s2", "h6", "javascript:alert(1)"), "so is any other scheme");
    await database.prepare("UPDATE payment_links SET revoked_at = '2026-10-29T10:05:00.000Z' WHERE id = 'l1'").run();
    await link("l7", "s1", "h7");
    await database.prepare("UPDATE payment_links SET used_at = '2026-10-29T10:06:00.000Z' WHERE id = 'l7'").run();
    await link("l8", "s1", "h8");
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM payment_links WHERE submission_id = 's1'").first<{ n: number }>())?.n, 3, "a used or revoked link leaves room for a new one");
  } finally { await proxy.dispose(); }
});

test("migration 0019 says why it is numbered after 0018 and never deletes submission data", async () => {
  const sql = await readFile(resolve("migrations", M0019), "utf8");
  assert.match(sql, /0015 to 0017 belong to branches that were not merged/);
  const code = sql.replace(/--[^\n]*/g, "");
  assert.doesNotMatch(code, /DELETE FROM onboarding_submissions/i, "rows are copied, not deleted");
  for (const table of ["onboarding_decisions", "payments", "payment_installments"]) assert.match(code, new RegExp(`INSERT INTO ${table} SELECT \\* FROM _stash_${table}`), `${table} is restored`);
});
