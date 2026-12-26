import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Effect } from "effect";
import { ReferralCard } from "../src/components/referral-card";
import type { AppError } from "../src/server/effect-http";
import { planAction } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { paymentTaskAction } from "../src/server/payment-tasks";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { runPlayerWorkflow } from "../src/server/player-workflow";
import { anonymisePlayer, exportPlayerData } from "../src/server/privacy";
import { confirmReferralReward, markCashPaid, markCreditUsed, markFreeWindowUsed, recordUpgradePayment, removalOf, removeReferralReward, undoSettlement, undoUpgradePayment } from "../src/server/referral-admin";
import { PaidHomeView } from "../src/components/paid-home";
import { cardWithCredit, nextWindowCard } from "../src/lib/next-window";
import { openWindow } from "../src/lib/referral-rewards";
import { nextWindowStart, ownNextWindow, playerNextWindow } from "../src/server/next-window";
import { ownReferralProgress } from "../src/server/referral-progress";
import { readReferralStanding, recordReferralReward } from "../src/server/referral-rewards";
import { referralLink } from "../src/server/referrals";
import { openPortalDb } from "./portal-db";

/*
 * Issue #796 on a local D1: the payments write the rewards (the real payment actions, a recording mailer), the referrer's status decides cash or credit, and an admin settles them.
 * The rules on plain facts are in referral-rewards-rules-796.test.ts. A fixed clock, made-up people.
 */
Object.assign(globalThis, { React });
const NOW = Date.parse("2026-11-18T10:00:00Z"), DAY = 86_400_000, OLD = "2026-01-01T00:00:00.000Z", TODAY = "2026-11-18", ORIGIN = "https://portal.test", REF = "referrer";
const iso = (ms: number) => new Date(ms).toISOString(), ago = (days: number) => iso(NOW - days * DAY);
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const { log, error, warn } = console; console.log = console.error = console.warn = () => undefined; try { return await work(); } finally { Object.assign(console, { log, error, warn }); } };
const ADMIN = { id: "jaden", role: "admin", status: "active", mustChangePassword: false }, LORE = { ...ADMIN, id: "lore" };

type FriendInput = { applied?: string; email?: string; contactId?: string; pay?: string | null; two?: boolean; split?: "first" | "both"; submission?: boolean };
async function world(status = "active", { born = "2000-01-01" as string | null } = {}) {
  const opened = await openPortalDb(), { database, files } = opened, mails: string[] = [];
  let clock = NOW;
  await database.batch([
    ...["jaden", "lore"].map(id => database.prepare("INSERT INTO account(id, name, email, role, status, emailVerified, is_funds_reviewer, is_funds_approver) VALUES (?1, ?1, ?2, 'admin', 'active', 1, 1, 1)").bind(id, `${id}@example.test`)),
    database.prepare("INSERT INTO account(id, name, email, role, status, emailVerified, createdAt) VALUES (?, 'Rita Referrer', 'referrer@example.test', 'player', 'active', 1, ?)").bind(REF, OLD),
    database.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_at, created_by) VALUES (?, 'c-ref', ?, 'test')").bind(REF, OLD),
    database.prepare("INSERT INTO player_contacts(contact_id, first_name, last_name, email, status, contact_json, contact_copied_at, added_by, created_at, updated_at) VALUES ('c-ref', 'Rita', 'Referrer', 'referrer@example.test', ?, ?, ?, 'test', ?, ?)")
      .bind(status, JSON.stringify({ id: "c-ref", email: "referrer@example.test", ...(born ? { dateOfBirth: born } : {}) }), OLD, OLD, OLD),
  ]);
  await run(database, seedSettingsSql(OLD));
  const flow: FlowDeps = { database, files, mailer: async mail => { mails.push(mail.subject); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock };
  const post = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });
  const apply = (id: string, email: string | null, contactId: string, at = ago(20)) => database.prepare("INSERT INTO referral_applications(id, code, referrer_account_id, ghl_contact_id, email, applied_at) VALUES (?, 'abcdefghjk', ?, ?, ?, ?)").bind(id, REF, contactId, email, at).run();
  /** A seeded player of the payment flow who applied through the link. */
  const seeded = async (state: SeedState) => {
    await run(database, seedPlayerSql(state, { passwordHash: "hash", now: iso(NOW), offerExpiresOn: "2026-11-25" }));
    await apply(`app-${state}`, `pay-${state.replaceAll("_", "-")}@example.test`, `lead-${state}`);
    const email = await database.prepare("SELECT player_email FROM onboarding_submissions WHERE id = ?").bind(seedSubmissionId(state)).first<string>("player_email");
    await database.prepare("UPDATE referral_applications SET email = lower(?) WHERE id = ?").bind(email, `app-${state}`).run();
  };
  const act = async (state: SeedState, body: unknown) => { const id = seedSubmissionId(state), response = await quietly(() => planAction(post(`/api/approvals/${id}/plan`, body), flow, ADMIN, id)); return { status: response.status, body: await response.json() as Record<string, unknown> }; };
  const pay = (state: SeedState, amount: string, seq: number, more: object = {}) => act(state, { action: "record_payment", seq, method: "bank_transfer", amount, receivedOn: iso(clock).slice(0, 10), ...more });
  const task = async (state: SeedState, kind: string, body: unknown) => {
    const id = await database.prepare("SELECT id FROM payment_tasks WHERE submission_id = ? AND kind = ? AND status = 'open'").bind(seedSubmissionId(state), kind).first<string>("id");
    const response = await quietly(() => paymentTaskAction(post(`/api/payment-tasks/${id}`, body), flow, ADMIN, id!)); return { status: response.status, body: await response.json() as Record<string, unknown> };
  };
  /** A friend whose plan and payments are written as rows: for the rules after the payment. `pay`: when the full amount was recorded, null for never. */
  const friend = async (id: string, { applied = ago(20), email = `${id}@example.test`, contactId = `c-${id}`, pay = ago(5), two = false, split, submission = true }: FriendInput = {}) => {
    if (submission) await apply(id, email, contactId, applied);
    const paid = pay !== null, at = pay ?? ago(5), part = (seq: number) => database.prepare("INSERT INTO plan_payments(id, submission_id, seq, method, amount_minor, received_on, recorded_at, created_at) VALUES (?, ?, ?, 'bank_transfer', ?, ?, ?, ?)").bind(`${id}-p${seq}`, `s-${id}`, seq, split ? 80_000 : 160_000, at.slice(0, 10), at, at);
    await database.batch([
      database.prepare("INSERT INTO onboarding_submissions(id, created_at, submitted_at, updated_at, player_email, answers_json, files_json, status, version, submitted_by_email, ghl_contact_id, flow_version) VALUES (?1, ?2, ?2, ?2, ?3, '{}', '[]', ?4, 1, 'test', ?5, 2)").bind(`s-${id}`, applied, email, paid ? "funds_received" : "awaiting_payment", contactId),
      database.prepare(`INSERT INTO payment_plans(submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, split_first_minor, split_second_minor, offer_expires_on, country, settlement_currency, payer_name, payer_email, payer_whatsapp, funds_received_at, created_at, updated_at)
        VALUES (?1, ?2, ?2, ?3, 'Winter 2027', ?4, 160000, 168000, 8000, ?5, ?5, '2026-12-01', 'GB', 'EUR', 'P', 'p@example.test', '+440', ?6, ?7, ?7)`).bind(`s-${id}`, id.slice(0, 6).toUpperCase().padEnd(6, "X"), two ? "two_window" : "one_window", split ? "split" : "full", split ? 80_000 : null, paid ? at : null, applied),
      ...(paid ? [part(1), ...(split === "both" ? [part(2)] : [])] : []),
    ]);
  };
  const standing = async () => (await readReferralStanding(database, REF, clock))!;
  const rows = async () => (await database.prepare("SELECT application_id, submission_id, paid_at, amount_minor, kind, payee, email_matched FROM referral_rewards ORDER BY application_id").all<Record<string, unknown>>()).results;
  const total = async (table: string) => (await database.prepare(`SELECT count(*) AS n FROM ${table}`).first<number>("n"))!;
  const deps = { database, now: () => clock };
  /** The answer, or the error's tag and message. */
  const admin = async <T>(effect: Effect.Effect<T, AppError>) => Effect.runPromise(Effect.match(effect, { onSuccess: value => value as Record<string, unknown>, onFailure: error => ({ error: error._tag, message: error.message }) as Record<string, unknown> }));
  return { ...opened, flow, mails, act, pay, task, seeded, apply, friend, standing, rows, total, deps, admin, become: (action: "pause" | "unpause" | "complete" | "renew" | "activate") => runPlayerWorkflow(database, ADMIN, "c-ref", action, "x"), tick: (ms: number) => { clock += ms; }, now: () => clock };
}
type World = Awaited<ReturnType<typeof world>>;
const withWorld = (name: string, body: (w: World) => Promise<void>, status?: string, options?: { born?: string | null }) => test(name, async () => { const w = await world(status, options); try { await body(w); } finally { await w.proxy.dispose(); } });

