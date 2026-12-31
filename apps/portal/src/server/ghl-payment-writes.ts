import { euro, secondDueOn } from "@/lib/payment-plan";
import { ghlDueDateField, ghlPaymentFields, lastPaymentOf, paymentNote } from "@/lib/ghl-payment-write";
import type { GhlDueDateFacts, GhlPaymentFacts } from "@/lib/ghl-payment-write";
import { dueInput, hasSecondPayment, loadPlan, nameOf, scheduleOf } from "./payment-flow";
import type { FlowDeps, PlanRow } from "./payment-flow";
import { GhlError, getPlayerContact, resetFieldCache, updateContact } from "./ghl";
import type { GhlConfig } from "./ghl";

/**
 * Issue #506 (epic #500, owner decision 3 of 9 Dec 2026; build-note decision 1): a settled, matched Airwallex deposit updates the player's GHL contact.
 *
 * 1. `queueStatements`: in the same D1 batch that marks the deposit `recorded` (airwallex-deposits.ts `record`, also after a match by hand or a convert task), one
 *    `ghl_payment_writes` row (migration 0107) with the payment's facts, and its evidence line `ghl_payment_queued`. Both only when that batch recorded the deposit.
 * 2. `runGhlPaymentWrite`, after the batch has committed (at once, then from the 15-minute cron through `runGhlPaymentWrites`): a lease on the row, then
 *    - the GHL write gate (`ghlConfig`, `ghlWriteGate`: GHL_READ_ONLY, and on staging the timed sync switch) is closed: nothing is read or written. In production the row
 *      stays pending with no try counted; anywhere else it is skipped for good (`skipped_at`, `ghl_payment_skipped`), so staging never sends a held write later;
 *    - every try reads the contact. The first stores GHL's "Total Amount Paid" as `base` and `base + amount` as the target (`paidMinor`). A later try (the cron's, or
 *      Retry GHL update) compares GHL's current total with them (QA re-check of #520): at the target, an earlier PUT was applied though GHL answered with an error, so
 *      the row is done with no write; at the base, the amount is added once; anything else (a manual edit, or another payment, an automated one too) writes nothing and
 *      the row needs a person (`needs_manual_at`, `ghl_payment_needs_manual`), final until a funds reviewer marks it resolved by hand;
 *    - one PUT of exactly the approved custom fields (`updateContact`, through `ghl()` and its write gate), then `done_at` and the evidence line `ghl_payment_written`.
 *    A failure counts a try, stores a short code (never GHL's message) and waits 15, 30, 60 then 120 minutes; the 5th failure sets `failed_at`, writes `ghl_payment_failed`
 *    and tells the funds reviewers in the app what to set by hand (`manualFixText`). A PUT that ended in an error may have been applied: the texts say GHL may or may not
 *    have been updated. A funds reviewer may then use Retry GHL update (`retryGhlPaymentWrite`), which follows the same rule. D1's payment record is never changed.
 * 3. Writes to one GHL contact go in order, across plans (siblings under a parent's lead share a contact): an older write that is not done (pending, failed for good, or
 *    needing a person, until it is resolved by hand; a skipped one does not hold) holds every newer one
 *    (QA of b4f0dbee: a newer instalment written past a failed one made the failed one's target look applied). Held writes show on the plan page and go out, oldest first,
 *    once the older one is done or resolved; a target match also needs GHL's last payment to be this one (`lastPaymentOf`), or the row needs a person.
 * 4. Issue #908: a short first payment is sent with no next due date. When it is accepted later with no new deposit (an override, a top-up recorded by hand), Funds received
 *    queues a write of "FXP Next Due Date" alone (`dueDateStatements`, key `next_due:<event>`): same queue, gate, order and tries, but no money and so no base or target.
 */
export const GHL_WRITE_TRIES = 5;
export const GHL_RETRY_BASE_MS = 15 * 60_000;
const LEASE_MS = 2 * 60_000, BATCH = 50;

/**
 * `base`: GHL's "Total Amount Paid" before the first PUT; `paidMinor`: the target (base + amount). Both are set on the first try that reads GHL and never change.
 * `maybeApplied`: the last PUT ended in an error, so GHL may hold the target. `seenMinor`: GHL's total when the row was found changed (needs a person); `seenNote`: GHL's
 * payment note when the total was the target but the last payment was another one.
 */
