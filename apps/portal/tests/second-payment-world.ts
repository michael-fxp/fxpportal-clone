import assert from "node:assert/strict";
import type { Mail } from "../src/lib/approval-notice";
import { addDays } from "../src/lib/payment-plan";
import { paymentScreen, planAction, requestDueDate } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { runPaymentJobs } from "../src/server/payment-flow-jobs";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { decidePlayerVideo, seedVideoSql } from "../src/server/videos";
import { openPortalDb } from "./portal-db";

/*
 * Issues #758 and #908, end to end on local D1 with a recording mailer and a clock the test moves. The seeded Split player: the first payment on 17 October 2026 (`fundsOn`), so the
 * second one of €1,250.00 is due on 28 November, with its reminders on 21 and 27 November. `newPlan` marks a registration made since #758 (its card waits for its own video).
 */
export const ORIGIN = "https://portal.test", STATE = "funds_received_split" as const, SUB = seedSubmissionId(STATE), CONTACT = seedContactId(STATE), ACCOUNT = `seed-pay-${STATE}`;
export const REVIEWER = { id: "lore", role: "admin", status: "active", mustChangePassword: false }, ADMIN = { id: "ad", role: "admin", status: "active", mustChangePassword: false };
export const PLAYER = { id: ACCOUNT, role: "player", status: "active" }, ACTOR = { kind: "player" as const, id: ACCOUNT };
export const START = "2026-11-18", at = (day: string) => Date.parse(`${day}T10:00:00Z`);
export const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
export const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
export const post = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });

export async function world(options: { newPlan?: boolean; oldRule?: "video" | "older"; fundsRecordedAt?: string; agreedOn?: string; video?: "player_review" | "done"; pick?: boolean; fundsOn?: string; zone?: string; offerZone?: string } = {}) {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('ad','Ada','ada@example.test','admin','active',1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('ed','Eddie','ed@example.test','staff','active',1)"),
  ]);
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(database, seedPlayerSql(STATE, { passwordHash: "hash", now: new Date(at(START)).toISOString(), offerExpiresOn: "2026-11-25" }));
  await database.prepare("UPDATE payment_plans SET first_funds_on = ? WHERE submission_id = ?").bind(options.fundsOn ?? "2026-10-17", SUB).run();
  if (options.newPlan) await database.prepare("UPDATE payment_plan_extras SET second_due_after_video = 1 WHERE submission_id = ?").bind(SUB).run();
  if (options.oldRule) await database.prepare("UPDATE payment_plan_extras SET second_due_six_weeks = NULL, second_due_after_video = ? WHERE submission_id = ?").bind(options.oldRule === "video" ? 1 : 0, SUB).run();
  if (options.fundsRecordedAt) await database.prepare("UPDATE payment_plans SET funds_received_at = ? WHERE submission_id = ?").bind(options.fundsRecordedAt, SUB).run();
  if (options.agreedOn) await database.prepare("UPDATE payment_plans SET split_due_date = ? WHERE submission_id = ?").bind(options.agreedOn, SUB).run();
  if (options.pick) await database.prepare("UPDATE payment_plan_extras SET second_due_pick_required = 1 WHERE submission_id = ?").bind(SUB).run();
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
  const reminders = () => sent.filter(mail => mail.to === "payer@example.test" && /second FUTXPERFORM payment is due/.test(mail.subject));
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
export const OVERDUE_SUBJECT = /second payment is overdue$/, REMINDER_SUBJECT = /second FUTXPERFORM payment is due/, REJECTED_SUBJECT = /new proof of payment$/;
