import assert from "node:assert/strict";
import test from "node:test";
import type { Mail } from "../src/lib/approval-notice";
import { addDays } from "../src/lib/payment-plan";
import { paymentScreen, planAction } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { runPaymentJobs } from "../src/server/payment-flow-jobs";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { paymentTaskAction } from "../src/server/payment-tasks";
import { secondPaymentWaiting } from "../src/server/second-payment";
import { balanceView } from "../src/server/shortlist";
import { decidePlayerVideo, seedVideoSql } from "../src/server/videos";
import { openPortalDb } from "./portal-db";

/*
 * Issue #758, end to end on local D1 with a recording mailer and a clock the test moves. The seeded Split player: first funds on 25 October 2026, the second payment of €1,250.00
 * open. `newPlan` marks the registration as made under the video rule; without it the plan is an older one.
 */
const ORIGIN = "https://portal.test", STATE = "funds_received_split" as const, SUB = seedSubmissionId(STATE), CONTACT = seedContactId(STATE), ACCOUNT = `seed-pay-${STATE}`;
const REVIEWER = { id: "lore", role: "admin", status: "active", mustChangePassword: false }, ADMIN = { id: "ad", role: "admin", status: "active", mustChangePassword: false };
const PLAYER = { id: ACCOUNT, role: "player", status: "active" }, ACTOR = { kind: "player" as const, id: ACCOUNT };
const START = "2026-11-18", at = (day: string) => Date.parse(`${day}T10:00:00Z`);
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
const post = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });

async function world(options: { newPlan?: boolean; agreedOn?: string; video?: "player_review" | "done" } = {}) {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('ad','Ada','ada@example.test','admin','active',1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('ed','Eddie','ed@example.test','staff','active',1)"),
  ]);
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(database, seedPlayerSql(STATE, { passwordHash: "hash", now: new Date(at(START)).toISOString(), offerExpiresOn: "2026-11-25" }));
  if (options.newPlan) await database.prepare("INSERT INTO payment_plan_extras(submission_id, second_due_after_video) VALUES (?, 1)").bind(SUB).run();
  if (options.agreedOn) await database.prepare("UPDATE payment_plans SET split_due_date = ? WHERE submission_id = ?").bind(options.agreedOn, SUB).run();
  if (options.video) await database.exec(seedVideoSql({ statuses: [options.video], contactId: CONTACT, suffix: "v", playerName: "Pay Split", editorId: "ed" }).replaceAll("\n", " "));
  let clock = at(START);
  const flow: FlowDeps = { database, files: opened.files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock };
  const setDay = (day: string) => { clock = at(day); };
  const jobs = () => quietly(() => runPaymentJobs(flow));
  /** Runs the job twice each day; answers the days a reminder email went to the payer. */
  const daily = async (from: string, to: string) => {
    const days: string[] = [];
    for (let day = from; day <= to; day = addDays(day, 1)) {
      setDay(day);
      const before = reminders().length;
      await jobs(); await jobs();
      const added = reminders().length - before;
      assert.ok(added <= 1, `${added} reminders on ${day}`);
      if (added) days.push(day);
    }
    return days;
  };
  const reminders = () => sent.filter(mail => mail.to === "payer@example.test" && /second FUTXPERFORM payment (is|was) due/.test(mail.subject));
  const approve = () => quietly(() => decidePlayerVideo(database, CONTACT, ACTOR, { decision: "approve" }, new Date(clock).toISOString()));
  const act = (body: unknown, user = REVIEWER) => quietly(() => planAction(post(`/api/approvals/${SUB}/plan`, body), flow, user, SUB));
  const screen = async () => (await paymentScreen(flow, PLAYER))!;
  const tasks = async () => (await database.prepare("SELECT id, kind, status, outcome FROM payment_tasks WHERE submission_id = ? ORDER BY created_at, rowid").bind(SUB).all<{ id: string; kind: string; status: string; outcome: string | null }>()).results;
  const extras = () => database.prepare("SELECT video_approved_at FROM payment_plan_extras WHERE submission_id = ?").bind(SUB).first<{ video_approved_at: string | null }>();
  const flagDetails = async () => (await database.prepare("SELECT details_json FROM admin_flags WHERE submission_id = ? AND kind = 'payment_28_days_overdue' AND resolved_at IS NULL").bind(SUB).first<{ details_json: string }>())?.details_json ?? null;
  return { ...opened, database, flow, sent, setDay, jobs, daily, reminders, approve, act, screen, tasks, extras, flagDetails };
}

