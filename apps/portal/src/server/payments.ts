import { z } from "zod";
import { dateOk, withDefaults } from "@/lib/onboarding";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { canView } from "@/lib/player-approvals";
import type { ApprovalStatus } from "@/lib/player-approvals";
import { MAX_INSTALLMENTS, NOTE_MAX, PAYABLE_STATUSES, PRICE_EDIT_STATUSES, businessToday, formatMinor, historyOf, livePayments, livePriceEntry, parseMinor, paymentsDetail, priceEditKey, scheduleOf, splitInstallment, summarize, validateSchedule } from "@/lib/payments";
import type { HistoryRow } from "@/lib/payments";
import { ID, denied, gate, json, log } from "./closers";
import type { CloserDeps, CloserViewer } from "./closers";
import { approveSchedule, loadActorNames, loadInstallments, loadLedger, postEntries, postEntry, postSchedule, splitScheduleStatements } from "./payments-ledger";
import type { NewEntry } from "./payments-ledger";

/**
 * Payments API on Closer > Player Detail (plan 0037): the ledger summary and history, a reported payment, its verification and reversal, and the installment
 * schedule. Same gate as the Closer Dashboard (same origin on POST, session 401, active admin or closer past the default password 403, rate limit 429): a closer
 * only reaches their own submissions and another closer's id answers 404. Verifying and approving are admin-only (`canView`: an active admin past the default
 * password), checked before anything is looked up. Every write goes through `postEntries`, the only writer of the ledger. Errors are generic; logs carry an event name only.
 */
export type PaymentsDeps = CloserDeps & { /** The business time zone for "today" (default Asia/Manila). */ zone?: string; newId?: () => string };

type Submission = { id: string; status: ApprovalStatus; answers_json: string; submitted_by_user_id: string | null; ghl_contact_id: string | null; replaced: number };
/** Who may verify, approve and reverse anything: the same rule as reviewing applications. */
const isAdmin = (user: CloserViewer) => canView({ ...user, hubs: [], isPlayerApprover: false });
const planOf = (submission: Submission) => withDefaults(JSON.parse(submission.answers_json) as Partial<OnboardingAnswers>).paymentPlan;
const priceEditable = (submission: Submission) => (PRICE_EDIT_STATUSES as readonly string[]).includes(submission.status) && submission.replaced === 0;
const payable = (submission: Submission) => (PAYABLE_STATUSES as readonly string[]).includes(submission.status) && submission.replaced === 0;
const STALE = "This payment changed while you were working. Reload to see its current status.";

async function access(request: Request, deps: PaymentsDeps, id: string, options: { admin?: boolean } = {}) {
  const denial = await gate(request, deps);
  if (denial instanceof Response) return denial;
  const { user } = denial, admin = isAdmin(user);
  // The role is checked before anything is looked up, so a closer is refused the same way whatever id they send.
  if (options.admin && !admin) return denied(403, "Only an admin can do this.");
  if (!ID.test(id)) return denied(404, "Player not found.");
  const submission = await deps.database.prepare(`SELECT s.id, s.status, s.answers_json, s.submitted_by_user_id, s.ghl_contact_id,
      EXISTS (SELECT 1 FROM onboarding_submissions r WHERE r.resubmitted_from = s.id) AS replaced FROM onboarding_submissions s WHERE s.id = ?`).bind(id).first<Submission>();
  if (!submission || (!admin && submission.submitted_by_user_id !== user.id)) return denied(404, "Player not found.");
  const now = (deps.now ?? Date.now)();
  return { user, admin, submission, at: new Date(now).toISOString(), today: businessToday(deps.zone ?? "Asia/Manila", now), newId: deps.newId ?? (() => crypto.randomUUID()) };
}

async function stateOf(database: D1Database, submissionId: string) {
  const [lines, installments] = await Promise.all([loadLedger(database, submissionId), loadInstallments(database, submissionId)]);
  const history = historyOf(lines);
  return { lines, installments, history, summary: summarize(lines), schedule: scheduleOf(installments) };
}
const body = (request: Request) => request.json().catch(() => undefined);
const paymentRow = (history: readonly HistoryRow[], entryId: string) => history.find(row => row.kind === "payment" && row.entryId === entryId);

/** When the player uploaded each receipt through a payment link (plan 0079), oldest first. A corrected registration has its own links, so it lists only its own. */
const loadUploads = async (database: D1Database, submissionId: string) => (await database.prepare("SELECT used_at AS at FROM payment_links WHERE submission_id = ? AND used_at IS NOT NULL ORDER BY used_at").bind(submissionId).all<{ at: string }>()).results;