/** What the page sends to remove a reward now: its plan, and what the admin was told that it does. */
const removalFor = async (w: World, applicationId: string, reason: string) => ({ applicationId, submissionId: `s-${applicationId}`, reason, removal: removalOf((await w.standing()).facts, applicationId, w.now(), (await playerNextWindow(w.database, REF)).priceMinor) });

/* ---------- The payments ---------- */

withWorld("AC1 and AC2: a split earns nothing until its last instalment is recorded; then €100 at once; a void takes it away and a new payment brings back one reward", async w => {
  await w.seeded("funds_received_split");
  assert.equal((await w.standing()).earnedMinor, 0); assert.equal(await w.total("referral_rewards"), 0, "the first instalment alone");
  assert.equal((await w.pay("funds_received_split", "500.00", 2)).status, 200);
  assert.equal(await w.total("referral_rewards"), 0, "a part of the second");
  assert.equal((await w.pay("funds_received_split", "750.00", 2)).status, 200);
  assert.deepEqual((await w.rows()).map(row => [row.kind, row.amount_minor, row.paid_at, row.payee, row.email_matched]), [["cash", 10_000, iso(NOW), "player", 1]], "written by the payment itself, before anybody reads it");

  const last = await w.database.prepare("SELECT id FROM plan_payments WHERE submission_id = ? AND seq = 2 AND amount_minor = 75000").bind(seedSubmissionId("funds_received_split")).first<string>("id");
  assert.equal((await w.act("funds_received_split", { action: "void_payment", paymentId: last, reason: "Bounced" })).status, 200);
  assert.ok(await w.database.prepare("SELECT 1 FROM payment_plan_extras WHERE club_outreach_started_at IS NOT NULL").first(), "the fully paid stamp is still there");
  assert.equal((await w.standing()).earnedMinor, 0, "but the instalments say it is not paid");
  await w.become("complete"); w.tick(3 * DAY);
  await w.database.prepare("UPDATE audit_events SET created_at = ? WHERE action = 'player.complete'").bind(iso(NOW + DAY)).run();
  assert.equal((await w.pay("funds_received_split", "750.00", 2)).status, 200);
  assert.deepEqual((await w.rows()).map(row => [row.kind, row.paid_at]), [["credit", iso(NOW + 3 * DAY)]], "one reward, from the day it was paid again");
  assert.equal((await w.standing()).earnedMinor, 10_000);
});

withWorld("AC1: Funds received on a full plan earns the reward; money waiting for its EUR amount does not; an accepted short payment does", async w => {
  await w.seeded("proof_uploaded"); await w.seeded("funds_received_split");
  assert.equal((await w.pay("proof_uploaded", "2500.00", 1)).status, 200);
  assert.equal(await w.total("referral_rewards"), 0, "recorded, Funds received not ticked");
  assert.equal((await w.act("proof_uploaded", { action: "funds_received" })).status, 200);
  assert.equal(await w.total("referral_rewards"), 1);

  const revolut = await w.pay("funds_received_split", "1250.00", 2, { currency: "USD", receivedAmount: "1350.00", receivedIn: "revolut" });
  assert.equal(revolut.status, 200, JSON.stringify(revolut.body));
  await w.standing(); assert.equal(await w.total("referral_rewards"), 1, "Revolut money without its EUR amount");
  assert.equal((await w.task("funds_received_split", "convert", { action: "convert", eurAmount: "900.00" })).status, 200);
  await w.standing(); assert.equal(await w.total("referral_rewards"), 1, "and it came to too little");
  w.tick(2 * DAY);
  const accepted = await w.task("funds_received_split", "short_payment", { action: "override", reason: "Agreed" });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  assert.deepEqual((await w.rows()).filter(row => row.application_id === "app-funds_received_split").map(row => row.paid_at), [iso(NOW + 2 * DAY)], "paid in full on the day it was accepted");
  assert.equal((await w.standing()).earnedMinor, 20_000);
});

withWorld("AC1: a Custom plan of three instalments earns with the third only; the same payment twice, two reads at once and a failed hook give one reward", async w => {
  await w.seeded("funds_received_split");
  const id = seedSubmissionId("funds_received_split"), schedule = [{ amountMinor: 125_000, dueOn: "2026-10-25" }, { amountMinor: 60_000, dueOn: "2026-11-25" }, { amountMinor: 65_000, dueOn: "2026-12-25" }];
  await w.database.prepare("UPDATE payment_plans SET split_custom = 1, split_approved_at = activated_at, schedule_json = ?, next_due_minor = 60000 WHERE submission_id = ?").bind(JSON.stringify(schedule), id).run();
  assert.equal((await w.pay("funds_received_split", "600.00", 2)).status, 200);
  await w.standing(); assert.equal(await w.total("referral_rewards"), 0);
  // Two clicks on the last one. The table is not there for the hook, so only the later reads can write the reward.
  await w.database.prepare("ALTER TABLE referral_rewards RENAME TO away").run();
  const clicks = await Promise.all([w.pay("funds_received_split", "650.00", 3), w.pay("funds_received_split", "650.00", 3)]);
  assert.deepEqual(clicks.map(click => click.status).sort(), [200, 409], "the payment itself is not touched by the failure");
  await w.database.prepare("ALTER TABLE away RENAME TO referral_rewards").run();
  w.tick(4 * DAY);
  await Promise.all([w.standing(), w.standing(), recordReferralReward(w.database, id, w.now())]);
  assert.deepEqual((await w.rows()).map(row => row.paid_at), [iso(NOW)], "one, dated by the payment and not by the read");
});

withWorld("a transfer recorded late counts from the day the money arrived, also for the referrer's status", async w => {
  await w.become("complete"); await w.database.prepare("UPDATE audit_events SET created_at = ? WHERE action = 'player.complete'").bind(ago(2)).run();
  await w.friend("late", { applied: ago(92), pay: iso(NOW) }); await w.database.prepare("UPDATE plan_payments SET received_on = ? WHERE submission_id = 's-late'").bind(ago(4).slice(0, 10)).run();
  await w.standing();
  assert.deepEqual((await w.rows()).map(row => [row.paid_at, row.kind]), [[`${ago(4).slice(0, 10)}T00:00:00.000Z`, "cash"]]);
});

/* ---------- Cash, credit, held ---------- */

withWorld("AC8: active is cash, completed is credit, decided on the day the friend pays and not changed later; never both", async w => {
  await w.friend("a", { pay: ago(5) }); await w.standing();
  await w.become("complete"); await w.database.prepare("UPDATE audit_events SET created_at = ? WHERE action = 'player.complete'").bind(ago(3)).run();
  await w.friend("b", { pay: ago(1), two: true });
  const standing = await w.standing();
  assert.deepEqual((await w.rows()).map(row => [row.application_id, row.kind]), [["a", "cash"], ["b", "credit"]]);
  assert.deepEqual([standing.cashOwedMinor, standing.creditMinor, standing.earnedMinor], [10_000, 15_000, 25_000]);
});

