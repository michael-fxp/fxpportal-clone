import { Effect } from "effect";
import { z } from "zod";
import { euroText } from "@/lib/ghl-balance";
import { isOneWindow, membershipUpgradePrice } from "@/lib/membership";
import { usableCredit } from "@/lib/referral-rewards";
import type { FreeWindow, Payee, RewardPart } from "@/lib/referral-rewards";
import { can } from "@/lib/permissions";
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError, ValidationError, parseWithZod } from "./effect-http";
import type { AppError } from "./effect-http";
import { playerNextWindow } from "./next-window";
import { loadPlan } from "./payment-flow";
import type { PlanRow } from "./payment-flow";
import { VERSION_SQL, planPaidInFull, readReferralStanding } from "./referral-rewards";
import type { StoredStanding } from "./referral-rewards";

/**
 * Issue #796 (epic #787): what an admin records about referral rewards. The page and its routes are #797: a route checks the same origin, then runs one of these with `runEffectRoute`.
 * Each function is for admins only, is audited (`audit_events`, or `plan_events` for an upgrade, with ids and amounts, never a name or the admin's own words) and is safe to repeat: `changed` is false when it was already done.
 * They only record what a person did. None of them pays, invoices, refunds or tells anybody.
 */
type Deps = { database: D1Database; now?: () => number };
type Actor = { id: string; role: string; status: string; mustChangePassword?: boolean | null } | null | undefined;
type Done = { changed: boolean };
type Write<T extends Done = Done> = Effect.Effect<T, AppError>;

const CHANGED_MEANWHILE = "These rewards changed since you opened them. Check the new amounts and try again.";
const NO_REWARD = "This referral has no reward.";
const id = z.string().trim().min(1).max(200), amount = z.number("Enter an amount in cents.").int("Enter an amount in cents.").positive("Enter an amount above €0.").max(5_000_000, "Enter an amount up to €50,000.");
const isoDay = z.iso.date("Enter the date the money arrived.");

/** The gate every function starts with: an active admin, then the input. */
const admit = <S extends z.ZodType>(actor: Actor, schema: S, input: unknown) => Effect.gen(function* () {
  if (!actor || actor.status !== "active") return yield* Effect.fail(new UnauthorizedError());
  if (actor.mustChangePassword || !can(actor, "referrals.manage")) return yield* Effect.fail(new ForbiddenError());
  const body = yield* parseWithZod(schema, input).pipe(Effect.mapError(error => new ValidationError({ message: error.issues?.[0]?.message, issues: error.issues })));
  return { body, actorId: actor.id };
});
const db = <T>(work: () => Promise<T>) => Effect.promise(work);
const timeOf = (deps: Deps) => (deps.now ?? Date.now)();
const AUDITED = "EXISTS (SELECT 1 FROM audit_events WHERE id = ?)";
/** The audit row, which is also the claim: it goes in only while `where` holds, and every other write of the batch checks for it. So of two people at once, one writes and the other is refused. */
const claim = (database: D1Database, row: { id: string; actorId: string; action: string; accountId: string; detail: object; at: string }, where: string, binds: readonly unknown[]) =>
  database.prepare(`INSERT INTO audit_events(id, actor_user_id, action, affected_user_id, metadata_json, created_at) SELECT ?, ?, ?, ?, ?, ? WHERE ${where}`).bind(row.id, row.actorId, row.action, row.accountId, JSON.stringify(row.detail), row.at, ...binds);

const WRITTEN = "EXISTS (SELECT 1 FROM plan_events WHERE id = ?)";
/** The upgrade price the player was shown, in EUR cents: what they asked for, else their offer's. `submission`: an SQL expression. */
export const ASKED_UPGRADE_PRICE_SQL = (submission: string) => `coalesce((SELECT price_minor FROM membership_upgrade_requests WHERE submission_id = ${submission}), (SELECT price_minor FROM upgrade_offers WHERE submission_id = ${submission}))`;
/** The upgrade price the portal knows for a plan: the one the player was shown, else Two Window minus One Window frozen on the plan. Null when it knows none. */
const upgradePrice = async (database: D1Database, plan: PlanRow) =>
  await database.prepare(`SELECT ${ASKED_UPGRADE_PRICE_SQL("?1")} AS price`).bind(plan.submission_id).first<number>("price")
    ?? membershipUpgradePrice(plan.pw_one_window_minor, plan.pw_two_window_minor);

