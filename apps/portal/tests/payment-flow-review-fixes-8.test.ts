import { SEED_PAYER_PHONE, WA_FIELDS } from "./whatsapp-ghl-fake";
import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { ACTIVATION_MAX_ATTEMPTS, runPaymentJobs } from "../src/server/payment-flow-jobs";
import type { JobCounts } from "../src/server/payment-flow-jobs";
import { requestWhatsapp } from "../src/server/payment-flow-contact";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { resetFieldCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";

/*
 * Plan 0108, review fixes round 8 of PR #150, against a local D1 with a recording mailer and no network. The race table: for each scheduled job, a write lands between the
 * job's read and its claim (the read is wrapped so the write runs right after it). Nothing may be sent; the next run decides again on the new state.
 */
Object.assign(globalThis, { React });
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z"), MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const sub = seedSubmissionId;
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error, warn = console.warn; console.log = console.error = console.warn = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; console.warn = warn; } };
const iso = (ms: number) => new Date(ms).toISOString();

async function setupDb(states: readonly SeedState[]) {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)").run();
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  for (const state of states) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: iso(NOW), offerExpiresOn: "2026-11-30" }));
  let clock = NOW;
  const flow: FlowDeps = { database, files: opened.files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock };
  return { ...opened, sent, flow, setClock: (ms: number) => { clock = ms; } };
}
/** The database, with `hook` run right after the first read whose SQL contains `match` (the race between the job's read and its claim). */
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
const bump = (database: D1Database, id: string, set = "") => database.prepare(`UPDATE onboarding_submissions SET ${set}version = version + 1 WHERE id = ?`).bind(id);
const mailsTo = (sent: Mail[], to: string) => sent.filter(mail => mail.to === to);

type Row = {
  name: string; state: SeedState; count: keyof JobCounts; match: string;
  /** Moves the seeded row into place before the run. */
  prepare?: (database: D1Database, id: string) => Promise<unknown>;
  /** The write that lands between the read and the claim. */
  race: (database: D1Database, id: string) => Promise<unknown>;
  /** What the next run sends for this job. */
  next: number;
  after?: (env: { database: D1Database; id: string; sent: Mail[] }) => Promise<void>;
};