export type GhlPaymentPayload = GhlPaymentFacts & { base?: number; paidMinor?: number; maybeApplied?: boolean; seenMinor?: number; seenNote?: string };
type GhlWritePayload = GhlPaymentPayload | (GhlDueDateFacts & { maybeApplied?: boolean });
const isDueDate = (facts: GhlPaymentFacts | GhlDueDateFacts): facts is GhlDueDateFacts => "dueDateOnly" in facts;
const readPayload = (json: string) => JSON.parse(json) as GhlWritePayload;
export type GhlPaymentWriteRow = {
  deposit_id: string; submission_id: string; contact_id: string | null; payload_json: string; attempts: number; last_error: string | null; next_at: string;
  claimed_until: string | null; created_at: string; done_at: string | null; failed_at: string | null; skipped_at: string | null; skip_reason: string | null;
  needs_manual_at: string | null; resolved_at: string | null; resolved_by: string | null;
};
export type GhlWriteOutcome = "done" | "already" | "manual" | "held" | "skipped" | "retry" | "failed" | "busy";
/** A row still to be sent: not written, not failed for good, not skipped, not waiting for a person. */
const OPEN = "done_at IS NULL AND failed_at IS NULL AND skipped_at IS NULL AND needs_manual_at IS NULL";
/** A row that holds every newer write of the same player: not written, not skipped and not resolved by hand (pending, failed for good, or needing a person). `%` is the alias. */
const UNSETTLED = "%done_at IS NULL AND %skipped_at IS NULL AND %resolved_at IS NULL";
/** A write's GHL contact: the one it was sent to, else its player's (siblings under a parent's lead share one). */
const contactOf = (table: string) => `COALESCE(${table}.contact_id, (SELECT s.ghl_contact_id FROM onboarding_submissions s WHERE s.id = ${table}.submission_id))`;
/**
 * SQL that holds when an older unsettled write for the same GHL contact (any plan) or the same player exists: the write `table` is held behind it (QA of 9f719209: a
 * sibling's write past a failed one made that one's target look applied). The older write is `o`.
 */
const holdsWhere = (table: string) => `o.deposit_id <> ${table}.deposit_id AND ${UNSETTLED.replaceAll("%", "o.")}
  AND (o.submission_id = ${table}.submission_id OR ${contactOf("o")} = ${contactOf(table)})
  AND (o.created_at < ${table}.created_at OR (o.created_at = ${table}.created_at AND o.deposit_id < ${table}.deposit_id))`;
const heldSql = (table: string) => `EXISTS (SELECT 1 FROM ghl_payment_writes o WHERE ${holdsWhere(table)})`;

const iso = (ms: number) => new Date(ms).toISOString();
const log = (event: string, extra: Record<string, unknown> = {}) => console.error(JSON.stringify({ event, ...extra }));

/** Where instalment `seq` stands on `plan`: how many instalments there are, and the next due date after it. */
function instalmentOf(plan: PlanRow, seq: number): { seq: number; of: number; nextDueOn: string | null } {
  const schedule = scheduleOf(plan), split = plan.payment_option === "split" && plan.paid_in_full_card !== 1 && !plan.paid_in_full_at;
  const of = !split ? 1 : schedule ? schedule.length : 2;
  return { seq, of, nextDueOn: seq < of && hasSecondPayment(plan) ? secondDueOn(dueInput(plan)) : null };
}
/**
 * The facts of a payment of instalment `seq` on `plan` (read after the payment was recorded): how many instalments the plan has (1 for a plan paid in one payment, 2 for a
 * split, the schedule's length for a Custom plan) and the next due date (none after the last instalment).
 */
export function paymentFacts(plan: PlanRow, seq: number, amountMinor: number, paidOn: string): GhlPaymentFacts {
  return { ...instalmentOf(plan, seq), amountMinor, paidOn, method: "bank_transfer" };
}

/** The evidence line's text for a queued write: what will be sent. */
const factsText = (facts: GhlPaymentFacts | GhlDueDateFacts) => isDueDate(facts) ? `Next due ${facts.nextDueOn}. Total Amount Paid stays as it is.` :
  `Last payment ${euro(facts.amountMinor)} on ${facts.paidOn}, ${paymentNote(facts.seq, facts.of)}${facts.nextDueOn ? `, next due ${facts.nextDueOn}` : ""}. Total Amount Paid goes up by ${euro(facts.amountMinor)}.`;

/**
 * The queue row and its evidence line, for the batch that records the deposit. `claim` is SQL that holds only when that batch recorded it (the caller's own evidence row),
 * with its binds; a deposit is queued once (`deposit_id` is the key).
 */
