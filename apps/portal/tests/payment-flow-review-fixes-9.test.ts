import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { runPaymentJobs } from "../src/server/payment-flow-jobs";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";

/*
 * Plan 0108, review fixes round 9 of PR #150: a reminder's WhatsApp copy that failed is never retried for an offer that has expired, nor for a second due date that a
 * void moved. The open `:wa` key is closed instead, and nothing is sent.
 */
Object.assign(globalThis, { React });
const NOW = Date.parse("2026-11-18T02:00:00Z"), MIN = 60_000;
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log; console.log = () => undefined; try { return await work(); } finally { console.log = log; } };

async function setupDb(state: SeedState) {
  const opened = await openPortalDb(), { database } = opened;
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-30" }));
  const flow: FlowDeps = { database, files: opened.files, mailer: async () => undefined, environment: "production", testRecipients: [], baseUrl: "https://portal.test", zone: "UTC", now: () => NOW + 11 * MIN };
  return { ...opened, flow };
}
/** An open WhatsApp copy older than the lease, with its reminder key, as a failed first try leaves them. */
const openCopy = (database: D1Database, key: string) => database.batch([
  database.prepare("INSERT INTO scheduled_sends (key, sent_at, completed_at) VALUES (?, ?, ?)").bind(key, new Date(NOW).toISOString(), new Date(NOW).toISOString()),
  database.prepare("INSERT INTO scheduled_sends (key, sent_at, completed_at) VALUES (?, ?, NULL)").bind(`${key}:wa`, new Date(NOW).toISOString()),
]);
const closed = async (database: D1Database, key: string) => (await database.prepare("SELECT completed_at FROM scheduled_sends WHERE key = ?").bind(`${key}:wa`).first<{ completed_at: string | null }>())?.completed_at !== null;

test("round 9: no WhatsApp reminder copy is retried after the offer expired", async () => {
  const { proxy, database, flow } = await setupDb("awaiting_payment");
  try {
    const id = seedSubmissionId("awaiting_payment"), key = `reminder:1d:${id}`;
    await openCopy(database, key);
    await database.prepare("UPDATE payment_plans SET offer_expires_on = '2026-11-17' WHERE submission_id = ?").bind(id).run();
    assert.equal((await quietly(() => runPaymentJobs(flow))).whatsappRetries, 0);
    assert.ok(await closed(database, key), "the copy for the expired offer is closed");
  } finally { await proxy.dispose(); }
});

test("round 9: a second-payment WhatsApp copy for a due date that moved is closed, not sent", async () => {
  const { proxy, database, flow } = await setupDb("funds_received_split");
  try {
    const id = seedSubmissionId("funds_received_split"), key = `reminder:second_7d:${id}:2026-01-01`;
    await openCopy(database, key);
    assert.equal((await quietly(() => runPaymentJobs(flow))).whatsappRetries, 0);
    assert.ok(await closed(database, key), "the copy for the old date is closed");
  } finally { await proxy.dispose(); }
});

/** The database, with `hook` run right after the first `.first()` whose SQL contains `match` (a write landing between the retry's read and its claim). */
function racedFirst(database: D1Database, match: string, hook: () => Promise<unknown>): D1Database {
  let fired = false;
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement => new Proxy(statement, {
    get(target, prop) {
      if (prop === "bind") return (...values: unknown[]) => wrap(target.bind(...values));
      if (prop === "first") return async (...args: unknown[]) => { const result = await (target.first as (...a: unknown[]) => Promise<unknown>)(...args); if (!fired) { fired = true; await hook(); } return result; };
      const value = Reflect.get(target, prop); return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return new Proxy(database, { get(target, prop) {
    if (prop === "prepare") return (sql: string) => sql.includes(match) ? wrap(target.prepare(sql)) : target.prepare(sql);
    const value = Reflect.get(target, prop); return typeof value === "function" ? value.bind(target) : value;
  } });
}

test("round 9b: a change between the WhatsApp retry's read and its claim cancels the try; the next run sends with fresh state", async () => {
  const { proxy, database, flow } = await setupDb("awaiting_payment");
  try {
    const id = seedSubmissionId("awaiting_payment"), key = `reminder:1d:${id}`;
    await openCopy(database, key);
    // The state snapshot is read, then a change lands (here a version bump, as every card request, record or void makes) before the claim.
    const racedDb = racedFirst(database, "AS state", () => database.prepare("UPDATE onboarding_submissions SET version = version + 1 WHERE id = ?").bind(id).run());
    assert.equal((await quietly(() => runPaymentJobs({ ...flow, database: racedDb }))).whatsappRetries, 0, "nothing sent in the raced run");
    assert.ok(!(await closed(database, key)), "the copy stays open for the next run");
    assert.equal((await quietly(() => runPaymentJobs(flow))).whatsappRetries, 1, "the next run sends it");
    assert.ok(await closed(database, key));
  } finally { await proxy.dispose(); }
});

test("round 10: reminders and the closer flag run after the invite went out, even when another setup step failed", async () => {
  const { proxy, database, flow } = await setupDb("awaiting_payment");
  try {
    const id = seedSubmissionId("awaiting_payment");
    // The invite went out 26 hours ago, but setup never finished (the letter failed and the retries stopped). The offer ends today.
    await database.prepare("UPDATE payment_plans SET activated_at = NULL, activation_failed_at = ?, invite_sent_at = ?, offer_expires_on = '2026-11-18', reminder_1d_at = NULL, reminder_3d_at = NULL, reminder_expiry_at = NULL, closer_flag_at = NULL WHERE submission_id = ?")
      .bind(new Date(NOW - 60 * MIN).toISOString(), new Date(NOW - 26 * 60 * MIN).toISOString(), id).run();
    const counts = await quietly(() => runPaymentJobs(flow));
    assert.ok(counts.reminders >= 1, "the payer gets reminders");
    assert.equal(counts.closerFlags, 1, "the closer is flagged before expiry");
    // Without the invite, nothing runs: the player cannot sign in yet.
    await database.prepare("UPDATE payment_plans SET invite_sent_at = NULL, reminder_1d_at = NULL, reminder_expiry_at = NULL, closer_flag_at = NULL WHERE submission_id = ?").bind(id).run();
    await database.prepare("DELETE FROM scheduled_sends WHERE key LIKE ?").bind(`%${id}%`).run();
    const none = await quietly(() => runPaymentJobs(flow));
    assert.equal(none.reminders + none.closerFlags, 0);
  } finally { await proxy.dispose(); }
});
