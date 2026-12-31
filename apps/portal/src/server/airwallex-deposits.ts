import { NOTICE_DAYS, addDays, euro, fixedQuotesOf, lockedRatesOf, payableCurrencies, quoteMinor, secondDueOn, todayIn } from "@/lib/payment-plan";
import type { BankCurrency, PlanActionBody } from "@/lib/payment-plan";
import { deadlinePassed } from "@/lib/letter-fields";
import { signatureOf } from "@/lib/airwallex-signature";
import { AUTO_CONVERT_SETTING, dueInput, dueOf, eurTolerance, hasSecondPayment, instalmentCovered, judgedOf, loadPlan, nameOf, partsOf, payEarlyChosenAt, readPaymentSettings, readTolerance, runPlanAction, signedEuro, toleranceAccepts, secondPayment, secondZone } from "./payment-flow";
import { plainSplit, secondNow } from "./second-payment";
import type { FlowDeps, PaymentTaskKind, PlanRow } from "./payment-flow";
import type { ToleranceRule } from "@/lib/payment-tolerance";
import type { AirwallexConversion } from "./airwallex";
import { paymentFacts, queueStatements, runGhlPaymentWrite, runGhlPaymentWrites } from "./ghl-payment-writes";
import { claimMail } from "./mail-once";
import { mailAllowed } from "@/lib/mail-guard";
import { unmatchedDepositMail } from "@/lib/payment-flow-mail";

/**
 * Issue #344, PR B (PRD "Airwallex payment automation and the €15 tolerance", sections 8, 9 and 11): money that lands in FXP's Airwallex account.
 *
 * 1. `POST /api/webhooks/airwallex` (`airwallexWebhook`): the signature (`x-signature`, HMAC-SHA256 hex of `x-timestamp` + the raw body with AIRWALLEX_WEBHOOK_SECRET) is checked
 *    before the body is read as JSON; a timestamp more than 5 minutes off, or no secret, is refused. Each event ID is stored once (`airwallex_events`), each deposit once
 *    (`airwallex_deposits`), the answer is 200 at once, and the work runs after it (`waitUntil`). The 15-minute cron (`runAirwallexJobs`) picks up anything unfinished.
 * 2. `processDeposit`: one worker at a time (a lease on the row). The deposit is read from Airwallex (amount, currency, reference, payer), then:
 *    - no FXP reference: logged only (`ignored`). An FXP reference that matches no player with a payment due, or several: an `unmatched` task. Unmatched money is never converted.
 *    - matched, but the player pays by card link, the offer expired, or the instalment is not due yet: a task (never accepted by itself, never converted). Issue #762: money
 *      for an instalment not due yet goes on when the player chose to pay early and it is exactly what the payment screen asks (`paidEarlyAsAsked`).
 *    - EUR: straight to the tolerance check. Another currency: converted only when "Auto convert" is on (`request_id` = the deposit ID, so it is converted at most once), else a
 *      `convert` task. A conversion that fails, or is not settled within 24 hours, becomes a `convert` task.
 *    - the EUR amount is recorded as the payment (`source = 'airwallex'`, `deposit_id`, unique, no proof needed) with the rules of a payment recorded by hand (PR A): within the
 *      tolerance, Funds received (first payment) or the instalment advance; more than it short, a reviewer task; more than it over, paid in full and an approver task.
 *    - one evidence line per automatic payment (`airwallex_payment`), for example "USD 2,720.00 received, converted to €2,494.00, accepted within tolerance (-€6.00). Conversion …".
 * Nothing goes to Zoho here: invoices follow the recorded payment (EUR known), and Zoho stays off (decision 9).
 */

export const AIRWALLEX_ACTOR = "airwallex";
/** A timestamp further than this from now is refused (a replay or a clock far off). */
export const STALE_MS = 5 * 60_000;
/** A conversion not settled this long after it was asked for becomes a convert task. */
export const CONVERT_WAIT_MS = 24 * 3_600_000;
export const MAX_BODY = 256 * 1024;
const LEASE_MS = 2 * 60_000, MAX_READS = 12, BATCH = 50;
export const HANDLED_EVENTS = ["deposit.settled", "conversion.settled"] as const;

const log = (event: string, extra: Record<string, unknown> = {}) => console.error(JSON.stringify({ event, ...extra }));
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const iso = (ms: number) => new Date(ms).toISOString();
const later = (deps: Pick<FlowDeps, "defer">, work: Promise<unknown>) => deps.defer ? (deps.defer(work), Promise.resolve()) : work;
const FIRST_PAYMENT = ["awaiting_payment", "proof_uploaded", "card_requested", "card_link_sent"];
const CARD = ["card_requested", "card_link_sent"];

/* ---------- Signature ---------- */

const encoder = new TextEncoder();
/** The signature Airwallex sends, shared with the release smoke check (src/lib/airwallex-signature.ts). */
export { signatureOf };
/** Compares in time that depends only on the longer length, never on where the texts differ. */
function sameText(a: string, b: string): boolean {
  const left = encoder.encode(a), right = encoder.encode(b), length = Math.max(left.length, right.length);
  let difference = left.length ^ right.length;
  for (let index = 0; index < length; index++) difference |= (left[index] ?? 0) ^ (right[index] ?? 0);
  return difference === 0;
}
/** `x-timestamp` is Unix milliseconds (13 digits); 10 digits are read as seconds. Anything else is null. */
function timestampMs(text: string): number | null {
  if (/^\d{13}$/.test(text)) return Number(text);
  if (/^\d{10}$/.test(text)) return Number(text) * 1000;
  return null;
}