/**
 * Records that a One Window player paid for the whole upgrade to Two Windows, once per plan. `amountMinor`: EUR cents, not less than the upgrade price. When the portal knows no price, the admin
 * says with `isFullAmount` that it is all of it. `paidOn`: the day the money arrived. A referred friend's reward grows by €50 with it. Refused while the first window is not paid in full.
 * The plan, its package and its payments do not change. A repeat answers the first record.
 */
export const recordUpgradePayment = (deps: Deps, actor: Actor, input: unknown): Write<Done & { amountMinor: number; paidOn: string }> => Effect.gen(function* () {
  const { body, actorId } = yield* admit(actor, z.strictObject({ submissionId: id, amountMinor: amount, paidOn: isoDay, isFullAmount: z.boolean().optional() }), input), { database } = deps, now = timeOf(deps), at = new Date(now).toISOString();
  // The latest calendar day anywhere on earth.
  if (body.paidOn > new Date(now + 14 * 3_600_000).toISOString().slice(0, 10)) return yield* Effect.fail(new ValidationError({ message: "The date is in the future." }));
  const saved = () => database.prepare("SELECT amount_minor AS amountMinor, paid_on AS paidOn FROM membership_upgrade_payments WHERE submission_id = ? AND undone_at IS NULL").bind(body.submissionId).first<{ amountMinor: number; paidOn: string }>();
  const plan = yield* db(() => loadPlan(database, body.submissionId));
  if (!plan) return yield* Effect.fail(new NotFoundError({ message: "This player has no plan." }));
  if (!isOneWindow(plan.package)) return yield* Effect.fail(new ConflictError({ message: "Only a One Window plan can be upgraded." }));
  const before = yield* db(saved);
  if (before) return { changed: false, ...before };
  if (!(yield* db(() => planPaidInFull(database, body.submissionId)))) return yield* Effect.fail(new ConflictError({ message: "This player has not paid for the first window in full yet." }));
  const price = yield* db(() => upgradePrice(database, plan));
  if (price !== null && body.amountMinor < price) return yield* Effect.fail(new ValidationError({ message: `The upgrade costs ${euroText(price)}. Record it when it is paid in full.` }));
  if (price === null && !body.isFullAmount) return yield* Effect.fail(new ValidationError({ message: "The portal does not know the upgrade price of this player. Confirm that this is the full amount." }));
  const eventId = crypto.randomUUID();
  const [event] = yield* db(() => database.batch([
    database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?1, ?2, ?3, 'membership_upgrade_paid', ?4, ?5 WHERE NOT EXISTS (SELECT 1 FROM membership_upgrade_payments WHERE submission_id = ?2 AND undone_at IS NULL)`)
      .bind(eventId, body.submissionId, at, actorId, JSON.stringify({ amountMinor: body.amountMinor, currency: "EUR", paidOn: body.paidOn, priceMinor: price })),
    database.prepare(`INSERT INTO membership_upgrade_payments(id, submission_id, amount_minor, paid_on, recorded_at, recorded_by) SELECT ?, ?, ?, ?, ?, ? WHERE ${WRITTEN}`).bind(eventId, body.submissionId, body.amountMinor, body.paidOn, at, actorId, eventId),
    database.prepare(`UPDATE membership_upgrade_requests SET handled_at = ? WHERE submission_id = ? AND handled_at IS NULL AND ${WRITTEN}`).bind(at, body.submissionId, eventId),
  ]));
  const row = yield* db(saved);
  return { changed: event.meta.changes === 1, amountMinor: row!.amountMinor, paidOn: row!.paidOn };
});

/** Undoes a paid upgrade that was recorded by mistake; its row stays as history. The friend's €50 goes, unless it was already paid out or used (no clawback). It can be recorded again. */
export const undoUpgradePayment = (deps: Deps, actor: Actor, input: unknown): Write => Effect.gen(function* () {
  const { body, actorId } = yield* admit(actor, z.strictObject({ submissionId: id }), input), { database } = deps, at = new Date(timeOf(deps)).toISOString(), eventId = crypto.randomUUID();
  if (!(yield* db(() => database.prepare("SELECT 1 AS n FROM membership_upgrade_payments WHERE submission_id = ? LIMIT 1").bind(body.submissionId).first()))) return yield* Effect.fail(new NotFoundError({ message: "No paid upgrade was recorded for this player." }));
  const [event] = yield* db(() => database.batch([
    database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?1, u.submission_id, ?3, 'membership_upgrade_undone', ?4, json_object('amountMinor', u.amount_minor, 'currency', 'EUR', 'paidOn', u.paid_on)
      FROM membership_upgrade_payments u WHERE u.submission_id = ?2 AND u.undone_at IS NULL`).bind(eventId, body.submissionId, at, actorId),
    // The player's request is open again, when this record had handled it.
    database.prepare(`UPDATE membership_upgrade_requests SET handled_at = NULL WHERE submission_id = ?1 AND handled_at = (SELECT recorded_at FROM membership_upgrade_payments WHERE submission_id = ?1 AND undone_at IS NULL) AND EXISTS (SELECT 1 FROM plan_events WHERE id = ?2)`).bind(body.submissionId, eventId),
    database.prepare(`UPDATE membership_upgrade_payments SET undone_at = ?, undone_by = ? WHERE submission_id = ? AND undone_at IS NULL AND ${WRITTEN}`).bind(at, actorId, body.submissionId, eventId),
  ]));
  return { changed: event.meta.changes === 1 };
});