export function queueStatements(database: D1Database, input: { depositId: string; submissionId: string; facts: GhlPaymentFacts | GhlDueDateFacts; at: string; claim: { sql: string; binds: unknown[] } }): D1PreparedStatement[] {
  const queued = "EXISTS (SELECT 1 FROM ghl_payment_writes WHERE deposit_id = ? AND created_at = ? AND attempts = 0)";
  return [
    database.prepare(`INSERT INTO ghl_payment_writes(deposit_id, submission_id, payload_json, attempts, next_at, created_at) SELECT ?,?,?,0,?,? WHERE ${input.claim.sql} ON CONFLICT(deposit_id) DO NOTHING`)
      .bind(input.depositId, input.submissionId, JSON.stringify(input.facts), input.at, input.at, ...input.claim.binds),
    database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'ghl_payment_queued',NULL,? WHERE ${input.claim.sql} AND ${queued}
      AND NOT EXISTS (SELECT 1 FROM plan_events WHERE submission_id = ? AND kind = 'ghl_payment_queued' AND json_extract(detail_json, '$.depositId') = ?)`)
      .bind(crypto.randomUUID(), input.submissionId, input.at, JSON.stringify({ summary: `GHL update queued. ${factsText(input.facts)}`, depositId: input.depositId, seq: input.facts.seq }),
        ...input.claim.binds, input.depositId, input.at, input.submissionId, input.depositId),
  ];
}

/**
 * Issue #908: for the Funds received batch, the statements that bring GHL's next due date up to date, and their queue key. `plan` is the plan as that batch leaves it, `eventId`
 * its claim. None when no payment of this plan was sent to GHL (its own write will carry the date), or when the last one sent this date already.
 */
export async function dueDateStatements(database: D1Database, plan: PlanRow, at: string, eventId: string): Promise<{ key: string; statements: D1PreparedStatement[] } | null> {
  const { nextDueOn, ...instalment } = instalmentOf(plan, 1);
  if (!nextDueOn) return null;
  const last = await database.prepare("SELECT payload_json FROM ghl_payment_writes WHERE submission_id = ? AND skipped_at IS NULL ORDER BY created_at DESC, deposit_id DESC LIMIT 1").bind(plan.submission_id).first<{ payload_json: string }>();
  if (!last || readPayload(last.payload_json).nextDueOn === nextDueOn) return null;
  const key = `next_due:${eventId}`;
  return { key, statements: queueStatements(database, { depositId: key, submissionId: plan.submission_id, facts: { ...instalment, nextDueOn, dueDateOnly: true }, at, claim: { sql: "EXISTS (SELECT 1 FROM plan_events WHERE id = ?)", binds: [eventId] } }) };
}

/** A short code for a failed try: GHL's status (`ghl_502`), or the portal's own reason. Never a message. */
const errorCode = (error: unknown) => error instanceof GhlError ? `ghl_${error.upstream ?? error.status}` : "error";

/** One write, once: a lease on the row, then the gate, the contact, the fields and the PUT. Never throws. */
export async function runGhlPaymentWrite(deps: FlowDeps, depositId: string): Promise<GhlWriteOutcome> {
  const database = deps.database, nowMs = (deps.now ?? Date.now)(), at = iso(nowMs), until = iso(nowMs + LEASE_MS);
  let claimed = false, putSent = false;
  try {
    const claim = await database.prepare(`UPDATE ghl_payment_writes SET claimed_until = ? WHERE deposit_id = ? AND ${OPEN} AND next_at <= ?
      AND (claimed_until IS NULL OR claimed_until <= ?)
      AND NOT ${heldSql("ghl_payment_writes")}`)
      .bind(until, depositId, at, at).run();
    if (claim.meta.changes !== 1) return "busy";
    claimed = true;
    const row = await database.prepare("SELECT * FROM ghl_payment_writes WHERE deposit_id = ?").bind(depositId).first<GhlPaymentWriteRow>();
    if (!row) return "busy";
    // The gate is closed (no GHL settings, or read-only). Production (GHL_READ_ONLY on): pending, no try counted, sent once it is off. Anywhere else (staging reads the
    // production location; its switch must never release writes held while it was off; a local run): skipped for good, never sent.
    let config: GhlConfig | null = null;
    if (deps.ghl) { try { config = await deps.ghl(); } catch (error) { return await fail(deps, row, nowMs, errorCode(error)); } }
    if (!config || config.readOnly) {
      const reason = !config ? "no_ghl" : "read_only";
      if (deps.environment === "production") { log("ghl_payment_write_held", { reason }); return "held"; }
      return await skip(deps, row, nowMs, `${deps.environment}_${reason}`);
    }
    const payload = readPayload(row.payload_json);
    const contactId = row.contact_id ?? (await database.prepare("SELECT ghl_contact_id FROM onboarding_submissions WHERE id = ?").bind(row.submission_id).first<{ ghl_contact_id: string | null }>())?.ghl_contact_id ?? null;
    if (!contactId || contactId.startsWith("skipped-")) return await fail(deps, row, nowMs, "contact_missing");
    const found = await getPlayerContact(config, contactId);
    if (!found) return await fail(deps, row, nowMs, "contact_missing");
    if (isDueDate(payload)) {
      const due = ghlDueDateField(found.defs, payload);
      if (!due.ok) return await fail(deps, row, nowMs, `${due.error}:${due.missing.join(",")}`);
      putSent = true;
      await updateContact(config, contactId, { customFields: due.fields });
      return await finish(deps, row, payload, contactId, nowMs, null, due.fields.length);
    }
    const resolved = ghlPaymentFields(found.defs, found.contact, payload);
    if (!resolved.ok) return await fail(deps, row, nowMs, resolved.missing ? `${resolved.error}:${resolved.missing.join(",")}` : resolved.error);
    const current = resolved.paidMinor - payload.amountMinor;
    if (payload.base !== undefined && payload.paidMinor !== undefined) {
      // GHL holds the target and its last payment is this one: an earlier PUT was applied (GHL answered with an error after it). Done, with no second add. The same
      // total with another last payment (another payment of the same amount) is not proof: a person checks.
      if (current === payload.paidMinor) {
        const last = lastPaymentOf(found.defs, found.contact, payload);
        if (last.same) return await finish(deps, row, payload, contactId, nowMs, current, 0);
        return await needsManual(deps, row, { ...payload, seenNote: last.note }, contactId, nowMs, current);
      }
      // GHL changed since the first read (a manual edit, or another payment): adding now could count a payment twice. A person decides.
      if (current !== payload.base) return await needsManual(deps, row, payload, contactId, nowMs, current);
      payload.maybeApplied = false;
    } else { payload.base = current; payload.paidMinor = resolved.paidMinor; }
    await database.prepare(`UPDATE ghl_payment_writes SET payload_json = ?, contact_id = ? WHERE deposit_id = ? AND ${OPEN}`).bind(JSON.stringify(payload), contactId, depositId).run();
    putSent = true;
    await updateContact(config, contactId, { customFields: resolved.fields });
    return await finish(deps, row, payload, contactId, nowMs, null, resolved.fields.length);
  } catch (error) {
    // A PUT that ended in an error may have been applied: kept on the row, so the texts say GHL may or may not have been updated.
    if (claimed && putSent) await database.prepare(`UPDATE ghl_payment_writes SET payload_json = json_set(payload_json, '$.maybeApplied', json('true')) WHERE deposit_id = ? AND ${OPEN}`).bind(depositId).run().catch(() => undefined);
    const row = await database.prepare("SELECT * FROM ghl_payment_writes WHERE deposit_id = ?").bind(depositId).first<GhlPaymentWriteRow>().catch(() => null);
    return row && claimed ? await fail(deps, row, nowMs, errorCode(error)).catch(() => "retry" as const) : "retry";
  } finally {
    if (claimed) await database.prepare("UPDATE ghl_payment_writes SET claimed_until = NULL WHERE deposit_id = ? AND claimed_until = ?").bind(depositId, until).run().catch(() => undefined);
  }
}

/**
 * The row is done: written now (`already` null), or found already applied in GHL (`already` is GHL's current total, equal to an earlier target). One evidence line either way.
 */
async function finish(deps: FlowDeps, row: GhlPaymentWriteRow, payload: GhlWritePayload, contactId: string, nowMs: number, already: number | null, fields: number): Promise<GhlWriteOutcome> {
  const database = deps.database, at = iso(nowMs), attempt = row.attempts + 1;
  const summary = already !== null
    ? `GHL already had this payment (Total Amount Paid ${euro(already)}): an earlier update was applied though GHL answered with an error. Nothing was added again.`
    : `GHL updated. ${factsText(payload)}${!isDueDate(payload) && payload.paidMinor !== undefined ? ` Total Amount Paid is now ${euro(payload.paidMinor)}.` : ""}`;
  await database.batch([
    database.prepare(`UPDATE ghl_payment_writes SET done_at = ?, attempts = ?, last_error = NULL, contact_id = ?, payload_json = json_remove(payload_json, '$.maybeApplied') WHERE deposit_id = ? AND ${OPEN}`).bind(at, attempt, contactId, row.deposit_id),
    database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,?,NULL,? WHERE EXISTS (SELECT 1 FROM ghl_payment_writes WHERE deposit_id = ? AND done_at = ?)`)
      .bind(crypto.randomUUID(), row.submission_id, at, already !== null ? "ghl_payment_already_applied" : "ghl_payment_written",
        JSON.stringify({ summary, depositId: row.deposit_id, seq: payload.seq, fields, attempt }), row.deposit_id, at),
  ]);
  log(already !== null ? "ghl_payment_already_applied" : "ghl_payment_written", { depositId: row.deposit_id, attempt });
  return already !== null ? "already" : "done";
}