test("AC1, AC2, AC3: no card before the video; the approval sets the date 7 days later, shows the card with the upload and starts the reminders without a YouTube link", async () => {
  const s = await world({ newPlan: true, video: "player_review" });
  try {
    const before = await s.screen();
    assert.equal(before.second, null);
    assert.equal(before.split?.secondText, "€1,250.00 due 7 days after you approve your highlight video");
    await s.jobs();
    assert.equal(s.reminders().length, 0);
    assert.equal(await secondPaymentWaiting(s.database, ACCOUNT, at(START)), false);
    assert.equal((await balanceView(s.flow, ACCOUNT)).canSet, false, "the player is not asked for a settle date either");

    await s.approve();
    const after = await s.screen();
    assert.equal(after.second?.dueText, "€1,250.00 due on 25/11/2026");
    assert.equal(after.second?.canUpload, true);
    assert.ok(after.second!.banks.length, "bank details");
    assert.equal(await secondPaymentWaiting(s.database, ACCOUNT, at(START)), true, "the payment step follows the YouTube link");
    assert.deepEqual(await s.daily("2026-11-18", "2026-11-21"), ["2026-11-21"]);
    assert.match(s.reminders()[0].subject, /is due 25\/11\/2026$/);
  } finally { await s.proxy.dispose(); }
});

test("AC4, AC5, AC6: every 3 days, paused by a waiting proof and by the switch, 10 at most, then one task to call the payer that moves into the 28-day overdue flag", async () => {
  const s = await world({ newPlan: true, video: "player_review" });
  try {
    await s.approve();
    assert.deepEqual(await s.daily("2026-11-19", "2026-11-24"), ["2026-11-21", "2026-11-24"]);

    await s.database.prepare("INSERT INTO plan_payments (id, submission_id, seq, uploaded_at, created_at) VALUES ('p2', ?, 2, ?, ?)").bind(SUB, "2026-11-25T08:00:00Z", "2026-11-25T08:00:00Z").run();
    assert.deepEqual(await s.daily("2026-11-25", "2026-11-28"), [], "a proof is waiting");
    assert.equal((await s.act({ action: "reject_proof", paymentId: "p2", reason: "The image cannot be read." })).status, 200);
    assert.deepEqual(await s.daily("2026-11-28", "2026-11-30"), ["2026-11-28"]);
    assert.match(s.reminders().at(-1)!.subject, /was due 25\/11\/2026$/);
    assert.equal((await s.screen()).second?.rejection, "The image cannot be read.");

    assert.equal((await s.act({ action: "second_reminders", on: false })).status, 200);
    assert.deepEqual(await s.daily("2026-12-01", "2026-12-03"), [], "turned off for this player");
    assert.equal((await s.act({ action: "second_reminders", on: false })).status, 409);
    assert.equal((await s.act({ action: "second_reminders", on: true })).status, 200);
    assert.deepEqual(await s.daily("2026-12-04", "2026-12-19"), ["2026-12-04", "2026-12-07", "2026-12-10", "2026-12-13", "2026-12-16"], "none 28 days after the first, 21 November");
    assert.deepEqual((await s.tasks()).map(task => [task.kind, task.status]), [["call_payer", "open"]]);
    // The program pauses 28 days after the due date: its flag takes the call with it.
    assert.deepEqual(await s.daily("2026-12-20", "2026-12-26"), []);
    assert.match((await s.flagDetails())!, /"next_step":"Call the payer"/);
    assert.deepEqual((await s.tasks()).map(task => [task.kind, task.status, task.outcome]), [["call_payer", "done", "flagged"]]);
  } finally { await s.proxy.dispose(); }
});

test("AC6: with the 28-day overdue flag already open, the call goes into it and no open task is added", async () => {
  const s = await world({ agreedOn: "2026-11-01", video: "player_review" });
  try {
    await s.approve();
    assert.deepEqual(await s.daily("2026-11-18", "2026-12-05"), ["2026-11-21", "2026-11-24", "2026-11-27"], "the program pauses on 29 November");
    assert.match((await s.flagDetails())!, /"next_step":"Call the payer"/);
    assert.deepEqual((await s.tasks()).map(task => [task.kind, task.status, task.outcome]), [["call_payer", "done", "flagged"]]);
  } finally { await s.proxy.dispose(); }
});

