import assert from "node:assert/strict";
import test from "node:test";
import { applyMigrationFile, openPortalDb } from "./portal-db";
import { tokenHash } from "../src/server/password";
import { readPayLink, uploadReceipt } from "../src/server/payment-links";
import { receiptFile } from "./onboarding-fixtures";

const M0032 = "0032_video_assignment_events.sql", M0033 = "0033_post_onboarding_payment_flow.sql";
const TOKEN = "ab".repeat(32), NOW = Date.parse("2026-11-18T02:00:00Z");

/** One submission in every old status, a decision, a ledger entry, an installment and an open payment link, as they stand after migration 0032. */
async function seed(database: D1Database) {
  const run = (sql: string, ...values: unknown[]) => database.prepare(sql).bind(...values).run();
  for (const [id, status] of [["s-await", "awaiting_payment"], ["s-pending", "pending_review"], ["s-approved", "approved"], ["s-changes", "changes_requested"], ["s-rejected", "rejected"]]) {
    await run(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,answers_json,files_json,status,version,ghl_contact_id,submitted_by_user_id,purged_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, "2026-11-01T09:00:00.000Z", "2026-11-01T09:00:00.000Z", "2026-11-02T09:00:00.000Z", `${id}@example.test`, `{"firstName":"${id}"}`, "[]", status, 2, status === "approved" ? "ghl-1" : null, "closer-1", id === "s-rejected" ? "2026-11-03" : null);
  }
  await run("INSERT INTO onboarding_decisions(id,submission_id,decision,from_status,reason,actor_user_id,decided_at,ghl_contact_id,payment_check) VALUES ('d-1','s-approved','approved','pending_review',NULL,'admin-1','2026-11-02T09:00:00.000Z','ghl-1',1)");
  for (const side of [["debit", "receivable"], ["credit", "sales"]]) await run("INSERT INTO payments(id,entry_id,side,account,amount_minor,currency,submission_id,entry_type,actor_user_id,entry_key,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)", `p-${side[0]}`, "e-1", side[0], side[1], 120000, "USD", "s-approved", "price", "closer-1", "open-price:s-approved", "2026-11-01T09:00:00.000Z");
  await run("INSERT INTO payment_installments(id,submission_id,revision,seq,due_date,amount_minor,requires_approval,created_by_user_id,created_at) VALUES ('i-1','s-approved',1,1,'2026-12-01',60000,0,'closer-1','2026-11-01T09:00:00.000Z')");
  await run("INSERT INTO payment_links(id,submission_id,token_hash,created_by_user_id,created_at,expires_at,sent_at) VALUES ('l-1','s-await',?,'admin-1',?,?,?)", await tokenHash(TOKEN), "2026-11-18T01:00:00.000Z", "2026-11-19T01:00:00.000Z", "2026-11-18T01:00:00.000Z");
}
const dump = async (database: D1Database, table: string) => (await database.prepare(`SELECT * FROM ${table} ORDER BY 1`).all()).results.map(row => JSON.stringify(row));
const indexes = async (database: D1Database, table: string) => (await database.prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name=? AND name NOT LIKE 'sqlite_%' ORDER BY name").bind(table).all<{ name: string }>()).results.map(row => row.name);

test("AC20: migration 0033 keeps every row, column, index and child row; old rows are flow 1; an old row cannot reach a new status; an open old payment link still works", async () => {
  const { proxy, database, files } = await openPortalDb(M0032);
  try {
    await seed(database);
    const children = ["onboarding_decisions", "payments", "payment_installments", "payment_links"];
    const before = { submissions: await dump(database, "onboarding_submissions"), children: await Promise.all(children.map(table => dump(database, table))), indexes: await indexes(database, "onboarding_submissions") };
    await applyMigrationFile(database, M0033);
    const after = (await dump(database, "onboarding_submissions")).map(row => { const value = JSON.parse(row) as Record<string, unknown>; assert.equal(value.flow_version, 1); delete value.flow_version; return JSON.stringify(value); });
    assert.deepEqual(after, before.submissions, "every row and value kept");
    assert.deepEqual(await Promise.all(children.map(table => dump(database, table))), before.children, "the tables that point at it are restored");
    const now = await indexes(database, "onboarding_submissions");
    for (const name of before.indexes) assert.ok(now.includes(name), name);
    await assert.rejects(database.prepare("UPDATE onboarding_submissions SET status = 'proof_uploaded' WHERE id = 's-await'").run(), /CHECK/);
    await assert.rejects(database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status,flow_version) VALUES ('n-1','n@example.test','{}','[]','pending_review',2)").run(), /CHECK/, "a new-flow row never uses the old review statuses");
    for (const table of ["payment_plans", "plan_payments", "card_requests", "plan_events", "scheduled_sends", "portal_settings"]) assert.ok(await database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").bind(table).first(), table);
    assert.equal((await database.prepare("SELECT is_funds_reviewer FROM account LIMIT 1").all()).success, true);
    // The open link from before the migration still opens and still takes a receipt.
    const deps = { database, files, now: () => NOW };
    assert.equal((await readPayLink(deps, TOKEN, "a")).state, "ready");
    const form = new FormData(); form.set("receipt", receiptFile()); form.set("consent", "true");
    const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
    const response = await uploadReceipt(new Request(`https://portal.test/api/pay/${TOKEN}`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: "https://portal.test", host: "portal.test" } }), deps, TOKEN);
    assert.equal(response.status, 200);
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id = 's-await'").first<{ status: string }>())?.status, "pending_review", "the old path continues");
  } finally { await proxy.dispose(); }
});
