import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { evidenceExport, planReview } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { runPaymentJobs } from "../src/server/payment-flow-jobs";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { resetFieldCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import { whatsappTag } from "../src/lib/whatsapp-fields";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";
import { SEED_PAYER_PHONE, SEED_PHONE, WA_FIELDS } from "./whatsapp-ghl-fake";

/*
 * Issue #155, part B: the reminder WhatsApp copies. The `:wa` row exists only after the email went; each copy goes to the payer's own GHL contact (an exact-phone search, one
 * match, then a re-read); every try, first or retry, checks the plan against the fingerprint of the email (amount, mode, deadline or due date, payer), and a mismatch closes the
 * copy for good. Old 1-day and 3-day rows close once. Local D1 and a GHL fake only: nothing leaves the machine.
 */
Object.assign(globalThis, { React });
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z"), MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
async function captured<T>(work: () => Promise<T>): Promise<{ value: T; lines: string[] }> {
  const lines: string[] = [], log = console.log, error = console.error, warn = console.warn;
  console.log = console.error = console.warn = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); };
  try { return { value: await work(), lines }; } finally { console.log = log; console.error = error; console.warn = warn; }
}
const quietly = async <T>(work: () => Promise<T>) => (await captured(work)).value;

type Contact = { id: string; email: string; phone: string };
/** A GHL fake: the 9 fields, the player (`ghl-1`) and the payer (`ghl-payer`) with their own numbers, a switch for the WhatsApp tag add, and every call recorded. */
function fakeGhl(state: SeedState) {
  const s = {
    tagAdd: true,
    contacts: [{ id: "ghl-1", email: `pay-${state.replaceAll("_", "-")}@example.test`, phone: SEED_PHONE }, { id: "ghl-payer", email: "payer@example.test", phone: SEED_PAYER_PHONE }] as Contact[],
    /** What a re-read answers, by contact ID, when it differs from the search (a phone changed between the two). */
    reread: {} as Record<string, Contact>,
    calls: [] as { method: string; path: string; body: string }[],
  };
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input)), method = (init?.method ?? "GET").toUpperCase(), body = String(init?.body ?? "");
    s.calls.push({ method, path: url.pathname, body });
    if (url.pathname.endsWith("/customFields")) return Response.json({ customFields: WA_FIELDS });
    if (url.pathname === "/contacts/search/duplicate") return Response.json({ contact: { id: "ghl-1" } });
    if (method === "POST" && url.pathname === "/contacts/search") return Response.json({ contacts: s.contacts, total: s.contacts.length });
    const contact = s.contacts.find(row => url.pathname === `/contacts/${row.id}`);
    if (method === "GET" && contact) return Response.json({ contact: s.reread[contact.id] ?? contact });
    if (method === "POST" && url.pathname.endsWith("/tags") && body.includes("fxp-wa-") && !s.tagAdd) return new Response("down", { status: 500 });
    return Response.json({});
  }) as typeof fetch;
  const config = async (): Promise<GhlConfig> => ({ token: "t", locationId: "L", contactType: "customer", fetchImpl, baseUrl: "http://127.0.0.1:9" });
  /** The WhatsApp tag adds of a template, by contact path. */
  const tagAdds = (template: string) => s.calls.filter(call => call.method === "POST" && call.body.includes(whatsappTag(template as never))).map(call => call.path);
  const writes = (template: string) => s.calls.filter(call => call.method === "PUT" && call.body.includes(`f-${template}`)).map(call => ({ path: call.path, body: call.body }));
  return { state: s, config, tagAdds, writes };
}

