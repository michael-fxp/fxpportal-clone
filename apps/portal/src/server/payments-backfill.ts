import { openingPlan, splitInstallment } from "@/lib/payments";
import type { Installment } from "@/lib/payments";
import { withDefaults } from "@/lib/onboarding";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { LEDGER_CHECK_SQL, OPEN_PAID_KEY, OPEN_PRICE_KEY, installmentStatements, postEntries } from "./payments-ledger";
import type { NewEntry } from "./payments-ledger";

/**
 * One-off backfill of the payments ledger from the stored submissions (plan 0037), used by scripts/payments-backfill.ts. Dry run unless `write`.
 * For each submission that is not replaced and has a valid currency and total price it posts the price (key open-price:<id>, time = submitted_at) and, if an amount
 * was given, a payment_reported entry (key open-paid:<id>, paid_on = the payment date or the submission date); for Split also the 28-day installment. Rows whose amount is
 * above the price or that lack a currency or price are listed and skipped. Every backfilled payment stays unverified (Decision 6). The entry keys make a second run
 * a no-op. Nothing is sent to GHL: this module cannot reach it.
 */
export const BACKFILL_ACTOR = "system:backfill";

export type BackfillSkip = { id: string; reason: string };
export type BackfillDue = { id: string; plan: string; currency: string; paidOn: string; dueDate: string; amountMinor: number };
export type BackfillReport = { write: boolean; total: number; replaced: number; already: number; posted: number; skipped: BackfillSkip[]; dueDates: BackfillDue[]; unbalanced: string[] };

type SubmissionRow = { id: string; submitted_at: string; answers_json: string; ghl_contact_id: string | null; replaced: number; has_price: number; has_paid: number };

export async function runBackfill(database: D1Database, options: { write: boolean }): Promise<BackfillReport> {
  const { results } = await database.prepare(`SELECT s.id, s.submitted_at, s.answers_json, s.ghl_contact_id,
      EXISTS (SELECT 1 FROM onboarding_submissions r WHERE r.resubmitted_from = s.id) AS replaced,
      EXISTS (SELECT 1 FROM payments p WHERE p.entry_key = 'open-price:' || s.id) AS has_price,
      EXISTS (SELECT 1 FROM payments p WHERE p.entry_key = 'open-paid:' || s.id) AS has_paid
    FROM onboarding_submissions s ORDER BY s.submitted_at, s.id`).all<SubmissionRow>();
  const report: BackfillReport = { write: options.write, total: results.length, replaced: 0, already: 0, posted: 0, skipped: [], dueDates: [], unbalanced: [] };
  for (const row of results) {
    if (row.replaced) { report.replaced++; continue; }
    let answers: OnboardingAnswers;
    try { answers = withDefaults(JSON.parse(row.answers_json) as Partial<OnboardingAnswers>); }
    catch { report.skipped.push({ id: row.id, reason: "the stored answers cannot be read" }); continue; }
    const at = row.submitted_at.includes("T") ? row.submitted_at : `${row.submitted_at.replace(" ", "T")}Z`;
    const plan = openingPlan(answers, at.slice(0, 10));
    if (!plan.price) { report.skipped.push({ id: row.id, reason: "no valid currency or total price" }); continue; }
    if (plan.paid && plan.paid.amountMinor > plan.price.amountMinor) { report.skipped.push({ id: row.id, reason: "the amount paid is above the total price" }); continue; }
    const { currency } = plan.price, base = { submissionId: row.id, currency, actorUserId: BACKFILL_ACTOR, at, ghlContactId: row.ghl_contact_id };
    const entries: NewEntry[] = row.has_price ? [] : [{ ...base, entryId: crypto.randomUUID(), type: "price", amountMinor: plan.price.amountMinor, entryKey: OPEN_PRICE_KEY(row.id) }];
    const paidId = crypto.randomUUID();
    if (plan.paid && !row.has_paid) entries.push({ ...base, entryId: paidId, type: "payment_reported", amountMinor: plan.paid.amountMinor, paidOn: plan.paid.paidOn, method: plan.paid.method, note: plan.paid.note, entryKey: OPEN_PAID_KEY(row.id) });
    if (!entries.length) { report.already++; continue; }
    const split = answers.paymentPlan === "split" && plan.paid && !row.has_paid ? splitInstallment(plan.price.amountMinor, [plan.paid]) : null;
    if (split && plan.paid) report.dueDates.push({ id: row.id, plan: "split", currency, paidOn: plan.paid.paidOn, dueDate: split.installment.dueDate, amountMinor: split.installment.amountMinor });
    if (!options.write) { report.posted++; continue; }
    const installments: Installment[] = split ? [split.installment] : [];
    const result = await postEntries(database, entries, { after: installmentStatements(database, { submissionId: row.id, revision: 1, installments, requiresApproval: false, actorUserId: BACKFILL_ACTOR, at, guardEntryId: paidId }) });
    if (result.conflict || result.posted.some(done => !done)) report.skipped.push({ id: row.id, reason: "an entry was refused (already posted or does not fit the price)" }); else report.posted++;
  }
  if (options.write) report.unbalanced = (await database.prepare(LEDGER_CHECK_SQL).all<{ entry_id: string }>()).results.map(item => item.entry_id);
  return report;
}

const literal = (value: unknown): string => {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string") return `'${value.replaceAll("'", "''")}'`;
  throw new Error("Unsupported value.");
};
/** The statement with each `?` outside a quoted string replaced by its bound value, for runners that can only take SQL text (wrangler d1 execute). */
export function inlineSql(sql: string, binds: readonly unknown[]): string {
  let out = "", quoted = false, index = 0;
  for (const char of sql) {
    if (char === "'") quoted = !quoted;
    if (char === "?" && !quoted) { if (index >= binds.length) throw new Error("Too few values."); out += literal(binds[index++]); } else out += char;
  }
  if (index !== binds.length) throw new Error("Too many values.");
  return out;
}
