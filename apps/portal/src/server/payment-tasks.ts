import { z } from "zod";
import { euro, moneyMinor } from "@/lib/payment-plan";
import type { PlanActionBody } from "@/lib/payment-plan";
import { amountOk, normalizeAmount } from "@/lib/onboarding";
import { paymentRecordedMails, requestBalanceMails } from "./event-mails";
import { APPROVER_ONLY, dueOf, effectiveTolerance, isFundsApprover, loadPlan, nameOf, paidInFullStatements, planReview, readTolerance, reviewerGate, runPlanAction, toleranceAccepts, toleranceCheck } from "./payment-flow";
import type { FlowDeps, PaymentTaskKind, PlanRow } from "./payment-flow";
import { canWithSettings } from "./permissions";
import { depositRecordedByHand, matchByHand } from "./airwallex-deposits";

/**
 * Issue #344, PR A (PRD "Airwallex payment automation and the €15 tolerance", sections 7 and 8): the payment tasks, payments the portal could not finish by itself. They stay
 * open until a person does them, and every action is logged on the player's evidence log.
 *
 * - `short_payment` (more than the tolerance short): Request balance (funds reviewers) sends email 28 once; Override (the funds approver, with a reason) accepts the payment as
 *   paid in full (the first payment: Funds received; a later one: the instalment closes as paid).
 * - `over_payment` (more than the tolerance over; the player is already paid in full): Refund or Keep as credit (the funds approver, with a reason). This records the choice only:
 *   no money moves, a refund is sent by hand.
 * - `convert` (foreign money not converted; PR B creates these): a funds reviewer enters the EUR amount, which records the payment from the deposit and runs the tolerance check
 *   (within it, or over, the first payment is accepted with Funds received).
 * - PR B, an Airwallex deposit the portal could not finish: `unmatched` (Match to a player by their payment reference, or Mark as handled), and `expired_offer`, `card_link`,
 *   `not_due` and `check_deposit` (Record it with the EUR amount, as a convert task, or Mark as handled). Mark as handled (a funds reviewer, with a note) records no payment.
 *
 * Every write is conditional on the task being open (and on the state it read), so a second click or a stale page changes nothing (409).
 */

const log = (event: string) => console.error(JSON.stringify({ event }));
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const iso = (ms: number) => new Date(ms).toISOString();
const ID = /^[A-Za-z0-9-]{1,64}$/;
const later = (deps: Pick<FlowDeps, "defer">, work: Promise<unknown>) => deps.defer ? (deps.defer(work), Promise.resolve()) : work;
const recordedSql = (seq: number) => `(SELECT COALESCE(SUM(amount_minor), 0) FROM plan_payments WHERE submission_id = ? AND seq = ${Math.trunc(seq)} AND rejected_at IS NULL AND recorded_at IS NOT NULL)`;
const claimed = "EXISTS (SELECT 1 FROM plan_events WHERE id = ?)";

export const TASK_KIND_LABEL: Record<PaymentTaskKind, string> = {
  short_payment: "Short payment", over_payment: "Over payment", convert: "Convert to EUR", unmatched: "Unmatched deposit", expired_offer: "Money after the offer expired", card_link: "Money from a card link player",
  not_due: "Instalment not due yet", check_deposit: "Check deposit", plan_change_request: "Plan change request",
};
export const TASK_OUTCOME_LABEL: Record<string, string> = {
  balance_requested: "Balance requested", overridden: "Accepted as paid in full (override)", refund: "Refund (sent by hand)", credit: "Kept as credit", converted: "EUR amount entered", paid: "Paid within the tolerance",
  matched: "Matched to a player", handled: "Handled by hand", plan_changed: "Plan changed",
};
/** Issue #344, PR B: the tasks of one Airwallex deposit. Each can be marked handled; all but `unmatched` take the EUR amount and record the payment. */
export const DEPOSIT_TASK_KINDS: readonly PaymentTaskKind[] = ["unmatched", "convert", "expired_offer", "card_link", "not_due", "check_deposit"];
export const RECORD_TASK_KINDS: readonly PaymentTaskKind[] = ["convert", "expired_offer", "card_link", "not_due", "check_deposit"];
/** Issue #359: the tasks a funds reviewer can mark handled with a note: the deposit tasks and the player's plan change request (when staff decide not to change the plan). */
const RESOLVE_TASK_KINDS: readonly PaymentTaskKind[] = [...DEPOSIT_TASK_KINDS, "plan_change_request"];
export const TASK_DONE = "This task is already done. Reload the page.";
export const TASK_STALE = "This payment changed since you opened the page. Reload and try again.";