for (const [first, kind] of [["unpause", "cash"], ["complete", "credit"]] as const)
  withWorld(`AC9: a reward earned while paused is held, and ${first === "unpause" ? "cash when the referrer returns to active, also when they complete later" : "credit when they become completed"}`, async w => {
    await w.friend("a", { pay: ago(5) });
    const held = await w.standing();
    assert.deepEqual([held.heldMinor, held.cashOwedMinor, held.creditMinor], [10_000, 0, 0]);
    assert.equal((await w.admin(markCashPaid(w.deps, ADMIN, { applicationId: "a", amountMinor: 10_000, paidTo: [REF] }))).error, "ConflictError", "held cannot be paid");
    await w.become(first); if (first === "unpause") await w.become("complete");
    const standing = await w.standing();
    assert.deepEqual([standing.heldMinor, kind === "cash" ? standing.cashOwedMinor : standing.creditMinor], [0, 10_000]);
    assert.equal((await w.rows())[0].kind, kind);
  }, "paused");

withWorld("AC9: onboarding holds it too, and five held friends become one free window when the referrer completes", async w => {
  for (const [index, id] of ["a", "b", "c", "d", "e"].entries()) await w.friend(id, { applied: ago(20 - index), pay: ago(9 - index) });
  assert.equal((await w.standing()).heldMinor, 70_000);
  await w.database.prepare("UPDATE player_contacts SET status = 'completed'").run();
  const standing = await w.standing();
  assert.deepEqual([standing.heldMinor, standing.creditMinor, standing.windows.map(window => window.state)], [0, 0, ["open"]]);
}, "onboarding");

/* ---------- Whose friend it is ---------- */

withWorld("a friend found by a shared contact alone is to be confirmed: not earned, not of the 5, not payable; the friend's own plan replaces it", async w => {
  await w.friend("own", { email: "friend@example.test", contactId: "c-family", pay: null });
  await w.friend("brother", { email: "brother@example.test", contactId: "c-family", submission: false });
  const unsure = await w.standing();
  assert.deepEqual([unsure.earnedMinor, unsure.period!.paid, unsure.lines.map(line => line.state)], [0, 0, ["to_confirm"]]);
  assert.equal((await ownReferralProgress(w.database, REF, NOW)).earned, "€0");
  assert.equal((await w.admin(markCashPaid(w.deps, ADMIN, { applicationId: "own", amountMinor: 10_000, paidTo: [REF] }))).error, "ConflictError");
  await w.database.batch([
    w.database.prepare("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = 's-own'"), w.database.prepare("UPDATE payment_plans SET funds_received_at = ? WHERE submission_id = 's-own'").bind(ago(1)),
    w.database.prepare("INSERT INTO plan_payments(id, submission_id, seq, method, amount_minor, received_on, recorded_at, created_at) VALUES ('own-p1', 's-own', 1, 'bank_transfer', 160000, ?1, ?2, ?2)").bind(ago(1).slice(0, 10), ago(1)),
  ]);
  const sure = await w.standing();
  assert.deepEqual([sure.earnedMinor, sure.period!.paid], [10_000, 1]); assert.deepEqual((await w.rows()).map(row => [row.submission_id, row.email_matched]), [["s-own", 1]], "one friend, one reward");
});

withWorld("an admin confirms it: earned from the day it was paid; a second click changes nothing; a friend anonymised after paying needs no confirmation", async w => {
  await w.friend("own", { email: "friend@example.test", contactId: "c-family", pay: null }); await w.friend("brother", { email: "brother@example.test", contactId: "c-family", submission: false });
  await w.friend("gone"); await w.standing();
  assert.deepEqual(await w.admin(confirmReferralReward(w.deps, ADMIN, { applicationId: "own", submissionId: "s-brother" })), { changed: true });
  assert.deepEqual(await w.admin(confirmReferralReward(w.deps, LORE, { applicationId: "own", submissionId: "s-brother" })), { changed: false });
  assert.equal((await w.standing()).earnedMinor, 20_000);
  await w.database.batch([w.database.prepare("UPDATE referral_applications SET email = NULL WHERE id = 'gone'"), w.database.prepare("UPDATE onboarding_submissions SET player_email = '', ghl_contact_id = NULL WHERE id = 's-gone'")]);
  assert.equal((await w.standing()).earnedMinor, 20_000);
  const audit = await w.database.prepare("SELECT actor_user_id, affected_user_id, metadata_json FROM audit_events WHERE action = 'referral.confirmed'").all();
  assert.deepEqual(audit.results, [{ actor_user_id: "jaden", affected_user_id: REF, metadata_json: '{"applicationId":"own","submissionId":"s-brother"}' }]);
});

/* ---------- What the admin records ---------- */

withWorld("AC3: a paid upgrade is recorded once per One Window plan and adds €50 once; refused for a Two Window or unpaid plan", async w => {
  await w.friend("one"); await w.friend("two", { two: true }); await w.friend("unpaid", { pay: null });
  await w.database.prepare("INSERT INTO membership_upgrade_requests(submission_id, requested_at, requested_by, price_minor, currency) VALUES ('s-one', ?, 'x', 90000, 'EUR')").bind(ago(2)).run();
  assert.equal((await w.standing()).earnedMinor, 25_000, "asking for the upgrade earns nothing");
  const record = (submissionId: string, more: object = {}, who = ADMIN) => w.admin(recordUpgradePayment(w.deps, who, { applicationId: submissionId.slice(2), submissionId, amountMinor: 90_000, paidOn: TODAY, ...more }));
  const both = await Promise.all([record("s-one"), record("s-one", { amountMinor: 95_000 }, LORE)]);
  assert.deepEqual(both.map(answer => answer.changed).sort(), [false, true]); assert.equal(both[0].amountMinor, both[1].amountMinor, "the first record stands");
  assert.deepEqual([(await w.standing()).earnedMinor, (await w.standing()).cashOwedMinor], [30_000, 30_000]);
  assert.equal(await w.total("membership_upgrade_payments"), 1); assert.equal((await w.database.prepare("SELECT count(*) AS n FROM plan_events WHERE kind = 'membership_upgrade_paid'").first<number>("n")), 1);
  assert.ok(await w.database.prepare("SELECT handled_at FROM membership_upgrade_requests").first("handled_at"));
  assert.equal(await w.database.prepare("SELECT package FROM payment_plans WHERE submission_id = 's-one'").first("package"), "one_window", "the plan does not change");
  assert.deepEqual([(await record("s-two")).error, (await record("s-unpaid")).error, (await record("nobody")).error, (await record("s-one", { paidOn: "2026-12-01" })).error, (await record("s-one", { amountMinor: 0 })).error],
    ["ConflictError", "ConflictError", "NotFoundError", "ValidationError", "ValidationError"]);
});

