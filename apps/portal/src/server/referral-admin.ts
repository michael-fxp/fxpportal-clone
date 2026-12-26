import { Effect } from "effect";
import { z } from "zod";
import { euroText } from "@/lib/ghl-balance";
import { isOneWindow, membershipUpgradePrice } from "@/lib/membership";
import type { Removal } from "@/lib/referral-admin";
import { referralPeriods, referralStanding, usableCredit } from "@/lib/referral-rewards";
import type { FreeWindow, Payee, ReferralFacts, ReferralStanding, RewardKind, RewardLine, RewardPart } from "@/lib/referral-rewards";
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

/** The reward of this application is on exactly this plan and was not removed. Both: numbered binds. */
const LIVE_ON_PLAN = (application: string, submission: string) => `EXISTS (SELECT 1 FROM referral_rewards WHERE application_id = ${application} AND submission_id = ${submission} AND removed_at IS NULL)`;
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
 * The plan, its package and its payments do not change. A repeat answers the first record. `applicationId`: the referral it is recorded for. Its reward must be on exactly this plan and not
 * removed, also at the moment of the write.
 */
export const recordUpgradePayment = (deps: Deps, actor: Actor, input: unknown): Write<Done & { amountMinor: number; paidOn: string }> => Effect.gen(function* () {
  const { body, actorId } = yield* admit(actor, z.strictObject({ applicationId: id, submissionId: id, amountMinor: amount, paidOn: isoDay, isFullAmount: z.boolean().optional() }), input), { database } = deps, now = timeOf(deps), at = new Date(now).toISOString();
  // The latest calendar day anywhere on earth.
  if (body.paidOn > new Date(now + 14 * 3_600_000).toISOString().slice(0, 10)) return yield* Effect.fail(new ValidationError({ message: "The date is in the future." }));
  const saved = () => database.prepare("SELECT amount_minor AS amountMinor, paid_on AS paidOn FROM membership_upgrade_payments WHERE submission_id = ? AND undone_at IS NULL").bind(body.submissionId).first<{ amountMinor: number; paidOn: string }>();
  const plan = yield* db(() => loadPlan(database, body.submissionId));
  if (!plan) return yield* Effect.fail(new NotFoundError({ message: "This player has no plan." }));
  if (!isOneWindow(plan.package)) return yield* Effect.fail(new ConflictError({ message: "Only a One Window plan can be upgraded." }));
  if (!(yield* db(() => database.prepare(`SELECT 1 AS n WHERE ${LIVE_ON_PLAN("?1", "?2")}`).bind(body.applicationId, body.submissionId).first()))) return yield* Effect.fail(new ConflictError({ message: CHANGED_MEANWHILE }));
  const before = yield* db(saved);
  if (before) return { changed: false, ...before };
  if (!(yield* db(() => planPaidInFull(database, body.submissionId)))) return yield* Effect.fail(new ConflictError({ message: "This player has not paid for the first window in full yet." }));
  const price = yield* db(() => upgradePrice(database, plan));
  if (price !== null && body.amountMinor < price) return yield* Effect.fail(new ValidationError({ message: `The upgrade costs ${euroText(price)}. Record it when it is paid in full.` }));
  if (price === null && !body.isFullAmount) return yield* Effect.fail(new ValidationError({ message: "The portal does not know the upgrade price of this player. Confirm that this is the full amount." }));
  const eventId = crypto.randomUUID();
  const [event] = yield* db(() => database.batch([
    database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?1, ?2, ?3, 'membership_upgrade_paid', ?4, ?5 WHERE NOT EXISTS (SELECT 1 FROM membership_upgrade_payments WHERE submission_id = ?2 AND undone_at IS NULL) AND ${LIVE_ON_PLAN("?6", "?2")}`)
      .bind(eventId, body.submissionId, at, actorId, JSON.stringify({ amountMinor: body.amountMinor, currency: "EUR", paidOn: body.paidOn, priceMinor: price }), body.applicationId),
    database.prepare(`INSERT INTO membership_upgrade_payments(id, submission_id, amount_minor, paid_on, recorded_at, recorded_by) SELECT ?, ?, ?, ?, ?, ? WHERE ${WRITTEN}`).bind(eventId, body.submissionId, body.amountMinor, body.paidOn, at, actorId, eventId),
    database.prepare(`UPDATE membership_upgrade_requests SET handled_at = ? WHERE submission_id = ? AND handled_at IS NULL AND ${WRITTEN}`).bind(at, body.submissionId, eventId),
  ]));
  if (event.meta.changes === 1) return { changed: true, amountMinor: body.amountMinor, paidOn: body.paidOn };
  // Another admin recorded it first, or the reward went.
  const row = yield* db(saved);
  return row ? { changed: false, ...row } : yield* Effect.fail(new ConflictError({ message: CHANGED_MEANWHILE }));
});

/**
 * Undoes a paid upgrade that was recorded by mistake (`paymentId`, the record itself); its row stays as history. The friend's €50 goes, unless it was already paid out or used (no clawback). It can be
 * recorded again. Refused when this record is not the one that stands, so an old page never undoes a corrected one.
 */
export const undoUpgradePayment = (deps: Deps, actor: Actor, input: unknown): Write => Effect.gen(function* () {
  const { body, actorId } = yield* admit(actor, z.strictObject({ paymentId: id }), input), { database } = deps, at = new Date(timeOf(deps)).toISOString(), eventId = crypto.randomUUID();
  if (!(yield* db(() => database.prepare("SELECT 1 AS n FROM membership_upgrade_payments WHERE id = ?").bind(body.paymentId).first()))) return yield* Effect.fail(new NotFoundError({ message: "No paid upgrade was recorded for this player." }));
  const [event] = yield* db(() => database.batch([
    database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?1, u.submission_id, ?3, 'membership_upgrade_undone', ?4, json_object('amountMinor', u.amount_minor, 'currency', 'EUR', 'paidOn', u.paid_on)
      FROM membership_upgrade_payments u WHERE u.id = ?2 AND u.undone_at IS NULL`).bind(eventId, body.paymentId, at, actorId),
    // The player's request is open again, when this record had handled it.
    database.prepare(`UPDATE membership_upgrade_requests SET handled_at = NULL WHERE (submission_id, handled_at) = (SELECT submission_id, recorded_at FROM membership_upgrade_payments WHERE id = ?1) AND EXISTS (SELECT 1 FROM plan_events WHERE id = ?2)`).bind(body.paymentId, eventId),
    database.prepare(`UPDATE membership_upgrade_payments SET undone_at = ?, undone_by = ? WHERE id = ? AND undone_at IS NULL AND ${WRITTEN}`).bind(at, actorId, body.paymentId, eventId),
  ]));
  return event.meta.changes === 1 ? { changed: true } : yield* Effect.fail(new ConflictError({ message: CHANGED_MEANWHILE }));
});