const TABLE: Row[] = [
  {
    // Confirmed repro 1: the split payer asked for a card; the reminder read the split (€1,250) and must not send it. The next run asks for the card price.
    name: "payer reminder: card requested on a split", state: "awaiting_payment_split", count: "reminders", match: "p.invite_sent_at, p.activated_at",
    race: (database, id) => database.batch([
      database.prepare("INSERT INTO card_requests(id, submission_id, reason, tick_terms, tick_cardholder, requested_at) VALUES ('race-cr', ?, 'fees', 1, 1, ?)").bind(id, iso(NOW)),
      database.prepare("UPDATE payment_plans SET paid_in_full_card = 1 WHERE submission_id = ?").bind(id),
      bump(database, id, "status = 'card_requested', "),
    ]),
    next: 1,
    after: async ({ database, id, sent }) => {
      const payer = (await database.prepare("SELECT payer_email FROM payment_plans WHERE submission_id = ?").bind(id).first<{ payer_email: string }>())!.payer_email;
      const mails = mailsTo(sent, payer);
      assert.equal(mails.length, 1, `one reminder in total: ${sent.map(mail => `${mail.to} ${mail.subject}`).join("; ")}`);
      assert.match(mails[0].text, /2,500/, "the card price is the full price (issue #174)"); assert.doesNotMatch(mails[0].text, /1,250/);
    },
  },
  {
    // The card request stays unpaid (the round 7 guard holds), but its first action changed the plan: the closer flag and the expiry reminder wait for the next run.
    name: "closer flag and expiry reminder: contact first on the card request", state: "card_requested", count: "closerFlags", match: "p.invite_sent_at, p.activated_at",
    race: (database, id) => database.batch([database.prepare("UPDATE card_requests SET action = 'contact_first', first_action_at = ? WHERE submission_id = ?").bind(iso(NOW), id), bump(database, id)]),
    next: 1,
  },
  {
    // Confirmed repro 2: the proof was checked after the read; "Proof not checked in 24 hours" must not go, now or later.
    name: "24h proof-not-checked flag: proof checked", state: "proof_uploaded", count: "checkFlags", match: "pp.check_flag_at, pp.funds_flag_at",
    race: (database, id) => database.batch([database.prepare("UPDATE plan_payments SET checked_at = ?, checked_by = 'lore' WHERE submission_id = ?").bind(iso(NOW), id), bump(database, id)]),
    next: 0,
  },
  {
    name: "3-day funds-not-received flag: proof rejected", state: "proof_uploaded", count: "fundsFlags", match: "pp.check_flag_at, pp.funds_flag_at",
    prepare: (database, id) => database.prepare("UPDATE plan_payments SET uploaded_at = ?, check_flag_at = ? WHERE submission_id = ?").bind(iso(NOW - 4 * DAY), iso(NOW - 3 * DAY), id).run(),
    race: (database, id) => database.batch([database.prepare("UPDATE plan_payments SET rejected_at = ?, rejected_by = 'lore' WHERE submission_id = ?").bind(iso(NOW), id), bump(database, id, "status = 'awaiting_payment', ")]),
    next: 0,
  },
  {
    name: "12h card-request flag: first action taken", state: "card_requested", count: "cardFlags", match: "c.first_action_at IS NULL AND c.flag_at IS NULL",
    // Only the card flag is due: the offer ends later and the 1-day reminder went.
    prepare: (database, id) => database.prepare("UPDATE payment_plans SET offer_expires_on = '2026-11-30', reminder_1d_at = ? WHERE submission_id = ?").bind(iso(NOW - DAY), id).run(),
    race: (database, id) => database.batch([database.prepare("UPDATE card_requests SET action = 'contact_first', first_action_at = ? WHERE submission_id = ?").bind(iso(NOW), id), bump(database, id)]),
    next: 0,
  },
  {
    name: "expired card-link notice: invoice cancelled", state: "card_link_sent", count: "expiredInvoiceFlags", match: "p.invite_sent_at, p.activated_at",
    prepare: (database, id) => database.prepare("UPDATE payment_plans SET offer_expires_on = '2026-11-10' WHERE submission_id = ?").bind(id).run(),
    race: (database, id) => database.prepare("UPDATE card_requests SET invoice_cancelled_at = ? WHERE submission_id = ?").bind(iso(NOW), id).run(),
    next: 0,
  },
  {
    // A short second payment recorded after the read: the reminder must not ask for the full €1,250; the next run asks for the rest.
    name: "second-payment reminder: part recorded", state: "funds_received_split", count: "secondReminders", match: "p.second_reminder_7d_at",
    race: (database, id) => database.batch([
      database.prepare("INSERT INTO plan_payments(id, submission_id, seq, method, amount_minor, received_on, recorded_at, created_at) VALUES ('race-part', ?, 2, 'bank_transfer', 50000, '2026-11-18', ?, ?)").bind(id, iso(NOW), iso(NOW)),
      bump(database, id),
    ]),
    next: 1,
    after: async ({ database, id, sent }) => {
      const payer = (await database.prepare("SELECT payer_email FROM payment_plans WHERE submission_id = ?").bind(id).first<{ payer_email: string }>())!.payer_email;
      const mails = mailsTo(sent, payer);
      assert.equal(mails.length, 1); assert.match(mails[0].text, /750/); assert.doesNotMatch(mails[0].text, /1,250/);
    },
  },
  {
    name: "overdue flag: part recorded (still short)", state: "overdue", count: "overdue", match: "p.second_reminder_7d_at",
    race: (database, id) => database.batch([
      database.prepare("INSERT INTO plan_payments(id, submission_id, seq, method, amount_minor, received_on, recorded_at, created_at) VALUES ('race-part', ?, 2, 'bank_transfer', 50000, '2026-11-18', ?, ?)").bind(id, iso(NOW), iso(NOW)),
      bump(database, id),
    ]),
    next: 1,
  },
  {
    name: "activation retry: split declined", state: "awaiting_payment_split", count: "activations", match: "ORDER BY p.activation_attempts",
    prepare: (database, id) => database.prepare("UPDATE payment_plans SET activated_at = NULL, letter_sent_at = NULL, invite_sent_at = NULL, created_at = '2026-11-01T00:00:00Z' WHERE submission_id = ?").bind(id).run(),
    race: (database, id) => database.prepare("UPDATE payment_plans SET split_declined_at = ? WHERE submission_id = ?").bind(iso(NOW), id).run(),
    next: 0,
    after: async ({ database, id }) => assert.equal((await database.prepare("SELECT activation_attempts AS n FROM payment_plans WHERE submission_id = ?").bind(id).first<{ n: number }>())?.n, 0, "no attempt counted"),
  },
  {
    name: "welcome retry: Funds received undone", state: "funds_received", count: "welcomes", match: "ORDER BY p.welcome_attempts",
    prepare: (database, id) => database.prepare("UPDATE payment_plans SET welcome_sent_at = NULL, funds_received_at = '2026-11-15T00:00:00Z' WHERE submission_id = ?").bind(id).run(),
    race: (database, id) => database.batch([database.prepare("UPDATE payment_plans SET funds_received_at = NULL WHERE submission_id = ?").bind(id), bump(database, id, "status = 'awaiting_payment', ")]),
    next: 0,
    after: async ({ database, id }) => assert.equal((await database.prepare("SELECT welcome_attempts AS n FROM payment_plans WHERE submission_id = ?").bind(id).first<{ n: number }>())?.n, 0, "no attempt counted"),
  },
];