withWorld("cash: paid once for what is owed; an upgrade after it is owed on its own; undone and paid again; the bonus apart", async w => {
  for (const [index, id] of ["a", "b", "c", "d", "e"].entries()) await w.friend(id, { applied: ago(20 - index), pay: ago(9 - index) });
  const pay = (body: object, who = ADMIN) => w.admin(markCashPaid(w.deps, who, { paidTo: [REF], ...body }));
  assert.equal((await w.standing()).cashOwedMinor, 70_000);
  const both = await Promise.all([pay({ applicationId: "a", amountMinor: 10_000 }), pay({ applicationId: "a", amountMinor: 10_000 }, LORE)]);
  assert.equal(both.filter(answer => answer.changed === true).length, 1); assert.equal(await w.total("referral_settlements"), 1);
  assert.equal((await pay({ applicationId: "a", amountMinor: 10_000 })).changed, false, "a repeat");
  assert.equal((await w.standing()).cashOwedMinor, 60_000);
  await w.admin(recordUpgradePayment(w.deps, ADMIN, { applicationId: "a", submissionId: "s-a", amountMinor: 90_000, paidOn: TODAY, isFullAmount: true }));
  assert.equal((await pay({ applicationId: "a", amountMinor: 10_000 })).error, "ConflictError", "not the amount that is owed");
  const upgrade = await pay({ applicationId: "a", amountMinor: 5_000 }); assert.equal(upgrade.changed, true);
  assert.equal((await pay({ applicationId: "a", bonus: true, amountMinor: 20_000 })).changed, true); assert.equal((await pay({ applicationId: "a", bonus: true, amountMinor: 20_000 })).changed, false);
  assert.deepEqual([(await w.standing()).cashOwedMinor, (await w.standing()).earnedMinor], [40_000, 75_000]);
  const undo = (useId: unknown) => w.admin(undoSettlement(w.deps, LORE, { useId }));
  assert.deepEqual([await undo(upgrade.useId), await undo(upgrade.useId)], [{ changed: true }, { changed: false }]); assert.equal((await w.standing()).cashOwedMinor, 45_000);
  assert.equal((await pay({ applicationId: "a", amountMinor: 5_000 })).changed, true); assert.equal((await undo("nothing")).error, "NotFoundError");
});

withWorld("a refund or a void after cash was paid out: no clawback, no longer of the 5, and a new payment gives no second reward; the reason stays out of the log", async w => {
  for (const [index, id] of ["a", "b", "c", "d", "e"].entries()) await w.friend(id, { applied: ago(20 - index), pay: ago(9 - index), split: "both" });
  await w.standing(); await w.admin(markCashPaid(w.deps, ADMIN, { applicationId: "a", amountMinor: 10_000, paidTo: [REF] }));
  const voided = (at: string | null) => w.database.prepare("UPDATE plan_payments SET rejected_at = ?1, voided_at = ?1 WHERE id = 'a-p2'").bind(at).run();
  await voided(iso(NOW));
  const after = await w.standing(); assert.deepEqual([after.period!.paid, after.earnedMinor, after.cashOwedMinor], [4, 50_000, 40_000]);
  await voided(null); assert.deepEqual([(await w.standing()).period!.paid, (await w.standing()).cashOwedMinor, await w.total("referral_rewards")], [5, 60_000, 5]);
  const remove = async (applicationId: string, reason = "Sam Secret was refunded") => w.admin(removeReferralReward(w.deps, ADMIN, await removalFor(w, applicationId, reason)));
  assert.equal((await remove("b", " ")).error, "ValidationError"); assert.deepEqual([await remove("a"), await remove("a"), await remove("b")], [{ changed: true }, { changed: false }, { changed: true }]);
  const removed = await w.standing(); assert.deepEqual([removed.period!.paid, removed.earnedMinor, removed.cashOwedMinor], [3, 40_000, 30_000], "a was paid and is kept, b is gone");
  assert.equal((await w.admin(confirmReferralReward(w.deps, ADMIN, { applicationId: "b", submissionId: "s-b" }))).error, "ConflictError");
  assert.ok(!JSON.stringify((await w.database.prepare("SELECT metadata_json FROM audit_events").all()).results).includes("Secret"));
});

withWorld("credit: used in steps, the oldest first; two clicks use it once; the free window is used once and closes the five", async w => {
  for (const [index, id] of ["a", "b", "c", "d"].entries()) await w.friend(id, { applied: ago(20 - index), pay: ago(9 - index), two: true });
  const use = (amountMinor: number, creditMinor: number) => w.admin(markCreditUsed(w.deps, ADMIN, { accountId: REF, amountMinor, creditMinor }));
  assert.equal((await w.standing()).creditMinor, 60_000);
  const both = await Promise.all([use(20_000, 60_000), use(20_000, 60_000)]);
  assert.deepEqual(both.map(answer => answer.error ?? answer.changed).sort(), ["ConflictError", true].sort()); assert.equal((await w.standing()).creditMinor, 40_000);
  assert.deepEqual((await w.database.prepare("SELECT application_id AS a, amount_minor AS m FROM referral_settlements ORDER BY rowid").all()).results, [{ a: "a", m: 15_000 }, { a: "b", m: 5_000 }]);
  assert.equal((await use(50_000, 40_000)).error, "ValidationError");
  await w.admin(undoSettlement(w.deps, ADMIN, { useId: both.find(answer => answer.changed)!.useId })); assert.equal((await w.standing()).creditMinor, 60_000);

  await w.friend("e", { applied: ago(4), pay: ago(1), two: true });
  const window = () => w.admin(markFreeWindowUsed(w.deps, ADMIN, { applicationId: "a", priceMinor: 0 }));
  assert.equal((await w.standing()).windows[0].state, "open"); assert.equal((await use(10_000, 60_000)).error, "ConflictError", "the window took the place of the credit");
  const used = await window(); assert.equal(used.changed, true); assert.equal((await window()).changed, false);
  await w.admin(removeReferralReward(w.deps, ADMIN, await removalFor(w, "e", "Refunded")));
  assert.deepEqual([(await w.standing()).creditMinor, (await w.standing()).windows.map(item => item.state)], [0, ["used"]], "a used window is only recorded");
  await w.admin(undoSettlement(w.deps, ADMIN, { useId: used.useId })); assert.deepEqual([(await w.standing()).creditMinor, (await w.standing()).windows.length], [60_000, 0]);
}, "completed");

withWorld("only an active admin records anything; the database itself refuses a second payout", async w => {
  await w.friend("a"); await w.standing();
  const actions = (who: Parameters<typeof markCashPaid>[1]) => [recordUpgradePayment(w.deps, who, { applicationId: "a", submissionId: "s-a", amountMinor: 1, paidOn: TODAY }), confirmReferralReward(w.deps, who, { applicationId: "a", submissionId: "s-a" }), removeReferralReward(w.deps, who, { applicationId: "a", submissionId: "s-a", reason: "x", removal: { goes: [], comes: [], stays: [] } }),
    markCashPaid(w.deps, who, { applicationId: "a", amountMinor: 10_000, paidTo: [REF] }), markCreditUsed(w.deps, who, { accountId: REF, amountMinor: 1, creditMinor: 1 }), markFreeWindowUsed(w.deps, who, { applicationId: "a", priceMinor: 0 }), undoUpgradePayment(w.deps, who, { paymentId: "x" }), undoSettlement(w.deps, who, { useId: "x" })];
  for (const who of [null, { ...ADMIN, status: "disabled" }]) for (const action of actions(who)) assert.equal((await w.admin(action)).error, "UnauthorizedError");
  for (const who of ["closer", "staff", "player", "parent"].map(role => ({ ...ADMIN, role })).concat({ ...ADMIN, mustChangePassword: true })) for (const action of actions(who)) assert.equal((await w.admin(action)).error, "ForbiddenError");
  assert.equal(await w.total("referral_settlements") + await w.total("membership_upgrade_payments"), 0);
  await w.admin(markCashPaid(w.deps, ADMIN, { applicationId: "a", amountMinor: 10_000, paidTo: [REF] }));
  await assert.rejects(w.database.prepare("INSERT INTO referral_settlements(id, use_id, referrer_account_id, application_id, part, kind, amount_minor, payee, settled_at, settled_by) VALUES ('x', 'x', 'referrer', 'a', 'base', 'cash', 10000, 'player', 't', 'x')").run(), /UNIQUE/);
});

/* ---------- The card and privacy ---------- */