type Reward = { referrer_account_id: string; submission_id: string; email_matched: number; confirmed_at: string | null; removed_at: string | null };
const rewardOf = (database: D1Database, applicationId: string) => Effect.gen(function* () {
  const row = yield* db(() => database.prepare("SELECT referrer_account_id, submission_id, email_matched, confirmed_at, removed_at FROM referral_rewards WHERE application_id = ?").bind(applicationId).first<Reward>());
  return row ?? (yield* Effect.fail(new NotFoundError({ message: NO_REWARD })));
});

/**
 * Confirms a reward that was found by a shared contact alone (`to_confirm`): from now on it is earned, counts towards the 5 and can be paid. `submissionId`: the plan the admin saw. An unpaid reward can
 * move to another person's plan, so it is refused when it did. The audit keeps the plan that was confirmed.
 */
export const confirmReferralReward = (deps: Deps, actor: Actor, input: unknown): Write => Effect.gen(function* () {
  const { body, actorId } = yield* admit(actor, z.strictObject({ applicationId: id, submissionId: id }), input), { database } = deps, at = new Date(timeOf(deps)).toISOString();
  const reward = yield* rewardOf(database, body.applicationId);
  if (reward.removed_at) return yield* Effect.fail(new ConflictError({ message: "This reward was removed." }));
  if (body.submissionId !== reward.submission_id) return yield* Effect.fail(new ConflictError({ message: CHANGED_MEANWHILE }));
  if (reward.email_matched || reward.confirmed_at) return { changed: false };
  const auditId = crypto.randomUUID();
  const [first] = yield* db(() => database.batch([
    claim(database, { id: auditId, actorId, action: "referral.confirmed", accountId: reward.referrer_account_id, detail: { applicationId: body.applicationId, submissionId: reward.submission_id }, at },
      "EXISTS (SELECT 1 FROM referral_rewards WHERE application_id = ? AND submission_id = ? AND email_matched = 0 AND confirmed_at IS NULL AND removed_at IS NULL)", [body.applicationId, reward.submission_id]),
    database.prepare(`UPDATE referral_rewards SET confirmed_at = ?, confirmed_by = ? WHERE application_id = ? AND ${AUDITED}`).bind(at, actorId, body.applicationId, auditId),
  ]));
  if (first.meta.changes === 1) return { changed: true };
  const now = yield* rewardOf(database, body.applicationId);
  return now.confirmed_at && !now.removed_at ? { changed: false } : yield* Effect.fail(new ConflictError({ message: CHANGED_MEANWHILE }));
});