/** One task as the Payment tasks page and the player's review show it. Amounts are display text; `eurMinor`, `dueMinor` and `amountMinor` are for the convert form's check. */
export type PaymentTaskView = {
  id: string; kind: PaymentTaskKind; kindLabel: string; submissionId: string | null; seq: number | null; playerName: string; reference: string | null;
  received: string | null; currency: string | null; amountMinor: number | null; eurRecorded: string | null; eurMinor: number | null; due: string | null; dueMinor: number | null; difference: string | null; todo: string;
  status: "open" | "done"; outcome: string | null; outcomeLabel: string | null; reason: string | null; createdAt: string; doneAt: string | null; doneBy: string | null; depositId: string | null;
  /** PR B: the deposit's reference as the bank sent it, the payer's name and why the portal stopped (Airwallex deposits only). */
  bankReference: string | null; payerName: string | null; note: string | null;
  /** Issue #359: what the player wrote on a plan change request ("I'd like to change my plan: ..."), else null. */
  request: string | null;
};
type TaskRow = {
  id: string; kind: string; submission_id: string | null; seq: number | null; deposit_id: string | null; payment_id: string | null; currency: string | null; amount_minor: number | null; eur_minor: number | null;
  due_minor: number | null; status: "open" | "done"; outcome: string | null; reason: string | null; created_at: string; done_by: string | null; done_at: string | null;
  request_text?: string | null;
};
type ListedRow = TaskRow & { answers_json: string | null; reference: string | null; done_by_name: string | null; bank_reference: string | null; payer_name: string | null; deposit_note: string | null };

const isKind = (kind: string): kind is PaymentTaskKind => kind in TASK_KIND_LABEL;
const instalment = (seq: number | null) => !seq || seq === 1 ? "the first payment" : `instalment ${seq}`;

/** What to do, in one line, from the task's numbers and the tolerance. */
function todoOf(row: TaskRow, tolerance: number): string {
  const due = row.due_minor ?? 0, eur = row.eur_minor ?? 0, money = row.amount_minor !== null && row.currency ? moneyMinor(row.amount_minor, row.currency) : "The deposit";
  if (row.kind === "plan_change_request") return "The player asked to change their plan. Contact them, then change the plan on the registration (Change plan closes this task), or mark it handled with a note.";
  if (row.kind === "unmatched") return `${money} arrived with an FXP reference that matches no player with a payment due, or several. It is not converted. Match it to a player's payment reference, or mark it handled.`;
  if (row.kind === "expired_offer") return `${money} arrived after the offer expired, so it was not accepted. Record it with the EUR amount, or mark it handled (for example after a refund).`;
  if (row.kind === "card_link") return `${money} arrived by bank transfer, but this player pays by card link. Return them to bank transfer and record it, or mark it handled.`;
  if (row.kind === "not_due") return `${money} arrived for ${instalment(row.seq)}, which is not due yet, so it was not accepted. Record it now with the EUR amount, or mark it handled.`;
  if (row.kind === "check_deposit") return `${money} could not be finished automatically. Check it in Airwallex, then record it with the EUR amount, or mark it handled.`;
  if (row.kind === "short_payment") return `${euro(Math.max(due - eur, 0))} short on ${instalment(row.seq)}, more than the ${euro(effectiveTolerance(tolerance, due))} tolerance. Request the balance, or the funds approver overrides it.`;
  if (row.kind === "over_payment") return `${euro(Math.max(eur - due, 0))} over on ${instalment(row.seq)}. The player is paid in full. The funds approver records a refund or keeps it as credit.`;
  // Issue #363: a convert task with no deposit is money staff recorded as landed in Revolut (counted at the locked rate for now). Issue #452: the EUR amount entered replaces that
  // estimate and the tolerance check runs on it; until then Funds received (or the instalment advance) waits.
  if (row.kind === "convert" && !row.deposit_id) return `${money} landed in Revolut and is recorded${row.eur_minor !== null ? ` as ${euro(row.eur_minor)} at the locked rate for now` : ""}. Convert it in Revolut, then enter the EUR amount you got: the payment counts it and the tolerance check runs on it. This records no second payment.`;
  if (row.kind === "convert") return `${row.amount_minor !== null && row.currency ? moneyMinor(row.amount_minor, row.currency) : "The deposit"} is not converted to EUR. Convert it in Airwallex, then enter the EUR amount.`;
  return "Check this payment.";
}

