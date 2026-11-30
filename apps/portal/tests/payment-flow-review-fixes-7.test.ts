import { WA_FIELDS, isContactRead, seedContact } from "./whatsapp-ghl-fake";
import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { runPaymentJobs } from "../src/server/payment-flow-jobs";
import { activatePlan } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { resetFieldCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";

/*
 * Plan 0108, review fixes round 7 of PR #150 (items 1 to 4), against a local D1 with a recording mailer and no network.
 */
Object.assign(globalThis, { React });
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z"), MIN = 60_000, HOUR = 60 * MIN;
const sub = seedSubmissionId;
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error, warn = console.warn; console.log = console.error = console.warn = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; console.warn = warn; } };
const downGhl: GhlConfig = { token: "t", locationId: "L", contactType: "customer", fetchImpl: (async () => new Response("down", { status: 500 })) as typeof fetch, baseUrl: "http://127.0.0.1:9" };

async function setupDb(states: readonly SeedState[]) {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)").run();
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  for (const state of states) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-30" }));
  let clock = NOW;
  const flow: FlowDeps = { database, files: opened.files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock };
  const count = async (state: SeedState, kind: string) => (await database.prepare("SELECT COUNT(*) AS n FROM plan_events WHERE submission_id = ? AND kind = ?").bind(sub(state), kind).first<{ n: number }>())?.n ?? 0;
  const col = async (state: SeedState, column: string) => (await database.prepare(`SELECT ${column} AS v FROM payment_plans WHERE submission_id = ?`).bind(sub(state)).first<{ v: string | number | null }>())?.v ?? null;
  const key = async (name: string) => await database.prepare("SELECT completed_at FROM scheduled_sends WHERE key = ?").bind(name).first<{ completed_at: string | null }>();
  const status = async (state: SeedState) => (await database.prepare("SELECT status FROM onboarding_submissions WHERE id = ?").bind(sub(state)).first<{ status: string }>())?.status;
  return { ...opened, sent, flow, count, col, key, status, setClock: (ms: number) => { clock = ms; } };
}
const resetActivation = (database: D1Database, id: string) => database.prepare("UPDATE payment_plans SET activated_at = NULL, letter_sent_at = NULL, invite_sent_at = NULL, created_at = '2026-11-01T00:00:00Z' WHERE submission_id = ?").bind(id).run();
const resetWelcome = (database: D1Database, id: string) => database.prepare("UPDATE payment_plans SET welcome_sent_at = NULL, funds_received_at = '2026-11-15T00:00:00Z' WHERE submission_id = ?").bind(id).run();
const unlink = (database: D1Database, id: string) => database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = NULL WHERE id = ?").bind(id).run();
const contactOf = async (database: D1Database, id: string) => (await database.prepare("SELECT ghl_contact_id FROM onboarding_submissions WHERE id = ?").bind(id).first<{ ghl_contact_id: string | null }>())?.ghl_contact_id ?? null;
const whatsappResults = async (database: D1Database, id: string) => (await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = 'whatsapp_requested' ORDER BY at, rowid").bind(id).all<{ detail_json: string }>()).results
  .map(row => JSON.parse(row.detail_json) as { template: string; result: string });
/** The database, with `hook` run right after the job's read that contains `match` (the race between the job's read and its claim). */
function raced(database: D1Database, match: string, hook: () => Promise<unknown>): D1Database {
  let fired = false;
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement => new Proxy(statement, {
    get(target, prop) {
      if (prop === "bind") return (...values: unknown[]) => wrap(target.bind(...values));
      if (prop === "all") return async () => { const result = await target.all(); if (!fired) { fired = true; await hook(); } return result; };
      const value = Reflect.get(target, prop); return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return new Proxy(database, { get(target, prop) {
    if (prop === "prepare") return (sql: string) => sql.includes(match) ? wrap(target.prepare(sql)) : target.prepare(sql);
    const value = Reflect.get(target, prop); return typeof value === "function" ? value.bind(target) : value;
  } });
}

test("round 7 item 1: a GHL settings failure in production leaves the player unlinked and WhatsApp failed; restored GHL links the contact and sends", async () => {
  const { proxy, database, flow } = await setupDb(["awaiting_payment"]);
  try {
    resetFieldCache();
    const id = sub("awaiting_payment"), calls: string[] = [];
    await resetActivation(database, id); await unlink(database, id);
    const broken: FlowDeps = { ...flow, ghl: async () => { throw new Error("Player data is not configured."); } };
    assert.equal(await quietly(() => activatePlan(broken, id)), "failed_whatsapp", "issue #155: only the WhatsApp step failed");
    assert.equal(await contactOf(database, id), null, "no portal-only contact made");
    assert.deepEqual((await whatsappResults(database, id)).map(row => row.result), ["failed"], "failed, not stubbed");
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input)); calls.push(`${(init?.method ?? "GET").toUpperCase()} ${url.pathname}`);
      if (url.pathname.endsWith("/customFields")) return Response.json({ customFields: WA_FIELDS });
      if (url.pathname === "/contacts/search/duplicate") return Response.json({ contact: { id: "ghl-7" } });
      if (isContactRead(url, init)) return seedContact("ghl-7", "awaiting_payment");
      return Response.json({});
    }) as typeof fetch;
    const restored: FlowDeps = { ...flow, ghl: async () => ({ token: "t", locationId: "L", contactType: "customer", fetchImpl, baseUrl: "http://127.0.0.1:9" }) };
    assert.equal(await quietly(() => activatePlan(restored, id)), "activated");
    assert.equal(await contactOf(database, id), "ghl-7");
    assert.ok(calls.some(call => call === "POST /contacts/ghl-7/tags"), "live GHL calls happen");
    assert.equal((await whatsappResults(database, id)).at(-1)?.result, "requested");
    // Outside production missing settings are a stub on purpose.
    await resetActivation(database, id); await unlink(database, id); await database.prepare("DELETE FROM scheduled_sends").run();
    assert.equal(await quietly(() => activatePlan({ ...broken, environment: "staging", testRecipients: ["delivered@resend.dev"] }, id)), "activated");
    assert.match(String(await contactOf(database, id)), /^skipped-/);
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("round 7 item 2: a proof upload or a new expiry date between the job's read and its claim sends no reminder or closer flag", async () => {
  const { proxy, database, flow, count } = await setupDb(["card_requested", "awaiting_payment_split"]);
  try {
    const card = sub("card_requested"), split = sub("awaiting_payment_split"), at = new Date(NOW).toISOString();
    const counts = await quietly(() => runPaymentJobs({ ...flow, database: raced(database, "p.invite_sent_at, p.activated_at", () => database.batch([
      database.prepare("UPDATE onboarding_submissions SET status = 'proof_uploaded' WHERE id = ?").bind(card),
      database.prepare("INSERT INTO plan_payments(id, submission_id, seq, uploaded_at, created_at) VALUES ('race-1', ?, 1, ?, ?)").bind(card, at, at),
      database.prepare("UPDATE payment_plans SET offer_expires_on = '2026-12-31' WHERE submission_id = ?").bind(split),
    ])) }));
    assert.equal(counts.reminders, 0); assert.equal(counts.closerFlags, 0);
    assert.equal(await count("card_requested", "reminder_sent"), 0); assert.equal(await count("awaiting_payment_split", "reminder_sent"), 0);
    assert.equal(await count("card_requested", "flag_raised"), 0);
    // The split offer is still unpaid: the next run sends its 3-day reminder (with the new date).
    assert.equal((await quietly(() => runPaymentJobs(flow))).reminders, 1);
  } finally { await proxy.dispose(); }
});

test("round 7 item 2: a second proof uploaded between the job's read and its claim stops the second-payment reminder", async () => {
  const { proxy, database, flow, count } = await setupDb(["funds_received_split"]);
  try {
    const second = sub("funds_received_split"), at = new Date(NOW).toISOString();
    const counts = await quietly(() => runPaymentJobs({ ...flow, database: raced(database, "p.second_reminder_7d_at", () =>
      database.prepare("INSERT INTO plan_payments(id, submission_id, seq, uploaded_at, created_at) VALUES ('race-2', ?, 2, ?, ?)").bind(second, at, at).run()) }));
    assert.equal(counts.secondReminders, 0);
    assert.equal(await count("funds_received_split", "reminder_sent"), 0);
    await database.prepare("DELETE FROM plan_payments WHERE id = 'race-2'").run();
    assert.equal((await quietly(() => runPaymentJobs(flow))).secondReminders, 1, "without the race the reminder goes");
  } finally { await proxy.dispose(); }
});

test("round 7 item 3: the no_contact give-up counts from the first no_contact try, not from an old plan", async () => {
  const { proxy, database, flow, col, setClock } = await setupDb(["awaiting_payment"]);
  try {
    resetFieldCache();
    const id = sub("awaiting_payment"), down: FlowDeps = { ...flow, ghl: async () => downGhl };
    await resetActivation(database, id); await unlink(database, id);
    // The plan is 17 days old, but the first no_contact try is now: not given up.
    await quietly(() => runPaymentJobs(down));
    assert.equal(await col("awaiting_payment", "activation_failed_at"), null);
    setClock(NOW + 23 * HOUR); await quietly(() => runPaymentJobs(down));
    assert.equal(await col("awaiting_payment", "activation_failed_at"), null, "under 24 hours since the first try");
    // Issue #155, item 2: only the WhatsApp step is open: it is given up and the setup completes.
    setClock(NOW + 25 * HOUR); await quietly(() => runPaymentJobs(down));
    assert.equal(await col("awaiting_payment", "activation_failed_at"), null);
    assert.ok(await col("awaiting_payment", "activated_at"));
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("round 7 item 4: with no contact, a mail failure still counts toward the 5 tries and is given up with the mail wording", async () => {
  const { proxy, database, flow, col, setClock } = await setupDb(["funds_received"]);
  try {
    resetFieldCache();
    const id = sub("funds_received"), broken: FlowDeps = { ...flow, mailer: undefined, ghl: async () => downGhl };
    await resetWelcome(database, id); await unlink(database, id);
    for (let attempt = 1; attempt <= 5; attempt++) {
      setClock(NOW + attempt * MIN); await quietly(() => runPaymentJobs(broken));
      if (attempt < 5) assert.equal(await col("funds_received", "welcome_attempts"), attempt, `try ${attempt} counted`);
    }
    assert.ok(await col("funds_received", "welcome_failed_at"));
    const event = await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = 'welcome_failed'").bind(id).first<{ detail_json: string }>();
    assert.deepEqual(JSON.parse(event!.detail_json), { reason: "retries_exhausted", attempts: 5 });
    const notice = await database.prepare("SELECT body FROM notifications WHERE kind = 'payment_welcome_failed'").first<{ body: string }>();
    assert.ok(notice?.body.startsWith("The You're in email"));
  } finally { resetFieldCache(); await proxy.dispose(); }
});