type Reward = { referrer_account_id: string; email_matched: number; confirmed_at: string | null; removed_at: string | null };
const rewardOf = (database: D1Database, applicationId: string) => Effect.gen(function* () {
  const row = yield* db(() => database.prepare("SELECT referrer_account_id, email_matched, confirmed_at, removed_at FROM referral_rewards WHERE application_id = ?").bind(applicationId).first<Reward>());
  return row ?? (yield* Effect.fail(new NotFoundError({ message: NO_REWARD })));
});

/** Confirms a reward that was found by a shared contact alone (`to_confirm`): from now on it is earned, counts towards the 5 and can be paid. */
export const confirmReferralReward = (deps: Deps, actor: Actor, input: unknown): Write => Effect.gen(function* () {
  const { body, actorId } = yield* admit(actor, z.strictObject({ applicationId: id }), input), { database } = deps, at = new Date(timeOf(deps)).toISOString();
  const reward = yield* rewardOf(database, body.applicationId);
  if (reward.removed_at) return yield* Effect.fail(new ConflictError({ message: "This reward was removed." }));
  if (reward.email_matched || reward.confirmed_at) return { changed: false };
  const auditId = crypto.randomUUID();
  const [first] = yield* db(() => database.batch([
    claim(database, { id: auditId, actorId, action: "referral.confirmed", accountId: reward.referrer_account_id, detail: { applicationId: body.applicationId }, at },
      "EXISTS (SELECT 1 FROM referral_rewards WHERE application_id = ? AND email_matched = 0 AND confirmed_at IS NULL AND removed_at IS NULL)", [body.applicationId]),
    database.prepare(`UPDATE referral_rewards SET confirmed_at = ?, confirmed_by = ? WHERE application_id = ? AND ${AUDITED}`).bind(at, actorId, body.applicationId, auditId),
  ]));
  return { changed: first.meta.changes === 1 };
});

/**
 * Removes a reward, for example because the friend was refunded. It leaves the totals and the count of 5. What was already paid out or used stays as it is (no clawback), and the
 * friend never earns a second reward.
 */
export const removeReferralReward = (deps: Deps, actor: Actor, input: unknown): Write => Effect.gen(function* () {
  const { body, actorId } = yield* admit(actor, z.strictObject({ applicationId: id, reason: z.string("Give a reason.").trim().min(1, "Give a reason.").max(500, "Use up to 500 characters.") }), input);
  const { database } = deps, at = new Date(timeOf(deps)).toISOString(), reward = yield* rewardOf(database, body.applicationId);
  if (reward.removed_at) return { changed: false };
  const auditId = crypto.randomUUID();
  const [first] = yield* db(() => database.batch([
    claim(database, { id: auditId, actorId, action: "referral.removed", accountId: reward.referrer_account_id, detail: { applicationId: body.applicationId }, at },
      "EXISTS (SELECT 1 FROM referral_rewards WHERE application_id = ? AND removed_at IS NULL)", [body.applicationId]),
    database.prepare(`UPDATE referral_rewards SET removed_at = ?, removed_by = ?, removed_reason = ? WHERE application_id = ? AND ${AUDITED}`).bind(at, actorId, body.reason, body.applicationId, auditId),
  ]));
  return { changed: first.meta.changes === 1 };
});