async function seeded(state: SeedState, ghl: ReturnType<typeof fakeGhl>, mailer?: FlowDeps["mailer"]) {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [], id = seedSubmissionId(state);
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)").run();
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-30" }));
  await database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = 'ghl-1' WHERE id = ?").bind(id).run();
  let clock = NOW;
  const flow: FlowDeps = { database, files: opened.files, mailer: mailer ?? (async mail => { sent.push(mail); }), environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock, ghl: ghl.config };
  const events = async (kind: string) => (await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = ? ORDER BY at, rowid").bind(id, kind).all<{ detail_json: string }>()).results
    .map(row => JSON.parse(row.detail_json) as Record<string, unknown>);
  const waRows = async () => (await database.prepare("SELECT key, completed_at FROM scheduled_sends WHERE key LIKE 'reminder:%:wa' ORDER BY key").all<{ key: string; completed_at: string | null }>()).results;
  const jobs = () => quietly(() => runPaymentJobs(flow));
  return { ...opened, sent, flow, id, events, waRows, jobs, setClock: (ms: number) => { clock = ms; } };
}

/** The seeded Awaiting payment plan's 1-day reminder, its WhatsApp copy failed at the tag add (open row), then the clock moved past the lease with GHL back. */
async function failedOneDayCopy() {
  const ghl = fakeGhl("awaiting_payment"); resetFieldCache();
  const ctx = await seeded("awaiting_payment", ghl);
  ghl.state.tagAdd = false;
  const first = await ctx.jobs();
  assert.equal(first.reminders, 1, "the 1-day reminder email went");
  const [row] = await ctx.waRows();
  assert.ok(row && row.completed_at === null, "its WhatsApp copy is open");
  ghl.state.tagAdd = true; ghl.state.calls.length = 0; ctx.setClock(NOW + 11 * MIN); resetFieldCache();
  return { ...ctx, ghl, waKey: row!.key };
}

test("part B item 5: a failed or skipped reminder email gets no :wa row, no fingerprint and no WhatsApp", async () => {
  for (const mode of ["failed", "skipped"] as const) {
    const ghl = fakeGhl("awaiting_payment"); resetFieldCache();
    const ctx = await seeded("awaiting_payment", ghl, async () => { throw new Error("mail down"); });
    try {
      if (mode === "skipped") ctx.flow.mailer = undefined;
      if (mode === "skipped") ctx.flow.environment = "staging";
      assert.equal((await ctx.jobs()).reminders, 1, `the reminder was claimed (${mode})`);
      assert.deepEqual(await ctx.waRows(), [], `no :wa row after a ${mode} email`);
      assert.deepEqual(await ctx.events("reminder_fingerprint"), []);
      assert.deepEqual(ghl.tagAdds("reminder_1d"), []);
    } finally { resetFieldCache(); await ctx.proxy.dispose(); }
  }
});

test("part B items 5 and 8: the copy goes to the payer's own contact, the key holds the deadline, and the fingerprint stays internal", async () => {
  const ghl = fakeGhl("awaiting_payment"); resetFieldCache();
  const ctx = await seeded("awaiting_payment", ghl);
  try {
    const { value: counts, lines } = await captured(() => runPaymentJobs(ctx.flow));
    assert.equal(counts.reminders, 1);
    const rows = await ctx.waRows();
    assert.equal(rows.length, 1); assert.match(rows[0]!.key, new RegExp(`^reminder:1d:${ctx.id}:\\d+:wa$`)); assert.ok(rows[0]!.completed_at, "closed: requested");
    assert.deepEqual(ghl.tagAdds("reminder_1d"), ["/contacts/ghl-payer/tags"], "the payer's contact, not the player's");
    assert.deepEqual(ghl.writes("reminder_1d").map(write => write.path), ["/contacts/ghl-payer"]);
    const [fingerprint] = await ctx.events("reminder_fingerprint");
    assert.ok(fingerprint); assert.equal(fingerprint!.waKey, rows[0]!.key);
    assert.ok(!JSON.stringify(fingerprint).includes("2025550101"), "the payer phone is hashed, not copied");
    const joined = lines.join("\n");
    for (const secret of ["2025550100", "2025550101", "https://", "accept-invite"]) assert.ok(!joined.includes(secret), `no ${secret} in the logs`);
    const reviewer = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
    for (const format of ["json", "csv"]) {
      const body = await (await evidenceExport(new Request(`${ORIGIN}/api/approvals/${ctx.id}/evidence?format=${format}`, { headers: { host: "portal.test" } }), ctx.flow, reviewer, ctx.id)).text();
      assert.ok(body.length > 0 && !body.includes("reminder_fingerprint"), `no fingerprint in the ${format} export`);
    }
    assert.ok(!JSON.stringify(await planReview(ctx.database, ctx.id, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() })).includes("reminder_fingerprint"), "no fingerprint in the review payload");
  } finally { resetFieldCache(); await ctx.proxy.dispose(); }
});