const card = async (w: World, audience: "player" | "guardian" | "adult_child" = "player") => {
  const progress = await ownReferralProgress(w.database, REF, w.now(), "UTC");
  return { progress, html: renderToStaticMarkup(createElement(ReferralCard, { link: { url: "https://portal.test/r/abcdefghjk", audience }, progress, playerName: "Rita Referrer" })) };
};
withWorld("AC12 to AC14: the card shows 2 of 5, the days left and the amount; a completed player's price appears only when they have one, and only their own", async w => {
  await w.friend("samsecret"); await w.friend("b", { two: true });
  const talk = await card(w);
  for (const text of ["2 of 5", "Referrals paid", "Days left out of 90", ">70<", "€250", "Amount earned", "€250 off the next window", "13/11/2027"]) assert.ok(talk.html.includes(text), text);
  assert.ok(!("price" in talk.progress) && !talk.html.includes("1,200") && !talk.html.includes("Next window price"), "not placed and no offer: no price");
  assert.deepEqual((talk.html + JSON.stringify(talk.progress)).match(/samsecret|.{12}\bs-b.{8}/gi), null, "nothing about a friend");
  await w.database.prepare("INSERT INTO player_next_window(account_id, placed, updated_at, updated_by) VALUES (?, 'placed', 't', 'x')").bind(REF).run();
  const placed = await card(w); assert.deepEqual(placed.progress.price, { now: "€950", before: "€1,200" }); assert.ok(placed.html.includes("<strong>€950</strong> instead of €1,200"));
  await w.database.prepare("UPDATE player_next_window SET price_minor = 20000").run(); assert.deepEqual((await card(w)).progress.price, { now: "Free", before: "€200" });
  // A brother on the same family contact: neither the price nor the credit is his.
  await w.database.batch([
    w.database.prepare("INSERT INTO account(id, name, email, role, status, emailVerified) VALUES ('brother', 'B', 'brother@example.test', 'player', 'active', 1)"),
    w.database.prepare("INSERT INTO onboarding_submissions(id, created_at, submitted_at, updated_at, player_email, answers_json, files_json, status, version, submitted_by_email, player_account_id, ghl_contact_id, flow_version) VALUES ('sb', ?1, ?1, ?1, 'brother@example.test', '{}', '[]', 'approved', 1, 'x', 'brother', 'c-ref', 1)").bind(OLD),
  ]);
  const brother = await ownReferralProgress(w.database, "brother", NOW); assert.deepEqual([brother.earned, brother.paid, "price" in brother], ["€0", 0, false]);
}, "completed");