/** A write that must never be sent (the gate is closed outside production): final, with its reason, and logged on the plan. */
async function skip(deps: FlowDeps, row: GhlPaymentWriteRow, nowMs: number, reason: string): Promise<GhlWriteOutcome> {
  const database = deps.database, at = iso(nowMs), facts = readPayload(row.payload_json);
  log("ghl_payment_write_skipped", { depositId: row.deposit_id, reason });
  await database.batch([
    database.prepare(`UPDATE ghl_payment_writes SET skipped_at = ?, skip_reason = ? WHERE deposit_id = ? AND ${OPEN}`).bind(at, reason, row.deposit_id),
    database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'ghl_payment_skipped',NULL,? WHERE EXISTS (SELECT 1 FROM ghl_payment_writes WHERE deposit_id = ? AND skipped_at = ?)`)
      .bind(crypto.randomUUID(), row.submission_id, at, JSON.stringify({ summary: `GHL not updated: GHL writes are off here (${reason}), so this ${isDueDate(facts) ? "due date" : "payment"} is never sent to GHL. ${factsText(facts)}`, depositId: row.deposit_id, reason }), row.deposit_id, at),
  ]);
  return "skipped";
}

/** GHL's total changed since the first read (or reached the target through another payment, `note`): what the page, the evidence line and the notice say. */
export const totalChangedText = (base: number, target: number, now: number, note?: string) =>
  `GHL's total changed since the failed update (was ${euro(base)}, expected ${euro(target)}, now ${euro(now)}). Set it by hand.`
  + (note !== undefined ? ` GHL's last payment is another one (FXP Payment Note "${note}"), so this payment may be missing from the total.` : "");

/**
 * What a person needs to update GHL by hand: the contact, the payment, and the value of each field. "Total Amount Paid": the target when GHL still shows the base (once
 * GHL was read), what to do when GHL shows another value (`now`, the row needs a person), or else add the amount to GHL's current value.
 */
export function manualFixText(facts: GhlWritePayload, contactId: string | null, now?: number): string {
  if (isDueDate(facts)) return `Contact ${contactId ?? "not linked"}. Set FXP Next Due Date ${facts.nextDueOn}. Change no other field.`;
  const total = now !== undefined
    ? `Total Amount Paid: if ${euro(now)} does not include this ${euro(facts.amountMinor)} payment yet, set it to ${euro(now + facts.amountMinor)}; if it does, leave it`
    : facts.paidMinor !== undefined && facts.base !== undefined
      ? `Total Amount Paid ${euro(facts.paidMinor)} (only if GHL still shows ${euro(facts.base)}; if it shows ${euro(facts.paidMinor)} it is already set; any other value: check its payments first)`
      : `Total Amount Paid: add ${euro(facts.amountMinor)} to its current value`;
  return `Contact ${contactId ?? "not linked"}. Set FXP Last Payment Amount ${euro(facts.amountMinor)}, FXP Last Payment Date ${facts.paidOn}, FXP Payment Type Bank Transfer, ${total}, `
    + `${facts.nextDueOn ? `FXP Next Due Date ${facts.nextDueOn}, ` : ""}FXP Payment Note "${paymentNote(facts.seq, facts.of)}".`;
}

/** The funds reviewers (active admins with the flag): told in the app when a write fails for good or needs a person. */
async function fundsReviewers(database: D1Database): Promise<string[]> {
  const { results } = await database.prepare("SELECT id FROM account WHERE role = 'admin' AND status = 'active' AND is_funds_reviewer = 1").all<{ id: string }>();
  return results.map(row => row.id);
}

/** GHL's total is neither the base nor the target: nothing is written, the row needs a person (final), one evidence line and one notice per funds reviewer. */
async function needsManual(deps: FlowDeps, row: GhlPaymentWriteRow, payload: GhlPaymentPayload, contactId: string, nowMs: number, now: number): Promise<GhlWriteOutcome> {
  const database = deps.database, at = iso(nowMs), attempts = row.attempts + 1;
  const plan = await loadPlan(database, row.submission_id).catch(() => null), name = (plan && nameOf(plan)) || "A player";
  const changed = totalChangedText(payload.base!, payload.paidMinor!, now, payload.seenNote), fix = manualFixText(payload, contactId, now), marked = "EXISTS (SELECT 1 FROM ghl_payment_writes WHERE deposit_id = ? AND needs_manual_at = ?)";
  log("ghl_payment_needs_manual", { depositId: row.deposit_id, attempt: attempts });
  await database.batch([
    database.prepare(`UPDATE ghl_payment_writes SET needs_manual_at = ?, attempts = ?, last_error = ?, contact_id = ?, payload_json = ? WHERE deposit_id = ? AND ${OPEN}`)
      .bind(at, attempts, payload.seenNote !== undefined ? "other_payment" : "total_changed", contactId, JSON.stringify({ ...payload, seenMinor: now }), row.deposit_id),
    database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'ghl_payment_needs_manual',NULL,? WHERE ${marked}`)
      .bind(crypto.randomUUID(), row.submission_id, at, JSON.stringify({ summary: `GHL not updated: nothing was written. ${changed} ${fix}`, depositId: row.deposit_id, code: payload.seenNote !== undefined ? "other_payment" : "total_changed" }), row.deposit_id, at),
    ...(await fundsReviewers(database)).map(account => database.prepare(`INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) SELECT ?,?,'ghl_payment_needs_manual',?,?,?,? WHERE ${marked}`)
      .bind(crypto.randomUUID(), account, `Set GHL by hand for ${name}'s payment`, `The ${euro(payload.amountMinor)} payment of ${payload.paidOn} is recorded in the portal. ${changed} ${fix}`,
        `/approvals/${row.submission_id}`, at, row.deposit_id, at)),
  ]);
  return "manual";
}

