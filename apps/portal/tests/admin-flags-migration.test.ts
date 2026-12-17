import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { ADMIN_FLAG_KINDS } from "../src/lib/admin-flags";
import { applyMigrationFile, openPortalDb } from "./portal-db";

const M0110 = "0110_web_vitals.sql", M0111 = "0111_r3_settings_flags.sql";
const flag = (database: D1Database, values: Partial<Record<"id" | "kind" | "account_id" | "submission_id" | "once_key" | "resolved_at" | "resolved_by", string | null>> = {}) => {
  const row = { id: "f-1", kind: "checkins_missed_two", account_id: "a-1", submission_id: null, once_key: "k-1", resolved_at: null, resolved_by: null, ...values };
  return database.prepare("INSERT INTO admin_flags (id, kind, account_id, submission_id, once_key, created_at, resolved_at, resolved_by) VALUES (?,?,?,?,?,'2026-12-16T10:00:00Z',?,?)")
    .bind(row.id, row.kind, row.account_id, row.submission_id, row.once_key, row.resolved_at, row.resolved_by).run();
};

test("migration 0111 copies the flat tolerance to the cap, keeps every other setting, and adds admin_flags; a database with no tolerance row gets none", async () => {
  const { proxy, database } = await openPortalDb(M0110);
  try {
    await database.batch([
      database.prepare("INSERT INTO portal_settings(key,value,updated_at,updated_by) VALUES ('fx_tolerance_minor','2500','2026-12-01T00:00:00Z','jaden')"),
      database.prepare("INSERT INTO portal_settings(key,value,updated_at,updated_by) VALUES ('airwallex_auto_convert','on','2026-12-01T00:00:00Z','jaden')"),
    ]);
    await applyMigrationFile(database, M0111);
    const rows = (await database.prepare("SELECT key, value, updated_by FROM portal_settings ORDER BY key").all<{ key: string; value: string; updated_by: string }>()).results;
    assert.deepEqual(rows, [
      { key: "airwallex_auto_convert", value: "on", updated_by: "jaden" }, { key: "fx_tolerance_minor", value: "2500", updated_by: "jaden" }, { key: "short_payment_tolerance_cap_minor", value: "2500", updated_by: "jaden" },
    ]);
    assert.ok(await database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='admin_flags'").first());
  } finally { await proxy.dispose(); }
  const empty = await openPortalDb(M0110);
  try {
    await applyMigrationFile(empty.database, M0111);
    assert.equal(await empty.database.prepare("SELECT 1 FROM portal_settings WHERE key = 'short_payment_tolerance_cap_minor'").first(), null, "no row: the code's default applies");
  } finally { await empty.proxy.dispose(); }
});

test("admin_flags: the six kinds only, a subject is required, the once key is unique, resolved_at and resolved_by go together", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('a-1','Ana','ana@example.test','player','active',1)").run();
    for (const [index, kind] of ADMIN_FLAG_KINDS.entries()) await flag(database, { id: `f-${index}`, kind, once_key: `k-${index}` });
    await assert.rejects(flag(database, { id: "f-bad", kind: "made_up", once_key: "k-bad" }), /CHECK/, "a kind outside the six");
    await assert.rejects(flag(database, { id: "f-none", account_id: null, once_key: "k-none" }), /CHECK/, "no account and no registration");
    await assert.rejects(flag(database, { id: "f-dup", once_key: "k-0" }), /UNIQUE/, "the same once key twice");
    await assert.rejects(flag(database, { id: "f-half", once_key: "k-half", resolved_at: "2026-12-17T00:00:00Z" }), /CHECK/, "resolved with no one named");
    await flag(database, { id: "f-done", once_key: "k-done", resolved_at: "2026-12-17T00:00:00Z", resolved_by: "lore" });
    await assert.rejects(database.prepare("INSERT INTO admin_flags (id, kind, account_id, once_key, created_at) VALUES ('f-fk','checkins_missed_two','nobody','k-fk','2026-12-16T10:00:00Z')").run(), /FOREIGN KEY/, "an account that does not exist");
  } finally { await proxy.dispose(); }
});

test("the CHECK of admin_flags.kind is the list in lib/admin-flags.ts", async () => {
  const sql = await readFile(resolve("migrations", M0111), "utf8");
  const listed = [...(sql.match(/CHECK \(kind IN \(([^)]*)\)\)/)?.[1] ?? "").matchAll(/'([a-z0-9_]+)'/g)].map(match => match[1]);
  assert.deepEqual(listed, [...ADMIN_FLAG_KINDS]);
});