withWorld("AC15: under 18 the player gets no card, the guardian does; the cash is the parent's, also after the player turns 18", async w => {
  await w.database.batch([w.database.prepare("INSERT INTO account(id, name, email, role, status, emailVerified) VALUES ('mum', 'Mum', 'mum@example.test', 'parent', 'active', 1)"), w.database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES ('mum', ?)").bind(REF)]);
  await w.friend("a");
  const link = (actorId?: string) => referralLink({ database: w.database, baseUrl: ORIGIN, today: TODAY, now: iso(NOW) }, { id: REF, actorId });
  assert.equal(await link(), null); assert.equal((await link("mum"))?.audience, "guardian");
  const { html } = await card(w, "guardian"); assert.ok(html.includes("We still owe you €100"));
  assert.equal((await w.rows())[0].payee, "parent"); w.tick(30 * DAY); assert.equal((await w.standing()).lines[0].payee, "parent");
}, "active", { born: "2008-12-01" });

withWorld("privacy: the export has the player's rewards and no friend; anonymising either person keeps the amounts and drops the admin's words", async w => {
  await w.friend("samsecret"); await w.friend("b"); await w.standing();
  await w.admin(markCashPaid(w.deps, ADMIN, { applicationId: "samsecret", amountMinor: 10_000, paidTo: [REF] })); await w.admin(removeReferralReward(w.deps, ADMIN, await removalFor(w, "b", "Bea Secret was refunded")));
  const data = await exportPlayerData(w.database, REF, NOW), text = JSON.stringify(data!.referralRewards);
  const { rewards, settlements } = data!.referralRewards as { rewards: Record<string, unknown>[]; settlements: Record<string, unknown>[] };
  assert.deepEqual([rewards.length, rewards[0].amountMinor, settlements.length, settlements[0].kind], [2, 10_000, 1, "cash"]); assert.ok(!/secret|"b"|s-b/i.test(text), text);
  await w.database.prepare("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES ('d', ?, 'open', ?)").bind(REF, iso(NOW)).run();
  await quietly(() => anonymisePlayer({ database: w.database, files: w.files, now: () => NOW }, "d", ADMIN));
  assert.equal(await w.database.prepare("SELECT removed_reason FROM referral_rewards WHERE application_id = 'b'").first("removed_reason"), "(removed)");
  assert.deepEqual([(await w.standing()).earnedMinor, (await w.rows()).map(row => row.kind)], [10_000, ["cash", "cash"]], "what was earned and paid stays on record");
});

/* ---------- Risk review of PR #807 ---------- */

withWorld("review 1: a last instalment with no money of its own earns nothing, also when its short payment is accepted at €0", async w => {
  await w.seeded("funds_received_split");
  assert.equal((await w.pay("funds_received_split", "500.00", 2)).status, 200);
  const short = await w.database.prepare("SELECT id FROM plan_payments WHERE submission_id = ? AND seq = 2 AND amount_minor = 50000").bind(seedSubmissionId("funds_received_split")).first<string>("id");
  assert.equal((await w.act("funds_received_split", { action: "void_payment", paymentId: short, reason: "Bounced" })).status, 200);
  const accepted = await w.task("funds_received_split", "short_payment", { action: "override", reason: "Agreed" }); assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  assert.equal((await w.standing()).earnedMinor, 0); assert.equal(await w.total("referral_rewards"), 0);
});

withWorld("second review 1: on a Custom plan every instalment needs live money of its own; a second one accepted at €0, or still waiting for its EUR amount, earns nothing with the third", async w => {
  const id = seedSubmissionId("funds_received_split"), schedule = [{ amountMinor: 125_000, dueOn: "2026-10-25" }, { amountMinor: 60_000, dueOn: "2026-11-25" }, { amountMinor: 65_000, dueOn: "2026-12-25" }];
  await w.seeded("funds_received_split");
  await w.database.prepare("UPDATE payment_plans SET split_custom = 1, split_approved_at = activated_at, schedule_json = ?, next_due_minor = 60000 WHERE submission_id = ?").bind(JSON.stringify(schedule), id).run();
  assert.equal((await w.pay("funds_received_split", "300.00", 2)).status, 200);
  const short = await w.database.prepare("SELECT id FROM plan_payments WHERE submission_id = ? AND seq = 2").bind(id).first<string>("id");
  assert.equal((await w.act("funds_received_split", { action: "void_payment", paymentId: short, reason: "Bounced" })).status, 200);
  assert.equal((await w.task("funds_received_split", "short_payment", { action: "override", reason: "Agreed" })).status, 200);
  assert.equal((await w.pay("funds_received_split", "650.00", 3)).status, 200);
  assert.equal((await w.standing()).earnedMinor, 0); assert.equal(await w.total("referral_rewards"), 0, "the second has no money");
  await w.database.prepare("UPDATE plan_payments SET rejected_at = NULL, voided_at = NULL WHERE id = ?").bind(short).run();
  await w.database.prepare("INSERT INTO payment_tasks(id, kind, submission_id, seq, currency, amount_minor, status, created_at) VALUES ('wait', 'convert', ?, 2, 'USD', 30000, 'open', ?)").bind(id, iso(NOW)).run();
  await w.standing(); assert.equal(await w.total("referral_rewards"), 0, "a part of the second waits for its EUR amount");
  await w.database.prepare("UPDATE payment_tasks SET status = 'done' WHERE id = 'wait'").run();
  assert.equal((await w.standing()).earnedMinor, 10_000, "a short second with money of its own, accepted, is covered");
});

withWorld("review 2: the day is the first moment the money covers the plan, whatever the order it was entered in; a small extra transfer and a needless approval move nothing", async w => {
  await w.become("complete"); await w.database.prepare("UPDATE audit_events SET created_at = ? WHERE action = 'player.complete'").bind(ago(5)).run();
  const part = (id: string, seq: number, minor: number, at: string, recorded = at) => w.database.prepare("INSERT INTO plan_payments(id, submission_id, seq, method, amount_minor, received_on, recorded_at, created_at) VALUES (?, ?, ?, 'bank_transfer', ?, ?, ?, ?)").bind(`${id}-${minor}`, `s-${id}`, seq, minor, at.slice(0, 10), recorded, recorded).run();
  const event = (id: string, kind: string, detail: object) => w.database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, detail_json) VALUES (?, ?, ?, ?, ?)").bind(`${id}-${kind}`, `s-${id}`, ago(1), kind, JSON.stringify(detail)).run();
  await w.friend("full", { pay: ago(7) }); await part("full", 1, 5_000, ago(3), ago(8)); await event("full", "payment_overridden", { seq: 1 });
  await w.friend("split", { pay: ago(7), split: "both" }); await part("split", 2, 5_000, ago(3));
  await w.friend("near", { pay: ago(7) }); await w.database.prepare("UPDATE plan_payments SET amount_minor = 159000 WHERE id = 'near-p1'").run(); await part("near", 1, 500, ago(3)); await event("near", "fx_variance", { seq: 1, toleranceMinor: 1_500 });
  await w.friend("short", { pay: ago(7) }); await w.database.prepare("UPDATE plan_payments SET amount_minor = 100000 WHERE id = 'short-p1'").run(); await event("short", "payment_overridden", { seq: 1 });
  await w.friend("first", { pay: ago(7), split: "both" }); await w.database.prepare("UPDATE plan_payments SET received_on = ?1, recorded_at = ?2 WHERE id = 'first-p1'").bind(ago(4).slice(0, 10), ago(4)).run();
  await w.standing();
  assert.deepEqual((await w.rows()).map(row => [row.application_id, row.paid_at, row.kind]),
    [["first", ago(4), "credit"], ["full", ago(7), "cash"], ["near", ago(7), "cash"], ["short", ago(1), "credit"], ["split", ago(7), "cash"]], "short: only with the approval. first: not before its first instalment");
});

const FIVE = ["a", "b", "c", "d", "e"], bonusOf = (standing: Awaited<ReturnType<World["standing"]>>) => standing.lines.filter(line => line.part === "bonus");
const addFive = async (w: World, more: FriendInput = {}) => { for (const [index, id] of FIVE.entries()) await w.friend(id, { applied: ago(20 - index), pay: ago(9 - index), ...more }); };
const voidPart = (database: D1Database, id: string) => database.prepare("UPDATE plan_payments SET rejected_at = ?1, voided_at = ?1 WHERE id = ?2").bind(iso(NOW), id).run();

withWorld("review 3: the fifth friend's paid-out reward stays, but paying again after the 90 days does not open the €200", async w => {
  await addFive(w, { split: "both" }); assert.equal(bonusOf(await w.standing()).length, 1);
  await w.admin(markCashPaid(w.deps, ADMIN, { applicationId: "e", amountMinor: 10_000, paidTo: [REF] })); await voidPart(w.database, "e-p2"); w.tick(80 * DAY);
  const late = iso(w.now()); await w.database.prepare("INSERT INTO plan_payments(id, submission_id, seq, method, amount_minor, received_on, recorded_at, created_at) VALUES ('e-p3', 's-e', 2, 'bank_transfer', 80000, ?, ?, ?)").bind(late.slice(0, 10), late, late).run();
  const after = await w.standing(); assert.equal(bonusOf(after).length, 0); assert.deepEqual([after.earnedMinor, after.cashOwedMinor], [50_000, 40_000]);
  assert.equal((await w.rows()).find(row => row.application_id === "e")!.paid_at, ago(5), "the money keeps its day");
});

/** A database that runs `change` once, just before its `position`th batch. */
const interrupted = (database: D1Database, position: number, change: () => Promise<unknown>) => {
  let batches = 0; const seen = () => batches;
  return { seen, database: { prepare: (sql: string) => database.prepare(sql), batch: async (statements: D1PreparedStatement[]) => { batches += 1; if (batches === position) await change(); return database.batch(statements); } } as unknown as D1Database };
};
for (const [status, name, action] of [
  ["active", "cash", (deps: World["deps"]) => markCashPaid(deps, ADMIN, { applicationId: "e", amountMinor: 10_000, paidTo: [REF] })],
  ["completed", "the free window", (deps: World["deps"]) => markFreeWindowUsed(deps, ADMIN, { applicationId: "a", priceMinor: 0 })],
] as const) withWorld(`review 4: ${name} is refused when the payment is voided at any moment before it is written`, async w => {
  await addFive(w, { split: "both" }); await w.standing();
  const count = 4;
  for (let position = 1; position < count; position += 1) {
    const cut = interrupted(w.database, position, () => voidPart(w.database, "e-p2"));
    assert.equal((await w.admin(action({ ...w.deps, database: cut.database }))).error, "ConflictError", `void before batch ${position}`);
    assert.ok(cut.seen() >= position, "the void did happen"); assert.equal(await w.total("referral_settlements"), 0);
    await w.database.prepare("UPDATE plan_payments SET rejected_at = NULL, voided_at = NULL WHERE id = 'e-p2'").run();
  }
  const whole = interrupted(w.database, 0, async () => undefined); assert.equal((await w.admin(action({ ...w.deps, database: whole.database }))).changed, true);
  assert.equal(whole.seen(), count - 1, "every batch was tried: the last one is the write");
}, status);

withWorld("review 4: an upgrade recorded after the read refuses the write too", async w => {
  await w.friend("a"); await w.standing();
  const cut = interrupted(w.database, 3, () => w.admin(recordUpgradePayment(w.deps, LORE, { applicationId: "a", submissionId: "s-a", amountMinor: 90_000, paidOn: TODAY, isFullAmount: true })));
  assert.equal((await w.admin(markCashPaid({ ...w.deps, database: cut.database }, ADMIN, { applicationId: "a", amountMinor: 10_000, paidTo: [REF] }))).error, "ConflictError"); assert.equal(await w.total("membership_upgrade_payments"), 1);
});

withWorld("second review 2: credit is refused when the fifth friend's payment, its EUR amount or its acceptance lands after the read, although that plan has no reward yet; with no change in between it is written", async w => {
  for (const id of FIVE.slice(0, 4)) await w.friend(id);
  await w.friend("e", { split: "first" }); await w.database.prepare("UPDATE onboarding_submissions SET status = 'proof_uploaded' WHERE id = 's-e'").run();
  await w.database.batch([
    w.database.prepare("INSERT INTO plan_payments(id, submission_id, seq, file_key, uploaded_at, created_at) VALUES ('e-proof', 's-e', 2, 'k', ?1, ?1)").bind(ago(1)),
    w.database.prepare("INSERT INTO payment_tasks(id, kind, submission_id, seq, currency, amount_minor, status, created_at) VALUES ('wait', 'convert', 's-e', 2, 'USD', 80000, 'open', ?1)").bind(ago(1)),
  ]);
  const set = (sql: string, ...binds: unknown[]) => w.database.prepare(sql).bind(...binds).run(), last = async () => { const cut = interrupted(w.database, 0, async () => undefined); await readReferralStanding(cut.database, REF, w.now()); return cut.seen() + 1; };
  const use = (database: D1Database, amountMinor = 40_000) => w.admin(markCreditUsed({ ...w.deps, database }, ADMIN, { accountId: REF, amountMinor, creditMinor: 40_000 }));
  await w.standing(); assert.equal((await w.standing()).version, (await w.standing()).version, "two reads with no change in between");
  // Each is one step of the way to the fifth friend's payment in full. None of them adds a payment row, and the plan has no reward row.
  const steps: [string, () => Promise<unknown>][] = [
    ["Funds received is ticked", () => set("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = 's-e'")],
    ["the next instalment opens", () => set("UPDATE payment_plans SET next_seq = 3 WHERE submission_id = 's-e'")],
    ["and closes again", () => set("UPDATE payment_plans SET next_seq = 2 WHERE submission_id = 's-e'")],
    ["the uploaded proof is recorded", () => set("UPDATE plan_payments SET amount_minor = 70000, received_on = ?, recorded_at = ? WHERE id = 'e-proof'", TODAY, iso(NOW))],
    ["its EUR amount is entered", () => set("UPDATE plan_payments SET amount_minor = 75000 WHERE id = 'e-proof'")],
    ["the short payment is accepted", () => set("UPDATE payment_plans SET next_due_allowance_minor = 5000 WHERE submission_id = 's-e'")],
    ["the amount due is changed", () => set("UPDATE payment_plans SET next_due_minor = 75000 WHERE submission_id = 's-e'")],
  ];
  for (const [name, change] of steps) {
    const position = await last(), cut = interrupted(w.database, position, change);
    assert.equal((await use(cut.database)).error, "ConflictError", name); assert.ok(cut.seen() >= position, "the change did happen"); assert.equal(await w.total("referral_settlements"), 0, name);
  }
  const position = await last(), closing = interrupted(w.database, position, () => set("UPDATE payment_tasks SET status = 'done' WHERE id = 'wait'"));
  assert.equal((await use(closing.database)).error, "ConflictError", "the wait for its EUR amount ends: now the plan is paid in full");
  assert.equal(openWindow(await w.standing())?.replaces.length, 5, "and the free window takes the credit"); assert.equal((await use(w.database)).error, "ConflictError");
  await set("UPDATE plan_payments SET rejected_at = ?1, voided_at = ?1 WHERE id = 'e-proof'", iso(NOW));
  assert.equal((await use(w.database)).changed, true, "nothing changed after the read, so it is not refused for ever");
}, "completed");

withWorld("second review 2: a payment of somebody who is not this referrer's friend refuses nothing", async w => {
  await w.friend("a"); await w.standing(); await w.friend("stranger", { submission: false, pay: null });
  const cut = interrupted(w.database, 3, () => w.database.prepare("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = 's-stranger'").run());
  assert.equal((await w.admin(markCashPaid({ ...w.deps, database: cut.database }, ADMIN, { applicationId: "a", amountMinor: 10_000, paidTo: [REF] }))).changed, true); assert.ok(cut.seen() >= 3);
});

const liveUpgrade = async (w: World) => (await w.database.prepare("SELECT id FROM membership_upgrade_payments WHERE undone_at IS NULL").first<string>("id"))!;

withWorld("review 5 and 6: with €400 of the credit used, the free window costs €400, on the card and in the record; an upgrade after it was used earns €50", async w => {
  await addFive(w, { two: true }); await w.database.prepare("UPDATE onboarding_submissions SET status = 'awaiting_payment' WHERE id = 's-e'").run();
  await w.database.prepare("UPDATE payment_plans SET package = 'one_window' WHERE submission_id IN ('s-a', 's-b')").run(); await w.standing();
  await w.admin(recordUpgradePayment(w.deps, ADMIN, { applicationId: "a", submissionId: "s-a", amountMinor: 90_000, paidOn: TODAY, isFullAmount: true }));
  assert.equal((await w.standing()).creditMinor, 55_000);
  assert.equal((await w.admin(markCreditUsed(w.deps, ADMIN, { accountId: REF, amountMinor: 40_000, creditMinor: 55_000 }))).changed, true);
  await w.database.batch([w.database.prepare("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = 's-e'"), w.database.prepare("INSERT INTO player_next_window(account_id, placed, updated_at, updated_by) VALUES (?, 'placed', 't', 'x')").bind(REF)]);
  const { progress, html } = await card(w);
  assert.deepEqual([progress.price, progress.earned], [{ now: "€400", before: "€1,200" }, "Free window"]); assert.ok(html.includes(", except €400 of this credit that was already used."));
  const use = (priceMinor: number) => w.admin(markFreeWindowUsed(w.deps, ADMIN, { applicationId: "a", priceMinor }));
  assert.deepEqual([(await use(0)).error, (await use(0)).message], ["ConflictError", "The player already used credit from these friends, so this window costs €400."]);
  assert.equal((await use(40_000)).changed, true);
  assert.equal(JSON.parse((await w.database.prepare("SELECT metadata_json FROM audit_events WHERE action = 'referral.window_used'").first<string>("metadata_json"))!).priceMinor, 40_000);
  assert.equal((await w.standing()).creditMinor, 0, "the upgrade that was there is closed with the window");
  await w.admin(recordUpgradePayment(w.deps, ADMIN, { applicationId: "b", submissionId: "s-b", amountMinor: 90_000, paidOn: TODAY, isFullAmount: true }));
  assert.equal((await w.standing()).creditMinor, 5_000); assert.deepEqual((await card(w)).progress.price, { now: "€1,150", before: "€1,200" });
}, "completed");

withWorld("second review 3 and 4: with more credit used than their price, the free window costs their price; a used upgrade credit whose record was undone is part of that window, not of the amount earned", async w => {
  await addFive(w);
  await w.database.prepare("UPDATE onboarding_submissions SET status = 'awaiting_payment' WHERE id = 's-e'").run(); await w.standing();
  await w.admin(recordUpgradePayment(w.deps, ADMIN, { applicationId: "a", submissionId: "s-a", amountMinor: 90_000, paidOn: TODAY, isFullAmount: true }));
  assert.equal((await w.admin(markCreditUsed(w.deps, ADMIN, { accountId: REF, amountMinor: 45_000, creditMinor: 45_000 }))).changed, true);
  await w.admin(undoUpgradePayment(w.deps, ADMIN, { paymentId: await liveUpgrade(w) })); assert.equal((await w.standing()).earnedMinor, 45_000, "no window yet: the credit they used stays earned");
  await w.database.batch([w.database.prepare("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = 's-e'"), w.database.prepare("INSERT INTO player_next_window(account_id, placed, price_minor, updated_at, updated_by) VALUES (?, 'placed', 30000, 't', 'x')").bind(REF)]);
  const { progress } = await card(w), before = await w.standing();
  assert.deepEqual([progress.price, progress.freeExcept, progress.earned], [{ now: "€300" }, "€300", "Free window"]);
  assert.deepEqual([openWindow(before)!.creditUsedMinor, before.earnedMinor], [45_000, 0]);
  const use = (priceMinor: number) => w.admin(markFreeWindowUsed(w.deps, ADMIN, { applicationId: "a", priceMinor }));
  assert.equal((await use(45_000)).message, "The player already used credit from these friends, so this window costs €300."); assert.equal((await use(30_000)).changed, true);
  assert.equal((await w.standing()).earnedMinor, 0, "the same after the window is used");
}, "completed");

withWorld("review 7: a paid upgrade needs a first window paid in full and the whole price; a mistake is undone, with no clawback", async w => {
  await w.friend("half", { split: "first" }); await w.friend("a"); await w.standing();
  const record = (submissionId: string, amountMinor: number, more: object = {}) => w.admin(recordUpgradePayment(w.deps, ADMIN, { applicationId: submissionId.slice(2), submissionId, amountMinor, paidOn: TODAY, ...more })), undo = async (paymentId?: string) => w.admin(undoUpgradePayment(w.deps, LORE, { paymentId: paymentId ?? await liveUpgrade(w) }));
  assert.equal((await record("s-half", 90_000, { isFullAmount: true })).error, "ConflictError");
  assert.match(String((await record("s-a", 90_000)).message), /does not know the upgrade price/); assert.equal((await undo("nobody")).error, "NotFoundError");
  await w.database.prepare("INSERT INTO membership_upgrade_requests(submission_id, requested_at, requested_by, price_minor, currency) VALUES ('s-a', ?, 'x', 90000, 'EUR')").bind(ago(2)).run();
  assert.deepEqual([(await record("s-a", 30_000, { isFullAmount: true })).error, (await record("s-a", 30_000)).message], ["ValidationError", "The upgrade costs €900. Record it when it is paid in full."]);
  assert.equal((await record("s-a", 90_000)).changed, true); assert.equal((await w.standing()).cashOwedMinor, 15_000);
  const handled = () => w.database.prepare("SELECT handled_at FROM membership_upgrade_requests").first("handled_at"); assert.ok(await handled());
  const first = await liveUpgrade(w); assert.deepEqual([await undo(first), (await undo(first)).error], [{ changed: true }, "ConflictError"]); assert.equal((await w.standing()).earnedMinor, 10_000); assert.equal(await handled(), null, "the request is open again");
  assert.equal((await record("s-a", 90_000)).changed, true, "it can be recorded again");
  await w.admin(markCashPaid(w.deps, ADMIN, { applicationId: "a", amountMinor: 15_000, paidTo: [REF] })); await undo();
  const kept = await w.standing(); assert.deepEqual([kept.earnedMinor, kept.cashOwedMinor], [15_000, 0]);
  assert.deepEqual((await w.database.prepare("SELECT kind, actor_user_id AS who FROM plan_events WHERE kind LIKE 'membership_upgrade_%' ORDER BY rowid").all()).results,
    [["paid", "jaden"], ["undone", "lore"], ["paid", "jaden"], ["undone", "lore"]].map(([kind, who]) => ({ kind: `membership_upgrade_${kind}`, who })));
});

withWorld("review 8: the export of a player under 18 has one line for the guardian and no reward; their own paid upgrade stays; at 18 it has the rewards", async w => {
  await w.friend("a"); await w.standing(); await w.admin(markCashPaid(w.deps, ADMIN, { applicationId: "a", amountMinor: 10_000, paidTo: [REF] }));
  await w.database.batch([w.database.prepare("UPDATE onboarding_submissions SET player_account_id = ? WHERE id = 's-a'").bind(REF), w.database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = 'c-ref' WHERE id = 's-a'"),
    w.database.prepare("INSERT INTO membership_upgrade_payments(id, submission_id, amount_minor, paid_on, recorded_at, recorded_by) VALUES ('u', 's-a', 90000, ?1, ?1, 'x')").bind(TODAY)]);
  const read = async (now: number) => (await exportPlayerData(w.database, REF, now))!.referralRewards as Record<string, unknown>;
  assert.deepEqual(await read(NOW), { note: "Some records are shown to your parent or guardian. Ask the team for them.", upgradePayments: [{ amountMinor: 90_000, paidOn: TODAY, undoneAt: null }] });
  assert.equal(((await read(NOW + 30 * DAY)).rewards as unknown[]).length, 1);
}, "active", { born: "2008-12-01" });

withWorld("review 9: the export leaves out a reward that waits for an admin", async w => {
  await w.friend("own", { email: "friend@example.test", contactId: "c-family", pay: null }); await w.friend("brother", { email: "brother@example.test", contactId: "c-family", submission: false }); await w.standing();
  const rewards = async () => ((await exportPlayerData(w.database, REF, NOW))!.referralRewards as { rewards: unknown[] }).rewards;
  assert.deepEqual([await w.total("referral_rewards"), await rewards()], [1, []]);
  await w.admin(confirmReferralReward(w.deps, ADMIN, { applicationId: "own", submissionId: "s-brother" })); assert.equal((await rewards()).length, 1);
});

withWorld("review 10: the card names who the ledger owes, in the words of who looks", async w => {
  await w.friend("a"); await w.standing(); w.tick(30 * DAY); await w.friend("b", { pay: iso(w.now() - DAY), two: true });
  assert.deepEqual((await w.rows()).map(row => row.payee), ["parent"]);
  const [own, adultChild] = [await card(w), await card(w, "adult_child")];
  assert.deepEqual(own.progress.cash, [{ payee: "player", total: "€150", owed: "€150" }, { payee: "parent", total: "€100", owed: "€100" }]);
  for (const text of ["We still owe you €150.", "We still owe your parent or guardian €100."]) assert.ok(own.html.includes(text), text);
  for (const text of ["We still owe Rita €150.", "We still owe you €100."]) assert.ok(adultChild.html.includes(text), text);
}, "active", { born: "2008-12-01" });

withWorld("change 11: the next window card and the message show the referral card's price; without a readable reward they are as in #794", async w => {
  await w.friend("a"); await w.friend("b"); await w.database.prepare("INSERT INTO player_next_window(account_id, placed, updated_at, updated_by) VALUES (?, 'placed', 't', 'x')").bind(REF).run();
  const { price } = (await card(w)).progress, player = { id: REF, name: "Rita Referrer" }, before = nextWindowCard((await ownNextWindow(w.database, REF))!), message = async (credit?: typeof price) => (await nextWindowStart(w.database, player, [], credit)).prefill;
  const home = (nextWindow: typeof before) => renderToStaticMarkup(createElement(PaidHomeView, { home: { greeting: "Good morning", name: "RITA", status: null, unpaidLine: null, oneThing: null, window: null, opportunities: null, result: null, nextWindow } as never }));
  assert.equal(price!.now, "€1,000"); assert.ok(home(cardWithCredit(before, price)).includes("Your next window: €1,000")); assert.match(await message(price), /^Price: €1,000 \(€1,200 before referral credit\)$/m);
  assert.deepEqual(cardWithCredit(before, undefined), before); assert.ok(home(before).includes("Your next window: €1,200")); assert.match(await message(), /^Price: €1,200$/m);
  await w.database.prepare("UPDATE player_next_window SET placed = 'not_placed'").run();
  const none = (await card(w)).progress.price; assert.equal(none, undefined); assert.ok(!(await message(none)).includes("Price")); assert.ok(!("price" in cardWithCredit(nextWindowCard((await ownNextWindow(w.database, REF))!), { now: "Free" })));
}, "completed");

/* ---------- Nothing automatic ---------- */

withWorld("AC17: earning, confirming, paying out and using a reward write no payment, invoice, refund, message or mail", async w => {
  for (const [index, id] of ["a", "b", "c", "d", "e"].entries()) await w.friend(id, { applied: ago(20 - index), pay: ago(9 - index) });
  const tables = ["plan_payments", "payments", "plan_invoices", "payment_tasks", "notifications", "messages", "payment_links", "card_links", "scheduled_sends"], counts = async () => Promise.all(tables.map(w.total)), before = await counts();
  await w.standing(); await w.admin(markFreeWindowUsed(w.deps, ADMIN, { applicationId: "a", priceMinor: 0 })); await w.admin(recordUpgradePayment(w.deps, ADMIN, { applicationId: "a", submissionId: "s-a", amountMinor: 90_000, paidOn: TODAY, isFullAmount: true }));
  assert.deepEqual(await counts(), before); assert.deepEqual(w.mails, []);
  assert.equal(await w.total("referral_settlements"), 6);
}, "completed");

test("AC16: no old $100 or $150 reward is written anywhere in the repository", () => {
  const found = (() => { try { return execFileSync("git", ["grep", "-nIE", String.raw`(\$|USD ?|US\$)1[05]0([^0-9,.]|$)`, "--", ":/", ":!*.test.ts", ":!*.lock"], { encoding: "utf8", maxBuffer: 1 << 26 }); } catch { return ""; } })();
  assert.deepEqual(found.split("\n").filter(line => /refer|reward/i.test(line)), []);
});
