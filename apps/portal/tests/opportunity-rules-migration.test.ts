import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { DECLINE_REASONS, GUARANTEE_STATUSES } from "../src/lib/opportunity-decline";
import { PRESENTATION_KINDS } from "../src/lib/opportunity-presentations";
import { openPortalDb } from "./portal-db";

const M0112 = "0112_opportunity_rules.sql";
const AT = "2026-12-17T10:00:00Z";
const presentation = (database: D1Database, values: Partial<Record<"id" | "opportunity_id" | "account_id" | "kind" | "channel", string>> = {}) => {
  const row = { id: "p-1", opportunity_id: "o-1", account_id: "a-1", kind: "matched", channel: "email", ...values };
  return database.prepare("INSERT INTO opportunity_presentations (id, opportunity_id, account_id, kind, first_presented_at, channel, created_by, shown, matched_at, matched_by) VALUES (?,?,?,?,?,?,'system','Sweden: Striker',?,?)")
    .bind(row.id, row.opportunity_id, row.account_id, row.kind, AT, row.channel, row.kind === "matched" ? AT : null, row.kind === "matched" ? "lore" : null).run();
};
const decline = (database: D1Database, values: Partial<Record<"id" | "action" | "reason" | "note" | "decision" | "decided_by" | "decided_at", string | null>> = {}) => {
  const row = { id: "d-1", action: "tell_us_why", reason: "injury", note: "Knee", decision: null, decided_by: null, decided_at: null, ...values };
  return database.prepare("INSERT INTO opportunity_declines (id, opportunity_id, account_id, action, reason, note, created_at, shown, decision, decided_by, decided_at) VALUES (?,'o-1','a-1',?,?,?,?,'Sweden: Striker',?,?,?)")
    .bind(row.id, row.action, row.reason, row.note, AT, row.decision, row.decided_by, row.decided_at).run();
};

test("opportunity_presentations: matched or open, email, portal or both, one row per player and opportunity, and no foreign key that could delete or block the record", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await presentation(database);
    await assert.rejects(presentation(database, { id: "p-dup" }), /UNIQUE/, "the same opportunity and player twice");
    await assert.rejects(presentation(database, { id: "p-kind", opportunity_id: "o-2", kind: "pinned" }), /CHECK/, "a kind outside matched and open");
    await assert.rejects(database.prepare("UPDATE opportunity_presentations SET matched_at = NULL WHERE id = 'p-1'").run(), /CHECK/, "a matched row always says when it was matched");
    await assert.rejects(database.prepare("UPDATE opportunity_presentations SET matched_by = NULL WHERE id = 'p-1'").run(), /CHECK/, "and by whom");
    await assert.rejects(presentation(database, { id: "p-channel", opportunity_id: "o-3", channel: "sms" }), /CHECK/, "a channel outside email, portal and both");
    for (const [index, channel] of ["email", "portal", "both"].entries()) await presentation(database, { id: `p-c${index}`, opportunity_id: `o-c${index}`, channel });
    // The record is FUTXPERFORM's evidence: it survives an account that does not exist yet, and removing an account removes nothing from it.
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('a-2','Bo','bo@example.test','player','active',1)").run();
    await presentation(database, { id: "p-bo", account_id: "a-2", opportunity_id: "o-9" });
    await database.prepare("DELETE FROM account WHERE id = 'a-2'").run();
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM opportunity_presentations WHERE account_id = 'a-2'").first<{ n: number }>())?.n, 1, "deleting the account keeps its log");
  } finally { await proxy.dispose(); }
});

test("opportunity_declines: Tell us why needs a reason, Decline anyway has none, only a Tell us why has a decision, and a decision names who and when", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await decline(database);
    await assert.rejects(decline(database, { id: "d-dup" }), /UNIQUE/, "one decline per player and opportunity");
    await database.prepare("DELETE FROM opportunity_declines").run();
    await assert.rejects(decline(database, { reason: "boredom" }), /CHECK/, "a reason outside the four");
    await assert.rejects(decline(database, { reason: null }), /CHECK/, "Tell us why with no reason");
    await assert.rejects(decline(database, { action: "decline_anyway" }), /CHECK/, "Decline anyway with a reason");
    await assert.rejects(decline(database, { action: "decline_anyway", reason: null, decision: "reason_accepted", decided_by: "lore", decided_at: AT }), /CHECK/, "a decision on a Decline anyway");
    await assert.rejects(decline(database, { decision: "reason_accepted" }), /CHECK/, "a decision with no one named");
    await assert.rejects(decline(database, { decision: "maybe", decided_by: "lore", decided_at: AT }), /CHECK/, "a decision outside the two");
    await assert.rejects(decline(database, { note: "x".repeat(501) }), /CHECK/, "a note over 500 characters");
    await decline(database, { id: "d-ok", decision: "guarantee_ended", decided_by: "lore", decided_at: AT });
    await database.prepare("DELETE FROM opportunity_declines").run();
    await decline(database, { id: "d-any", action: "decline_anyway", reason: null, note: null });
  } finally { await proxy.dispose(); }
});

test("player_guarantee: the three statuses only, one row per player", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const put = (status: string, account = "a-1") => database.prepare("INSERT INTO player_guarantee (account_id, status, changed_at, changed_by) VALUES (?,?,?,'lore')").bind(account, status, AT).run();
    for (const [index, status] of GUARANTEE_STATUSES.entries()) await put(status, `a-${index}`);
    await assert.rejects(put("paused", "a-9"), /CHECK/, "a status outside the three");
    await assert.rejects(put("active", "a-0"), /UNIQUE|PRIMARY/, "one row per player");
  } finally { await proxy.dispose(); }
});

test("the CHECK lists of migration 0112 are the lists in lib/opportunity-presentations.ts and lib/opportunity-decline.ts, and no table of it has a foreign key", async () => {
  const sql = await readFile(resolve("migrations", M0112), "utf8");
  const listed = (pattern: RegExp) => [...(sql.match(pattern)?.[1] ?? "").matchAll(/'([a-z_]+)'/g)].map(match => match[1]);
  assert.deepEqual(listed(/kind TEXT NOT NULL CHECK \(kind IN \(([^)]*)\)\)/), [...PRESENTATION_KINDS]);
  assert.deepEqual(listed(/status TEXT NOT NULL CHECK \(status IN \(([^)]*)\)\)/), [...GUARANTEE_STATUSES]);
  assert.deepEqual(listed(/reason TEXT CHECK \(reason IS NULL OR reason IN \(([^)]*)\)\)/), DECLINE_REASONS.map(reason => reason.value));
  assert.doesNotMatch(sql.replace(/--.*$/gm, ""), /REFERENCES|CASCADE|DELETE/i, "no foreign key, no cascade, no delete");
});