type WebhookEvent = { id: string; name: string; objectId: string | null; requestId: string | null };
type EventObject = { id?: unknown; conversion_id?: unknown; request_id?: unknown };
/**
 * The event's object. Airwallex sends it flat under `data` (`data.id`, `data.reference`, `data.amount`: the sandbox `deposit.settled` of 1 Dec 2026, API version 2026-08-21);
 * `data.object` is read first, for a payload that wraps it. Before this fix only `data.object` was read, so every real deposit was stored as `ignored` (staging QA, issue #344).
 */
function objectOf(data: unknown): EventObject | null {
  if (!data || typeof data !== "object") return null;
  const wrapped = (data as { object?: unknown }).object;
  return wrapped && typeof wrapped === "object" ? wrapped as EventObject : data as EventObject;
}
function eventOf(raw: string): WebhookEvent | null {
  let body: { id?: unknown; name?: unknown; data?: unknown } | null;
  try { body = JSON.parse(raw) as typeof body; } catch { return null; }
  if (!body || typeof body !== "object" || typeof body.id !== "string" || typeof body.name !== "string") return null;
  const id = body.id.trim(), name = body.name.trim(), object = objectOf(body.data), text = (value: unknown) => typeof value === "string" && value.trim() && value.trim().length <= 128 ? value.trim() : null;
  if (!id || id.length > 128 || !name || name.length > 100) return null;
  const objectId = name.startsWith("conversion.") ? text(object?.conversion_id) ?? text(object?.id) : text(object?.id);
  return { id, name, objectId, requestId: text(object?.request_id) };
}

/**
 * POST /api/webhooks/airwallex. 401 for a missing or bad signature or a stale timestamp, 503 without the secret (Airwallex retries), 400 for a body that is not an event. 200 for
 * everything else: a new event, a duplicate (nothing done again) and an event this portal does not handle (stored, ignored).
 */
export async function airwallexWebhook(request: Request, deps: FlowDeps, secret: string | undefined): Promise<Response> {
  try {
    if (!secret) { log("airwallex_webhook_unconfigured"); return json({ error: "The Airwallex webhook is not set up." }, 503); }
    const timestamp = request.headers.get("x-timestamp")?.trim() ?? "", signature = request.headers.get("x-signature")?.trim().toLowerCase() ?? "";
    if (!timestamp || !signature) return json({ error: "Unauthorized." }, 401);
    if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return json({ error: "Too large." }, 413);
    const raw = await request.text();
    if (encoder.encode(raw).length > MAX_BODY) return json({ error: "Too large." }, 413);
    const nowMs = (deps.now ?? Date.now)(), sentMs = timestampMs(timestamp);
    if (sentMs === null || Math.abs(nowMs - sentMs) > STALE_MS) { log("airwallex_webhook_stale"); return json({ error: "Unauthorized." }, 401); }
    if (!sameText(await signatureOf(secret, timestamp, raw), signature)) { log("airwallex_webhook_bad_signature"); return json({ error: "Unauthorized." }, 401); }
    const event = eventOf(raw);
    if (!event) return json({ error: "Invalid event." }, 400);
    const database = deps.database, at = iso(nowMs), handled = (HANDLED_EVENTS as readonly string[]).includes(event.name) && !!event.objectId;
    const results = await database.batch([
      database.prepare("INSERT INTO airwallex_events(event_id, name, object_id, state, received_at) VALUES (?,?,?,?,?) ON CONFLICT(event_id) DO NOTHING").bind(event.id, event.name, event.objectId, handled ? "queued" : "ignored", at),
      ...(handled && event.name === "deposit.settled" ? [database.prepare("INSERT INTO airwallex_deposits(deposit_id, event_id, state, received_at, updated_at) VALUES (?,?,'received',?,?) ON CONFLICT(deposit_id) DO NOTHING")
        .bind(event.objectId, event.id, at, at)] : []),
    ]);
    if (results[0].meta.changes !== 1) return json({ ok: true, duplicate: true });
    if (!handled) return json({ ok: true, ignored: true });
    const depositId = event.name === "deposit.settled" ? event.objectId
      : (await database.prepare("SELECT deposit_id FROM airwallex_deposits WHERE conversion_id = ? OR deposit_id = ? LIMIT 1").bind(event.objectId, event.requestId ?? "").first<{ deposit_id: string }>())?.deposit_id;
    if (depositId) await later(deps, processDeposit(deps, depositId).catch(() => log("airwallex_deposit_failed")));
    return json({ ok: true });
  } catch { log("airwallex_webhook_failed"); return json({ error: "The event could not be saved. Try again." }, 500); }
}

/* ---------- Deposits ---------- */

export type DepositRow = {
  deposit_id: string; event_id: string; amount_minor: number | null; currency: string | null; reference_text: string | null; reference: string | null; payer_name: string | null; settled_at: string | null;
  submission_id: string | null; seq: number | null; state: "received" | "converting" | "recorded" | "task" | "ignored"; conversion_id: string | null; rate: string | null; eur_minor: number | null;
  payment_id: string | null; task_id: string | null; note: string | null; attempts: number; claimed_until: string | null; convert_requested_at: string | null; received_at: string; converted_at: string | null; done_at: string | null;
};
export type DepositOutcome = "busy" | "waiting" | "converting" | "recorded" | "task" | "ignored";
const loadDeposit = (database: D1Database, id: string) => database.prepare("SELECT * FROM airwallex_deposits WHERE deposit_id = ?").bind(id).first<DepositRow>();
/** The day a deposit arrived: when Airwallex settled it, else when the portal received it. The second payment counts from it (issue #908), whoever records it and whenever. */
const arrivedOn = (row: Pick<DepositRow, "settled_at" | "received_at">) => (row.settled_at ?? row.received_at).slice(0, 10);
export async function depositArrivedOn(database: D1Database, depositId: string | null): Promise<string | null> {
  const row = depositId ? await loadDeposit(database, depositId) : null;
  return row && arrivedOn(row);
}