/**
 * What removing this reward does to the whole standing: the same `referralStanding`, once with the reward and once as the ledger has it after a removal. `goes`: open amounts that end. `comes`: what
 * opens in their place. `stays`: what was already paid or used, and a bonus that 5 other friends still earn. `window`: the free window that stays, before and after, when any of its terms change: with
 * another friend in it, credit they already used counts towards its price. `nextPriceMinor`: the player's price for the next window.
 */
export function removalOf(facts: ReferralFacts, applicationId: string, now: number, nextPriceMinor: number | null): Removal {
  const before = referralStanding(facts, now), after = referralStanding({ ...facts, rewards: facts.rewards.map(reward => (reward.applicationId === applicationId ? { ...reward, fullSince: null } : reward)) }, now);
  const own = before.lines.filter(line => line.applicationId === applicationId && line.part !== "bonus"), period = referralPeriods(facts.applications).find(item => item.applicationIds.includes(applicationId))?.applicationIds ?? [];
  const minor = (value: "openMinor" | "settledMinor", kind: RewardKind) => own.filter(line => line.kind === kind).reduce((total, line) => total + line[value], 0), waits = own.filter(line => line.state === "to_confirm").reduce((total, line) => total + line.amountMinor, 0);
  const said = (total: number, text: string) => (total > 0 ? [`${euroText(total)} ${text}`] : []);
  const bonuses = (standing: ReferralStanding) => standing.lines.filter(line => line.part === "bonus" && line.openMinor > 0 && period.includes(line.applicationId)), windows = (standing: ReferralStanding) => standing.windows.filter(item => item.state === "open" && period.includes(item.applicationId));
  const name = (line: RewardLine) => `The open bonus of ${euroText(line.amountMinor)} for 5 friends (${line.kind === "held" ? "held" : "cash"} for the ${line.payee})`, has = (lines: readonly RewardLine[], line: RewardLine) => lines.some(item => name(item) === name(line));
  const [bonusBefore, bonusAfter] = [bonuses(before), bonuses(after)], [windowBefore, windowAfter] = [before, after].map(standing => windows(standing).map(item => ({ priceMinor: windowPrice(nextPriceMinor, item), friends: item.replaces.length, expiresAt: item.expiresAt }))[0]);
  // The credit of the other friends moves only with the free window: it comes back when the window goes, and a sixth friend's goes into a window that stays.
  const others = after.creditMinor - (before.creditMinor - minor("openMinor", "credit"));
  return {
    goes: [...said(minor("openMinor", "cash"), "of cash to pay for this friend"), ...said(minor("openMinor", "credit"), "of open credit for this friend"), ...said(minor("openMinor", "held"), "that is held for this friend"), ...said(waits, "that waits for a confirmation"),
      ...bonusBefore.filter(line => !has(bonusAfter, line)).map(name), ...(windowBefore && !windowAfter ? ["The open free window for 5 friends"] : []), ...said(-others, "of credit for another friend, whose credit the free window then replaces")],
    comes: [...said(others, "of credit for the other friends"), ...bonusAfter.filter(line => !has(bonusBefore, line)).map(name), ...(windowAfter && !windowBefore ? [`A free window for 5 friends${windowAfter.priceMinor ? `, which costs ${euroText(windowAfter.priceMinor)}` : ""}`] : [])],
    stays: [...said(minor("settledMinor", "cash"), "of cash that was already paid"), ...said(minor("settledMinor", "credit"), "of credit that was already used"),
      ...before.lines.filter(line => line.part === "bonus" && line.state === "settled" && period.includes(line.applicationId)).map(line => `The bonus of ${euroText(line.amountMinor)} that was already paid`),
      ...(before.windows.some(item => item.state === "used" && item.replaces.includes(applicationId)) ? ["The free window that was already used"] : []),
      ...bonusBefore.filter(line => has(bonusAfter, line)).map(line => `${name(line)}: 5 other friends count`), ...(windowBefore && windowAfter ? ["The open free window: 5 other friends count"] : [])],
    ...(windowBefore && windowAfter && JSON.stringify(windowBefore) !== JSON.stringify(windowAfter) ? { window: { before: windowBefore, after: windowAfter } } : {}),
  };
}
const termsSchema = z.strictObject({ priceMinor: z.number().int(), friends: z.number().int(), expiresAt: z.string().max(40) });
const removalSchema = z.strictObject({ goes: z.array(z.string().max(300)).max(20), comes: z.array(z.string().max(300)).max(20), stays: z.array(z.string().max(300)).max(20), window: z.strictObject({ before: termsSchema, after: termsSchema }).optional() });
const sameRemoval = (a: Removal, b: Removal) => (["goes", "comes", "stays", "window"] as const).every(key => JSON.stringify(a[key]) === JSON.stringify(b[key]));