test("part B item 5: a retry sends from the fingerprint when nothing changed, once", async () => {
  const ctx = await failedOneDayCopy();
  try {
    const retry = await ctx.jobs();
    assert.equal(retry.whatsappRetries, 1); assert.equal(retry.reminders, 0);
    assert.deepEqual(ctx.ghl.tagAdds("reminder_1d"), ["/contacts/ghl-payer/tags"]);
    assert.equal((await ctx.jobs()).whatsappRetries, 0, "done once");
  } finally { resetFieldCache(); await ctx.proxy.dispose(); }
});

const changes: { name: string; reason: string; change: (database: D1Database, id: string) => Promise<unknown> }[] = [
  { name: "the amount", reason: "terms_changed", change: (database, id) => database.prepare("UPDATE payment_plans SET bt_price_minor = bt_price_minor + 100 WHERE submission_id = ?").bind(id).run() },
  { name: "the deadline", reason: "terms_changed", change: (database, id) => database.prepare("UPDATE payment_plans SET offer_expires_on = '2026-11-29' WHERE submission_id = ?").bind(id).run() },
  { name: "the offer date (timed deadline kept)", reason: "terms_changed", change: (database, id) => database.prepare("UPDATE payment_plans SET offer_expires_on = '2026-11-29', offer_deadline_at = COALESCE(offer_deadline_at, '2026-11-30T18:00:00.000Z') WHERE submission_id = ?").bind(id).run() },
  { name: "the mode (card switch)", reason: "terms_changed", change: (database, id) => database.prepare("UPDATE payment_plans SET paid_in_full_card = 1 WHERE submission_id = ?").bind(id).run() },
  { name: "the payer", reason: "payer_changed", change: (database, id) => database.prepare("UPDATE payment_plans SET payer_whatsapp = '+12025550199' WHERE submission_id = ?").bind(id).run() },
  { name: "a proof upload", reason: "paid", change: (database, id) => database.prepare("UPDATE onboarding_submissions SET status = 'proof_uploaded' WHERE id = ?").bind(id).run() },
  { name: "the fingerprint (none)", reason: "unverified", change: (database, id) => database.prepare("DELETE FROM plan_events WHERE submission_id = ? AND kind = 'reminder_fingerprint'").bind(id).run() },
];
for (const { name, reason, change } of changes) {
  test(`part B item 5: a retry after a change of ${name} is skipped (${reason}), with no tag`, async () => {
    const ctx = await failedOneDayCopy();
    try {
      await change(ctx.database, ctx.id);
      assert.equal((await ctx.jobs()).whatsappRetries, 0);
      assert.deepEqual(ctx.ghl.tagAdds("reminder_1d"), [], "no tag add");
      assert.ok((await ctx.waRows()).every(row => row.completed_at), "the copy is closed for good");
      assert.deepEqual((await ctx.events("whatsapp_skipped")).filter(row => row.template === "reminder_1d"), [{ template: "reminder_1d", reason }]);
    } finally { resetFieldCache(); await ctx.proxy.dispose(); }
  });
}

test("part B item 5: an offer that expired before the retry is skipped (expired)", async () => {
  const ctx = await failedOneDayCopy();
  try {
    ctx.setClock(Date.parse("2026-12-01T00:00:00Z") - 6 * HOUR + DAY);
    // Within the 24-hour give-up the expired offer is closed by the check, not given up.
    await ctx.database.prepare("UPDATE scheduled_sends SET sent_at = ? WHERE key = ? OR key = ?").bind(new Date(Date.parse("2026-12-01T00:00:00Z")).toISOString(), ctx.waKey, `reminder:1d:${ctx.id}`).run();
    assert.equal((await ctx.jobs()).whatsappRetries, 0);
    assert.deepEqual(ctx.ghl.tagAdds("reminder_1d"), []);
    assert.deepEqual((await ctx.events("whatsapp_skipped")).filter(row => row.template === "reminder_1d"), [{ template: "reminder_1d", reason: "expired" }]);
  } finally { resetFieldCache(); await ctx.proxy.dispose(); }
});

