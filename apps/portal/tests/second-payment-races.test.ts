import assert from "node:assert/strict";
import test from "node:test";
import type { Mail } from "../src/lib/approval-notice";
import { planReview } from "../src/server/payment-flow";
import { runPaymentJobs } from "../src/server/payment-flow-jobs";
import { requestLock } from "../src/server/opportunity-requests";
import { SUB, ACCOUNT, quietly, world, OVERDUE_SUBJECT, REMINDER_SUBJECT, REJECTED_SUBJECT } from "./second-payment-world";

/*
 * The risk review of PR #770: eight ways a second message, a stale read or a task that outlived its reason got through.
 */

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