/**
 * Removes a reward, for example because the friend was refunded. It leaves the totals and the count of 5. What was already paid out or used stays as it is (no clawback), and the
 * friend never earns a second reward. `submissionId`: the plan the admin saw, and `removal`: what they were told it does (`removalOf`). It cannot be undone, so it is refused when the reward is on another
 * plan or would do something else now. The audit keeps the plan.
 */
export const removeReferralReward = (deps: Deps, actor: Actor, input: unknown): Write => Effect.gen(function* () {
  const { body, actorId } = yield* admit(actor, z.strictObject({ applicationId: id, submissionId: id, reason: z.string("Give a reason.").trim().min(1, "Give a reason.").max(500, "Use up to 500 characters."), removal: removalSchema }), input);
  const { database } = deps, at = new Date(timeOf(deps)).toISOString(), reward = yield* rewardOf(database, body.applicationId);
  if (body.submissionId !== reward.submission_id) return yield* Effect.fail(new ConflictError({ message: CHANGED_MEANWHILE }));
  if (reward.removed_at) return { changed: false };
  // This read can move an unpaid reward to another plan, so the claim asks for the plan again.
  const standing = yield* standingOf(deps, reward.referrer_account_id), { priceMinor } = yield* db(() => playerNextWindow(database, reward.referrer_account_id));
  if (!sameRemoval(body.removal, removalOf(standing.facts, body.applicationId, timeOf(deps), priceMinor))) return yield* Effect.fail(new ConflictError({ message: CHANGED_MEANWHILE }));
  const auditId = crypto.randomUUID();
  const [first] = yield* db(() => database.batch([
    claim(database, { id: auditId, actorId, action: "referral.removed", accountId: reward.referrer_account_id, detail: { applicationId: body.applicationId, submissionId: body.submissionId }, at },
      `${VERSION_SQL("?7")} = ?8 AND ${LIVE_ON_PLAN("?9", "?10")}`, [reward.referrer_account_id, standing.version, body.applicationId, body.submissionId]),
    database.prepare(`UPDATE referral_rewards SET removed_at = ?, removed_by = ?, removed_reason = ? WHERE application_id = ? AND ${AUDITED}`).bind(at, actorId, body.reason, body.applicationId, auditId),
  ]));
  if (first.meta.changes === 1) return { changed: true };
  const left = yield* rewardOf(database, body.applicationId);
  return left.removed_at && left.submission_id === body.submissionId ? { changed: false } : yield* Effect.fail(new ConflictError({ message: CHANGED_MEANWHILE }));
});