test("part B item 5: the change lands after the field write, right before the tag add: no tag", async () => {
  const ctx = await failedOneDayCopy();
  try {
    const original = ctx.ghl.config;
    ctx.flow.ghl = async () => {
      const config = await original();
      const inner = config.fetchImpl!;
      return { ...config, fetchImpl: (async (input: string | URL | Request, init?: RequestInit) => {
        const response = await inner(input, init);
        if ((init?.method ?? "GET").toUpperCase() === "PUT") await ctx.database.prepare("UPDATE payment_plans SET payer_whatsapp = '+12025550199' WHERE submission_id = ?").bind(ctx.id).run();
        return response;
      }) as typeof fetch };
    };
    assert.equal((await ctx.jobs()).whatsappRetries, 0);
    assert.equal(ctx.ghl.writes("reminder_1d").length, 1, "the field was written");
    assert.deepEqual(ctx.ghl.tagAdds("reminder_1d"), [], "but no tag add");
    assert.deepEqual((await ctx.events("whatsapp_skipped")).map(row => row.reason), ["payer_changed"]);
  } finally { resetFieldCache(); await ctx.proxy.dispose(); }
});

test("part B item 5: zero payer matches, two matches, or a re-read with another phone: no_contact, the copy stays open, nothing written", async () => {
  const cases: { name: string; arrange: (ghl: ReturnType<typeof fakeGhl>) => void }[] = [
    { name: "zero", arrange: ghl => { ghl.state.contacts = ghl.state.contacts.filter(row => row.id !== "ghl-payer"); } },
    { name: "two", arrange: ghl => { ghl.state.contacts.push({ id: "ghl-payer-2", email: "other@example.test", phone: SEED_PAYER_PHONE }); } },
    { name: "re-read", arrange: ghl => { ghl.state.reread["ghl-payer"] = { id: "ghl-payer", email: "payer@example.test", phone: "+12025550188" }; } },
  ];
  for (const { name, arrange } of cases) {
    const ctx = await failedOneDayCopy();
    try {
      arrange(ctx.ghl);
      assert.equal((await ctx.jobs()).whatsappRetries, 0, name);
      assert.deepEqual(ctx.ghl.writes("reminder_1d"), [], `${name}: no field write`);
      assert.deepEqual(ctx.ghl.tagAdds("reminder_1d"), [], `${name}: no tag`);
      assert.ok((await ctx.waRows()).every(row => row.completed_at === null), `${name}: the copy stays open for a later run`);
      const results = (await ctx.events("whatsapp_requested")).filter(row => row.template === "reminder_1d").map(row => row.result);
      assert.equal(results.at(-1), "no_contact", name);
    } finally { resetFieldCache(); await ctx.proxy.dispose(); }
  }
});