for (const row of TABLE) {
  test(`round 8 race table: ${row.name}: nothing sent, the next run decides again`, async () => {
    const { proxy, database, flow, sent } = await setupDb([row.state]);
    try {
      const id = sub(row.state);
      await row.prepare?.(database, id);
      const raceRun = await quietly(() => runPaymentJobs({ ...flow, database: raced(database, row.match, () => row.race(database, id)) }));
      assert.equal(raceRun[row.count], 0, `${row.count} in the raced run`);
      if (row.count === "closerFlags") assert.equal(raceRun.reminders, 0, "no expiry reminder either");
      if (row.count === "fundsFlags") assert.equal(raceRun.checkFlags, 0);
      assert.equal(sent.length, 0, "no mail in the raced run");
      const nextRun = await quietly(() => runPaymentJobs(flow));
      assert.equal(nextRun[row.count], row.next, `${row.count} in the next run`);
      await row.after?.({ database, id, sent });
    } finally { await proxy.dispose(); }
  });
}

test("round 8 item 3: a WhatsApp request with no contact reads the GHL settings once", async () => {
  const { proxy, database, flow } = await setupDb(["awaiting_payment"]);
  try {
    const id = sub("awaiting_payment");
    await database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = NULL WHERE id = ?").bind(id).run();
    let reads = 0;
    const broken: FlowDeps = { ...flow, ghl: async () => { reads++; throw new Error("Player data is not configured."); } };
    assert.equal(await quietly(() => requestWhatsapp(broken, id, "reminder_1d", {})), "failed");
    assert.equal(reads, 1);
  } finally { await proxy.dispose(); }
});

