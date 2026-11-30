import { z } from "zod";
import { euro, moneyMinor } from "@/lib/payment-plan";
import type { PlanActionBody } from "@/lib/payment-plan";
import { amountOk, normalizeAmount } from "@/lib/onboarding";
import { paymentRecordedMails, requestBalanceMails } from "./event-mails";
import { APPROVER_ONLY, effectiveTolerance, isFundsApprover, loadPlan, nameOf, paidInFullStatements, planReview, readTolerance, reviewerGate, runPlanAction, toleranceAccepts } from "./payment-flow";
import type { FlowDeps, PaymentTaskKind, PlanRow } from "./payment-flow";
import { canWithSettings } from "./permissions";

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

export const TASK_KIND_LABEL: Record<PaymentTaskKind, string> = { short_payment: "Short payment", over_payment: "Over payment", convert: "Convert to EUR" };
export const TASK_OUTCOME_LABEL: Record<string, string> = {
  balance_requested: "Balance requested", overridden: "Accepted as paid in full (override)", refund: "Refund (sent by hand)", credit: "Kept as credit", converted: "EUR amount entered", paid: "Paid within the tolerance",
};
export const TASK_DONE = "This task is already done. Reload the page.";
export const TASK_STALE = "This payment changed since you opened the page. Reload and try again.";

/** One task as the Payment tasks page and the player's review show it. Amounts are display text; `eurMinor`, `dueMinor` and `amountMinor` are for the convert form's check. */
export type PaymentTaskView = {
  id: string; kind: PaymentTaskKind; kindLabel: string; submissionId: string | null; seq: number | null; playerName: string; reference: string | null;
  received: string | null; currency: string | null; amountMinor: number | null; eurRecorded: string | null; eurMinor: number | null; due: string | null; dueMinor: number | null; difference: string | null; todo: string;
  status: "open" | "done"; outcome: string | null; outcomeLabel: string | null; reason: string | null; createdAt: string; doneAt: string | null; doneBy: string | null; depositId: string | null;
};
type TaskRow = {
  id: string; kind: string; submission_id: string | null; seq: number | null; deposit_id: string | null; payment_id: string | null; currency: string | null; amount_minor: number | null; eur_minor: number | null;
  due_minor: number | null; status: "open" | "done"; outcome: string | null; reason: string | null; created_at: string; done_by: string | null; done_at: string | null;
};
type ListedRow = TaskRow & { answers_json: string | null; reference: string | null; done_by_name: string | null };

const isKind = (kind: string): kind is PaymentTaskKind => kind in TASK_KIND_LABEL;
const instalment = (seq: number | null) => !seq || seq === 1 ? "the first payment" : `instalment ${seq}`;

/** What to do, in one line, from the task's numbers and the tolerance. */
function todoOf(row: TaskRow, tolerance: number): string {
  const due = row.due_minor ?? 0, eur = row.eur_minor ?? 0;
  if (row.kind === "short_payment") return `${euro(Math.max(due - eur, 0))} short on ${instalment(row.seq)}, more than the ${euro(effectiveTolerance(tolerance, due))} tolerance. Request the balance, or the funds approver overrides it.`;
  if (row.kind === "over_payment") return `${euro(Math.max(eur - due, 0))} over on ${instalment(row.seq)}. The player is paid in full. The funds approver records a refund or keeps it as credit.`;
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
    doneBy: row.done_by_name ?? row.done_by, depositId: row.deposit_id,
  };
}

const LIST_SQL = `SELECT t.*, s.answers_json, p.reference, COALESCE(a.name, a.email) AS done_by_name FROM payment_tasks t LEFT JOIN onboarding_submissions s ON s.id = t.submission_id
  LEFT JOIN payment_plans p ON p.submission_id = t.submission_id LEFT JOIN account a ON a.id = t.done_by`;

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
]);
export type PaymentTaskAction = z.infer<typeof paymentTaskActionSchema>;
/** Which kind each action works on, and whether only the funds approver may do it. */
const ACTIONS: Record<PaymentTaskAction["action"], { kind: PaymentTaskKind; approver: boolean }> = {
  request_balance: { kind: "short_payment", approver: false }, override: { kind: "short_payment", approver: true },
  refund: { kind: "over_payment", approver: true }, credit: { kind: "over_payment", approver: true }, convert: { kind: "convert", approver: false },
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
    if (task.kind !== rule.kind) return json({ error: "That action is not for this task." }, 409);
    const plan = task.submission_id ? await loadPlan(database, task.submission_id) : null;
    if (!plan) return json({ error: "This task has no player to act on." }, 409);
    const answer = async (message: string, extra: Record<string, unknown> = {}) => json({ ok: true, message, ...extra, tasks: await listPaymentTasks(database, "open"),
      review: await planReview(database, plan.submission_id, { id: actor.id, reviewer: true, welcomePack: true, approver }, { zone: deps.zone, nowMs: (deps.now ?? Date.now)() }) });
    if (body.action === "request_balance") return await requestBalance(deps, actor.id, plan, task, answer);
    if (body.action === "override") return await override(deps, actor.id, plan, task, body.reason, answer);
    if (body.action === "refund" || body.action === "credit") return await overpaymentDecision(deps, actor.id, plan, task, body.action, body.reason, answer);
    return await convert(deps, actor.id, plan, task, toMinor(body.eurAmount), answer);
  } catch { log("payment_task_action_failed"); return json({ error: "The change could not be saved. Try again." }, 500); }
}

type Answer = (message: string, extra?: Record<string, unknown>) => Promise<Response>;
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
  if (seq === 1 && result.accepted) {
    const fresh = await loadPlan(database, plan.submission_id);
    const funds = fresh ? await runPlanAction(deps, actor, fresh, { action: "funds_received" }, { source: "airwallex" }) : null;
    if (funds?.ok) return answer(`${euro(eurMinor)} recorded and accepted as paid in full. Funds received: the player is in.`);
    return answer(`${euro(eurMinor)} recorded. Funds received could not be ticked; open the player and tick it.`);
  }
  return answer(result.task === "short_payment" ? `${euro(eurMinor)} recorded. It is short by more than the tolerance, so a short payment task is open.` : `${euro(eurMinor)} recorded.`);
}

/** Whether this viewer is the funds approver (for pages that show approver-only buttons). */
export const viewerIsApprover = (database: D1Database, accountId: string) => isFundsApprover(database, accountId).catch(() => false);