test("part B item 6: old 1-day and 3-day rows close once (unverified_deadline); expiry rows without a fingerprint (date or epoch key) are never sent", async () => {
  const ghl = fakeGhl("awaiting_payment"); resetFieldCache();
  const ctx = await seeded("awaiting_payment", ghl);
  try {
    const old = new Date(NOW - HOUR).toISOString();
    // Keep the scheduled reminders quiet: this test is about rows a run before part B left open.
    await ctx.database.prepare("UPDATE payment_plans SET reminder_1d_at = ?, reminder_3d_at = ? WHERE submission_id = ?").bind(old, old, ctx.id).run();
    const open = (key: string) => ctx.database.batch([
      ctx.database.prepare("INSERT INTO scheduled_sends (key, sent_at, completed_at) VALUES (?, ?, ?) ON CONFLICT(key) DO NOTHING").bind(key, old, old),
      ctx.database.prepare("INSERT INTO scheduled_sends (key, sent_at, completed_at) VALUES (?, ?, NULL)").bind(`${key}:wa`, old),
    ]);
    await open(`reminder:1d:${ctx.id}`); await open(`reminder:3d:${ctx.id}`);
    // The expiry: a pre-#152 date row and an epoch row from before part B, for the same deadline, neither with a fingerprint.
    const epoch = String(Date.parse("2026-12-01T00:00:00Z") / 1000);
    await open(`reminder:expiry:${ctx.id}:2026-11-30`); await open(`reminder:expiry:${ctx.id}:${epoch}`);
    const before = await ctx.jobs();
    assert.equal(before.whatsappRetries, 0, "no fingerprint on any row yet: nothing sent");
    const given = (await ctx.events("whatsapp_given_up")).map(row => `${row.kind}:${row.reason}`).sort();
    assert.deepEqual(given, ["1d:unverified_deadline", "3d:unverified_deadline"]);
    const skipped = (await ctx.events("whatsapp_skipped")).map(row => `${row.template}:${row.reason}`);
    assert.deepEqual(skipped, ["reminder_expiry:unverified", "reminder_expiry:unverified"], "both expiry rows lack a fingerprint");
    assert.deepEqual(ghl.tagAdds("reminder_expiry"), []);
    await ctx.jobs();
    assert.equal((await ctx.events("whatsapp_given_up")).length, 2, "a rerun closes nothing twice");
    assert.ok((await ctx.waRows()).every(row => row.completed_at));
  } finally { resetFieldCache(); await ctx.proxy.dispose(); }
});

test("part B item 6: in the last day the expiry reminder sends one copy, keyed by the deadline, from its fingerprint; an old date row is not sent", async () => {
  const ghl = fakeGhl("awaiting_payment"); resetFieldCache();
  const ctx = await seeded("awaiting_payment", ghl);
  try {
    const old = new Date(NOW - HOUR).toISOString();
    await ctx.database.prepare("UPDATE payment_plans SET offer_expires_on = '2026-11-18', reminder_1d_at = ?, reminder_3d_at = ? WHERE submission_id = ?").bind(old, old, ctx.id).run();
    await ctx.database.batch([
      ctx.database.prepare("INSERT INTO scheduled_sends (key, sent_at, completed_at) VALUES (?, ?, ?)").bind(`reminder:expiry:${ctx.id}:2026-11-17`, old, old),
      ctx.database.prepare("INSERT INTO scheduled_sends (key, sent_at, completed_at) VALUES (?, ?, NULL)").bind(`reminder:expiry:${ctx.id}:2026-11-17:wa`, old),
    ]);
    const first = await ctx.jobs();
    assert.equal(first.reminders, 1, "the expiry email went");
    assert.deepEqual(ghl.tagAdds("reminder_expiry"), ["/contacts/ghl-payer/tags"], "one copy, to the payer");
    const epoch = String(Date.parse("2026-11-19T00:00:00Z") / 1000);
    const rows = await ctx.waRows();
    assert.deepEqual(rows.map(row => [row.key, !!row.completed_at]), [[`reminder:expiry:${ctx.id}:${epoch}:wa`, true], [`reminder:expiry:${ctx.id}:2026-11-17:wa`, true]].sort());
    assert.deepEqual((await ctx.events("whatsapp_skipped")).map(row => row.reason), ["unverified"]);
  } finally { resetFieldCache(); await ctx.proxy.dispose(); }
});