type Settled = Done & { useId: string | null };
type SettlementRow = { applicationId: string; part: RewardPart; amountMinor: number; /** For cash. */ payee?: Payee };
/** Writes the rows of one action, all or none: refused when anything `standing` was worked out from changed after it was read (`VERSION_SQL`; the claim's own six binds come first). */
const settle = (deps: Deps, input: { accountId: string; actorId: string; action: string; kind: "cash" | "credit" | "window"; standing: StoredStanding; rows: readonly SettlementRow[]; detail?: object }): Write<Settled> => Effect.gen(function* () {
  const { accountId, actorId, kind, rows } = input, { database } = deps, at = new Date(timeOf(deps)).toISOString(), useId = crypto.randomUUID();
  const [first] = yield* db(() => database.batch([
    claim(database, { id: useId, actorId, action: input.action, accountId, detail: { rows, ...input.detail }, at }, `${VERSION_SQL("?7")} = ?8`, [accountId, input.standing.version]),
    ...rows.map(row => database.prepare(`INSERT INTO referral_settlements(id, use_id, referrer_account_id, application_id, part, kind, amount_minor, payee, settled_at, settled_by) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${AUDITED}`)
      .bind(crypto.randomUUID(), useId, accountId, row.applicationId, row.part, kind, row.amountMinor, row.payee ?? null, at, actorId, useId)),
  ]));
  if (first.meta.changes !== 1) return yield* Effect.fail(new ConflictError({ message: CHANGED_MEANWHILE }));
  return { changed: true, useId };
});
const standingOf = (deps: Deps, accountId: string) => Effect.gen(function* () {
  const standing = yield* db(() => readReferralStanding(deps.database, accountId, timeOf(deps)));
  return standing ?? (yield* Effect.fail(new NotFoundError({ message: NO_REWARD })));
});
const referrerOf = (database: D1Database, applicationId: string) => Effect.gen(function* () {
  const accountId = yield* db(() => database.prepare("SELECT referrer_account_id FROM referral_applications WHERE id = ? AND rejected_reason IS NULL").bind(applicationId).first<string>("referrer_account_id"));
  return accountId ?? (yield* Effect.fail(new NotFoundError({ message: NO_REWARD })));
});

/**
 * Records that cash was paid out: for one friend (both parts that are owed), or with `bonus` for the €200 of the period that `applicationId` is the key of (`RewardLine`). `amountMinor` is the
 * amount the admin paid, and must be what is owed now, so a reward that grew or went meanwhile is refused instead of closed.
 */
export const markCashPaid = (deps: Deps, actor: Actor, input: unknown): Write<Settled> => Effect.gen(function* () {
  const { body, actorId } = yield* admit(actor, z.strictObject({ applicationId: id, bonus: z.boolean().optional(), amountMinor: amount }), input);
  const accountId = yield* referrerOf(deps.database, body.applicationId), standing = yield* standingOf(deps, accountId);
  const lines = standing.lines.filter(line => line.applicationId === body.applicationId && line.kind === "cash" && (line.part === "bonus") === !!body.bonus), open = lines.filter(line => line.openMinor > 0);
  if (!open.length && lines.some(line => line.state === "settled")) return { changed: false, useId: null };
  if (!open.length) return yield* Effect.fail(new ConflictError({ message: "No cash is owed for this referral." }));
  if (open.reduce((total, line) => total + line.openMinor, 0) !== body.amountMinor) return yield* Effect.fail(new ConflictError({ message: CHANGED_MEANWHILE }));
  return yield* settle(deps, { accountId, actorId, action: "referral.cash_paid", kind: "cash", standing, rows: open.map(line => ({ applicationId: line.applicationId, part: line.part, amountMinor: line.openMinor, payee: line.payee })) });
});

/**
 * Records that credit was taken off an invoice. `creditMinor` is the usable credit the admin saw: when it is not the credit there is now, nothing is written, so a second click never uses
 * it twice. `amountMinor` can be less than the credit: the rest stays until it expires. What expires first is used first.
 */