/** The payments detail as the viewer may see and act on it. */
async function detailFor(deps: PaymentsDeps, found: Exclude<Awaited<ReturnType<typeof access>>, Response>) {
  const { user, admin, submission, today } = found, id = submission.id;
  const [state, names, uploads] = await Promise.all([stateOf(deps.database, id), loadActorNames(deps.database, id), loadUploads(deps.database, id)]);
  return paymentsDetail({ lines: state.lines, installments: state.installments, plan: planOf(submission), submissionStatus: submission.status, replaced: submission.replaced === 1, own: submission.submitted_by_user_id === user.id, admin, today, names, uploads });
}

/** Summary, history, schedule and what this viewer may do. */
export async function listPayments(request: Request, deps: PaymentsDeps, id: string) {
  try {
    const found = await access(request, deps, id);
    if (found instanceof Response) return found;
    return json(await detailFor(deps, found), 200);
  } catch {
    log("payments_read_failed");
    return denied(500, "Payments could not be loaded. Try again.");
  }
}

const addSchema = z.strictObject({
  amount: z.string().trim().min(1).max(30), paidOn: z.string().trim().max(10),
  note: z.string().trim().max(NOTE_MAX).default(""), currency: z.string().trim().max(3).optional(),
});

/** A reported payment: unverified until an admin verifies it. Refused for a wrong currency, a future date, or more than the price leaves room for. */
export async function addPayment(request: Request, deps: PaymentsDeps, id: string) {
  try {
    const found = await access(request, deps, id);
    if (found instanceof Response) return found;
    const { user, submission, at, today, newId } = found;
    const parsed = addSchema.safeParse(await body(request));
    if (!parsed.success) return denied(400, "Check the amount, date and note and try again.");
    const { amount, paidOn, note, currency } = parsed.data, minor = parseMinor(amount);
    if (minor === undefined) return denied(400, "Enter the amount as a number above zero with up to two decimals.");
    if (!dateOk(paidOn)) return denied(400, "Enter a real payment date.");
    if (paidOn > today) return denied(400, "The payment date cannot be in the future.");
    if (!payable(submission)) return denied(409, "Payments can only be added to a pending or approved application that has not been replaced.");
    const state = await stateOf(deps.database, id), { summary } = state;
    if (summary.priceMinor <= 0) return denied(409, "This application has no price and currency, so payments cannot be recorded.");
    if (currency && currency !== summary.currency) return denied(400, `Payments are in ${summary.currency}, the currency of the price.`);
    if (minor > summary.unreportedMinor) return denied(400, summary.unreportedMinor > 0 ? `Reported payments cannot be more than the price. Enter at most ${formatMinor(summary.unreportedMinor, summary.currency)}.` : "Reported payments already cover the price.");
    const entryId = newId();
    const entry: NewEntry = { entryId, type: "payment_reported", submissionId: id, currency: summary.currency, amountMinor: minor, paidOn, note, actorUserId: user.id, at, ghlContactId: submission.ghl_contact_id };
    const payments = [...livePayments(state.history), { entryId, amountMinor: minor, paidOn }];
    const result = await postEntry(deps.database, entry, { after: splitScheduleStatements(deps.database, { submissionId: id, priceMinor: summary.priceMinor, plan: planOf(submission), payments, installments: state.installments, actorUserId: user.id, at }) });
    // Zero changes means the price no longer left room (another payment went in first).
    if (result.conflict || !result.posted) return denied(409, "Another payment was recorded at the same time. Reload and check what is left.");
    return json({ ok: true, entryId }, 200);
  } catch {
    log("payment_add_failed");
    return denied(500, "The payment could not be saved. Try again.");
  }
}

/** An admin confirms one reported payment. Verified once only (the unique index answers a second try with 409). */
export async function verifyPayment(request: Request, deps: PaymentsDeps, id: string, entryId: string) {
  try {
    const found = await access(request, deps, id, { admin: true });
    if (found instanceof Response) return found;
    const { user, submission, at, newId } = found;
    if (!ID.test(entryId)) return denied(404, "Payment not found.");
    const { history } = await stateOf(deps.database, id), row = paymentRow(history, entryId);
    if (!row) return denied(404, "Payment not found.");
    if (row.state !== "provisional") return denied(409, row.state === "verified" ? "This payment is already verified." : "This payment was removed and cannot be verified.");
    const result = await postEntry(deps.database, { entryId: newId(), type: "payment_verified", relatedEntryId: entryId, submissionId: id, currency: row.currency, amountMinor: row.amountMinor, paidOn: row.paidOn, actorUserId: user.id, at, ghlContactId: submission.ghl_contact_id });
    if (result.conflict || !result.posted) return denied(409, STALE);
    return json({ ok: true }, 200);
  } catch {
    log("payment_verify_failed");
    return denied(500, "The payment could not be verified. Try again.");
  }
}