/**
 * The FXP references in a deposit's reference text. "FXP" must be in it as written (any case); the six-character code after it is read ignoring case, spaces and one dash, so
 * "fxp - qap ruf" reads FXP-QAPRUF. `found` is true whenever "FXP" is there, even with no full code (that still makes a task, not a silent skip).
 */
export function fxpReferences(text: string): { found: boolean; references: string[] } {
  const upper = text.toUpperCase(), references = new Set<string>();
  let found = false;
  for (let index = upper.indexOf("FXP"); index >= 0; index = upper.indexOf("FXP", index + 3)) {
    found = true;
    const code = /^[-_–—:#]?([A-Z0-9]{6})/.exec(upper.slice(index + 3).replace(/\s+/g, ""));
    if (code) references.add(`FXP-${code[1]}`);
  }
  return { found, references: [...references] };
}
/** Money units with the currency code first, as the evidence line reads: "USD 2,720.00". */
export const codeMoney = (minor: number, currency: string) => `${currency} ${(minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The instalment's amount due (the first payment, or the later instalment now payable, without the allowance). */
const dueFor = (plan: PlanRow, seq: number) => seq >= 2 ? plan.next_due_minor ?? plan.split_second_minor ?? 0 : dueOf(plan, 1);

/**
 * The payment a deposit for `plan` pays: the first payment while it is not covered (within the tolerance), or the later instalment now payable while it is not covered. Null: the
 * plan has no payment due.
 */
export async function payableSeq(database: D1Database, plan: PlanRow, toleranceSetting: ToleranceRule): Promise<number | null> {
  if (FIRST_PAYMENT.includes(plan.status)) {
    if (awaitsApproval(plan)) return null;
    const due = dueOf(plan, 1);
    // Issue #594: money in another currency counts at the locked rate (what the family was told to send).
    return toleranceAccepts((await judgedOf(database, plan, 1)).judged, due, toleranceSetting) ? null : 1;
  }
  if (plan.status !== "funds_received" || !hasSecondPayment(plan)) return null;
  // Issue #594: covered on the judged total, as everywhere else (`instalmentCovered`): a transfer the tolerance called short can always be topped up.
  const seq = plan.next_seq ?? 2;
  return instalmentCovered(await partsOf(database, plan.submission_id, seq), seq, plan, dueFor(plan, seq), plan.next_due_allowance_minor ?? 0) ? null : seq;
}
/**
 * Issue #506 (QA re-check): a Custom plan (or another split that needs approval) not approved yet, or approved but not activated, takes no first deposit: the money is
 * held as unmatched for a person (no payment recorded, no GHL write, one email to the funds approvers).
 */
export const awaitsApproval = (plan: Pick<PlanRow, "split_custom" | "split_approved_at" | "activated_at">) => plan.split_custom === 1 && (!plan.split_approved_at || !plan.activated_at);
const AWAITS_APPROVAL_NOTE = "The player's Custom plan is not approved and activated yet, so this deposit was not recorded.";

/** The new-flow plans with one of these references and a payment due. */
async function matchPlans(database: D1Database, references: readonly string[], toleranceSetting: ToleranceRule): Promise<{ plan: PlanRow; seq: number }[]> {
  if (!references.length) return [];
  const list = references.slice(0, 5);
  const { results } = await database.prepare(`SELECT s.id FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id WHERE s.flow_version = 2 AND UPPER(REPLACE(p.reference, ' ', '')) IN (${list.map(() => "?").join(", ")})`)
    .bind(...list).all<{ id: string }>();
  const matches: { plan: PlanRow; seq: number }[] = [];
  for (const row of results) {
    const plan = await loadPlan(database, row.id), seq = plan ? await payableSeq(database, plan, toleranceSetting) : null;
    if (plan && seq) matches.push({ plan, seq });
  }
  return matches;
}

/**
 * Money that is matched but never accepted by itself (PRD section 8, owner answer 2): a player paying by card link, an offer that expired before the money came, and a later
 * instalment not due yet. Decision: an instalment is due from 7 days before its due date (when its first reminder goes), so money sent a few days early is still accepted.
 */
export function holdOf(plan: PlanRow, seq: number, zone: string, nowMs: number): Extract<PaymentTaskKind, "card_link" | "expired_offer" | "not_due"> | null {
  if (CARD.includes(plan.status)) return "card_link";
  if (seq === 1 && plan.status === "awaiting_payment" && deadlinePassed(plan, zone, nowMs)) return "expired_offer";
  if (seq >= 2) {
    const due = secondDueOn(dueInput(plan));
    if (!due || todayIn(secondZone(plan, plan.offer_zone ?? zone), nowMs) < addDays(due, -NOTICE_DAYS)) return "not_due";
  }
  return null;
}
/**
 * Issue #762: money for an instalment that is not due yet (`not_due`) is still accepted when nothing needs a person: the player chose to pay this instalment early, the deposit
 * names this plan's reference and no other (or staff matched it by hand), its currency is one the payment screen offers, and it is exactly what that screen asks for what is left.
 * No tolerance, either way.
 */
async function paidEarlyAsAsked(database: D1Database, row: DepositRow, plan: PlanRow, seq: number): Promise<boolean> {
  if (seq !== plan.next_seq || !await payEarlyChosenAt(database, plan)) return false;
  const { references } = fxpReferences(row.reference_text ?? "");
  // A match by hand is read from its event: the row's `submission_id` is also set by the automatic match, which a retry must not mistake for a person's.
  if (!(references.length === 1 && references[0] === plan.reference) && !(await database.prepare("SELECT 1 FROM plan_events WHERE submission_id = ? AND kind = 'deposit_matched' AND json_extract(detail_json, '$.depositId') = ?")
    .bind(plan.submission_id, row.deposit_id).first())) return false;
  const rates = lockedRatesOf(plan), currency = row.currency as BankCurrency;
  if (!payableCurrencies((await readPaymentSettings(database)).banks, rates).includes(currency)) return false;
  const left = Math.max(dueFor(plan, seq) - (await judgedOf(database, plan, seq)).judged, 0);
  return left > 0 && row.amount_minor === quoteMinor(left, currency, rates, fixedQuotesOf(plan));
}
/**
 * `holdOf`, with the payment card's own rule for a plain Split's second payment: once the card asks for it (`secondNow().requested`: the approved video, a date staff set, or the
 * last 7 days), its deposit is not early. The matcher, the check before recording and the pay-early mark read this one answer.
 */
export async function holdNow(database: D1Database, plan: PlanRow, seq: number, zone: string, nowMs: number) {
  const hold = holdOf(plan, seq, zone, nowMs), second = hold === "not_due" && plainSplit(plan) ? await secondPayment(database, plan) : null;
  return second && (await secondNow(database, plan, second, { zone, nowMs })).requested ? null : hold;
}
const autoConvertOn = async (database: D1Database) => (await database.prepare("SELECT value FROM portal_settings WHERE key = ?").bind(AUTO_CONVERT_SETTING).first<{ value: string }>())?.value === "on";

/**
 * Handles one deposit once: a lease on the row (only while it is `received` or `converting`) keeps a second delivery, the cron and a concurrent run out. Answers what became of it.
 */
export async function processDeposit(deps: FlowDeps, depositId: string): Promise<DepositOutcome> {
  const database = deps.database, nowMs = (deps.now ?? Date.now)(), at = iso(nowMs), until = iso(nowMs + LEASE_MS);
  const claim = await database.prepare(`UPDATE airwallex_deposits SET claimed_until = ?, attempts = attempts + 1, updated_at = ? WHERE deposit_id = ? AND state IN ('received', 'converting')
    AND (claimed_until IS NULL OR claimed_until <= ?)`).bind(until, at, depositId, at).run();
  if (claim.meta.changes !== 1) return "busy";
  try {
    const row = await loadDeposit(database, depositId);
    if (!row) return "busy";
    return row.state === "converting" ? await settle(deps, row, nowMs) : await route(deps, row, nowMs);
  } catch { log("airwallex_deposit_failed", { depositId }); return "waiting"; }
  finally { await database.prepare("UPDATE airwallex_deposits SET claimed_until = NULL WHERE deposit_id = ? AND claimed_until = ?").bind(depositId, until).run().catch(() => undefined); }
}

/** A `received` deposit: read it, match it, then hold it, record it (EUR) or convert it. */
async function route(deps: FlowDeps, start: DepositRow, nowMs: number): Promise<DepositOutcome> {
  const database = deps.database, at = iso(nowMs);
  let row = start;
  if (row.amount_minor === null || !row.currency) {
    const deposit = deps.airwallex ? await deps.airwallex.deposit(row.deposit_id) : null;
    if (!deposit || deposit.status === "PENDING") {
      if (row.attempts >= MAX_READS) return openTask(deps, row, nowMs, { kind: "check_deposit", note: deposit ? "The deposit is still pending in Airwallex." : "The deposit could not be read from Airwallex." });
      log(deposit ? "airwallex_deposit_pending" : "airwallex_deposit_unread", { depositId: row.deposit_id });
      return "waiting";
    }
    row = { ...row, amount_minor: deposit.amountMinor, currency: deposit.currency, reference_text: deposit.reference || null, payer_name: deposit.payerName, settled_at: deposit.settledAt };
    await database.prepare("UPDATE airwallex_deposits SET amount_minor = ?, currency = ?, reference_text = ?, payer_name = ?, settled_at = ?, updated_at = ? WHERE deposit_id = ?")
      .bind(row.amount_minor, row.currency, row.reference_text, row.payer_name, row.settled_at, at, row.deposit_id).run();
    if (deposit.status !== "SETTLED") return ignore(database, row, at, `Not a settled deposit (${deposit.status || "no status"}).`);
  }
  if (row.amount_minor === null || row.amount_minor <= 0 || !row.currency) return ignore(database, row, at, "No amount.");
  const amountMinor = row.amount_minor;
  const toleranceSetting = await readTolerance(database);
  let plan: PlanRow | null, seq: number | null;
  if (row.submission_id) {
    // Matched by hand from an unmatched task: the player must still have a payment due.
    plan = await loadPlan(database, row.submission_id);
    seq = plan ? await payableSeq(database, plan, toleranceSetting) : null;
    if (!plan || !seq) return openTask(deps, row, nowMs, { kind: "unmatched", note: "The player it was matched to has no payment due now." });
  } else {
    const { found, references } = fxpReferences(row.reference_text ?? "");
    if (!found) { log("airwallex_deposit_no_reference", { depositId: row.deposit_id }); return ignore(database, row, at, "No FXP reference: logged only."); }
    const matches = await matchPlans(database, references, toleranceSetting);
    if (matches.length !== 1) {
      const named = references.join(", ");
      return openTask(deps, { ...row, reference: named || null }, nowMs, { kind: "unmatched", note: !references.length ? "The reference has \"FXP\" but no full FXP reference." : matches.length
        ? `${named} matches ${matches.length} players with a payment due.` : `${named} matches no player with a payment due.` });
    }
    ({ plan, seq } = matches[0]!);
    row = { ...row, submission_id: plan.submission_id, seq, reference: plan.reference };
    await database.prepare("UPDATE airwallex_deposits SET submission_id = ?, seq = ?, reference = ?, updated_at = ? WHERE deposit_id = ?").bind(plan.submission_id, seq, plan.reference, at, row.deposit_id).run();
  }
  row = { ...row, submission_id: plan.submission_id, seq };
  if (row.seq !== start.seq) await database.prepare("UPDATE airwallex_deposits SET seq = ?, updated_at = ? WHERE deposit_id = ?").bind(seq, at, row.deposit_id).run();
  const hold = await holdNow(database, plan, seq, deps.zone, nowMs);
  if (hold && !(hold === "not_due" && await paidEarlyAsAsked(database, row, plan, seq))) return openTask(deps, row, nowMs, { kind: hold, plan, seq, note: hold === "card_link" ? "The player pays by card link." : hold === "expired_offer" ? "The offer expired before the money came." : `Instalment ${seq} is not due yet.` });
  if (row.currency === "EUR") return record(deps, row, plan, seq, nowMs, { eurMinor: amountMinor, conversion: null, by: AIRWALLEX_ACTOR, from: ["received"] });
  if (!(await autoConvertOn(database))) return openTask(deps, row, nowMs, { kind: "convert", plan, seq, note: "Auto convert is off." });
  return convert(deps, row, plan, seq, nowMs);
}

/** Asks Airwallex to sell the whole deposit for EUR, once: `request_id` is the deposit ID, and a retry looks the conversion up by it before asking again. */
async function convert(deps: FlowDeps, start: DepositRow, plan: PlanRow, seq: number, nowMs: number): Promise<DepositOutcome> {
  const database = deps.database, at = iso(nowMs), api = deps.airwallex;
  if (!api) return openTask(deps, start, nowMs, { kind: "convert", plan, seq, note: "Airwallex is not set up for conversions." });
  const asked = start.convert_requested_at;
  await database.prepare("UPDATE airwallex_deposits SET state = 'converting', convert_requested_at = COALESCE(convert_requested_at, ?), updated_at = ? WHERE deposit_id = ? AND state IN ('received', 'converting')")
    .bind(at, at, start.deposit_id).run();
  const row: DepositRow = { ...start, state: "converting", convert_requested_at: asked ?? at };
  let conversion = asked ? await api.conversionByRequest(row.deposit_id) : null;
  if (conversion === undefined) return overdue(deps, row, plan, seq, nowMs, "Airwallex did not answer about the conversion.");
  if (!conversion) {
    const made = await api.createConversion({ requestId: row.deposit_id, sellCurrency: row.currency!, sellMinor: row.amount_minor!, buyCurrency: "EUR" });
    // No answer, or an Airwallex error: it may have been made, so it is looked up by its request_id on the next try (the cron), never asked for twice.
    if (!made.ok && (made.status === 0 || made.status >= 500)) return overdue(deps, row, plan, seq, nowMs, `The conversion did not answer (${made.status || "no answer"}).`);
    if (!made.ok) return openTask(deps, row, nowMs, { kind: "convert", plan, seq, note: `The conversion failed (Airwallex answered ${made.status}).` });
    conversion = made.conversion;
  }
  await database.prepare("UPDATE airwallex_deposits SET conversion_id = ?, updated_at = ? WHERE deposit_id = ?").bind(conversion.id, at, row.deposit_id).run();
  return afterConversion(deps, { ...row, conversion_id: conversion.id }, plan, seq, nowMs, conversion);
}

/** A `converting` deposit (a conversion.settled event, or the cron): read the conversion and go on. */
async function settle(deps: FlowDeps, row: DepositRow, nowMs: number): Promise<DepositOutcome> {
  const plan = row.submission_id ? await loadPlan(deps.database, row.submission_id) : null, seq = row.seq ?? 1;
  if (!plan) return openTask(deps, row, nowMs, { kind: "check_deposit", note: "The player of this deposit was not found." });
  if (!row.conversion_id) return convert(deps, row, plan, seq, nowMs);
  const conversion = deps.airwallex ? await deps.airwallex.conversion(row.conversion_id) : null;
  if (!conversion) return overdue(deps, row, plan, seq, nowMs, "Airwallex did not answer about the conversion.");
  return afterConversion(deps, row, plan, seq, nowMs, conversion);
}

async function afterConversion(deps: FlowDeps, row: DepositRow, plan: PlanRow, seq: number, nowMs: number, conversion: AirwallexConversion): Promise<DepositOutcome> {
  if (conversion.status === "SETTLED" && conversion.buyMinor && conversion.buyMinor > 0 && (!conversion.buyCurrency || conversion.buyCurrency === "EUR")) {
    const rate = row.amount_minor ? (conversion.buyMinor / row.amount_minor).toFixed(6) : null;
    await deps.database.prepare("UPDATE airwallex_deposits SET converted_at = COALESCE(converted_at, ?), updated_at = ? WHERE deposit_id = ?").bind(iso(nowMs), iso(nowMs), row.deposit_id).run();
    return record(deps, row, plan, seq, nowMs, { eurMinor: conversion.buyMinor, conversion: { id: conversion.id, rate }, by: AIRWALLEX_ACTOR, from: ["received", "converting"] });
  }
  if (conversion.status === "CANCELLED" || conversion.status === "OVERDUE") return openTask(deps, row, nowMs, { kind: "convert", plan, seq, note: `The conversion ${conversion.id} is ${conversion.status.toLowerCase()}.` });
  return overdue(deps, row, plan, seq, nowMs, `The conversion ${conversion.id} was not settled within 24 hours.`);
}
/** Still converting: waits for the next event or cron run, until 24 hours after the conversion was asked for; then a convert task. */
async function overdue(deps: FlowDeps, row: DepositRow, plan: PlanRow, seq: number, nowMs: number, note: string): Promise<DepositOutcome> {
  const since = Date.parse(row.convert_requested_at ?? row.received_at);
  if (nowMs - since >= CONVERT_WAIT_MS) return openTask(deps, row, nowMs, { kind: "convert", plan, seq, note });
  return "converting";
}

async function ignore(database: D1Database, row: DepositRow, at: string, note: string): Promise<DepositOutcome> {
  await database.prepare("UPDATE airwallex_deposits SET state = 'ignored', note = ?, done_at = ?, updated_at = ? WHERE deposit_id = ? AND state = 'received'").bind(note, at, at, row.deposit_id).run();
  return "ignored";
}

/**
 * Opens the deposit's task, once: the row moves to `task` first (only from `received` or `converting`), and the task and its evidence row follow only if that move happened.
 * `eur_minor` is the EUR amount when it is known (an EUR deposit), so the form starts with it.
 */
async function openTask(deps: FlowDeps, row: DepositRow, nowMs: number, input: { kind: PaymentTaskKind; note: string; plan?: PlanRow; seq?: number }): Promise<DepositOutcome> {
  const database = deps.database, at = iso(nowMs), taskId = crypto.randomUUID(), plan = input.plan ?? null, seq = plan ? input.seq ?? 1 : null;
  const eur = row.currency === "EUR" ? row.amount_minor : null, moved = "EXISTS (SELECT 1 FROM airwallex_deposits WHERE deposit_id = ? AND task_id = ?)";
  const results = await database.batch([
    database.prepare("UPDATE airwallex_deposits SET state = 'task', task_id = ?, note = ?, reference = COALESCE(?, reference), done_at = ?, updated_at = ? WHERE deposit_id = ? AND state IN ('received', 'converting')")
      .bind(taskId, input.note, row.reference, at, at, row.deposit_id),
    database.prepare(`INSERT INTO payment_tasks(id, kind, submission_id, seq, deposit_id, currency, amount_minor, eur_minor, due_minor, status, created_at) SELECT ?,?,?,?,?,?,?,?,?,'open',? WHERE ${moved}
      ON CONFLICT DO NOTHING`).bind(taskId, input.kind, plan?.submission_id ?? null, seq, row.deposit_id, row.currency, row.amount_minor, eur, plan && seq ? dueFor(plan, seq) : null, at, row.deposit_id, taskId),
    ...(plan ? [database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'payment_task_opened',?,? WHERE ${moved}`)
      .bind(crypto.randomUUID(), plan.submission_id, at, AIRWALLEX_ACTOR, JSON.stringify({ task: input.kind, seq, depositId: row.deposit_id, received: row.amount_minor !== null && row.currency ? codeMoney(row.amount_minor, row.currency) : null, note: input.note }), row.deposit_id, taskId)] : []),
  ]);
  if (results[0].meta.changes === 1) {
    log("airwallex_deposit_task", { depositId: row.deposit_id, kind: input.kind });
    if (input.kind === "unmatched") await later(deps, emailUnmatched(deps, row, nowMs));
  }
  return "task";
}