function viewOf(row: ListedRow, tolerance: number): PaymentTaskView {
  const kind = isKind(row.kind) ? row.kind : "short_payment";
  let playerName = "";
  if (row.answers_json) { try { playerName = nameOf({ answers_json: row.answers_json }); } catch { playerName = ""; } }
  const diff = row.eur_minor !== null && row.due_minor !== null ? row.eur_minor - row.due_minor : null;
  return {
    id: row.id, kind, kindLabel: TASK_KIND_LABEL[kind], submissionId: row.submission_id, seq: row.seq, playerName: playerName || "Unmatched", reference: row.reference,
    received: row.amount_minor !== null && row.currency ? moneyMinor(row.amount_minor, row.currency) : null, currency: row.currency, amountMinor: row.amount_minor,
    eurRecorded: row.eur_minor !== null ? euro(row.eur_minor) : null, eurMinor: row.eur_minor, due: row.due_minor !== null ? euro(row.due_minor) : null, dueMinor: row.due_minor,
    difference: diff === null || diff === 0 ? null : `${diff < 0 ? "-" : "+"}${euro(Math.abs(diff))}`, todo: todoOf(row, tolerance),
    status: row.status, outcome: row.outcome, outcomeLabel: row.outcome ? TASK_OUTCOME_LABEL[row.outcome] ?? row.outcome : null, reason: row.reason, createdAt: row.created_at, doneAt: row.done_at,
    doneBy: row.done_by_name ?? row.done_by, depositId: row.deposit_id, bankReference: row.bank_reference, payerName: row.payer_name, note: row.deposit_note,
    request: row.request_text ?? null,
  };
}

const LIST_SQL = `SELECT t.*, s.answers_json, p.reference, COALESCE(a.name, a.email) AS done_by_name, d.reference_text AS bank_reference, d.payer_name, d.note AS deposit_note FROM payment_tasks t
  LEFT JOIN onboarding_submissions s ON s.id = t.submission_id LEFT JOIN payment_plans p ON p.submission_id = t.submission_id LEFT JOIN account a ON a.id = t.done_by
  LEFT JOIN airwallex_deposits d ON d.deposit_id = t.deposit_id`;

/** The open tasks (oldest first: the longest waiting on top), or the latest done ones (newest first, at most `limit`). */
export async function listPaymentTasks(database: D1Database, status: "open" | "done", limit = 100): Promise<PaymentTaskView[]> {
  const [{ results }, tolerance] = await Promise.all([
    database.prepare(`${LIST_SQL} WHERE t.status = ? ORDER BY ${status === "open" ? "t.created_at, t.rowid" : "t.done_at DESC, t.rowid DESC"} LIMIT ?`).bind(status, limit).all<ListedRow>(),
    readTolerance(database),
  ]);
  return results.map(row => viewOf(row, tolerance));
}
/** The tasks of one plan (open first, then done, newest first), for its review page. */
export async function tasksForPlan(database: D1Database, submissionId: string): Promise<PaymentTaskView[]> {
  try {
    const [{ results }, tolerance] = await Promise.all([
      database.prepare(`${LIST_SQL} WHERE t.submission_id = ? ORDER BY t.status = 'done', t.created_at DESC, t.rowid DESC LIMIT 20`).bind(submissionId).all<ListedRow>(),
      readTolerance(database),
    ]);
    return results.map(row => viewOf(row, tolerance));
  } catch { log("payment_tasks_read_failed"); return []; }
}
/** The open task count, for the Dashboard and the sidebar. A failed read is null (no badge). */
export async function openTaskCount(database: D1Database): Promise<number | null> {
  try { return (await database.prepare("SELECT COUNT(*) AS n FROM payment_tasks WHERE status = 'open'").first<{ n: number }>())?.n ?? 0; }
  catch { log("payment_tasks_count_failed"); return null; }
}

const reason = z.string().trim().min(1, "Give the reason.").max(1000, "Keep this under 1,000 characters.");
export const paymentTaskActionSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("request_balance") }),
  z.strictObject({ action: z.literal("override"), reason }),
  z.strictObject({ action: z.literal("refund"), reason }),
  z.strictObject({ action: z.literal("credit"), reason }),
  z.strictObject({ action: z.literal("convert"), eurAmount: z.string().trim().refine(amountOk, "Enter the EUR amount received after the conversion, for example 2494.00.") }),
  z.strictObject({ action: z.literal("match"), reference: z.string().trim().min(1, "Enter the player's payment reference, for example FXP-QAPRUF.").max(40, "Enter one payment reference, for example FXP-QAPRUF.") }),
  z.strictObject({ action: z.literal("resolve"), reason: reason }),
]);
export type PaymentTaskAction = z.infer<typeof paymentTaskActionSchema>;
/** Which kinds each action works on, and whether only the funds approver may do it. */
const ACTIONS: Record<PaymentTaskAction["action"], { kinds: readonly PaymentTaskKind[]; approver: boolean }> = {
  request_balance: { kinds: ["short_payment"], approver: false }, override: { kinds: ["short_payment"], approver: true },
  refund: { kinds: ["over_payment"], approver: true }, credit: { kinds: ["over_payment"], approver: true }, convert: { kinds: RECORD_TASK_KINDS, approver: false },
  match: { kinds: ["unmatched"], approver: false }, resolve: { kinds: RESOLVE_TASK_KINDS, approver: false },
};
const toMinor = (text: string) => { const [whole, fraction = ""] = normalizeAmount(text).split("."); return Number(whole) * 100 + Number(fraction.padEnd(2, "0")); };