test("round 8 item 4: a failed WhatsApp copy of a reminder is retried alone; the email is not resent", async () => {
  const { proxy, database, flow, sent, setClock } = await setupDb(["awaiting_payment"]);
  try {
    resetFieldCache();
    const id = sub("awaiting_payment"), tags: string[] = [];
    await database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = 'ghl-8' WHERE id = ?").bind(id).run();
    const ghl = (up: boolean): GhlConfig => ({ token: "t", locationId: "L", contactType: "customer", baseUrl: "http://127.0.0.1:9", fetchImpl: (async (input: string | URL | Request, init?: RequestInit) => {
      if (!up) return new Response("down", { status: 500 });
      const url = new URL(String(input));
      if (url.pathname.endsWith("/customFields")) return Response.json({ customFields: WA_FIELDS });
      if ((init?.method ?? "GET").toUpperCase() === "POST" && url.pathname.endsWith("/tags")) tags.push(String(init?.body));
      // Issue #155 part B: the reminder goes to the payer's own contact, found by an exact-phone search and re-read.
      if (url.pathname === "/contacts/search") return Response.json({ contacts: [{ id: "ghl-payer", phone: SEED_PAYER_PHONE }], total: 1 });
      if (url.pathname === "/contacts/ghl-payer") return Response.json({ contact: { id: "ghl-payer", email: "payer@example.test", phone: SEED_PAYER_PHONE } });
      return Response.json({});
    }) as typeof fetch });
    const first = await quietly(() => runPaymentJobs({ ...flow, ghl: async () => ghl(false) }));
    assert.equal(first.reminders, 1);
    const mails = sent.length;
    const wa = await database.prepare("SELECT key, completed_at FROM scheduled_sends WHERE key LIKE ?").bind(`reminder:1d:${id}:%:wa`).first<{ key: string; completed_at: string | null }>();
    assert.ok(wa && wa.completed_at === null, "the WhatsApp key (with the deadline) stays open");
    assert.match(wa.key, /^reminder:1d:[^:]+:\d+:wa$/);
    // Within the lease nothing is retried; after it, only the copy goes.
    assert.equal((await quietly(() => runPaymentJobs({ ...flow, ghl: async () => ghl(true) }))).whatsappRetries, 0);
    setClock(NOW + 11 * MIN); resetFieldCache();
    const retry = await quietly(() => runPaymentJobs({ ...flow, ghl: async () => ghl(true) }));
    assert.equal(retry.whatsappRetries, 1); assert.equal(retry.reminders, 0);
    assert.equal(sent.length, mails, "no email resent");
    assert.ok(tags.some(tag => tag.includes("fxp-wa-reminder-1d")));
    assert.equal((await quietly(() => runPaymentJobs({ ...flow, ghl: async () => ghl(true) }))).whatsappRetries, 0, "done once");
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("round 8 item 5: an activation given up during a production GHL settings outage records ghl_unavailable", async () => {
  const { proxy, database, flow } = await setupDb(["awaiting_payment"]);
  try {
    const id = sub("awaiting_payment");
    await database.prepare("UPDATE payment_plans SET activated_at = NULL, letter_sent_at = NULL, invite_sent_at = NULL, created_at = '2026-11-01T00:00:00Z', activation_attempts = ? WHERE submission_id = ?")
      .bind(ACTIVATION_MAX_ATTEMPTS - 1, id).run();
    await database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = NULL WHERE id = ?").bind(id).run();
    // Issue #155, item 2: a WhatsApp-only failure would be given up and the setup completed, so the letter email fails too (the mailer is down).
    const broken: FlowDeps = { ...flow, mailer: async () => { throw new Error("mail down"); }, ghl: async () => { throw new Error("Player data is not configured."); } };
    assert.equal((await quietly(() => runPaymentJobs(broken))).activationFailures, 1);
    const event = await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = 'activation_failed'").bind(id).first<{ detail_json: string }>();
    assert.equal(JSON.parse(event!.detail_json).reason, "ghl_unavailable");
    const notice = await database.prepare("SELECT body FROM notifications WHERE kind = 'payment_activation_failed'").first<{ body: string }>();
    assert.match(notice!.body, /GHL could not be reached/);
  } finally { await proxy.dispose(); }
});