/**
 * Issue #506 (build-note decision 2): one email per unmatched deposit to every active funds approver, through the portal's mailer, with the amount, the date and the reference
 * only. The claim is a `scheduled_sends` key per deposit and approver (`claimMail`), so a deposit unmatched again after a match by hand sends nothing more. Never throws.
 */
export async function emailUnmatched(deps: FlowDeps, row: Pick<DepositRow, "deposit_id" | "amount_minor" | "currency" | "reference_text" | "settled_at" | "received_at">, nowMs: number): Promise<number> {
  try {
    const database = deps.database, at = iso(nowMs);
    const { results } = await database.prepare("SELECT email FROM account WHERE role = 'admin' AND status = 'active' AND is_funds_reviewer = 1 AND is_funds_approver = 1").all<{ email: string }>();
    if (!results.length) { log("airwallex_unmatched_no_approver"); return 0; }
    let sent = 0;
    for (const { email } of results) {
      if (!email || !(await claimMail(database, { email: "unmatched_deposit", event: row.deposit_id, to: email }, at))) continue;
      if (!deps.mailer || !mailAllowed(deps.environment, deps.testRecipients, email)) { log(deps.mailer ? "airwallex_unmatched_mail_refused" : "airwallex_unmatched_mail_unconfigured"); continue; }
      try {
        await deps.mailer(unmatchedDepositMail({ to: email, amount: row.amount_minor !== null && row.currency ? codeMoney(row.amount_minor, row.currency) : "Not known yet",
          date: arrivedOn(row), reference: row.reference_text ?? "", tasksUrl: new URL("/payment-tasks", deps.baseUrl).href }));
        sent++;
      } catch { log("airwallex_unmatched_mail_failed"); }
    }
    return sent;
  } catch { log("airwallex_unmatched_mail_failed"); return 0; }
}