test("part B item 5: second payment: a retry shows the absolute due date; a partial recording before it closes the copy (terms_changed)", async () => {
  for (const partial of [false, true]) {
    const ghl = fakeGhl("funds_received_split"); resetFieldCache();
    const ctx = await seeded("funds_received_split", ghl);
    try {
      ghl.state.tagAdd = false;
      assert.equal((await ctx.jobs()).secondReminders, 1);
      const [row] = await ctx.waRows();
      assert.ok(row && row.completed_at === null);
      const due = row!.key.split(":")[3]!;
      ghl.state.tagAdd = true; ghl.state.calls.length = 0; resetFieldCache();
      // The retry runs after midnight: the copy still names the due date itself, never "today".
      ctx.setClock(NOW + 23 * HOUR);
      if (partial) {
        await ctx.database.prepare("INSERT INTO plan_payments (id, submission_id, seq, uploaded_at, created_at, method, amount_minor, received_on, recorded_at, checked_at) VALUES ('part-2', ?, 2, ?, ?, 'bank_transfer', 100, '2026-11-18', ?, ?)").bind(ctx.id, ...Array(4).fill(new Date(NOW).toISOString())).run();
      }
      const retry = await ctx.jobs();
      const template = row!.key.split(":")[1]!.replace("second_", "second_reminder_");
      if (partial) {
        assert.equal(retry.whatsappRetries, 0);
        assert.deepEqual(ghl.tagAdds(template), []);
        assert.deepEqual((await ctx.events("whatsapp_skipped")).map(event => event.reason), ["terms_changed"]);
      } else {
        assert.equal(retry.whatsappRetries, 1);
        const [write] = ghl.writes(template);
        assert.ok(write && write.path === "/contacts/ghl-payer");
        const values = JSON.parse((JSON.parse(write!.body) as { customFields: { field_value: string }[] }).customFields[0]!.field_value) as { date: string };
        const [y, m, d] = due.split("-").map(Number);
        assert.ok(values.date.includes(String(d)) && values.date.includes(String(y)) && !/today/i.test(values.date), `absolute date: ${values.date} for ${due} (${m})`);
      }
    } finally { resetFieldCache(); await ctx.proxy.dispose(); }
  }
});

/*
 * Issue #758: a retried second-payment copy is checked with the same facts as the email. A 3-day reminder goes on 18 November, its copy fails at the tag add, then something
 * stops the reminders before the retry.
 */
const STOPS = [
  { name: "an agreed hold", dueOn: "2026-11-10", stop: "INSERT INTO checkin_holds(id, account_id, starts_on, ends_on, reason, created_by, created_at) VALUES ('h', 'seed-pay-funds_received_split', '2026-11-01', '2026-11-30', 'Injury', 'lore', '2026-11-18T02:05:00Z')" },
  { name: "a paused player", dueOn: "2026-11-10", stop: "INSERT INTO player_pause(id, contact_id, reason, actor_user_id) VALUES ('pause', 'ghl-1', 'Injury', 'lore')" },
  { name: "reminders turned off", dueOn: "2026-11-10", stop: "UPDATE payment_plan_extras SET second_reminders_off_at = '2026-11-18T02:05:00Z'" },
  // 27 days late on the day of the reminder; the program pauses the next day, before the retry.
  { name: "the program pause", dueOn: "2026-10-22", stop: null },
] as const;
for (const { name, dueOn, stop } of STOPS) {
  test(`a second-payment WhatsApp copy is not retried after ${name}`, async () => {
    const ghl = fakeGhl("funds_received_split"); resetFieldCache();
    const s = await seeded("funds_received_split", ghl);
    try {
      await s.database.prepare("INSERT INTO payment_plan_extras(submission_id, video_approved_at) VALUES (?, '2026-10-01T02:00:00Z')").bind(s.id).run();
      await s.database.prepare("UPDATE payment_plans SET split_due_date = ?, overdue_flag_at = CASE WHEN ? THEN '2026-10-23T02:00:00Z' END WHERE submission_id = ?").bind(dueOn, dueOn < "2026-11-18" ? 1 : 0, s.id).run();
      ghl.state.tagAdd = false;
      assert.equal((await s.jobs()).secondReminders, 1);
      assert.equal(ghl.tagAdds("second_reminder_2d").length, 1);
      ghl.state.tagAdd = true;
      if (stop) await s.database.prepare(stop).run();
      s.setClock(NOW + 23 * HOUR);
      await s.jobs();
      assert.equal(ghl.tagAdds("second_reminder_2d").length, 1, "no second tag add");
      assert.equal((await s.events("whatsapp_skipped")).length, 1);
    } finally { await s.proxy.dispose(); }
  });
}