/** A failed try: counted, with its code and the next try's time; the last one fails the row, logs it on the plan and tells the funds reviewers what to set by hand. */
async function fail(deps: FlowDeps, row: GhlPaymentWriteRow, nowMs: number, code: string): Promise<GhlWriteOutcome> {
  const database = deps.database, at = iso(nowMs), attempts = row.attempts + 1, error = code.slice(0, 200);
  log("ghl_payment_write_failed", { depositId: row.deposit_id, attempt: attempts, code: error });
  if (attempts < GHL_WRITE_TRIES) {
    await database.prepare(`UPDATE ghl_payment_writes SET attempts = ?, last_error = ?, next_at = ? WHERE deposit_id = ? AND ${OPEN}`)
      .bind(attempts, error, iso(nowMs + GHL_RETRY_BASE_MS * 2 ** (attempts - 1)), row.deposit_id).run();
    return "retry";
  }
  const plan = await loadPlan(database, row.submission_id).catch(() => null), name = (plan && nameOf(plan)) || "A player";
  const fresh = await database.prepare("SELECT payload_json, contact_id FROM ghl_payment_writes WHERE deposit_id = ?").bind(row.deposit_id).first<{ payload_json: string; contact_id: string | null }>();
  const facts = readPayload(fresh?.payload_json ?? row.payload_json);
  const contactId = fresh?.contact_id ?? (await database.prepare("SELECT ghl_contact_id FROM onboarding_submissions WHERE id = ?").bind(row.submission_id).first<{ ghl_contact_id: string | null }>())?.ghl_contact_id ?? null;
  const failed = "EXISTS (SELECT 1 FROM ghl_payment_writes WHERE deposit_id = ? AND failed_at = ?)", fix = manualFixText(facts, contactId);
  const result = facts.maybeApplied
    ? `GHL may or may not have been updated after ${attempts} tries (${error}): it answered with an error after the update was sent. Check GHL before you change it.`
    : `GHL was not updated after ${attempts} tries (${error}).`;
  await database.batch([
    database.prepare(`UPDATE ghl_payment_writes SET attempts = ?, last_error = ?, failed_at = ? WHERE deposit_id = ? AND ${OPEN}`).bind(attempts, error, at, row.deposit_id),
    database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'ghl_payment_failed',NULL,? WHERE ${failed}`)
      .bind(crypto.randomUUID(), row.submission_id, at, JSON.stringify({ summary: `${result} The payment is recorded in the portal. Update GHL by hand, or use Retry GHL update on this page (it reads GHL first and never adds twice). ${fix}`, depositId: row.deposit_id, code: error }), row.deposit_id, at),
    ...(await fundsReviewers(database)).map(account => database.prepare(`INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) SELECT ?,?,'ghl_payment_failed',?,?,?,? WHERE ${failed}`)
      .bind(crypto.randomUUID(), account, `GHL ${facts.maybeApplied ? "may not be" : "not"} updated for ${name}'s payment`, `${isDueDate(facts) ? `The next payment is due on ${facts.nextDueOn}.` : `The ${euro(facts.amountMinor)} payment of ${facts.paidOn} is recorded in the portal.`} ${result} ${fix}`,
        `/approvals/${row.submission_id}`, at, row.deposit_id, at)),
  ]);
  return "failed";
}