const reverseSchema = z.strictObject({ reason: z.string().trim().min(1, "Give a reason.").max(NOTE_MAX) });

/** Undoes a payment, with a reason. A closer: own, unverified payments. An admin: any, and a verified one has its verification reversed with it. */
export async function reversePayment(request: Request, deps: PaymentsDeps, id: string, entryId: string) {
  try {
    const found = await access(request, deps, id);
    if (found instanceof Response) return found;
    const { user, admin, submission, at, newId } = found;
    if (!ID.test(entryId)) return denied(404, "Payment not found.");
    const parsed = reverseSchema.safeParse(await body(request));
    if (!parsed.success) return denied(400, parsed.error.issues[0]?.message ?? "Give a reason.");
    const state = await stateOf(deps.database, id), row = paymentRow(state.history, entryId);
    if (!row) return denied(404, "Payment not found.");
    if (row.state === "reversed") return denied(409, "This payment was already removed.");
    if (row.state === "verified" && !admin) return denied(403, "Only an admin can reverse a verified payment.");
    const common = { submissionId: id, currency: row.currency, note: parsed.data.reason, actorUserId: user.id, at, ghlContactId: submission.ghl_contact_id };
    const verification = state.history.find(item => item.kind === "verification" && item.relatedEntryId === entryId);
    const entries: NewEntry[] = [];
    if (row.state === "verified" && verification) entries.push({ ...common, entryId: newId(), type: "reversal", reverses: "payment_verified", relatedEntryId: verification.entryId, amountMinor: verification.amountMinor });
    entries.push({ ...common, entryId: newId(), type: "reversal", reverses: "payment_reported", relatedEntryId: entryId, amountMinor: row.amountMinor });
    const rest = livePayments(state.history).filter(item => item.entryId !== entryId);
    const result = await postEntries(deps.database, entries, { after: splitScheduleStatements(deps.database, { submissionId: id, priceMinor: state.summary.priceMinor, plan: planOf(submission), payments: rest, installments: state.installments, actorUserId: user.id, at }) });
    if (result.conflict || result.posted.some(done => !done)) return denied(409, STALE);
    return json({ ok: true }, 200);
  } catch {
    log("payment_reverse_failed");
    return denied(500, "The payment could not be removed. Try again.");
  }
}

const priceSchema = z.strictObject({ amount: z.string().trim().min(1).max(30), reason: z.string().trim().min(1, "Give a reason.").max(NOTE_MAX) });

/**
 * An admin corrects the total program price before the decision (plan 0049), with a reason: the live price entry is reversed and a new price entry in the same currency
 * is posted in one batch (the closer's answers are not touched). Refused when the new price is not above zero, equals the current one, is below the payments already reported
 * (verified or not), or leaves a schedule larger than the price. A Split schedule is recalculated from the new price in the same batch.
 */
