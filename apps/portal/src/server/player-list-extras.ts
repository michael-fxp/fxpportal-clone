import { levelTier } from "@/lib/levels";
import type { LevelTier } from "@/lib/levels";
import { businessToday, paymentStatus, scheduleOf as flow1Schedule, summarize } from "@/lib/payments";
import type { InstallmentRow, LedgerLine } from "@/lib/payments";
import type { PaymentCell, PaymentPlanLabel, PaymentState, Player, VideoState } from "@/lib/players";
import { dueOf, hasSecondPayment, recordedMinor, scheduleOf } from "./payment-flow";
import type { PaymentPart, PlanRow } from "./payment-flow";
import { footageOpenSql } from "./held-players";
import { onboardStateOf } from "./onboard-by";

/**
 * The Players list columns that come from D1 beyond the snapshot (issue #153, plan 0115 PR B): the playing level of the newest linked plan, the payment plan and state
 * (issue "Payment state rules"), and the video state. Read only, no GHL call. Ids are bound as one JSON value (`json_each`), so a page of 100 fits D1's parameter limit.
 */

const NOT_SUPERSEDED = "NOT EXISTS (SELECT 1 FROM onboarding_submissions r WHERE r.resubmitted_from = s.id)";

const PLAN_LEVELS_SQL = `SELECT s.id, s.ghl_contact_id, p.playing_level FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id
  WHERE p.playing_level IS NOT NULL AND trim(p.playing_level) <> '' AND ${NOT_SUPERSEDED}`;
const NEWEST = "ORDER BY s.submitted_at DESC, s.rowid DESC";

/**
 * The plan tiers from `payment_plans.playing_level`: per contact the newest linked submission's plan with a tier, and per submission (a registration row). Read for every row,
 * because the Level filter and sort run over the whole set. Free text that names no tier is left out (issue #179). Issue #635 decision 2: a contact's plan tier is only the
 * fallback; the store puts it through `playerTier` after the snapshot's GHL tier.
 */
export async function planLevels(database: D1Database): Promise<{ contacts: Map<string, LevelTier>; submissions: Map<string, LevelTier> }> {
  const { results } = await database.prepare(`${PLAN_LEVELS_SQL} ${NEWEST}`).all<{ id: string; ghl_contact_id: string | null; playing_level: string }>();
  const contacts = new Map<string, LevelTier>(), submissions = new Map<string, LevelTier>();
  for (const row of results) {
    const tier = levelTier(row.playing_level);
    if (!tier) continue;
    submissions.set(row.id, tier);
    if (row.ghl_contact_id && !contacts.has(row.ghl_contact_id)) contacts.set(row.ghl_contact_id, tier);
  }
  return { contacts, submissions };
}

/** Issue #635: one contact's plan tier as `planLevels` reads it (the newest linked plan with a tier), for Player Detail; null when none. */
export async function contactPlanTier(database: D1Database, contactId: string): Promise<LevelTier | null> {
  const { results } = await database.prepare(`${PLAN_LEVELS_SQL} AND s.ghl_contact_id = ? ${NEWEST}`).bind(contactId).all<{ playing_level: string }>();
  return results.map(row => levelTier(row.playing_level)).find(tier => tier !== null) ?? null;
}

/** The flow 1 state: as `paymentsDetail` works it out (reversals netted by `summarize`, the effective schedule only), mapped to the column's words. */
export function flow1State(lines: readonly LedgerLine[], installments: readonly InstallmentRow[], today: string): PaymentState {
  const summary = summarize(lines);
  const { status } = paymentStatus({ priceMinor: summary.priceMinor, verifiedMinor: summary.verifiedMinor, installments: flow1Schedule(installments).effective, today });
  return status === "Fully Paid" ? "Paid in full" : status === "Overdue" ? "Overdue" : status === "Partially Paid" ? "Payment recorded" : "No payment";
}