/**
 * A write the plan page lists for a funds reviewer: failed for good (Retry GHL update, or Mark resolved by hand once GHL is set by hand), needing a person because GHL's
 * total changed (Mark resolved by hand only), or waiting behind one of those (no action: it goes out in order once the earlier one is done or resolved). `message` says
 * what happened and the values to set.
 */
export type FailedGhlWrite = { depositId: string; state: "failed" | "needs_manual" | "waiting"; at: string; error: string | null; title: string; message: string };
/** The write in a few words: the payment, or the date alone. */
const writeTitle = (facts: GhlWritePayload) => isDueDate(facts) ? `Next payment due on ${facts.nextDueOn}` : `${euro(facts.amountMinor)} paid on ${facts.paidOn}`;
type IssueRow = { deposit_id: string; contact_id: string | null; created_at: string; failed_at: string | null; needs_manual_at: string | null; last_error: string | null; payload_json: string;
  blocker_json: string | null; blocker_submission: string | null };
export async function failedGhlWrites(database: D1Database, submissionId: string): Promise<FailedGhlWrite[]> {
  // An open write is listed as waiting when an older write for the same contact or player failed for good or needs a person (`blocker`: the oldest such one).
  const blocker = (column: string) => `(SELECT o.${column} FROM ghl_payment_writes o WHERE ${holdsWhere("w")}
    AND (o.failed_at IS NOT NULL OR o.needs_manual_at IS NOT NULL) ORDER BY o.created_at, o.deposit_id LIMIT 1)`;
  const { results } = await database.prepare(`SELECT w.deposit_id, w.contact_id, w.created_at, w.failed_at, w.needs_manual_at, w.last_error, w.payload_json,
    ${blocker("payload_json")} AS blocker_json, ${blocker("submission_id")} AS blocker_submission
    FROM ghl_payment_writes w WHERE w.submission_id = ? AND ${UNSETTLED.replaceAll("%", "w.")} ORDER BY w.created_at, w.deposit_id`)
    .bind(submissionId).all<IssueRow>().catch(() => ({ results: [] as IssueRow[] }));
  const list: FailedGhlWrite[] = [];
  for (const row of results) {
    const facts = readPayload(row.payload_json), title = writeTitle(facts);
    if (row.needs_manual_at && !isDueDate(facts)) list.push({ depositId: row.deposit_id, state: "needs_manual", at: row.needs_manual_at, error: row.last_error, title,
      message: `${totalChangedText(facts.base!, facts.paidMinor!, facts.seenMinor!, facts.seenNote)} ${manualFixText(facts, row.contact_id, facts.seenMinor)}` });
    else if (row.failed_at) list.push({ depositId: row.deposit_id, state: "failed", at: row.failed_at, error: row.last_error, title,
      message: `${facts.maybeApplied ? `GHL may or may not have been updated (${row.last_error}).` : `GHL was not updated (${row.last_error}).`} ${manualFixText(facts, row.contact_id)}` });
    else if (row.blocker_json) {
      const earlier = readPayload(row.blocker_json), other = row.blocker_submission !== submissionId;
      list.push({ depositId: row.deposit_id, state: "waiting", at: row.created_at, error: null, title,
        message: `Waiting for the earlier GHL update (${writeTitle(earlier)}${other ? ", on another plan with the same GHL contact" : ""}). GHL updates for a contact go in order: this one is sent once the earlier one is done or marked resolved by hand${other ? " on that plan's page" : ""}.` });
    }
  }
  return list;
}

