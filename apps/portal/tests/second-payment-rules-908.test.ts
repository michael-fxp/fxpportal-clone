import assert from "node:assert/strict";
import test from "node:test";
import { secondDueOn } from "../src/lib/payment-plan";
import { processDeposit } from "../src/server/airwallex-deposits";
import { paymentFacts } from "../src/server/ghl-payment-writes";
import { requestLock } from "../src/server/opportunity-requests";
import { dueInput, letterSnapshot, loadPlan, planAction, setupParent } from "../src/server/payment-flow";
import { seedPlayerSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { paymentTaskAction } from "../src/server/payment-tasks";
import { ACCOUNT, OVERDUE_SUBJECT, REVIEWER, START, SUB, at, post, quietly, run, world } from "./second-payment-world";

/* Issue #908, the risk review of PR #918: a letter keeps the rule it was written under, and a payment FXP asks for is never early. The world's clock starts on 18 November 2026. */

type World = Awaited<ReturnType<typeof world>>;
const using = async (options: Parameters<typeof world>[0], work: (w: World) => Promise<void>) => { const w = await world(options); try { await work(w); } finally { await w.proxy.dispose(); } };
const portalDate = async (w: World, id: string = SUB) => secondDueOn(dueInput((await loadPlan(w.database, id))!));
const flags = async (w: World) => (await w.database.prepare("SELECT kind, json_extract(details_json, '$.was_due') AS due FROM admin_flags WHERE submission_id = ? ORDER BY created_at, rowid").bind(SUB).all<{ kind: string; due: string }>()).results.map(row => `${row.kind} ${row.due}`);
const lockReason = async (w: World, day: string) => (await requestLock({ database: w.database, zone: "UTC", now: () => at(day) } as Parameters<typeof requestLock>[0], ACCOUNT) as { reason?: string }).reason;
/** The exact second amount arrives with the plan's reference. */
const deposit = async (w: World) => {
  await w.database.prepare("INSERT INTO airwallex_deposits(deposit_id, event_id, state, amount_minor, currency, reference_text, received_at, updated_at) VALUES ('d-2', 'e-2', 'received', 125000, 'EUR', ?1, ?2, ?2)")
    .bind((await loadPlan(w.database, SUB))!.reference, `${START}T09:00:00Z`).run();
  return quietly(() => processDeposit(w.flow, "d-2"));
};
const unpaidSplit = async (w: World) => {
  await run(w.database, seedPlayerSql("awaiting_payment_split", { passwordHash: "hash", now: new Date(at(START)).toISOString(), offerExpiresOn: "2026-11-25" }));
  return seedSubmissionId("awaiting_payment_split");
};

/** The first payment on 15 November, so the second one is due on 27 December: far from its last 7 days. */
const RECENT = { newPlan: true, video: "player_review", fundsOn: "2026-11-15" } as const;
test("#908: a deposit the payment card asked for after the video approval is recorded", async () => {
  await using(RECENT, async w => {
    await w.approve();
    assert.ok((await w.screen()).second?.banks.length, "the card shows the bank details");
    assert.equal(await deposit(w), "recorded");
    assert.equal((await w.database.prepare("SELECT COUNT(*) AS n FROM payment_tasks WHERE submission_id = ?").bind(SUB).first<{ n: number }>())?.n, 0, "no staff task");
  });
  await using(RECENT, async w => {
    assert.equal((await w.screen()).second, null, "nobody asked for it yet");
    assert.equal(await deposit(w), "task", "an early deposit is still checked by a person");
    assert.deepEqual(await w.taskStates(), [["not_due", "open", null]]);
  });
  await using(RECENT, async w => {
    assert.equal((await w.act({ action: "set_second_date", date: "2027-01-20", reason: "Agreed" })).status, 200);
    assert.ok((await w.screen()).second, "a date staff set opens the card");
    assert.equal(await deposit(w), "recorded");
  });
});

test("#908: a 28-day letter keeps its date, reminders and single overdue flag", () => using({ oldRule: "older", fundsOn: "2026-12-01", fundsRecordedAt: "2026-12-01T09:00:00Z" }, async w => {
  assert.equal(await portalDate(w), "2026-12-29");
  assert.deepEqual(await w.daily("2026-12-21", "2027-01-14"), ["2026-12-22", "2026-12-28"]);
  assert.equal(await portalDate(w), "2026-12-29");
  assert.deepEqual(await flags(w), ["second_payment_overdue 29/12/2026"]);
  assert.deepEqual(w.sent.filter(mail => OVERDUE_SUBJECT.test(mail.subject)).map(mail => mail.to).sort(), ["pay-funds-received-split@example.test", "payer@example.test"]);
}));

test("#908: a first payment recorded late gives 7 days' notice", async () => {
  const LATE = { fundsOn: "2026-09-01", fundsRecordedAt: `${START}T09:00:00Z` };
  await using({ ...LATE, newPlan: true, video: "player_review" }, async w => {
    assert.equal(await portalDate(w), "2026-11-25");
    assert.deepEqual(await w.daily(START, "2026-11-25"), [START, "2026-11-24"]);
    assert.deepEqual(await flags(w), [], "not overdue, and no written end notice");
    assert.equal(await lockReason(w, START), "plan_not_paid", "the program is not paused");
    await w.daily("2026-11-26", "2026-11-26");
    assert.deepEqual(await flags(w), ["second_payment_overdue 25/11/2026"]);
  });
  await using({ ...LATE, oldRule: "video", video: "player_review" }, async w => {
    assert.equal(await portalDate(w), null, "the letter gives no date before the approval");
    await w.jobs(); await w.jobs();
    assert.deepEqual(await flags(w), []);
    assert.deepEqual(await w.taskStates(), [["second_date", "open", null]], "staff agree a date, asked once");
    await w.approve(); await w.jobs();
    assert.equal(await portalDate(w), "2026-11-25", "7 days after the approval");
    assert.deepEqual(await w.taskStates(), [["second_date", "done", "date_set"]]);
  });
});

test("#908: the queued GHL date is the portal's date under each rule", async () => {
  const rules = [[{ oldRule: "video" }, null], [{ oldRule: "older" }, "2026-11-14"], [{ newPlan: true }, "2026-11-28"]] as const;
  for (const [options, expected] of rules) await using(options, async w => {
    assert.deepEqual([paymentFacts((await loadPlan(w.database, SUB))!, 1, 125000, "2026-10-17").nextDueOn, await portalDate(w)], [expected, expected], JSON.stringify(options));
  });
  // A first payment that waited weeks for a person: the 6 weeks from the day it settled are over, so the 7 days' notice from Funds received decide, in GHL too.
  await using({}, async w => {
    const id = await unpaidSplit(w), plan = (await loadPlan(w.database, id))!;
    w.setDay("2027-01-10");
    await w.database.prepare("INSERT INTO airwallex_deposits(deposit_id, event_id, state, amount_minor, currency, reference_text, settled_at, received_at, updated_at) VALUES ('late', 'e-late', 'received', 125000, 'EUR', ?1, ?2, ?2, ?2)").bind(plan.reference, "2026-11-27T09:00:00Z").run();
    assert.equal(await quietly(() => processDeposit(w.flow, "late")), "task");
    const task = (await w.database.prepare("SELECT id FROM payment_tasks WHERE deposit_id = 'late'").first<{ id: string }>())!;
    assert.equal((await quietly(() => paymentTaskAction(post(`/api/payment-tasks/${task.id}`, { action: "convert", eurAmount: "1250.00" }), w.flow, REVIEWER, task.id))).status, 200);
    const queued = await w.database.prepare("SELECT json_extract(payload_json, '$.nextDueOn') AS due FROM ghl_payment_writes WHERE deposit_id = 'late'").first<{ due: string | null }>();
    await quietly(() => planAction(post(`/api/approvals/${id}/plan`, { action: "funds_received" }), w.flow, REVIEWER, id));
    assert.equal((await loadPlan(w.database, id))!.status, "funds_received");
    assert.deepEqual([queued?.due, await portalDate(w, id)], ["2027-01-17", "2027-01-17"]);
  });
});

test("#908: a parent invited later reads the frozen letter's rule", async () => {
  const cases = [["UPDATE payment_plan_extras SET second_due_six_weeks = NULL, second_due_after_video = 1 WHERE submission_id = ?", "due 7 days after you approve your highlight video"],
    ["UPDATE payment_plan_extras SET second_due_six_weeks = NULL WHERE submission_id = ?", "due 28 days after we receive your first payment"],
    ["UPDATE payment_plan_extras SET second_due_after_video = 1 WHERE submission_id = ?", "due within 6 weeks of your first payment"]] as const;
  for (const [sql, words] of cases) await using({}, async w => {
    const id = await unpaidSplit(w);
    await w.database.prepare(sql).bind(id).run();
    const frozen = await quietly(async () => letterSnapshot(w.flow, (await loadPlan(w.database, id))!, at(START)));
    await w.database.prepare("INSERT INTO scheduled_sends(key, sent_at, completed_at) VALUES (?, ?, ?)").bind(`activation:letter:${id}`, START, START).run();
    const invited = await quietly(() => setupParent({ ...w.flow, flowEnabled: async () => true }, id, "lore", { name: "Pat Parent", email: "new-parent@example.test", relationship: "parent" } as Parameters<typeof setupParent>[3]));
    assert.equal(invited.done, true);
    const mail = w.sent.find(item => item.to === "new-parent@example.test");
    assert.ok(frozen.priceLine.endsWith(`€1,250.00 ${words}.`), frozen.priceLine);
    assert.equal(/Second payment[^\n]*/.exec(mail?.text ?? "")?.[0], `Second payment: €1,250.00 ${words}`);
  });
});

test("#908: a deposit converted by hand counts from the day Airwallex settled it", () => using({}, async w => {
  const id = await unpaidSplit(w), plan = (await loadPlan(w.database, id))!;
  await w.database.prepare("UPDATE payment_plans SET offer_expires_on = '2027-01-20' WHERE submission_id = ?").bind(id).run();
  w.setDay("2027-01-05");
  await w.database.prepare("INSERT INTO airwallex_deposits(deposit_id, event_id, state, amount_minor, currency, reference_text, settled_at, received_at, updated_at) VALUES ('gbp', 'e-gbp', 'received', 107500, 'GBP', ?1, '2027-01-01T09:00:00Z', ?2, ?2)").bind(plan.reference, "2027-01-05T09:00:00Z").run();
  assert.equal(await quietly(() => processDeposit(w.flow, "gbp")), "task");
  const task = (await w.database.prepare("SELECT id, kind FROM payment_tasks WHERE deposit_id = 'gbp'").first<{ id: string; kind: string }>())!;
  assert.equal(task.kind, "convert");
  assert.equal((await quietly(() => paymentTaskAction(post(`/api/payment-tasks/${task.id}`, { action: "convert", eurAmount: "1250.00" }), w.flow, REVIEWER, task.id))).status, 200);
  const after = (await loadPlan(w.database, id))!;
  assert.deepEqual([after.status, after.first_funds_on, await portalDate(w, id)], ["funds_received", "2027-01-01", "2027-02-12"]);
  const queued = await w.database.prepare("SELECT json_extract(payload_json, '$.paidOn') AS paid, json_extract(payload_json, '$.nextDueOn') AS due FROM ghl_payment_writes WHERE deposit_id = 'gbp'").first<{ paid: string; due: string }>();
  assert.deepEqual(queued, { paid: "2027-01-01", due: "2027-02-12" });
}));

test("#908: a payment reminder names the days that are really left", async () => {
  const headlines = (w: World) => w.reminders().map(mail => /second payment is due (tomorrow|in \d+ days|on [\d/]+)\./.exec(mail.text)?.[1]);
  // The approval sets the date 7 days on, and the job first runs 5 days before it.
  await using({ oldRule: "video", fundsOn: "2026-12-01", video: "player_review" }, async w => {
    w.setDay("2026-12-30"); await w.approve();
    assert.equal(await portalDate(w), "2027-01-06");
    assert.deepEqual(await w.daily("2027-01-01", "2027-01-06"), ["2027-01-01", "2027-01-05"]);
    assert.deepEqual(headlines(w), ["in 5 days", "tomorrow"]);
  });
  await using({ newPlan: true, fundsOn: "2026-12-01" }, async w => {
    assert.deepEqual(await w.daily("2027-01-05", "2027-01-05"), ["2027-01-05"]);
    assert.deepEqual(headlines(w), ["in 7 days"]);
  });
  // One day left when the job first sees the date: the 1-day reminder alone.
  await using({ newPlan: true, fundsOn: "2026-11-15" }, async w => {
    assert.equal((await w.act({ action: "set_second_date", date: "2026-11-19", reason: "Agreed" })).status, 200);
    assert.deepEqual(await w.daily(START, "2026-11-19"), [START]);
    assert.deepEqual(headlines(w), ["tomorrow"]);
  });
});

test("#908: an open Call the payer task joins the 28 days overdue flag", () => using({ oldRule: "video", fundsOn: "2026-11-15", video: "player_review" }, async w => {
  w.setDay("2026-11-29"); await w.approve();
  const call = (id: string, day: string) => w.database.prepare("INSERT INTO payment_tasks(id, kind, submission_id, seq, due_minor, status, created_at) VALUES (?, 'call_payer', ?, 2, 125000, 'open', ?)").bind(id, SUB, `${day}T10:00:00Z`).run();
  await call("call-1", "2026-12-30");
  w.setDay("2027-01-02"); await w.jobs();
  assert.deepEqual([await w.taskStates(), await w.flagDetails()], [[["call_payer", "open", null]], null], "27 days late: the call still stands");
  w.setDay("2027-01-03"); await w.jobs();
  assert.deepEqual(await w.taskStates(), [["call_payer", "done", "flagged"]]);
  assert.match((await w.flagDetails())!, /"next_step":"Call the payer"/);
  // The flag was raised by an earlier run.
  await call("call-2", "2027-01-03"); await w.jobs();
  assert.deepEqual((await w.taskStates()).map(([, status, outcome]) => [status, outcome]), [["done", "flagged"], ["done", "flagged"]]);
}));