test("AC7: a video approved before this release gets no 3-day reminder, and new footage approved later does not start them", async () => {
  const s = await world({ agreedOn: "2026-11-30", video: "done" });
  try {
    await s.database.exec(seedVideoSql({ statuses: ["player_review"], contactId: CONTACT, suffix: "u", playerName: "Pay Split", editorId: "ed" }).replaceAll("\n", " "));
    await s.database.prepare("UPDATE player_videos SET is_update = 1, created_at = '2030-01-01T00:00:00Z' WHERE id = 'seed-u-player_review'").run();
    await s.approve();
    assert.equal((await s.extras())?.video_approved_at ?? null, null);
    assert.deepEqual(await s.daily("2026-11-18", "2026-12-12"), ["2026-11-23", "2026-11-29"], "only the 7-day and 1-day reminders of the agreed date");
  } finally { await s.proxy.dispose(); }
});

test("AC8: an agreed date stays through the approval and no 3-day reminder goes before it", async () => {
  const s = await world({ agreedOn: "2026-11-30", video: "player_review" });
  try {
    await s.approve();
    assert.ok((await s.extras())?.video_approved_at);
    assert.equal((await s.screen()).second?.dueText, "€1,250.00 due on 30/11/2026");
    assert.deepEqual(await s.daily("2026-11-18", "2026-12-06"), ["2026-11-23", "2026-11-29", "2026-12-03", "2026-12-06"]);
  } finally { await s.proxy.dispose(); }
});

test("AC10, AC11: 6 weeks with no video and no date opens one task; a funds reviewer sets the date with a reason, others cannot, and a later approval does not move it", async () => {
  const s = await world({ newPlan: true, video: "player_review" });
  try {
    assert.deepEqual(await s.daily("2026-12-01", "2026-12-08"), []);
    assert.deepEqual((await s.tasks()).map(task => [task.kind, task.status]), [["second_date", "open"]], "from 6 December, once");

    const set = { action: "set_second_date", date: "2026-12-20", reason: "Agreed with the payer on the phone" };
    assert.equal((await s.act(set, ADMIN)).status, 403);
    assert.equal((await s.act({ ...set, reason: " " })).status, 400);
    assert.equal((await s.act({ ...set, date: "2026-12-08" })).status, 400, "not today or earlier");
    assert.equal((await s.act(set)).status, 200);
    assert.deepEqual((await s.tasks()).map(task => [task.status, task.outcome]), [["done", "date_set"]]);
    const event = await s.database.prepare("SELECT detail_json, actor_user_id FROM plan_events WHERE submission_id = ? AND kind = 'second_date_set'").bind(SUB).first<{ detail_json: string; actor_user_id: string }>();
    assert.equal(event?.actor_user_id, "lore");
    assert.match(event!.detail_json, /Agreed with the payer on the phone/);
    const notice = await s.database.prepare("SELECT title, body FROM notifications WHERE account_id = ? AND kind = 'payment_due_date'").bind(ACCOUNT).first<{ title: string; body: string }>();
    assert.deepEqual(notice, { title: "Your second payment date is set", body: "Your second payment is due on 20/12/2026." });
    assert.equal((await s.screen()).second?.dueText, "€1,250.00 due on 20/12/2026", "the set date shows the card");

    s.setDay("2026-12-10");
    await s.approve();
    assert.equal((await s.screen()).second?.dueText, "€1,250.00 due on 20/12/2026");
    assert.deepEqual(await s.daily("2026-12-10", "2026-12-23"), ["2026-12-13", "2026-12-19", "2026-12-23"]);
  } finally { await s.proxy.dispose(); }
});

test("AC6, AC10: a balance paid closes the staff task and ends the reminders; a task staff closed is not opened again", async () => {
  const s = await world({ newPlan: true });
  try {
    s.setDay("2026-12-07");
    await s.jobs();
    assert.equal((await s.act({ action: "record_payment", seq: 2, method: "bank_transfer", amount: "1250.00", receivedOn: "2026-12-07" })).status, 200);
    await s.jobs();
    assert.deepEqual((await s.tasks()).map(task => [task.kind, task.status, task.outcome]), [["second_date", "done", "balance_paid"]]);
    assert.equal(s.reminders().length, 0);
  } finally { await s.proxy.dispose(); }
  const other = await world({ newPlan: true });
  try {
    other.setDay("2026-12-07");
    await other.jobs();
    const [task] = await other.tasks();
    const answer = await quietly(() => paymentTaskAction(post(`/api/payment-tasks/${task.id}`, { action: "resolve", reason: "Spoke to the payer." }), other.flow, REVIEWER, task.id));
    assert.equal(answer.status, 200);
    other.setDay("2026-12-08");
    await other.jobs();
    assert.deepEqual((await other.tasks()).map(row => [row.status, row.outcome]), [["done", "handled"]]);
  } finally { await other.proxy.dispose(); }
});