/**
 * After a write is done or resolved: the writes held behind it for the same contact or player go out now, oldest first, until one does not finish (the cron sends the
 * rest). Counts the ones written.
 */
async function sendHeld(deps: FlowDeps, depositId: string): Promise<number> {
  const database = deps.database;
  const self = await database.prepare(`SELECT w.submission_id, ${contactOf("w")} AS contact FROM ghl_payment_writes w WHERE w.deposit_id = ?`).bind(depositId).first<{ submission_id: string; contact: string | null }>();
  if (!self) return 0;
  let sent = 0;
  for (let round = 0; round < BATCH; round++) {
    const next = await database.prepare(`SELECT w.deposit_id FROM ghl_payment_writes w WHERE ${OPEN} AND (w.submission_id = ? OR ${contactOf("w")} = ?) AND NOT ${heldSql("w")}
      ORDER BY w.created_at, w.deposit_id LIMIT 1`).bind(self.submission_id, self.contact).first<{ deposit_id: string }>();
    if (!next) break;
    const outcome = await runGhlPaymentWrite(deps, next.deposit_id);
    if (outcome !== "done" && outcome !== "already") break;
    sent++;
  }
  return sent;
}

/** The answer of Retry GHL update: what happened, in words for the page, and whether it is a failure. */
export type GhlRetryAnswer = { ok: false } | { ok: true; outcome: GhlWriteOutcome; message: string; failed: boolean };
const RETRYABLE = "failed_at IS NOT NULL AND done_at IS NULL AND needs_manual_at IS NULL AND resolved_at IS NULL";

/**
 * Retry GHL update (a funds reviewer, on a write that failed for good): the row starts again with no tries, keeping its base and target, and the field cache is cleared
 * (a field created since, such as "FXP Next Due Date", is found). Then one try now, by the same rule as the cron's: GHL at the target is done with no write, at the base
 * the amount is added once, anything else needs a person. The answer is the row's real state after it, also when the cron's run took the row first. Not ok when the row
 * is not failed (done, needing a person, resolved, or already retried).
 */