type Flow2Plan = Pick<PlanRow, "payment_option" | "split_custom" | "paid_in_full_card" | "paid_in_full_at" | "bt_price_minor" | "standard_price_minor" | "split_first_minor" | "split_second_minor"
  | "saving_minor" | "schedule_json"> & { overdue_flag_at: string | null; overdue_cleared_at: string | null }
  /** Issue #344: Funds received (the first payment accepted, within the tolerance or overridden), the instalment now payable and its allowance. Absent on older callers. */
  & Partial<Pick<PlanRow, "funds_received_at" | "next_seq" | "next_due_allowance_minor">>;

/** The flow 2 plan label, first match wins: a custom split (converted to card or not) is Custom; a split paid by one card payment is "Full (card)"; Full (card or not); else Split. */
export function flow2Plan(plan: Pick<Flow2Plan, "payment_option" | "split_custom" | "paid_in_full_card">): PaymentPlanLabel {
  if (plan.split_custom === 1) return "Custom";
  if (plan.payment_option === "split" && plan.paid_in_full_card === 1) return "Full (card)";
  return plan.payment_option === "full" ? "Full" : "Split";
}

/**
 * The flow 2 state: Paid in full when every payment due is recorded in full (seq 1, and with a second payment every later one: 2 for a plain split, each instalment of a
 * Custom schedule), then Overdue (flagged and not cleared), then Payment recorded (anything recorded), else No payment. Rejected and voided parts never count (`recordedMinor`).
 */
export function flow2State(plan: Flow2Plan, parts: readonly Pick<PaymentPart, "seq" | "amount_minor" | "rejected_at" | "recorded_at">[]): PaymentState {
  const row = plan as unknown as PlanRow, later = hasSecondPayment(plan) ? Math.max(2, scheduleOf(plan)?.length ?? 2) : 1;
  const seqs = Array.from({ length: later }, (_, index) => index + 1);
  // Issue #344: an instalment accepted within the tolerance or overridden counts as paid: the first once Funds received is ticked, a closed later one, or the allowance on the one now payable.
  const paid = (seq: number) => seq === 1 && plan.funds_received_at ? true : seq >= 2 && plan.next_seq !== undefined && seq < plan.next_seq ? true
    : recordedMinor(parts, seq) >= dueOf(row, seq) - (seq >= 2 && seq === plan.next_seq ? plan.next_due_allowance_minor ?? 0 : 0);
  if (seqs.every(paid)) return "Paid in full";
  if (plan.overdue_flag_at && !plan.overdue_cleared_at) return "Overdue";
  return parts.some(part => recordedMinor(parts, part.seq) > 0) ? "Payment recorded" : "No payment";
}

type Submission = Flow2Plan & { id: string; ghl_contact_id: string | null; flow_version: number; answers_plan: string | null; has_plan: number };
const SUBMISSION = `SELECT s.id, s.ghl_contact_id, s.flow_version, CASE WHEN json_valid(s.answers_json) THEN json_extract(s.answers_json, '$.paymentPlan') END AS answers_plan,
  p.submission_id IS NOT NULL AS has_plan, p.payment_option, p.split_custom, p.paid_in_full_card, p.paid_in_full_at, p.bt_price_minor, p.standard_price_minor, p.split_first_minor,
  p.split_second_minor, p.saving_minor, p.schedule_json, p.overdue_flag_at, p.overdue_cleared_at, p.funds_received_at, p.next_seq, p.next_due_allowance_minor
  FROM onboarding_submissions s LEFT JOIN payment_plans p ON p.submission_id = s.id`;
const FLOW1_PLANS: Record<string, PaymentPlanLabel> = { full: "Full", split: "Split", custom: "Custom" };
const GHL_PLANS: Record<Player["paymentPlan"], PaymentPlanLabel> = { full: "Full", split: "Split", custom: "Custom", "": "" };

/**
 * The Payment cell of each row on a page, by row id. A contact uses its newest linked submission that is not superseded (by `submitted_at`, then rowid), for both plan and
 * state, so an older plan never mixes with a newer deal. Flow 1: the answers' plan (Full, Split, Custom), else GHL's; the state from the ledger. Flow 2: the plan and state
 * from `payment_plans` and `plan_payments`. No linked submission: GHL's plan and "No schedule". A registration row uses its own submission. A failure throws (the caller
 * keeps GHL's plan and hides the state).
 */