/**
 * Records the deposit's EUR amount as the payment and finishes it as a payment recorded by hand would be (PR A: the tolerance, the tasks, Funds received for the first payment, the
 * instalment advance, email 30), then writes the evidence line and marks the deposit `recorded`, once. Safe to run again: a payment already recorded from this deposit is not
 * recorded twice (and `plan_payments.deposit_id` is unique). Used by the automatic flow and by a convert task (`by` is then the funds reviewer).
 */
export async function record(deps: FlowDeps, row: DepositRow, plan: PlanRow, seq: number, nowMs: number,
  input: { eurMinor: number; conversion: { id: string; rate: string | null } | null; by: string; from: DepositRow["state"][]; dueMinor?: number | null }): Promise<DepositOutcome> {
  const database = deps.database, auto = input.by === AIRWALLEX_ACTOR;
  const existing = async () => (await database.prepare("SELECT id FROM plan_payments WHERE deposit_id = ?").bind(row.deposit_id).first<{ id: string }>())?.id ?? null;
  let paymentId = await existing();
  if (!paymentId && auto) {
    const fresh = await loadPlan(database, plan.submission_id), foreign = row.currency !== "EUR";
    // The same approval guard as `payableSeq`, on the plan as it is now: an unapproved Custom plan never records its first deposit automatically.
    if (seq === 1 && fresh && awaitsApproval(fresh)) return openTask(deps, { ...row, eur_minor: input.eurMinor }, nowMs, { kind: "unmatched", note: AWAITS_APPROVAL_NOTE });
    // Issue #762: money that is still early is checked again on the plan as it is now (a conversion can take a day). An instalment that has moved on is refused by `record_payment`.
    if (fresh && seq === fresh.next_seq && await holdNow(database, fresh, seq, deps.zone, nowMs) === "not_due" && !(await paidEarlyAsAsked(database, row, fresh, seq)))
      return openTask(deps, { ...row, eur_minor: input.eurMinor }, nowMs, { kind: "check_deposit", plan: fresh, seq, note: `Not recorded automatically: instalment ${seq} changed while this deposit was handled.` });
    const body = { action: "record_payment", seq, method: "bank_transfer", amount: input.eurMinor, receivedOn: arrivedOn(row),
      ...(foreign ? { currency: row.currency, receivedAmount: row.amount_minor } : {}) } as unknown as PlanActionBody;
    const response = fresh ? await runPlanAction(deps, AIRWALLEX_ACTOR, fresh, body, { source: "airwallex", depositId: row.deposit_id }) : null;
    paymentId = await existing();
    if (!paymentId) {
      const error = response ? ((await response.json().catch(() => ({}))) as { error?: string }).error : undefined;
      return openTask(deps, { ...row, eur_minor: input.eurMinor }, nowMs, { kind: "check_deposit", plan, seq, note: `Not recorded automatically: ${error ?? "the player was not found."}` });
    }
  }
  if (!paymentId) return "waiting";
  // The tolerance check on the instalment's recorded total (as record_payment did), then Funds received for an accepted first payment.
  // A later instalment may have advanced already (the next one is payable now), so its amount due is the one read before (or the task's).
  const after = await loadPlan(database, plan.submission_id) ?? plan, due = input.dueMinor ?? dueFor(seq >= 2 ? plan : after, seq), { judged: total } = await judgedOf(database, plan, seq);
  // Issue #594 (spec 4.3): the verdict is on what the family sent at the locked rate, not on the market conversion Airwallex gave (the payment books the actual euros).
  const rule = await readTolerance(database), tolerance = eurTolerance(due, rule), accepted = toleranceAccepts(total, due, rule), variance = total - due;
  let fundsError: string | null = null;
  if (auto && seq === 1 && accepted && after.status === "proof_uploaded" && !after.funds_received_at) {
    const funds = await runPlanAction(deps, AIRWALLEX_ACTOR, after, { action: "funds_received" }, { source: "airwallex" });
    if (!funds.ok) fundsError = ((await funds.json().catch(() => ({}))) as { error?: string }).error ?? "Funds received could not be ticked.";
  }
  const received = codeMoney(row.amount_minor ?? input.eurMinor, row.currency ?? "EUR");
  const converted = row.currency && row.currency !== "EUR" ? `, converted to ${euro(input.eurMinor)}${auto ? "" : " (entered by hand)"}` : "";
  const verdict = !accepted ? `, ${euro(due - total)} short, more than the tolerance: a task for a funds reviewer`
    : variance > tolerance ? `, paid in full and ${euro(variance)} over: a task for the funds approver`
    : variance !== 0 ? `, accepted within tolerance (${signedEuro(variance)})` : ", accepted as paid in full";
  const summary = `${received} received${converted}${verdict}${input.conversion ? `. Conversion ${input.conversion.id}` : ""}.`;
  const at = iso(nowMs), eventId = crypto.randomUUID(), states = input.from.map(state => `'${state}'`).join(", ");
  // Issue #506: the GHL write of this payment is queued in the same batch (only when the batch records the deposit) and sent after it has committed.
  const facts = paymentFacts(await loadPlan(database, plan.submission_id) ?? after, seq, input.eurMinor, arrivedOn(row));
  await database.batch([
    database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'airwallex_payment',?,? WHERE EXISTS (SELECT 1 FROM airwallex_deposits WHERE deposit_id = ? AND state IN (${states}))`)
      .bind(eventId, plan.submission_id, at, input.by, JSON.stringify({ summary, depositId: row.deposit_id, seq, received, eur: euro(input.eurMinor), ...(input.conversion ? { conversionId: input.conversion.id, rate: input.conversion.rate } : {}), ...(row.payer_name ? { payer: row.payer_name } : {}) }), row.deposit_id),
    database.prepare(`UPDATE airwallex_deposits SET state = 'recorded', payment_id = ?, eur_minor = ?, rate = COALESCE(?, rate), conversion_id = COALESCE(?, conversion_id), submission_id = ?, seq = ?, note = ?, done_at = ?, updated_at = ?
      WHERE deposit_id = ? AND EXISTS (SELECT 1 FROM plan_events WHERE id = ?)`).bind(paymentId, input.eurMinor, input.conversion?.rate ?? null, input.conversion?.id ?? null, plan.submission_id, seq, summary, at, at, row.deposit_id, eventId),
    ...queueStatements(database, { depositId: row.deposit_id, submissionId: plan.submission_id, facts, at,
      claim: { sql: "EXISTS (SELECT 1 FROM plan_events WHERE id = ?) AND EXISTS (SELECT 1 FROM airwallex_deposits WHERE deposit_id = ? AND state = 'recorded' AND payment_id = ?)", binds: [eventId, row.deposit_id, paymentId] } }),
  ]);
  if (fundsError) {
    // Recorded and within the tolerance, but Funds received was refused (the plan changed meanwhile): a person ticks it. The deposit is recorded, so this task is the plan's own.
    await database.prepare(`INSERT INTO payment_tasks(id, kind, submission_id, seq, deposit_id, payment_id, currency, amount_minor, eur_minor, due_minor, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,'open',?) ON CONFLICT DO NOTHING`)
      .bind(crypto.randomUUID(), "check_deposit", plan.submission_id, seq, row.deposit_id, paymentId, row.currency, row.amount_minor, total, due, at).run();
    await database.prepare("UPDATE airwallex_deposits SET note = ? WHERE deposit_id = ?").bind(`${summary} Funds received could not be ticked: ${fundsError}`, row.deposit_id).run();
  }
  log("airwallex_deposit_recorded", { depositId: row.deposit_id, accepted });
  await later(deps, runGhlPaymentWrite(deps, row.deposit_id));
  return "recorded";
}

/** After a convert task (or a held deposit's task) recorded the payment by hand: the evidence line and the deposit marked `recorded`. Never throws. */
export async function depositRecordedByHand(deps: FlowDeps, depositId: string | null, actor: string, eurMinor: number, dueMinor: number | null): Promise<void> {
  if (!depositId) return;
  try {
    const row = await loadDeposit(deps.database, depositId), plan = row?.submission_id ? await loadPlan(deps.database, row.submission_id) : null;
    if (!row || !plan) return;
    await record(deps, row, plan, row.seq ?? 1, (deps.now ?? Date.now)(), { eurMinor, conversion: row.conversion_id ? { id: row.conversion_id, rate: row.rate } : null, by: actor, from: ["task"], dueMinor });
  } catch { log("airwallex_deposit_hand_failed", { depositId }); }
}

/**
 * Match by hand (an `unmatched` task): the funds reviewer gives the player's payment reference. It must name exactly one player with a payment due. The task closes as `matched`,
 * the deposit goes back to `received` with that player, and runs again now (holds, conversion and the tolerance apply as for any matched deposit).
 */
export async function matchByHand(deps: FlowDeps, actor: string, task: { id: string; deposit_id: string | null }, referenceText: string): Promise<{ ok: true; outcome: DepositOutcome; name: string } | { ok: false; status: number; error: string }> {
  const database = deps.database, nowMs = (deps.now ?? Date.now)(), at = iso(nowMs);
  if (!task.deposit_id) return { ok: false, status: 409, error: "This task has no deposit." };
  const typed = referenceText.trim().toUpperCase(), references = fxpReferences(typed.startsWith("FXP") ? typed : `FXP-${typed}`).references;
  if (references.length !== 1) return { ok: false, status: 400, error: "Enter one payment reference, for example FXP-QAPRUF." };
  const matches = await matchPlans(database, references, await readTolerance(database));
  if (matches.length !== 1) return { ok: false, status: 409, error: `No player with a payment due has the reference ${references[0]}.` };
  const { plan, seq } = matches[0]!, eventId = crypto.randomUUID();
  const results = await database.batch([
    database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'deposit_matched',?,? WHERE EXISTS (SELECT 1 FROM payment_tasks WHERE id = ? AND status = 'open')
      AND EXISTS (SELECT 1 FROM airwallex_deposits WHERE deposit_id = ? AND state = 'task' AND task_id = ?)`)
      .bind(eventId, plan.submission_id, at, actor, JSON.stringify({ taskId: task.id, depositId: task.deposit_id, reference: plan.reference, seq }), task.id, task.deposit_id, task.id),
    database.prepare("UPDATE payment_tasks SET status = 'done', outcome = 'matched', reason = ?, done_by = ?, done_at = ? WHERE id = ? AND status = 'open' AND EXISTS (SELECT 1 FROM plan_events WHERE id = ?)")
      .bind(plan.reference, actor, at, task.id, eventId),
    database.prepare("UPDATE airwallex_deposits SET state = 'received', submission_id = ?, seq = ?, reference = ?, task_id = NULL, note = NULL, done_at = NULL, claimed_until = NULL, updated_at = ? WHERE deposit_id = ? AND EXISTS (SELECT 1 FROM plan_events WHERE id = ?)")
      .bind(plan.submission_id, seq, plan.reference, at, task.deposit_id, eventId),
  ]);
  if (results[0].meta.changes !== 1) return { ok: false, status: 409, error: "This task is already done. Reload the page." };
  return { ok: true, outcome: await processDeposit(deps, task.deposit_id), name: nameOf(plan) };
}

/** The 15-minute cron: every deposit not finished (read, converting) whose lease is free, oldest first, then the GHL writes due (issue #506). Counts only. */
export async function runAirwallexJobs(deps: FlowDeps): Promise<{ airwallexDeposits: number; ghlPaymentWrites: number }> {
  const at = iso((deps.now ?? Date.now)());
  const { results } = await deps.database.prepare("SELECT deposit_id FROM airwallex_deposits WHERE state IN ('received', 'converting') AND (claimed_until IS NULL OR claimed_until <= ?) ORDER BY received_at LIMIT ?")
    .bind(at, BATCH).all<{ deposit_id: string }>();
  let handled = 0;
  for (const row of results) { if ((await processDeposit(deps, row.deposit_id).catch(() => "waiting" as const)) !== "busy") handled++; }
  // Issue #506: the GHL writes of recorded deposits that are due (a retry after a failure, or one held while the write gate was read-only).
  const ghlPaymentWrites = await runGhlPaymentWrites(deps).catch(() => { log("ghl_payment_writes_failed"); return 0; });
  return { airwallexDeposits: handled, ghlPaymentWrites };
}