export const markCreditUsed = (deps: Deps, actor: Actor, input: unknown): Write<Settled> => Effect.gen(function* () {
  const { body, actorId } = yield* admit(actor, z.strictObject({ accountId: id, amountMinor: amount, creditMinor: amount }), input), standing = yield* standingOf(deps, body.accountId);
  if (standing.creditMinor !== body.creditMinor) return yield* Effect.fail(new ConflictError({ message: CHANGED_MEANWHILE }));
  if (body.amountMinor > standing.creditMinor) return yield* Effect.fail(new ValidationError({ message: "This is more than the player's credit." }));
  let left = body.amountMinor;
  const rows = usableCredit(standing).flatMap(line => { const take = Math.min(left, line.openMinor); left -= take; return take ? [{ applicationId: line.applicationId, part: line.part, amountMinor: take }] : []; });
  return yield* settle(deps, { accountId: body.accountId, actorId, action: "referral.credit_used", kind: "credit", standing, rows });
});

/** What the player pays for a free window now: 0, or the credit of the same friends that they already used, at most their price. */
export async function freeWindowPrice(database: D1Database, accountId: string, window: FreeWindow): Promise<number> {
  const { priceMinor } = await playerNextWindow(database, accountId);
  return Math.min(priceMinor ?? window.creditUsedMinor, window.creditUsedMinor);
}

/**
 * Records that the free window was used. `applicationId` is its key (`FreeWindow`). `priceMinor` is what the player pays for it, and must be what it costs now: 0, or the credit of the same friends
 * that they already used, at most their price. The parts of the friends' rewards that exist now are closed with it, for good; a later upgrade earns its own credit.
 */
export const markFreeWindowUsed = (deps: Deps, actor: Actor, input: unknown): Write<Settled> => Effect.gen(function* () {
  const { body, actorId } = yield* admit(actor, z.strictObject({ applicationId: id, priceMinor: z.number("Enter the price in cents.").int("Enter the price in cents.").min(0, "Enter the price in cents.") }), input);
  const accountId = yield* referrerOf(deps.database, body.applicationId), standing = yield* standingOf(deps, accountId), window = standing.windows.find(item => item.applicationId === body.applicationId);
  if (window?.state === "used") return { changed: false, useId: null };
  if (window?.state !== "open") return yield* Effect.fail(new ConflictError({ message: window ? "This free window expired." : "This player has no free window." }));
  const price = yield* db(() => freeWindowPrice(deps.database, accountId, window));
  if (body.priceMinor !== price) return yield* Effect.fail(new ConflictError({ message: price ? `The player already used credit from these friends, so this window costs ${euroText(price)}.` : "This window is free." }));
  const closed = standing.lines.filter(line => line.part !== "bonus" && window.replaces.includes(line.applicationId));
  return yield* settle(deps, { accountId, actorId, action: "referral.window_used", kind: "window", standing, detail: { priceMinor: price },
    rows: [{ applicationId: window.applicationId, part: "bonus", amountMinor: 0 }, ...closed.map(line => ({ applicationId: line.applicationId, part: line.part, amountMinor: 0 }))] });
});

/** Undoes one recorded action (`useId`): cash paid, credit used or a free window used. Its rows stay as history. */
export const undoSettlement = (deps: Deps, actor: Actor, input: unknown): Write => Effect.gen(function* () {
  const { body, actorId } = yield* admit(actor, z.strictObject({ useId: id }), input), { database } = deps, at = new Date(timeOf(deps)).toISOString(), auditId = crypto.randomUUID();
  const accountId = yield* db(() => database.prepare("SELECT referrer_account_id FROM referral_settlements WHERE use_id = ? LIMIT 1").bind(body.useId).first<string>("referrer_account_id"));
  if (!accountId) return yield* Effect.fail(new NotFoundError({ message: "Nothing was recorded under this reference." }));
  const [first] = yield* db(() => database.batch([
    claim(database, { id: auditId, actorId, action: "referral.undone", accountId, detail: { useId: body.useId }, at }, "EXISTS (SELECT 1 FROM referral_settlements WHERE use_id = ? AND undone_at IS NULL)", [body.useId]),
    database.prepare(`UPDATE referral_settlements SET undone_at = ?, undone_by = ? WHERE use_id = ? AND undone_at IS NULL AND ${AUDITED}`).bind(at, actorId, body.useId, auditId),
  ]));
  return { changed: first.meta.changes === 1 };
});