export async function paymentCells(database: D1Database, rows: readonly Player[], now = Date.now()): Promise<Record<string, PaymentCell>> {
  const contacts = rows.filter(row => !row.registration).map(row => row.id), registrations = rows.filter(row => row.registration).map(row => row.id);
  if (!rows.length) return {};
  const [linked, own] = await Promise.all([
    contacts.length ? database.prepare(`${SUBMISSION} WHERE s.ghl_contact_id IN (SELECT value FROM json_each(?1)) AND ${NOT_SUPERSEDED} ORDER BY s.submitted_at DESC, s.rowid DESC`)
      .bind(JSON.stringify(contacts)).all<Submission>() : Promise.resolve({ results: [] as Submission[] }),
    registrations.length ? database.prepare(`${SUBMISSION} WHERE s.id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(registrations)).all<Submission>() : Promise.resolve({ results: [] as Submission[] }),
  ]);
  const newest = new Map<string, Submission>();
  for (const row of linked.results) if (row.ghl_contact_id && !newest.has(row.ghl_contact_id)) newest.set(row.ghl_contact_id, row);
  const byRow = new Map<string, Submission>([...newest, ...own.results.map(row => [row.id, row] as const)]);
  const chosen = [...byRow.values()], flow1 = chosen.filter(row => row.flow_version !== 2).map(row => row.id), flow2 = chosen.filter(row => row.flow_version === 2 && row.has_plan).map(row => row.id);
  const ids = (list: string[]) => JSON.stringify(list);
  const [ledger, installments, parts] = await Promise.all([
    flow1.length ? database.prepare(`SELECT submission_id, entry_id, side, account, amount_minor, currency, entry_type, related_entry_id, paid_on, note, actor_user_id, created_at, entry_key FROM payments
      WHERE submission_id IN (SELECT value FROM json_each(?1)) ORDER BY created_at, rowid`).bind(ids(flow1)).all<Record<string, unknown> & { submission_id: string }>() : Promise.resolve({ results: [] }),
    flow1.length ? database.prepare(`SELECT submission_id, revision, seq, due_date, amount_minor, requires_approval, approved_at FROM payment_installments
      WHERE submission_id IN (SELECT value FROM json_each(?1)) ORDER BY revision, seq`).bind(ids(flow1)).all<{ submission_id: string; revision: number; seq: number; due_date: string; amount_minor: number; requires_approval: number; approved_at: string | null }>() : Promise.resolve({ results: [] }),
    flow2.length ? database.prepare(`SELECT submission_id, seq, amount_minor, rejected_at, recorded_at FROM plan_payments WHERE submission_id IN (SELECT value FROM json_each(?1))`)
      .bind(ids(flow2)).all<{ submission_id: string; seq: number; amount_minor: number | null; rejected_at: string | null; recorded_at: string | null }>() : Promise.resolve({ results: [] }),
  ]);
  const group = <T extends { submission_id: string }>(list: readonly T[]) => {
    const out = new Map<string, T[]>();
    for (const item of list) out.set(item.submission_id, [...(out.get(item.submission_id) ?? []), item]);
    return out;
  };
  const lines = group(ledger.results as (Record<string, unknown> & { submission_id: string })[]), schedules = group(installments.results), recorded = group(parts.results);
  const today = businessToday("Asia/Manila", now), cells: Record<string, PaymentCell> = {};
  for (const row of rows) {
    const submission = byRow.get(row.id), ghl = GHL_PLANS[row.paymentPlan];
    if (!submission) { cells[row.id] = { plan: ghl, state: row.registration ? "No payment" : "No schedule" }; continue; }
    if (submission.flow_version === 2) {
      cells[row.id] = submission.has_plan ? { plan: flow2Plan(submission), state: flow2State(submission, recorded.get(submission.id) ?? []) } : { plan: ghl, state: "No payment" };
      continue;
    }
    const ledgerLines = (lines.get(submission.id) ?? []).map(line => ({
      entryId: line.entry_id, side: line.side, account: line.account, amountMinor: line.amount_minor, currency: line.currency, entryType: line.entry_type, relatedEntryId: line.related_entry_id,
      paidOn: line.paid_on, note: line.note, actorUserId: line.actor_user_id, createdAt: line.created_at, entryKey: line.entry_key,
    })) as LedgerLine[];
    const schedule = (schedules.get(submission.id) ?? []).map(item => ({ revision: item.revision, seq: item.seq, dueDate: item.due_date, amountMinor: item.amount_minor, requiresApproval: item.requires_approval === 1, approvedAt: item.approved_at }));
    cells[row.id] = { plan: FLOW1_PLANS[submission.answers_plan ?? ""] ?? ghl, state: flow1State(ledgerLines, schedule, today) };
  }
  return cells;
}

/** The video state of a newest `player_videos` row, or of none (a GHL video link is Link only). */
export function videoStateOf(status: string | undefined, videoUrl: string): VideoState {
  if (status === "done") return "OK";
  if (status === "files_missing") return "Broken";
  if (status) return "In progress";
  return videoUrl ? "Link only" : "None";
}

/** The newest `player_videos` status per contact (by `created_at`, then rowid). Issue #819: none before the player's first funds are confirmed. */
export async function videoStatuses(database: D1Database, contactIds: readonly string[]): Promise<Record<string, string>> {
  if (!contactIds.length) return {};
  const { results } = await database.prepare(`SELECT ghl_contact_id, status FROM player_videos WHERE ghl_contact_id IN (SELECT value FROM json_each(?1)) AND ${footageOpenSql("player_videos.ghl_contact_id")} ORDER BY created_at DESC, rowid DESC`)
    .bind(JSON.stringify(contactIds)).all<{ ghl_contact_id: string; status: string }>();
  const out: Record<string, string> = {};
  for (const row of results) out[row.ghl_contact_id] ??= row.status;
  return out;
}

/**
 * Issue #356, critical rule `paid_locked` (the #355 state): new-flow registrations with funds received (`payment_plans.funds_received_at` set or status `funds_received`) and
 * no GHL contact yet. Read for every row once per request. A failure throws (the caller logs it and the rule adds nothing).
 */
export async function paidLockedSubmissions(database: D1Database): Promise<Set<string>> {
  const { results } = await database.prepare(`SELECT s.id FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id
    WHERE s.flow_version = 2 AND s.ghl_contact_id IS NULL AND (p.funds_received_at IS NOT NULL OR s.status = 'funds_received') AND ${NOT_SUPERSEDED}`).all<{ id: string }>();
  return new Set(results.map(row => row.id));
}

/** The onboard-by state per row: a registration's own (by submission ID) and a contact's newest new-flow registration (by GHL contact ID). */
export type OnboardFacts = { submissions: Map<string, boolean>; contacts: Map<string, { submissionId: string; overdue: boolean }> };

/**
 * Issue #356, critical rule `onboard_by_passed`: `onboardingOverdue()` for each new-flow registration that is not superseded, worked out as `onboardStateOf` does
 * (paid = Funds received, complete = the profile went live, today in the offer's zone). A contact uses its newest one. A failure throws.
 */
export async function onboardFacts(database: D1Database, zone: string, nowMs: number): Promise<OnboardFacts> {
  const { results } = await database.prepare(`SELECT s.id, s.ghl_contact_id, s.status, p.offer_expires_on, p.offer_zone, x.profile_live_at FROM onboarding_submissions s
    JOIN payment_plans p ON p.submission_id = s.id LEFT JOIN payment_plan_extras x ON x.submission_id = s.id
    WHERE s.flow_version = 2 AND ${NOT_SUPERSEDED} ORDER BY s.submitted_at DESC, s.rowid DESC`)
    .all<{ id: string; ghl_contact_id: string | null; status: string; offer_expires_on: string | null; offer_zone: string | null; profile_live_at: string | null }>();
  const submissions = new Map<string, boolean>(), contacts = new Map<string, { submissionId: string; overdue: boolean }>();
  for (const row of results) {
    const overdue = onboardStateOf(row, zone, nowMs).overdue;
    submissions.set(row.id, overdue);
    if (row.ghl_contact_id && !contacts.has(row.ghl_contact_id)) contacts.set(row.ghl_contact_id, { submissionId: row.id, overdue });
  }
  return { submissions, contacts };
}