type Settled = Done & { useId: string | null };
type SettlementRow = { applicationId: string; part: RewardPart; amountMinor: number; /** For cash. */ payee?: Payee };
/** The parent accounts linked to a player now, as a JSON list of ids. `account`: an SQL expression. */
export const LINKED_PARENTS_SQL = (account: string) => `(SELECT json_group_array(id) FROM (SELECT parent_account_id AS id FROM parent_links WHERE player_account_id = ${account} ORDER BY parent_account_id))`;
/** Who gets cash with this payee: the player's account, or the linked parents' (none when no parent has an account). */
export const paidToOf = (payee: Payee, accountId: string, parents: readonly string[]) => (payee === "player" ? [accountId] : [...parents]);
/**
 * Writes the rows of one action, all or none: refused when anything `standing` was worked out from changed after it was read (`VERSION_SQL`; the claim's own six binds come first), or, for cash to a
 * parent, the linked `parents` did.
 */
const settle = (deps: Deps, input: { accountId: string; actorId: string; action: string; kind: "cash" | "credit" | "window"; standing: StoredStanding; rows: readonly SettlementRow[]; detail?: object; parents?: readonly string[] }): Write<Settled> => Effect.gen(function* () {
  const { accountId, actorId, kind, rows, parents } = input, { database } = deps, at = new Date(timeOf(deps)).toISOString(), useId = crypto.randomUUID();
  const [first] = yield* db(() => database.batch([
    claim(database, { id: useId, actorId, action: input.action, accountId, detail: { rows, ...input.detail, ...(parents ? { parents } : {}) }, at },
      `${VERSION_SQL("?7")} = ?8${parents ? ` AND ${LINKED_PARENTS_SQL("?7")} = ?9` : ""}`, [accountId, input.standing.version, ...(parents ? [JSON.stringify(parents)] : [])]),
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
 * amount the admin paid, and must be what is owed now, so a reward that grew or went meanwhile is refused instead of closed. `paidTo`: the accounts the page named (`paidToOf`), refused when it is
 * somebody else now. The audit row keeps the ids of the parents who were linked at that moment, so the history can name them later. It does not know which of
 * two parents got the money.
 */
export const markCashPaid = (deps: Deps, actor: Actor, input: unknown): Write<Settled> => Effect.gen(function* () {
  const { body, actorId } = yield* admit(actor, z.strictObject({ applicationId: id, bonus: z.boolean().optional(), amountMinor: amount, paidTo: z.array(id).max(50) }), input);
  const accountId = yield* referrerOf(deps.database, body.applicationId), standing = yield* standingOf(deps, accountId);
  const lines = standing.lines.filter(line => line.applicationId === body.applicationId && line.kind === "cash" && (line.part === "bonus") === !!body.bonus), open = lines.filter(line => line.openMinor > 0);
  if (!open.length && lines.some(line => line.state === "settled")) return { changed: false, useId: null };
  if (!open.length) return yield* Effect.fail(new ConflictError({ message: "No cash is owed for this referral." }));
  if (open.reduce((total, line) => total + line.openMinor, 0) !== body.amountMinor) return yield* Effect.fail(new ConflictError({ message: CHANGED_MEANWHILE }));
  const { payee } = open[0], linked = JSON.parse((yield* db(() => deps.database.prepare(`SELECT ${LINKED_PARENTS_SQL("?1")} AS ids`).bind(accountId).first<string>("ids"))) ?? "[]") as string[];
  if (JSON.stringify(body.paidTo) !== JSON.stringify(paidToOf(payee, accountId, linked))) return yield* Effect.fail(new ConflictError({ message: CHANGED_MEANWHILE }));
  return yield* settle(deps, { accountId, actorId, action: "referral.cash_paid", kind: "cash", standing, ...(payee === "parent" ? { parents: linked } : {}), rows: open.map(line => ({ applicationId: line.applicationId, part: line.part, amountMinor: line.openMinor, payee: line.payee })) });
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

/** What the player pays for a free window: 0, or the credit of the same friends that they already used, at most their price for the next window. */
const windowPrice = (nextPriceMinor: number | null, window: FreeWindow) => Math.min(nextPriceMinor ?? window.creditUsedMinor, window.creditUsedMinor);
/** What a free window costs now. */
export async function freeWindowPrice(database: D1Database, accountId: string, window: FreeWindow): Promise<number> {
  return windowPrice((await playerNextWindow(database, accountId)).priceMinor, window);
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