export async function retryGhlPaymentWrite(deps: FlowDeps, actor: string, submissionId: string, depositId: string): Promise<GhlRetryAnswer> {
  const database = deps.database, at = iso((deps.now ?? Date.now)()), eventId = crypto.randomUUID();
  const results = await database.batch([
    database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'ghl_payment_retried',?,? WHERE EXISTS (SELECT 1 FROM ghl_payment_writes WHERE deposit_id = ? AND submission_id = ? AND ${RETRYABLE})`)
      .bind(eventId, submissionId, at, actor, JSON.stringify({ summary: "GHL update retried by hand: GHL is read again. At the total worked out before nothing is added; at another value than the one first read nothing is written.", depositId }), depositId, submissionId),
    database.prepare(`UPDATE ghl_payment_writes SET failed_at = NULL, attempts = 0, last_error = NULL, next_at = ?, claimed_until = NULL WHERE deposit_id = ? AND ${RETRYABLE} AND EXISTS (SELECT 1 FROM plan_events WHERE id = ?)`)
      .bind(at, depositId, eventId),
  ]);
  if (results[0].meta.changes !== 1) return { ok: false };
  resetFieldCache();
  const outcome = await runGhlPaymentWrite(deps, depositId);
  const after = await database.prepare("SELECT * FROM ghl_payment_writes WHERE deposit_id = ?").bind(depositId).first<GhlPaymentWriteRow>();
  const facts = JSON.parse(after?.payload_json ?? "{}") as GhlPaymentPayload, code = after?.last_error ?? "unknown";
  const maybe = facts.maybeApplied ? `GHL may or may not have been updated (${code}): it answered with an error after the update was sent.` : `GHL was not updated (${code}).`;
  const changed = after?.needs_manual_at && facts.base !== undefined && facts.paidMinor !== undefined && facts.seenMinor !== undefined ? totalChangedText(facts.base, facts.paidMinor, facts.seenMinor, facts.seenNote) : "";
  const leased = !!after?.claimed_until && after.claimed_until > iso((deps.now ?? Date.now)()), cronFailed = outcome === "busy" && !after?.done_at && !after?.needs_manual_at && !leased && !!after?.last_error;
  // `busy`: the cron's run took the row between the reset and this try. Its result is the answer (written, needing a person, or failed), not "busy".
  const answer = (): { message: string; failed: boolean } => {
    if (outcome === "done") return { message: "GHL updated.", failed: false };
    if (outcome === "already") return { message: "GHL already had this payment, so nothing was added again. Marked as done.", failed: false };
    if (outcome === "manual" || (outcome === "busy" && changed)) return { message: changed, failed: true };
    if (outcome === "busy" && after?.done_at) return { message: "GHL was already updated.", failed: false };
    if (outcome === "busy" && after?.failed_at) return { message: `The automatic run tried at the same time. ${maybe}`, failed: true };
    if (cronFailed || outcome === "retry") return { message: `${maybe} It is tried again automatically in 15 minutes, and GHL is read first, so nothing is added twice.`, failed: true };
    if (outcome === "busy") return { message: "The automatic run is updating GHL for this payment right now. Reload the page in a minute to see the result.", failed: false };
    if (outcome === "failed") return { message: maybe, failed: true };
    if (outcome === "skipped") return { message: "Not sent: GHL writes are off here.", failed: true };
    return { message: "Not sent now: GHL writes are paused. It stays queued.", failed: true };
  };
  const answered = answer(), failed = answered.failed;
  let message = answered.message;
  // The player's writes held behind this one go out now, in order.
  if (after?.done_at) { const sent = await sendHeld(deps, depositId); if (sent) message += ` ${sent} later GHL update${sent === 1 ? " that was" : "s that were"} waiting for it ${sent === 1 ? "was" : "were"} sent too.`; }
  // A failed try (this Retry's, or the cron's that took the row) that is not final writes no line of its own elsewhere, so the evidence log shows it here.
  if (outcome === "retry" || cronFailed) await database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) VALUES (?,?,?,'ghl_payment_retry_failed',NULL,?)")
    .bind(crypto.randomUUID(), submissionId, iso((deps.now ?? Date.now)()), JSON.stringify({ summary: message, depositId, code })).run().catch(() => undefined);
  return { ok: true, outcome, message, failed };
}

/**
 * Mark resolved by hand (a funds reviewer, once GHL is set by hand): a write that needs a person, or one that failed for good, is closed with who and when, and one
 * evidence line. Nothing is sent to GHL. False when the row is not open for it.
 */
export async function resolveGhlPaymentWrite(deps: FlowDeps, actor: string, submissionId: string, depositId: string): Promise<boolean> {
  const database = deps.database, at = iso((deps.now ?? Date.now)()), eventId = crypto.randomUUID();
  const open = "done_at IS NULL AND resolved_at IS NULL AND (needs_manual_at IS NOT NULL OR failed_at IS NOT NULL)";
  const results = await database.batch([
    database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'ghl_payment_resolved',?,? WHERE EXISTS (SELECT 1 FROM ghl_payment_writes WHERE deposit_id = ? AND submission_id = ? AND ${open})`)
      .bind(eventId, submissionId, at, actor, JSON.stringify({ summary: "GHL marked as set by hand for this payment. The portal sends nothing more for it.", depositId }), depositId, submissionId),
    database.prepare(`UPDATE ghl_payment_writes SET resolved_at = ?, resolved_by = ? WHERE deposit_id = ? AND ${open} AND EXISTS (SELECT 1 FROM plan_events WHERE id = ?)`).bind(at, actor, depositId, eventId),
  ]);
  if (results[0].meta.changes !== 1) return false;
  // The player's writes held behind this one go out now, in order (they read GHL as it was set by hand).
  await sendHeld(deps, depositId);
  return true;
}

/**
 * The cron's part (inside `runAirwallexJobs`): every write that is due, not leased and not held by an older write for the same contact or player, oldest first; held writes
 * are left out before the limit, so a long held queue never keeps a sendable write waiting. Counts the ones written.
 */
export async function runGhlPaymentWrites(deps: FlowDeps): Promise<number> {
  const at = iso((deps.now ?? Date.now)());
  const { results } = await deps.database.prepare(`SELECT w.deposit_id FROM ghl_payment_writes w WHERE ${OPEN} AND w.next_at <= ? AND (w.claimed_until IS NULL OR w.claimed_until <= ?)
    AND NOT ${heldSql("w")} ORDER BY w.created_at, w.deposit_id LIMIT ?`)
    .bind(at, at, BATCH).all<{ deposit_id: string }>();
  let written = 0;
  for (const row of results) if ((await runGhlPaymentWrite(deps, row.deposit_id)) === "done") written++;
  return written;
}
