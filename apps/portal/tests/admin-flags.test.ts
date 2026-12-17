import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ThemeProvider } from "@fxp/design-system";
import { FlagsView } from "../src/components/flags-page";
import { ADMIN_FLAG_KINDS, ADMIN_FLAG_LABEL, adminFlagDetailLines } from "../src/lib/admin-flags";
import type { AdminFlagKind } from "../src/lib/admin-flags";
import type { Mail } from "../src/lib/approval-notice";
import { dashboardSummary } from "../src/server/dashboard";
import type { AttentionData, DashboardViewer } from "../src/server/dashboard";
import { listAdminFlags, raiseAdminFlag, resolveAdminFlag, resolveFlagRoute } from "../src/server/admin-flags";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";

Object.assign(globalThis, { React });

/*
 * Issue #592 (R3.1 spec 7.3): the admin flags. Raising is idempotent by once key, a new flag tells the funds reviewers once, the Flags list returns the player, what happened and
 * when, and staff resolve a flag. The six spec titles are checked word for word.
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-12-16T14:05:00Z");
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
const SUB = seedSubmissionId("funds_received_split");

async function world() {
  const opened = await openPortalDb(), { database, files } = opened, sent: Mail[] = [];
  const batch = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('max','Max','max@example.test','admin','active',1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('ana','Ana Silva','ana@example.test','player','active',1)"),
  ]);
  await batch(seedSettingsSql("2026-11-01T00:00:00Z"));
  await batch(seedPlayerSql("funds_received_split", { passwordHash: "hash", now: "2026-11-20T00:00:00Z", offerExpiresOn: "2026-11-27" }));
  let counter = 0;
  const flow: FlowDeps = { database, files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW, newId: () => `flag-${++counter}` };
  const count = async (sql: string) => (await database.prepare(sql).first<{ n: number }>())!.n;
  return { ...opened, flow, sent, count };
}

test("the six flags have the spec's titles, word for word", () => {
  assert.deepEqual(ADMIN_FLAG_LABEL, {
    short_payment_over_tolerance: "Short payment over tolerance",
    checkins_missed_two: "Two check-ins missed in a row",
    decline_reason_review: "Decline reason waiting for review",
    matched_opportunity_declined: "Matched opportunity declined",
    second_payment_overdue: "Second payment overdue",
    payment_28_days_overdue: "Payment 28 days overdue: send written end notice",
  });
});

test("raising a flag is idempotent by once key: one row, one notice and one email per reviewer, however often it runs", async () => {
  const w = await world();
  try {
    const first = await quietly(() => raiseAdminFlag(w.flow, { kind: "short_payment_over_tolerance", submissionId: SUB, details: { due_minor: 125000, received_minor: 122000, balance_minor: 3000 }, onceKey: `short:${SUB}:1` }));
    assert.deepEqual(first, { id: "flag-1", raised: true });
    const again = await quietly(() => raiseAdminFlag(w.flow, { kind: "short_payment_over_tolerance", submissionId: SUB, details: { balance_minor: 1 }, onceKey: `short:${SUB}:1` }));
    assert.deepEqual(again, { id: "flag-1", raised: false }, "the existing flag");
    assert.equal(await w.count("SELECT COUNT(*) AS n FROM admin_flags"), 1);
    const notices = (await w.database.prepare("SELECT account_id, kind, title, body, href FROM notifications").all<{ account_id: string; kind: string; title: string; body: string; href: string }>()).results;
    assert.deepEqual(notices.map(row => [row.account_id, row.kind, row.title, row.href]), [["lore", "payment_flag_short_payment_over_tolerance", "Short payment over tolerance: Pay funds received split", "/flags"]]);
    assert.equal(w.sent.length, 1);
    assert.equal(w.sent[0].to, "lore@example.test");
    assert.equal(w.sent[0].subject, "Short payment over tolerance: Pay funds received split");
    assert.ok(w.sent[0].text.includes("https://portal.test/flags") && w.sent[0].text.includes("Open the flags"));
    assert.equal(JSON.parse((await w.database.prepare("SELECT details_json FROM admin_flags").first<{ details_json: string }>())!.details_json).balance_minor, 3000, "the first call's details stay");
    const other = await quietly(() => raiseAdminFlag(w.flow, { kind: "short_payment_over_tolerance", submissionId: SUB, onceKey: `short:${SUB}:2` }));
    assert.equal(other.raised, true, "another key is another flag");
    assert.equal(await w.count("SELECT COUNT(*) AS n FROM admin_flags"), 2);
  } finally { await w.proxy.dispose(); }
});

test("a flag on a player account alone is raised, noticed and emailed; a flag with no subject or an unknown kind is refused", async () => {
  const w = await world();
  try {
    const raised = await quietly(() => raiseAdminFlag(w.flow, { kind: "checkins_missed_two", accountId: "ana", onceKey: "checkins:ana:2026-12-01" }));
    assert.equal(raised.raised, true);
    assert.equal((await w.database.prepare("SELECT title FROM notifications").first<{ title: string }>())?.title, "Two check-ins missed in a row: Ana Silva");
    assert.equal(w.sent.length, 1);
    await assert.rejects(raiseAdminFlag(w.flow, { kind: "checkins_missed_two", onceKey: "x" }), /account or a registration/);
    await assert.rejects(raiseAdminFlag(w.flow, { kind: "nope" as AdminFlagKind, accountId: "ana", onceKey: "x" }), /Unknown flag kind/);
    await assert.rejects(raiseAdminFlag(w.flow, { kind: "checkins_missed_two", accountId: "ana", onceKey: " " }), /once key/);
    assert.equal(await w.count("SELECT COUNT(*) AS n FROM admin_flags"), 1);
  } finally { await w.proxy.dispose(); }
});

test("each of the six kinds raises, lists and resolves; the list has the player, what happened (title and details) and when", async () => {
  const w = await world();
  try {
    for (const [index, kind] of ADMIN_FLAG_KINDS.entries()) {
      await quietly(() => raiseAdminFlag({ ...w.flow, now: () => NOW + index * 60_000 }, { kind, submissionId: SUB, details: kind === "short_payment_over_tolerance" ? { due_minor: 125000, received_minor: 122000, balance_minor: 3000 } : { note: "Check the record" }, onceKey: `${kind}:1` }));
    }
    const { open, resolved } = await listAdminFlags(w.database);
    assert.deepEqual(open.map(row => row.title), ADMIN_FLAG_KINDS.map(kind => ADMIN_FLAG_LABEL[kind]), "oldest first");
    assert.equal(resolved.length, 0);
    const short = open[0];
    assert.equal(short.name, "Pay funds received split");
    assert.deepEqual(short.details, ["Due: €1,250.00", "Received: €1,220.00", "Balance: €30.00"]);
    assert.equal(short.createdAt, "2026-12-16T14:05:00.000Z");
    assert.equal(short.href, `/approvals/${SUB}`);
    assert.equal(open[1].href, "/checkins", "the check-in flag opens Check-ins");

    assert.equal(await resolveAdminFlag(w.database, { id: short.id }, "lore", "2026-12-17T08:30:00.000Z"), true);
    assert.equal(await resolveAdminFlag(w.database, { id: short.id }, "max"), false, "a second resolve changes nothing");
    assert.equal(await resolveAdminFlag(w.database, { onceKey: "second_payment_overdue:1" }, "system"), true, "a job clears its own flag by its key");
    assert.equal(await resolveAdminFlag(w.database, { id: "missing" }, "lore"), false);
    const after = await listAdminFlags(w.database);
    assert.equal(after.open.length, 4);
    assert.deepEqual(after.resolved.map(row => `${row.title} / ${row.resolvedBy}`).sort(), ["Second payment overdue / system", "Short payment over tolerance / lore"]);
  } finally { await w.proxy.dispose(); }
});

test("the Flags page shows the player, what happened and when as DD/MM/YYYY with a 24-hour time, with Resolve on each open flag", async () => {
  const w = await world();
  try {
    await quietly(() => raiseAdminFlag(w.flow, { kind: "short_payment_over_tolerance", submissionId: SUB, details: { due_minor: 125000, received_minor: 122000, balance_minor: 3000 }, onceKey: "a" }));
    await quietly(() => raiseAdminFlag(w.flow, { kind: "checkins_missed_two", accountId: "ana", onceKey: "b" }));
    const flags = await listAdminFlags(w.database);
    await resolveAdminFlag(w.database, { id: flags.open[1].id }, "lore", "2026-12-17T08:30:00.000Z");
    const view = await listAdminFlags(w.database);
    const html = renderToStaticMarkup(h(ThemeProvider, { initialPreference: "dark" }, h(FlagsView, { open: view.open, resolved: view.resolved, zone: "UTC", onChanged: () => undefined })));
    for (const text of ["Pay funds received split", "Short payment over tolerance", "Due: €1,250.00", "Balance: €30.00", "16/12/2026, 14:05", "Resolve", "Ana Silva", "Two check-ins missed in a row", "17/12/2026, 08:30"]) assert.ok(html.includes(text), text);
    assert.equal(html.match(/>Resolve</g)?.length, 1, "one open flag, one Resolve");
    const empty = renderToStaticMarkup(h(ThemeProvider, { initialPreference: "dark" }, h(FlagsView, { open: [], resolved: [], onChanged: () => undefined })));
    assert.ok(empty.includes("No open flags."));
  } finally { await w.proxy.dispose(); }
});

test("the Resolve route: an admin resolves once; a second call is 404; a player or a signed-out caller is refused; another origin is refused", async () => {
  const w = await world();
  try {
    const { id } = await quietly(() => raiseAdminFlag(w.flow, { kind: "second_payment_overdue", accountId: "ana", onceKey: "decline:1" }));
    const call = async (user: Parameters<typeof resolveFlagRoute>[2], origin = ORIGIN) =>
      (await resolveFlagRoute(new Request(`${ORIGIN}/api/flags/${id}/resolve`, { method: "POST", headers: { origin, host: "portal.test" } }), { database: w.database, now: () => NOW }, user, id)).status;
    assert.equal(await call(null), 401);
    assert.equal(await call({ id: "ana", role: "player", status: "active" }), 403);
    assert.equal(await call({ id: "max", role: "admin", status: "active" }, "https://evil.test"), 403);
    assert.equal(await call({ id: "max", role: "admin", status: "active", mustChangePassword: true }), 403);
    assert.equal(await call({ id: "max", role: "admin", status: "active" }), 200);
    assert.equal(await call({ id: "max", role: "admin", status: "active" }), 404);
    const row = await w.database.prepare("SELECT resolved_by, resolved_at FROM admin_flags WHERE id = ?").bind(id).first<{ resolved_by: string; resolved_at: string }>();
    assert.deepEqual(row, { resolved_by: "max", resolved_at: "2026-12-16T14:05:00.000Z" });
  } finally { await w.proxy.dispose(); }
});

test("the dashboard's needs-attention list shows an open flag to an admin with its player and title, linking to Flags; a resolved flag is gone", async () => {
  const w = await world();
  try {
    const admin: DashboardViewer = { id: "max", role: "admin", status: "active", hubs: [] };
    await quietly(() => raiseAdminFlag(w.flow, { kind: "payment_28_days_overdue", submissionId: SUB, onceKey: "late:1" }));
    const read = async (viewer: DashboardViewer) => {
      const summary = await dashboardSummary({ database: w.database, zone: "UTC", now: () => NOW }, viewer);
      return summary.attention.state === "data" ? (summary.attention as { state: "data"; data: AttentionData }).data : null;
    };
    const data = await read(admin);
    const row = data!.rows.find(candidate => candidate.kind === "flag")!;
    assert.equal(row.item, "Pay funds received split · Payment 28 days overdue: send written end notice");
    assert.equal(row.href, "/flags");
    await resolveAdminFlag(w.database, { onceKey: "late:1" }, "max");
    assert.equal((await read(admin))!.rows.some(candidate => candidate.kind === "flag"), false);
    const recruiter = await read({ id: "r", role: "staff", status: "active", hubs: ["recruitment"] });
    assert.equal(recruiter?.rows.some(candidate => candidate.kind === "flag") ?? false, false, "not for staff without flags.manage");
  } finally { await w.proxy.dispose(); }
});

test("adminFlagDetailLines writes minor amounts as euros and everything else as it is", () => {
  assert.deepEqual(adminFlagDetailLines({ due_minor: 5000, received_minor: 4999, reference: "FXP-1", days: 28 }), ["Due: €50.00", "Received: €49.99", "Reference: FXP-1", "Days: 28"]);
});