type Staff = NonNullable<Parameters<typeof reviewerGate>[2]>;

/**
 * POST /api/payment-tasks/[id] `{ action, reason?, eurAmount? }` for a funds reviewer; Override, Refund and Keep as credit for the funds approver only (403 for anyone else). Answers
 * the open tasks and, for a task on a plan, that plan's updated review.
 */
export async function paymentTaskAction(request: Request, deps: FlowDeps, user: Parameters<typeof reviewerGate>[2], taskId: string): Promise<Response> {
  try {
    const denial = await reviewerGate(request, deps, user);
    if (denial) return denial;
    const actor = user as Staff;
    if (!ID.test(taskId)) return json({ error: "Task not found." }, 404);
    const parsed = paymentTaskActionSchema.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) {
      const fields: Record<string, string> = {};
      for (const issue of parsed.error.issues) { const key = issue.path.join("."); if (key && !(key in fields)) fields[key] = issue.message; }
      return json({ error: Object.values(fields)[0] ?? "Invalid request.", fields }, 400);
    }
    const body = parsed.data, rule = ACTIONS[body.action], database = deps.database;
    const approver = await canWithSettings(database, actor, "funds.approve");
    if (rule.approver && !approver) return json({ error: APPROVER_ONLY }, 403);
    const task = await database.prepare("SELECT * FROM payment_tasks WHERE id = ?").bind(taskId).first<TaskRow>();
    if (!task) return json({ error: "Task not found." }, 404);
    if (task.status !== "open") return json({ error: TASK_DONE }, 409);
    if (!rule.kinds.includes(task.kind as PaymentTaskKind)) return json({ error: "That action is not for this task." }, 409);
    const listed = async (message: string, submissionId: string | null) => json({ ok: true, message, tasks: await listPaymentTasks(database, "open"),
      ...(submissionId ? { review: await planReview(database, submissionId, { id: actor.id, reviewer: true, welcomePack: true, approver }, { zone: deps.zone, nowMs: (deps.now ?? Date.now)() }) } : {}) });
    if (body.action === "resolve") return await resolve(deps, actor.id, task, body.reason, listed);
    if (body.action === "match") {
      const matched = await matchByHand(deps, actor.id, task, body.reference);
      if (!matched.ok) return json({ error: matched.error }, matched.status);
      const fresh = await database.prepare("SELECT submission_id FROM airwallex_deposits WHERE deposit_id = ?").bind(task.deposit_id).first<{ submission_id: string | null }>();
      return listed(`Matched to ${matched.name || "the player"}. ${MATCHED[matched.outcome]}`, fresh?.submission_id ?? null);
    }
    const plan = task.submission_id ? await loadPlan(database, task.submission_id) : null;
    if (!plan) return json({ error: "This task has no player to act on." }, 409);
    const answer = async (message: string, extra: Record<string, unknown> = {}) => json({ ok: true, message, ...extra, tasks: await listPaymentTasks(database, "open"),
      review: await planReview(database, plan.submission_id, { id: actor.id, reviewer: true, welcomePack: true, approver }, { zone: deps.zone, nowMs: (deps.now ?? Date.now)() }) });
    if (body.action === "request_balance") return await requestBalance(deps, actor.id, plan, task, answer);
    if (body.action === "override") return await override(deps, actor.id, plan, task, body.reason, answer);
    if (body.action === "refund" || body.action === "credit") return await overpaymentDecision(deps, actor.id, plan, task, body.action, body.reason, answer);
    if (task.kind === "convert" && !task.deposit_id) return await revolutConverted(deps, actor.id, plan, task, toMinor(body.eurAmount), answer);
    return await convert(deps, actor.id, plan, task, toMinor(body.eurAmount), answer);
  } catch { log("payment_task_action_failed"); return json({ error: "The change could not be saved. Try again." }, 500); }
}

type Answer = (message: string, extra?: Record<string, unknown>) => Promise<Response>;
const MATCHED: Record<string, string> = {
  recorded: "The payment is recorded; see the player's evidence log.", task: "It needs a person: see its new task.", converting: "It is being converted to EUR; it is recorded when the conversion settles.",
  waiting: "Airwallex did not answer; the 15-minute job tries again.", busy: "It is being handled already.", ignored: "It was not a settled deposit.",
};