export async function editPrice(request: Request, deps: PaymentsDeps, id: string) {
  try {
    const found = await access(request, deps, id, { admin: true });
    if (found instanceof Response) return found;
    const { user, submission, at, newId } = found;
    const parsed = priceSchema.safeParse(await body(request));
    if (!parsed.success) return denied(400, parsed.error.issues[0]?.message === "Give a reason." ? "Give a reason." : "Enter the new price and a reason.");
    const { amount, reason } = parsed.data, minor = parseMinor(amount);
    if (minor === undefined) return denied(400, "Enter the price as a number above zero with up to two decimals.");
    if (!priceEditable(submission)) return denied(409, "The price can only be changed while the application is pending or has changes requested.");
    const state = await stateOf(deps.database, id), { summary } = state, price = livePriceEntry(state.lines);
    if (!price) return denied(409, "This application has no price and currency to change.");
    if (minor === price.amountMinor) return denied(400, `The price is already ${formatMinor(price.amountMinor, price.currency)}.`);
    if (minor < summary.reportedMinor) return denied(400, `The price cannot be below the payments already reported (${formatMinor(summary.reportedMinor, price.currency)}).`);
    const plan = planOf(submission), payments = livePayments(state.history);
    // A schedule that is replaced in this batch needs no check; any other has to fit the new price (a proposed Custom one too, or approving it later would exceed the price).
    const replaced = plan === "split" && splitInstallment(minor, payments) !== null, total = (items: readonly { amountMinor: number }[]) => items.reduce((sum, item) => sum + item.amountMinor, 0);
    if (!replaced && Math.max(total(state.schedule.effective), total(state.schedule.pending?.installments ?? [])) > minor) {
      return denied(400, plan === "custom" ? "The installment schedule adds up to more than the new price. Propose a new schedule first." : "The new price leaves nothing for the second payment of the Split plan. Enter a price above the first payment.");
    }
    const reversalId = newId(), priceId = newId();
    const common = { submissionId: id, currency: price.currency, actorUserId: user.id, at, ghlContactId: submission.ghl_contact_id };
    const entries: NewEntry[] = [
      { ...common, entryId: reversalId, type: "reversal", reverses: "price", relatedEntryId: price.entryId, amountMinor: price.amountMinor, note: reason, priceEdit: { newPriceMinor: minor } },
      { ...common, entryId: priceId, type: "price", amountMinor: minor, entryKey: priceEditKey(reversalId), after: reversalId },
    ];
    const result = await postEntries(deps.database, entries, { after: splitScheduleStatements(deps.database, { submissionId: id, priceMinor: minor, plan, payments, installments: state.installments, actorUserId: user.id, at, guardEntryId: priceId }) });
    // Zero changes mean a guard refused: the price was already changed, a payment went in meanwhile, or the application was decided. A unique index means a double click.
    if (result.conflict || result.posted.some(done => !done)) return denied(409, "The price or the payments changed while you were working. Reload and try again.");
    return json(await detailFor(deps, found).catch(() => ({ ok: true })), 200);
  } catch {
    log("price_edit_failed");
    return denied(500, "The price could not be saved. Try again.");
  }
}

const scheduleSchema = z.strictObject({ installments: z.array(z.strictObject({ dueDate: z.string().trim().max(10), amount: z.string().trim().max(30) })).max(MAX_INSTALLMENTS) });

/** A new Custom schedule revision (1 to 12 installments, adding up to no more than the price). It counts only once an admin approves it. */
export async function proposeSchedule(request: Request, deps: PaymentsDeps, id: string) {
  try {
    const found = await access(request, deps, id);
    if (found instanceof Response) return found;
    const { user, submission, at } = found;
    const parsed = scheduleSchema.safeParse(await body(request));
    if (!parsed.success) return denied(400, `Enter between 1 and ${MAX_INSTALLMENTS} installments.`);
    if (planOf(submission) !== "custom") return denied(409, "Only a Custom payment plan has a schedule entered by hand.");
    if (!payable(submission)) return denied(409, "The schedule can only be changed on a pending or approved application that has not been replaced.");
    const state = await stateOf(deps.database, id), checked = validateSchedule(parsed.data.installments, state.summary.priceMinor);
    if (!checked.ok) return denied(400, checked.error);
    const revision = state.schedule.latestRevision + 1;
    if (!(await postSchedule(deps.database, { submissionId: id, revision, installments: checked.installments, requiresApproval: true, actorUserId: user.id, at }))) return denied(409, "The schedule changed while you were working. Reload and try again.");
    return json({ ok: true, revision }, 200);
  } catch {
    log("schedule_propose_failed");
    return denied(500, "The schedule could not be saved. Try again.");
  }
}

const approveSchema = z.strictObject({ revision: z.number().int().min(1).max(1_000_000) });

/** An admin approves the newest proposed revision; until then the previous approved schedule (or none) stands. */
export async function approvePaymentSchedule(request: Request, deps: PaymentsDeps, id: string) {
  try {
    const found = await access(request, deps, id, { admin: true });
    if (found instanceof Response) return found;
    const { user, at } = found;
    const parsed = approveSchema.safeParse(await body(request));
    if (!parsed.success) return denied(400, "Invalid request.");
    const approved = await approveSchedule(deps.database, { submissionId: id, revision: parsed.data.revision, actorUserId: user.id, at });
    if (approved === 0) return denied(409, "That schedule is not waiting for approval any more. Reload to see the current one.");
    return json({ ok: true }, 200);
  } catch {
    log("schedule_approve_failed");
    return denied(500, "The schedule could not be approved. Try again.");
  }
}
