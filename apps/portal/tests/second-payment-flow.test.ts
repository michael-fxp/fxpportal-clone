import assert from "node:assert/strict";
import test from "node:test";
import type { Mail } from "../src/lib/approval-notice";
import { addDays } from "../src/lib/payment-plan";
import { paymentScreen, planAction, planReview, requestDueDate } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { runPaymentJobs } from "../src/server/payment-flow-jobs";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { paymentTaskAction } from "../src/server/payment-tasks";
import { requestLock } from "../src/server/opportunity-requests";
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

async function world(options: { newPlan?: boolean; agreedOn?: string; video?: "player_review" | "done"; pick?: boolean; zone?: string; offerZone?: string } = {}) {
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
  if (options.pick) await database.prepare("INSERT INTO payment_plan_extras(submission_id, second_due_pick_required) VALUES (?, 1)").bind(SUB).run();
  if (options.offerZone) await database.prepare("UPDATE payment_plans SET offer_zone = ? WHERE submission_id = ?").bind(options.offerZone, SUB).run();
  if (options.video) await database.exec(seedVideoSql({ statuses: [options.video], contactId: CONTACT, suffix: "v", playerName: "Pay Split", editorId: "ed" }).replaceAll("\n", " "));
  let clock = at(START), mailDown = false;
  const mailer = async (mail: Mail) => { if (mailDown) throw new Error("mail is down"); sent.push(mail); };
  const flow: FlowDeps = { database, files: opened.files, mailer, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: options.zone ?? "UTC", now: () => clock };
  const setDay = (day: string) => { clock = at(day); };
  const setClock = (iso: string) => { clock = Date.parse(iso); };
  const setMailDown = (down: boolean) => { mailDown = down; };
  const payerMails = () => sent.filter(mail => mail.to === "payer@example.test");
  /** The subjects the payer got while `work` ran. */
  const payerGot = async (work: () => Promise<unknown>) => {
    const before = payerMails().length;
    await work();
    return payerMails().slice(before).map(mail => mail.subject);
  };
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
  const taskStates = async () => (await tasks()).map(task => [task.kind, task.status, task.outcome]);
  const uploadProof = (id: string, when: string) => database.prepare("INSERT INTO plan_payments (id, submission_id, seq, uploaded_at, created_at) VALUES (?, ?, 2, ?, ?)").bind(id, SUB, when, when).run();
  const askDate = (date: string) => quietly(() => requestDueDate(post("/api/player/payment/due-date", { date, reason: "I am paid on that day" }), flow, PLAYER));
  const dateRequests = async () => (await database.prepare("SELECT id, status FROM due_date_requests WHERE submission_id = ? ORDER BY requested_at, rowid").bind(SUB).all<{ id: string; status: string }>()).results;
  const events = async (kind: string) => (await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = ? ORDER BY at, rowid").bind(SUB, kind).all<{ detail_json: string }>()).results.map(row => JSON.parse(row.detail_json) as Record<string, unknown>);
  const tasks = async () => (await database.prepare("SELECT id, kind, status, outcome FROM payment_tasks WHERE submission_id = ? ORDER BY created_at, rowid").bind(SUB).all<{ id: string; kind: string; status: string; outcome: string | null }>()).results;
  const extras = () => database.prepare("SELECT video_approved_at FROM payment_plan_extras WHERE submission_id = ?").bind(SUB).first<{ video_approved_at: string | null }>();
  const flagDetails = async () => (await database.prepare("SELECT details_json FROM admin_flags WHERE submission_id = ? AND kind = 'payment_28_days_overdue' AND resolved_at IS NULL").bind(SUB).first<{ details_json: string }>())?.details_json ?? null;
  return { ...opened, database, flow, sent, setDay, setClock, setMailDown, payerGot, jobs, daily, reminders, approve, act, screen, tasks, taskStates, uploadProof, askDate, dateRequests, events, extras, flagDetails };
}

test("AC1, AC2, AC3: no card before the video; the approval sets the date 7 days later, shows the card with the upload and starts the reminders without a YouTube link", async () => {
  const s = await world({ newPlan: true, video: "player_review" });
  try {
    const before = await s.screen();
    assert.equal(before.second, null);
    assert.equal(before.split?.secondText, "€1,250.00 due 7 days after you approve your highlight video");
    await s.jobs();
    assert.equal(s.reminders().length, 0);
    assert.equal(await secondPaymentWaiting(s.database, ACCOUNT), false);
    assert.equal((await balanceView(s.flow, ACCOUNT)).canSet, false, "the player is not asked for a settle date either");

    await s.approve();
    const after = await s.screen();
    assert.equal(after.second?.dueText, "€1,250.00 due on 25/11/2026");
    assert.equal(after.second?.canUpload, true);
    assert.ok(after.second!.banks.length, "bank details");
    assert.equal(await secondPaymentWaiting(s.database, ACCOUNT), true, "the payment step follows the YouTube link");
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
    assert.deepEqual(await s.daily("2026-11-28", "2026-11-30"), ["2026-11-30"], "the rejection email on the 28th, the deferred 8.2 on the 29th, then the reminder");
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

/*
 * The risk review of PR #770: eight ways a second message, a stale read or a task that outlived its reason got through.
 */
const OVERDUE_SUBJECT = /second payment is overdue$/, REMINDER_SUBJECT = /second FUTXPERFORM payment (is|was) due/, REJECTED_SUBJECT = /new proof of payment$/;

/**
 * The same database, but each claim of a key starting `prefix` waits until `runs` of them have been reached, so all of those runs have read the history before any writes to it.
 * `before` runs just ahead of a claim.
 */
function atClaim(database: D1Database, runs: number, before?: () => Promise<unknown>, prefix = "reminder:second_"): D1Database {
  let arrived = 0, release = () => undefined as void;
  const all = new Promise<void>(resolve => { release = resolve; }), timeout = () => new Promise<void>(resolve => setTimeout(resolve, 2_000).unref());
  const gate = async () => { if (++arrived >= runs) release(); await Promise.race([all, timeout()]); await before?.(); };
  return new Proxy(database, { get(target, property) {
    if (property === "prepare") return (sql: string) => {
      const statement = target.prepare(sql);
      if (!sql.startsWith("INSERT INTO scheduled_sends(key, sent_at) SELECT")) return statement;
      return { bind: (...args: unknown[]) => {
        const bound = statement.bind(...args);
        return String(args[0]).startsWith(prefix) ? { run: async () => { await gate(); return bound.run(); } } : bound;
      } };
    };
    const value = Reflect.get(target, property);
    return typeof value === "function" ? value.bind(target) : value;
  } });
}

test("one message a day: a job that next runs after the due date sends email 8.2 alone; the 3-day reminder waits for the next day", async () => {
  const s = await world({ newPlan: true, video: "player_review" });
  try {
    await s.approve();
    assert.deepEqual(await s.daily("2026-11-19", "2026-11-24"), ["2026-11-21", "2026-11-24"]);
    s.setDay("2026-11-28");
    const got = await s.payerGot(async () => { await s.jobs(); await s.jobs(); });
    assert.equal(got.length, 1, got.join(" | "));
    assert.match(got[0], OVERDUE_SUBJECT);
    assert.deepEqual(await s.daily("2026-11-29", "2026-11-29"), ["2026-11-29"]);
  } finally { await s.proxy.dispose(); }
});

test("one message a day: the day a proof is rejected the payer gets that email only; 8.2 goes the next day and the reminder after it", async () => {
  const s = await world({ newPlan: true, video: "player_review" });
  try {
    await s.approve();
    assert.deepEqual(await s.daily("2026-11-19", "2026-11-24"), ["2026-11-21", "2026-11-24"]);
    await s.uploadProof("p2", "2026-11-25T08:00:00Z");
    assert.deepEqual(await s.daily("2026-11-25", "2026-11-26"), []);
    const day = async (date: string, work: () => Promise<unknown> = async () => undefined) => { s.setDay(date); return s.payerGot(async () => { await work(); await s.jobs(); await s.jobs(); }); };
    const rejected = await day("2026-11-27", () => s.act({ action: "reject_proof", paymentId: "p2", reason: "The image cannot be read." }));
    assert.equal(rejected.length, 1, rejected.join(" | "));
    assert.match(rejected[0], REJECTED_SUBJECT);
    const overdue = await day("2026-11-28");
    assert.equal(overdue.length, 1, overdue.join(" | "));
    assert.match(overdue[0], OVERDUE_SUBJECT);
    const reminder = await day("2026-11-29");
    assert.equal(reminder.length, 1, reminder.join(" | "));
    assert.match(reminder[0], REMINDER_SUBJECT);
  } finally { await s.proxy.dispose(); }
});

test("one message a day: after a short payment's small-balance email no reminder goes that day", async () => {
  const s = await world({ newPlan: true, video: "player_review" });
  try {
    await s.approve();
    assert.deepEqual(await s.daily("2026-11-19", "2026-11-20"), []);
    s.setDay("2026-11-21");
    const got = await s.payerGot(async () => {
      assert.equal((await s.act({ action: "record_payment", seq: 2, method: "bank_transfer", amount: "1000.00", receivedOn: "2026-11-21" })).status, 200);
      await s.jobs();
    });
    assert.equal(got.length, 1, got.join(" | "));
    assert.match(got[0], /small balance is due/);
    assert.deepEqual(await s.daily("2026-11-22", "2026-11-22"), ["2026-11-22"]);
  } finally { await s.proxy.dispose(); }
});

test("two runs on either side of midnight, both reading the history before either claims, send one reminder", async () => {
  const s = await world({ newPlan: true, video: "player_review" });
  try {
    await s.approve();
    const database = atClaim(s.database, 2);
    const runAt = (iso: string) => runPaymentJobs({ ...s.flow, database, now: () => Date.parse(iso) });
    const got = await s.payerGot(() => quietly(() => Promise.all([runAt("2026-11-21T23:59:00Z"), runAt("2026-11-22T00:00:00Z")])));
    assert.equal(got.length, 1, got.join(" | "));
  } finally { await s.proxy.dispose(); }
});

test("a run after midnight sends nothing while the last run of the day before is still sending", async () => {
  const s = await world({ newPlan: true, video: "player_review" });
  try {
    await s.approve();
    let second: string[] = [];
    const slow = async (mail: Mail) => {
      if (mail.to === "payer@example.test") second = await s.payerGot(async () => { s.setClock("2026-11-22T00:00:00Z"); await runPaymentJobs(s.flow); });
      await s.flow.mailer!(mail);
    };
    await quietly(() => runPaymentJobs({ ...s.flow, mailer: slow, now: () => Date.parse("2026-11-21T23:59:00Z") }));
    assert.deepEqual(second, []);
  } finally { await s.proxy.dispose(); }
});

test("a hold agreed between the job's read and its claim stops the reminder", async () => {
  const s = await world({ newPlan: true, video: "player_review" });
  try {
    await s.approve();
    const hold = () => s.database.prepare("INSERT INTO checkin_holds(id, account_id, starts_on, ends_on, reason, created_by, created_at) VALUES ('h', ?, '2026-11-20', '2026-11-30', 'Injury', 'ad', '2026-11-21T09:59:59Z') ON CONFLICT DO NOTHING").bind(ACCOUNT).run();
    s.setDay("2026-11-21");
    const got = await s.payerGot(() => quietly(() => runPaymentJobs({ ...s.flow, database: atClaim(s.database, 1, hold) })));
    assert.deepEqual(got, []);
  } finally { await s.proxy.dispose(); }
});

test("an email about the second payment sent between the job's read and the claim of email 8.2 holds 8.2 back", async () => {
  const s = await world({ newPlan: true, video: "player_review" });
  try {
    await s.approve();
    const rejection = () => s.database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, detail_json) VALUES ('rej', ?, '2026-11-26T09:59:59.000Z', 'proof_rejected', '{\"seq\":2}') ON CONFLICT DO NOTHING").bind(SUB).run();
    s.setDay("2026-11-26");
    const got = await s.payerGot(() => quietly(() => runPaymentJobs({ ...s.flow, database: atClaim(s.database, 1, rejection, "mail:8.2:") })));
    assert.deepEqual(got, []);
  } finally { await s.proxy.dispose(); }
});

test("a plain Split runs on the player's clock: approved late on 1 December in Los Angeles with a Manila business, everything counts Los Angeles days", async () => {
  const s = await world({ newPlan: true, video: "player_review", zone: "Asia/Manila", offerZone: "America/Los_Angeles" });
  try {
    s.setClock("2026-12-02T07:50:00Z");
    await s.approve();
    assert.equal((await s.screen()).second?.dueText, "€1,250.00 due on 08/12/2026");
    const run = async (iso: string) => { s.setClock(iso); return s.payerGot(() => s.jobs()); };
    assert.deepEqual(await run("2026-12-03T16:00:00Z"), [], "3 December in Los Angeles: two days after the approval");
    const third = await run("2026-12-04T16:00:00Z");
    assert.equal(third.length, 1);
    assert.match(third[0], /is due 08\/12\/2026$/);

    /** 8 December, 09:00 in Los Angeles: the due day there, the 9th already in Manila. */
    s.setClock("2026-12-08T17:00:00Z");
    assert.equal((await s.screen()).second?.overdue, false);
    assert.equal((await planReview(s.database, SUB, { id: "lore", reviewer: true }, { zone: "Asia/Manila", nowMs: Date.parse("2026-12-08T17:00:00Z") }))?.secondOverdue, false);
    const lock = await quietly(() => requestLock({ database: s.database, zone: "Asia/Manila", now: () => Date.parse("2026-12-08T17:00:00Z") }, ACCOUNT));
    assert.ok(!lock.reasons.some(item => item.reason === "payment_overdue"), "no request lock on the due day");
    assert.ok(!(await run("2026-12-08T17:00:00Z")).some(subject => OVERDUE_SUBJECT.test(subject)));
    assert.ok((await run("2026-12-09T16:00:00Z")).some(subject => OVERDUE_SUBJECT.test(subject)));
  } finally { await s.proxy.dispose(); }
});

test("a failed email is no reminder: not logged, not repeated that day, tried again the next; the 28 days start at the first delivered one", async () => {
  const s = await world({ newPlan: true, video: "player_review" });
  try {
    await s.approve();
    s.setDay("2026-11-21");
    s.setMailDown(true);
    await s.jobs();
    s.setMailDown(false);
    assert.deepEqual(await s.payerGot(() => s.jobs()), [], "not repeated the same day");
    assert.deepEqual(await s.events("reminder_sent"), []);
    assert.deepEqual(await s.daily("2026-11-22", "2026-12-19"), ["2026-11-22", "2026-11-25", "2026-11-28", "2026-12-01", "2026-12-04", "2026-12-07", "2026-12-10", "2026-12-13", "2026-12-16", "2026-12-19"]);
    assert.equal((await s.events("reminder_sent")).length, 10);
    assert.deepEqual(await s.taskStates(), [], "27 days after the first delivered reminder");
    await s.daily("2026-12-20", "2026-12-20");
    assert.deepEqual(await s.taskStates(), [["call_payer", "open", null]]);
  } finally { await s.proxy.dispose(); }
});

test("#777 AC1, AC2: an existing Split with no agreed date is due 7 days after the approval, with the card, the 3-day reminders and no date task", async () => {
  const s = await world({ pick: true, video: "player_review" });
  try {
    await s.approve();
    const screen = await s.screen();
    assert.equal(screen.second?.canUpload, true);
    assert.equal(screen.second?.overdue, false);
    assert.equal(screen.second?.dueText, "€1,250.00 due on 25/11/2026");
    assert.equal(await secondPaymentWaiting(s.database, ACCOUNT), true, "the payment step is next");
    assert.deepEqual(await s.daily("2026-11-18", "2026-11-24"), ["2026-11-21", "2026-11-24"], "every 3 days from the approval, as on a new plan");
    assert.deepEqual(await s.taskStates(), []);
  } finally { await s.proxy.dispose(); }
});

for (const closed of [false, true]) {
  test(`#777 AC3: the approval ends the 6-week date task (${closed ? "one staff closed" : "still open"}), and none comes back`, async () => {
    const s = await world({ pick: true, video: "player_review" });
    try {
      s.setDay("2026-12-07");
      await s.jobs();
      assert.deepEqual(await s.taskStates(), [["second_date", "open", null]]);
      if (closed) {
        const task = (await s.tasks())[0]!;
        assert.equal((await quietly(() => paymentTaskAction(post(`/api/payment-tasks/${task.id}`, { action: "resolve", reason: "No answer yet." }), s.flow, REVIEWER, task.id))).status, 200);
      }
      s.setDay("2026-12-09");
      await s.approve();
      await s.daily("2026-12-09", "2026-12-14");
      assert.deepEqual((await s.taskStates()).filter(([kind]) => kind === "second_date"), [["second_date", "done", closed ? "handled" : "date_set"]]);
    } finally { await s.proxy.dispose(); }
  });
}

for (const when of ["before", "after"] as const) {
  test(`#777 AC4: a date a funds reviewer sets ${when} the approval counts, not the 7 days`, async () => {
    const s = await world({ pick: true, video: "player_review" });
    const set = async () => assert.equal((await s.act({ action: "set_second_date", date: "2026-12-20", reason: "Agreed with the payer on the phone" })).status, 200);
    try {
      if (when === "before") await set();
      await s.approve();
      if (when === "after") await set();
      assert.equal((await s.screen()).second?.dueText, "€1,250.00 due on 20/12/2026");
      assert.deepEqual(await s.daily("2026-11-18", "2026-12-23"), ["2026-12-13", "2026-12-19", "2026-12-23"]);
    } finally { await s.proxy.dispose(); }
  });
}

test("#777: an approval counts for the player's own plans only, not for another player with the same GHL contact", async () => {
  const s = await world({ pick: true, video: "player_review" });
  const other = "funds_received" as const;
  try {
    await run(s.database, seedPlayerSql(other, { passwordHash: "hash", now: new Date(at(START)).toISOString(), offerExpiresOn: "2026-11-25" }));
    await s.database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = ? WHERE id = ?").bind(CONTACT, seedSubmissionId(other)).run();
    await s.approve();
    const { results } = await s.database.prepare("SELECT submission_id FROM payment_plan_extras WHERE video_approved_at IS NOT NULL").all<{ submission_id: string }>();
    assert.deepEqual(results.map(row => row.submission_id), [SUB]);
  } finally { await s.proxy.dispose(); }
});

test("#777 AC3: the date task closes at the approval also while a deposit waits for staff", async () => {
  const s = await world({ pick: true, video: "player_review" });
  try {
    s.setDay("2026-12-07");
    await s.jobs();
    await s.database.prepare("INSERT INTO payment_tasks(id, kind, submission_id, seq, status, deposit_id, created_at) VALUES ('t-dep', 'not_due', ?, 2, 'open', 'dep-1', '2026-12-07T11:00:00Z')").bind(SUB).run();
    await s.approve();
    await s.jobs();
    assert.deepEqual(await s.taskStates(), [["second_date", "done", "date_set"], ["not_due", "open", null]]);
  } finally { await s.proxy.dispose(); }
});

test("#777 AC5: with no approval recorded, a plan with no date keeps no due date and gets no reminder", async () => {
  const s = await world({ pick: true, video: "done" });
  try {
    assert.equal(await secondPaymentWaiting(s.database, ACCOUNT), false);
    assert.deepEqual(await s.daily("2026-11-18", "2026-12-12"), []);
    assert.deepEqual(await s.taskStates(), []);
  } finally { await s.proxy.dispose(); }
});

test("Set date closes the player's open date request as replaced: it can no longer be approved or declined, and the player hears of the new date only", async () => {
  const s = await world({ newPlan: true, video: "player_review" });
  try {
    await s.approve();
    assert.equal((await s.askDate("2026-11-28")).status, 200);
    const [request] = await s.dateRequests();
    assert.equal((await s.act({ action: "set_second_date", date: "2026-12-20", reason: "Agreed with the payer on the phone" })).status, 200);
    s.setDay("2026-12-05");
    assert.equal((await s.act({ action: "approve_due_date", requestId: request.id })).status, 409);
    assert.equal((await s.act({ action: "decline_due_date", requestId: request.id, reason: "Too late." })).status, 409);
    const screen = await s.screen();
    assert.equal(screen.second?.dueText, "€1,250.00 due on 20/12/2026");
    assert.equal(screen.second?.dateRequest?.status, "replaced");
    const notices = (await s.database.prepare("SELECT title FROM notifications WHERE account_id = ? AND kind = 'payment_due_date'").bind(ACCOUNT).all<{ title: string }>()).results;
    assert.deepEqual(notices.map(row => row.title), ["Your second payment date is set"]);
  } finally { await s.proxy.dispose(); }
});

for (const route of ["set_second_date", "approve_due_date"] as const) {
  test(`${route}: the open call task closes at once, the new date gets a series and a task of its own, and the old one never joins the new overdue flag`, async () => {
    const s = await world({ newPlan: true, video: "player_review" });
    try {
      await s.approve();
      await s.daily("2026-11-19", "2026-12-19");
      assert.deepEqual(await s.taskStates(), [["call_payer", "open", null]]);
      if (route === "set_second_date") assert.equal((await s.act({ action: route, date: "2027-01-10", reason: "Agreed with the payer on the phone" })).status, 200);
      else {
        assert.equal((await s.askDate("2027-01-10")).status, 200);
        assert.equal((await s.act({ action: route, requestId: (await s.dateRequests())[0].id })).status, 200);
      }
      assert.deepEqual(await s.taskStates(), [["call_payer", "done", "date_set"]], "closed with the change, before any job run");
      await s.daily("2026-12-20", "2027-02-08");
      assert.deepEqual(await s.taskStates(), [["call_payer", "done", "date_set"], ["call_payer", "done", "flagged"]]);
      assert.match((await s.flagDetails())!, /"next_step":"Call the payer"/);
    } finally { await s.proxy.dispose(); }
  });
}

test("a call task for a date that moved another way closes at the next run", async () => {
  const s = await world({ newPlan: true, video: "player_review" });
  try {
    await s.approve();
    await s.daily("2026-11-19", "2026-12-19");
    await s.database.prepare("UPDATE payment_plans SET split_due_date = '2027-01-10' WHERE submission_id = ?").bind(SUB).run();
    await s.daily("2026-12-20", "2026-12-20");
    assert.deepEqual(await s.taskStates(), [["call_payer", "done", "date_set"]]);
  } finally { await s.proxy.dispose(); }
});

/*
 * The risk re-check of PR #770: a hold judged on the wrong day, a delivered reminder sent again, 8.2 after the switch, and a stale call task from an overlapping job.
 */
for (const way of ["in the read", "in the claim"] as const) {
  test(`a hold ${way} is judged on the business day Check-ins dated it on, not the player's`, async () => {
    const s = await world({ newPlan: true, video: "player_review", zone: "Asia/Manila", offerZone: "America/Los_Angeles" });
    const hold = () => s.database.prepare("INSERT INTO checkin_holds(id, account_id, starts_on, ends_on, reason, created_by, created_at) VALUES ('h', ?, '2026-12-05', '2026-12-06', 'Injury', 'ad', '2026-12-04T15:59:00Z') ON CONFLICT DO NOTHING").bind(ACCOUNT).run();
    const run = async (iso: string, database = s.database) => { s.setClock(iso); return s.payerGot(() => quietly(() => runPaymentJobs({ ...s.flow, database }))); };
    try {
      s.setClock("2026-12-02T07:50:00Z");
      await s.approve();
      // 00:00 on 5 December in Manila, still 4 December in Los Angeles: the hold has begun.
      if (way === "in the claim") assert.deepEqual(await run("2026-12-04T16:00:00Z", atClaim(s.database, 1, hold)), []);
      else { await hold(); assert.deepEqual(await run("2026-12-04T16:00:00Z"), []); }
      // 23:59 on 6 December in Manila: still held.
      assert.deepEqual(await run("2026-12-06T15:59:00Z"), []);
      // 00:00 on 7 December in Manila, still 6 December in Los Angeles: the hold is over.
      assert.equal((await run("2026-12-06T16:00:00Z")).length, 1);
    } finally { await s.proxy.dispose(); }
  });
}

/** The same database, but a write whose SQL starts with `start` fails. */
function failingWrite(database: D1Database, start: string): D1Database {
  return new Proxy(database, { get(target, property) {
    if (property === "prepare") return (sql: string) => sql.startsWith(start) ? { bind: () => ({ run: async () => { throw new Error("D1 write failed"); } }) } : target.prepare(sql);
    const value = Reflect.get(target, property);
    return typeof value === "function" ? value.bind(target) : value;
  } });
}

/** One approved plan whose first reminder is claimed at 23:59 on 21 November and delivered at 00:00:01 on the 22nd; `database` answers as given from then on. */
async function deliveredAfterMidnight(s: Awaited<ReturnType<typeof world>>, database = s.database) {
  await s.approve();
  const slow = async (mail: Mail) => { if (mail.to === "payer@example.test") s.setClock("2026-11-22T00:00:01Z"); await s.flow.mailer!(mail); };
  s.setClock("2026-11-21T23:59:00Z");
  assert.equal((await s.payerGot(() => quietly(() => runPaymentJobs({ ...s.flow, database, mailer: slow })))).length, 1);
  return async (iso: string) => {
    s.setClock(iso);
    return (await s.payerGot(() => quietly(() => runPaymentJobs({ ...s.flow, database })))).filter(subject => REMINDER_SUBJECT.test(subject));
  };
}

test("a delivered reminder is not sent again when the write after it fails, and the 3 days count from the delivery", async () => {
  const s = await world({ newPlan: true, video: "player_review" });
  try {
    const run = await deliveredAfterMidnight(s, failingWrite(s.database, "UPDATE scheduled_sends SET completed_at"));
    assert.deepEqual(await run("2026-11-22T00:15:00Z"), []);
    assert.deepEqual(await run("2026-11-24T10:00:00Z"), [], "two days after the delivery");
    assert.equal((await run("2026-11-25T10:00:00Z")).length, 1);
  } finally { await s.proxy.dispose(); }
});

test("a reminder delivered after midnight is that day's message: a new date the same day asks for nothing until the next", async () => {
  const s = await world({ newPlan: true, video: "player_review" });
  try {
    const run = await deliveredAfterMidnight(s);
    s.setClock("2026-11-22T09:00:00Z");
    assert.equal((await s.act({ action: "set_second_date", date: "2026-11-28", reason: "Agreed with the payer on the phone" })).status, 200);
    assert.deepEqual(await run("2026-11-22T10:00:00Z"), []);
    assert.equal((await run("2026-11-23T10:00:00Z")).length, 1);
  } finally { await s.proxy.dispose(); }
});

test("reminders switched off stop a deferred email 8.2 too; the team's flag stays", async () => {
  const s = await world({ newPlan: true, video: "player_review" });
  try {
    await s.approve();
    await s.daily("2026-11-19", "2026-11-24");
    await s.uploadProof("p2", "2026-11-25T08:00:00Z");
    await s.daily("2026-11-25", "2026-11-26");
    s.setDay("2026-11-27");
    assert.equal((await s.act({ action: "reject_proof", paymentId: "p2", reason: "The image cannot be read." })).status, 200);
    s.setDay("2026-11-28");
    assert.equal((await s.act({ action: "second_reminders", on: false })).status, 200);
    await s.daily("2026-11-28", "2026-12-01");
    assert.deepEqual(s.sent.filter(mail => OVERDUE_SUBJECT.test(mail.subject)).map(mail => mail.to), []);
    assert.ok(await s.database.prepare("SELECT 1 FROM admin_flags WHERE submission_id = ? AND kind = 'second_payment_overdue'").bind(SUB).first());
  } finally { await s.proxy.dispose(); }
});

test("reminders switched off between the job's read and the claim of email 8.2 stop it", async () => {
  const s = await world({ newPlan: true, video: "player_review" });
  try {
    await s.approve();
    const off = async () => { await s.act({ action: "second_reminders", on: false }); };
    s.setDay("2026-11-26");
    await quietly(() => runPaymentJobs({ ...s.flow, database: atClaim(s.database, 1, off, "mail:8.2:") }));
    assert.deepEqual(s.sent.filter(mail => OVERDUE_SUBJECT.test(mail.subject)).map(mail => mail.to), []);
  } finally { await s.proxy.dispose(); }
});

/** The same database, but `before` runs just ahead of each write whose SQL starts with `start`. */
function beforeWrite(database: D1Database, start: string, before: () => Promise<unknown>): D1Database {
  return new Proxy(database, { get(target, property) {
    if (property === "prepare") return (sql: string) => {
      const statement = target.prepare(sql);
      if (!sql.startsWith(start)) return statement;
      return { bind: (...args: unknown[]) => { const bound = statement.bind(...args); return { run: async () => { await before(); return bound.run(); } }; } };
    };
    const value = Reflect.get(target, property);
    return typeof value === "function" ? value.bind(target) : value;
  } });
}

test("a new date saved while a job is about to ask for the call leaves no call task", async () => {
  const s = await world({ newPlan: true, video: "player_review" });
  try {
    await s.approve();
    await s.daily("2026-11-19", "2026-12-18");
    s.setDay("2026-12-19");
    let saved = 0;
    const newDate = async () => { if (!saved) saved = (await s.act({ action: "set_second_date", date: "2027-01-10", reason: "Agreed with the payer on the phone" })).status; };
    await quietly(() => runPaymentJobs({ ...s.flow, database: beforeWrite(s.database, "INSERT INTO payment_tasks", newDate) }));
    assert.equal(saved, 200);
    assert.deepEqual(await s.taskStates(), []);
  } finally { await s.proxy.dispose(); }
});