/** Mark as handled (a deposit task, a funds reviewer, with a note): the task closes, no payment is recorded. Logged on the player's evidence log when it has a player. */
async function resolve(deps: FlowDeps, actor: string, task: TaskRow, note: string, listed: (message: string, submissionId: string | null) => Promise<Response>): Promise<Response> {
  const database = deps.database, at = iso((deps.now ?? Date.now)());
  const closed = await database.prepare("UPDATE payment_tasks SET status = 'done', outcome = 'handled', reason = ?, done_by = ?, done_at = ? WHERE id = ? AND status = 'open'").bind(note, actor, at, task.id).run();
  if (closed.meta.changes !== 1) return json({ error: TASK_DONE }, 409);
  if (task.submission_id) await database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) VALUES (?,?,?,'payment_task_closed',?,?)")
    .bind(crypto.randomUUID(), task.submission_id, at, actor, JSON.stringify({ taskId: task.id, kind: task.kind, seq: task.seq, depositId: task.deposit_id, outcome: "handled", reason: note })).run().catch(() => log("payment_task_log_failed"));
  return listed(task.kind === "plan_change_request" ? "Marked as handled. The plan did not change." : "Marked as handled. No payment was recorded.", task.submission_id);
}
const claimEvent = (database: D1Database, input: { eventId: string; submissionId: string; at: string; kind: string; actor: string; detail: Record<string, unknown> }, where: string, binds: unknown[]) =>
  database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,?,?,? WHERE ${where}`)
    .bind(input.eventId, input.submissionId, input.at, input.kind, input.actor, JSON.stringify(input.detail), ...binds);
const openTask = "EXISTS (SELECT 1 FROM payment_tasks WHERE id = ? AND status = 'open')";
const closeTask = (database: D1Database, input: { taskId: string; outcome: string; reason?: string | null; eurMinor?: number | null; actor: string; at: string }, eventId: string) =>
  database.prepare(`UPDATE payment_tasks SET status = 'done', outcome = ?, reason = COALESCE(?, reason), eur_minor = COALESCE(?, eur_minor), done_by = ?, done_at = ? WHERE id = ? AND status = 'open' AND ${claimed}`)
    .bind(input.outcome, input.reason ?? null, input.eurMinor ?? null, input.actor, input.at, input.taskId, eventId);

/**
 * Request balance: email 28 with the balance on the recorded total now. If later recordings brought the instalment within the tolerance, nothing is sent and the task closes as
 * paid. Otherwise the task closes as "balance requested" (the state diagram's end for a reviewer), the event is logged, and email 28 goes once.
 */
async function requestBalance(deps: FlowDeps, actor: string, plan: PlanRow, task: TaskRow, answer: Answer): Promise<Response> {
  const database = deps.database, at = iso((deps.now ?? Date.now)()), seq = task.seq ?? 1, due = task.due_minor ?? 0, id = plan.submission_id;
  const recorded = (await database.prepare(`SELECT ${recordedSql(seq)} AS n`).bind(id).first<{ n: number }>())?.n ?? 0, tolerance = await readTolerance(database);
  const eventId = crypto.randomUUID(), balance = due - recorded, settled = toleranceAccepts(recorded, due, tolerance);
  const results = await database.batch([
    claimEvent(database, { eventId, submissionId: id, at, kind: settled ? "payment_task_closed" : "balance_requested", actor,
      detail: { taskId: task.id, seq, due: euro(due), received: euro(recorded), ...(settled ? { outcome: "paid" } : { balance: euro(balance) }) } }, `${openTask} AND ${recordedSql(seq)} = ?`, [task.id, id, recorded]),
    closeTask(database, { taskId: task.id, outcome: settled ? "paid" : "balance_requested", eurMinor: recorded, actor, at }, eventId),
  ]);
  if (results[0].meta.changes !== 1) return json({ error: TASK_STALE }, 409);
  if (settled) return answer("Nothing to request: the recorded payment is now within the tolerance. The task is done.");
  await later(deps, requestBalanceMails(deps, plan, { id: task.id, seq, dueMinor: due, eurMinor: recorded, currency: task.currency }));
  return answer(`Balance requested. Email 28 asks for ${euro(balance)} with the same reference.`, { balance: euro(balance) });
}

/**
 * Override (the funds approver, with a reason): the short payment counts as paid in full. The first payment: Funds received now, with no amount check (the player is in). A later
 * instalment: it closes as paid (its shortfall becomes the allowance), the overdue flag clears, the next one opens or, on the last, the plan is fully paid (email 30).
 */
async function override(deps: FlowDeps, actor: string, plan: PlanRow, task: TaskRow, reasonText: string, answer: Answer): Promise<Response> {
  const database = deps.database, seq = task.seq ?? 1, id = plan.submission_id;
  if (seq === 1) {
    if (!["proof_uploaded", "card_link_sent"].includes(plan.status)) return json({ error: TASK_STALE }, 409);
    const response = await runPlanAction(deps, actor, plan, { action: "funds_received" }, { override: { taskId: task.id, reason: reasonText } });
    if (!response.ok) return response;
    return answer("Accepted as paid in full. Funds received: the player is in.");
  }
  if (plan.status !== "funds_received" || plan.next_seq !== seq) return json({ error: TASK_STALE }, 409);
  const at = iso((deps.now ?? Date.now)()), eventId = crypto.randomUUID(), due = plan.next_due_minor ?? plan.split_second_minor ?? 0;
  const recorded = (await database.prepare(`SELECT ${recordedSql(seq)} AS n`).bind(id).first<{ n: number }>())?.n ?? 0;
  const results = await database.batch([
    claimEvent(database, { eventId, submissionId: id, at, kind: "payment_overridden", actor, detail: { taskId: task.id, seq, due: euro(due), received: euro(recorded), short: euro(Math.max(due - recorded, 0)), reason: reasonText } },
      `${openTask} AND EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ? AND next_seq = ?) AND ${recordedSql(seq)} = ?`, [task.id, id, seq, id, recorded]),
    closeTask(database, { taskId: task.id, outcome: "overridden", reason: reasonText, eurMinor: recorded, actor, at }, eventId),
    ...paidInFullStatements(database, plan, seq, at, actor, eventId, { override: true }),
  ]);
  if (results[0].meta.changes !== 1) return json({ error: TASK_STALE }, 409);
  await later(deps, paymentRecordedMails(deps, plan, { seq, accepted: true }));
  return answer(`Accepted as paid in full. ${seq === (plan.schedule_json ? (JSON.parse(plan.schedule_json) as unknown[]).length : 2) ? "The plan is fully paid." : "The next instalment is open."}`);
}

/** Refund or Keep as credit (the funds approver, with a reason): the choice is recorded and logged. No money moves; a refund is sent by hand. */
async function overpaymentDecision(deps: FlowDeps, actor: string, plan: PlanRow, task: TaskRow, decision: "refund" | "credit", reasonText: string, answer: Answer): Promise<Response> {
  const database = deps.database, at = iso((deps.now ?? Date.now)()), eventId = crypto.randomUUID(), over = (task.eur_minor ?? 0) - (task.due_minor ?? 0);
  const results = await database.batch([
    claimEvent(database, { eventId, submissionId: plan.submission_id, at, kind: "overpayment_decision", actor, detail: { taskId: task.id, seq: task.seq, decision, over: euro(Math.max(over, 0)), reason: reasonText } }, openTask, [task.id]),
    closeTask(database, { taskId: task.id, outcome: decision, reason: reasonText, actor, at }, eventId),
  ]);
  if (results[0].meta.changes !== 1) return json({ error: TASK_DONE }, 409);
  return answer(decision === "refund" ? `Refund of ${euro(Math.max(over, 0))} recorded. Send it by hand; the portal moves no money.` : `${euro(Math.max(over, 0))} kept as credit.`);
}

/**
 * Convert (a funds reviewer): the EUR amount the deposit came to. The task is claimed first (a second click finds it done), then the payment is recorded from the deposit with the
 * same rules as by hand (`record_payment`, source `airwallex`): within the tolerance or over, the first payment is accepted with Funds received at once; more than it short opens
 * a short payment task. If the recording is refused, the task opens again.
 */
async function convert(deps: FlowDeps, actor: string, plan: PlanRow, task: TaskRow, eurMinor: number, answer: Answer): Promise<Response> {
  const database = deps.database, at = iso((deps.now ?? Date.now)()), seq = task.seq ?? 1, eventId = crypto.randomUUID();
  const claim = await database.batch([
    claimEvent(database, { eventId, submissionId: plan.submission_id, at, kind: "convert_entered", actor, detail: { taskId: task.id, seq, received: task.amount_minor !== null && task.currency ? moneyMinor(task.amount_minor, task.currency) : null, eur: euro(eurMinor) } }, openTask, [task.id]),
    closeTask(database, { taskId: task.id, outcome: "converted", eurMinor, actor, at }, eventId),
  ]);
  if (claim[0].meta.changes !== 1) return json({ error: TASK_DONE }, 409);
  const foreign = !!task.currency && task.currency !== "EUR" && (task.amount_minor ?? 0) > 0;
  const body = { action: "record_payment", seq, method: "bank_transfer", amount: eurMinor, receivedOn: task.created_at.slice(0, 10),
    ...(foreign ? { currency: task.currency, receivedAmount: task.amount_minor } : {}) } as unknown as PlanActionBody;
  const recorded = await runPlanAction(deps, actor, plan, body, { source: "airwallex", depositId: task.deposit_id });
  if (!recorded.ok) {
    // The recording was refused (the plan moved on, or the payment is already in): the task is open again, as it was.
    await database.batch([
      database.prepare("UPDATE payment_tasks SET status = 'open', outcome = NULL, eur_minor = ?, done_by = NULL, done_at = NULL WHERE id = ? AND outcome = 'converted'").bind(task.eur_minor, task.id),
      database.prepare("DELETE FROM plan_events WHERE id = ?").bind(eventId),
    ]);
    return recorded;
  }
  const result = await recorded.json() as { accepted?: boolean; task?: string };
  const evidence = () => depositRecordedByHand(deps, task.deposit_id, actor, eurMinor, task.due_minor);
  if (seq === 1 && result.accepted) {
    const fresh = await loadPlan(database, plan.submission_id);
    const funds = fresh ? await runPlanAction(deps, actor, fresh, { action: "funds_received" }, { source: "airwallex" }) : null;
    await evidence();
    if (funds?.ok) return answer(`${euro(eurMinor)} recorded and accepted as paid in full. Funds received: the player is in.`);
    return answer(`${euro(eurMinor)} recorded. Funds received could not be ticked; open the player and tick it.`);
  }
  await evidence();
  return answer(result.task === "short_payment" ? `${euro(eurMinor)} recorded. It is short by more than the tolerance, so a short payment task is open.` : `${euro(eurMinor)} recorded.`);
}

/**
 * Issue #363 (R2 §5.1): the EUR amount Revolut gave for money staff already recorded (a convert task with no deposit). The payment is not recorded again: the evidence log keeps the
 * amount next to the EUR value counted at the locked rate. Nothing goes to Zoho (#450).
 *
 * Issue #452 (R2 §5.1, "Entering the EUR amount completes the task and runs the tolerance check"): the Revolut parts of this task now count the entered amount (shared over the
 * parts by what each received), and the tolerance check of a payment recorded by hand runs on the instalment's new total (`toleranceCheck`): within it, accepted with the
 * variance logged (`fx_variance`) and, on the first payment, Funds received ticked as for an Airwallex conversion; more than it short, a short payment task for the funds
 * reviewers; more than it over, an over payment task for the funds approver. A task opened before #452 whose payment already moved on (Funds received ticked, or a later instalment
 * no longer payable) keeps the old behaviour: the amount is logged only.
 */
async function revolutConverted(deps: FlowDeps, actor: string, plan: PlanRow, task: TaskRow, eurMinor: number, answer: Answer): Promise<Response> {
  const database = deps.database, at = iso((deps.now ?? Date.now)()), eventId = crypto.randomUUID(), seq = task.seq ?? 1, id = plan.submission_id;
  const received = task.amount_minor !== null && task.currency ? moneyMinor(task.amount_minor, task.currency) : null;
  const summary = (counted: number | null, tail: string) => {
    const difference = counted === null ? null : eurMinor - counted;
    return `${received ?? "Revolut money"} converted in Revolut to ${euro(eurMinor)}${counted !== null ? ` (${euro(counted)} counted at the locked rate${difference ? `, ${difference > 0 ? "+" : "-"}${euro(Math.abs(difference))}` : ""})` : ""}. ${tail}`;
  };
  const live = seq === 1 ? plan.status === "proof_uploaded" && !plan.funds_received_at : plan.status === "funds_received" && plan.next_seq === seq;
  if (!live) {
    const counted = task.eur_minor, difference = counted === null ? null : eurMinor - counted;
    const results = await database.batch([
      claimEvent(database, { eventId, submissionId: id, at, kind: "convert_entered", actor, detail: { taskId: task.id, seq, receivedIn: "revolut", received, eur: euro(eurMinor),
        ...(counted !== null ? { counted: euro(counted) } : {}), ...(difference ? { differenceMinor: difference } : {}), summary: summary(counted, "No second payment recorded.") } }, openTask, [task.id]),
      closeTask(database, { taskId: task.id, outcome: "converted", eurMinor, actor, at }, eventId),
    ]);
    if (results[0].meta.changes !== 1) return json({ error: TASK_DONE }, 409);
    return answer(`${euro(eurMinor)} entered. The payment had already moved on, so nothing else changes.`);
  }
  // The Revolut parts of this task: recorded in its currency since it opened (a later task of the same currency opens only after this one is done).
  const { results: parts } = await database.prepare(`SELECT id, amount_minor, received_minor FROM plan_payments WHERE submission_id = ? AND seq = ? AND received_in = 'revolut' AND currency = ?
    AND rejected_at IS NULL AND recorded_at IS NOT NULL AND recorded_at >= ? ORDER BY recorded_at, created_at, rowid`).bind(id, seq, task.currency, task.created_at).all<{ id: string; amount_minor: number | null; received_minor: number | null }>();
  if (!parts.length) return json({ error: "The Revolut payment of this task is no longer recorded (it was voided). Record it again, or mark the task handled." }, 409);
  const share = parts.reduce((sum, part) => sum + (part.received_minor ?? 0), 0);
  const amounts = parts.map(part => share > 0 ? Math.floor(eurMinor * (part.received_minor ?? 0) / share) : 0);
  amounts[amounts.length - 1] = eurMinor - amounts.slice(0, -1).reduce((sum, amount) => sum + amount, 0);
  if (amounts.some(amount => amount <= 0)) return json({ error: "Enter the EUR amount Revolut gave for all of this money.", fields: { eurAmount: "Enter the EUR amount received after the conversion." } }, 400);
  const counted = parts.reduce((sum, part) => sum + (part.amount_minor ?? 0), 0);
  const before = (await database.prepare(`SELECT ${recordedSql(seq)} AS n`).bind(id).first<{ n: number }>())?.n ?? 0, total = before - counted + eurMinor;
  const due = seq === 1 ? dueOf(plan, 1) : plan.next_due_minor ?? plan.split_second_minor ?? 0;
  const check = await toleranceCheck(database, plan, { seq, due, total, method: "bank_transfer", currency: task.currency ?? "EUR", amountMinor: task.amount_minor ?? 0, paymentId: task.payment_id,
    depositId: null, at, actor, cardOnly: false }, eventId);
  const outcome = check.accepted ? (check.task === "over_payment" ? "over" : "accepted") : "short";
  const tail = `No second payment recorded. Tolerance check on ${euro(total)} of ${euro(due)}: ${outcome === "short" ? "short by more than it, short payment task open." : outcome === "over" ? "over by more than it, over payment task open." : "within it, accepted."}`;
  const state = seq === 1 ? "EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND status = 'proof_uploaded' AND flow_version = 2)" : "EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ? AND next_seq = ?)";
  const results = await database.batch([
    claimEvent(database, { eventId, submissionId: id, at, kind: "convert_entered", actor, detail: { taskId: task.id, seq, receivedIn: "revolut", received, eur: euro(eurMinor), counted: euro(counted),
      ...(eurMinor !== counted ? { differenceMinor: eurMinor - counted } : {}), due: euro(due), total: euro(total), checked: outcome, summary: summary(counted, tail) } },
      `${openTask} AND ${recordedSql(seq)} = ? AND ${state}`, [task.id, id, before, id, ...(seq === 1 ? [] : [seq])]),
    ...parts.map((part, index) => database.prepare(`UPDATE plan_payments SET amount_minor = ? WHERE id = ? AND rejected_at IS NULL AND recorded_at IS NOT NULL AND ${claimed}`).bind(amounts[index], part.id, eventId)),
    closeTask(database, { taskId: task.id, outcome: "converted", eurMinor, actor, at }, eventId),
    ...check.statements,
  ]);
  if (results[0].meta.changes !== 1) return json({ error: TASK_STALE }, 409);
  await later(deps, paymentRecordedMails(deps, plan, { seq, accepted: check.accepted }));
  if (seq === 1 && check.accepted) {
    const fresh = await loadPlan(database, id);
    const funds = fresh ? await runPlanAction(deps, actor, fresh, { action: "funds_received" }) : null;
    const over = check.task === "over_payment" ? " It is over by more than the tolerance, so an over payment task is open for the funds approver." : "";
    if (funds?.ok) return answer(`${euro(eurMinor)} entered and accepted as paid in full. Funds received: the player is in.${over}`, { accepted: true, ...(check.task ? { task: check.task } : {}) });
    return answer(`${euro(eurMinor)} entered and within the tolerance. Funds received could not be ticked; open the player and tick it.${over}`, { accepted: true, ...(check.task ? { task: check.task } : {}) });
  }
  if (!check.accepted) return answer(`${euro(eurMinor)} entered. It is short by more than the tolerance, so a short payment task is open.`, { accepted: false, task: "short_payment" });
  return answer(`${euro(eurMinor)} entered and accepted as paid in full.${check.task === "over_payment" ? " It is over by more than the tolerance, so an over payment task is open for the funds approver." : ""}`, { accepted: true, ...(check.task ? { task: check.task } : {}) });
}

/** Whether this viewer is the funds approver (for pages that show approver-only buttons). */
export const viewerIsApprover = (database: D1Database, accountId: string) => isFundsApprover(database, accountId).catch(() => false);
