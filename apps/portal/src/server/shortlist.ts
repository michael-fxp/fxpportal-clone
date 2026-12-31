import { actorIdOf } from "@/lib/portal-context";
import { BALANCE_LOCK_TITLE, CONTACT_TEAM_HREF, SETTING_NOT_FOUND, SETTLE_MAX_DAYS, SETTLE_NOT_ASKED, SETTLE_RANGE_ERROR, SETTLE_STALE_ERROR, SHORTLIST_SETTING,
  balanceLockMessage, balanceLocks, isShortlisted, owingText, paidForShortlist, settleRemainingQuestion } from "@/lib/shortlist";
import type { FormByPayment, PaymentState, SettleCard } from "@/lib/shortlist";
import { formCounts } from "@/lib/shortlist-form";
import type { ShortlistBalance, ShortlistFormState } from "@/lib/shortlist-form";
import type { RegistrationStatus } from "@/lib/player-approvals";
import { PAYMENT_HREF } from "@/lib/opportunities";
import { addDays, businessToday, paymentStatus, scheduleOf, summarize } from "@/lib/payments";
import type { Summary } from "@/lib/payments";
import { playerWizardSteps } from "@/lib/player-wizard";
import { formatPlayerId } from "@/lib/player-id";
import { ledgerLines, loadInstallments, loadLedger } from "./payments-ledger";
import { firstPaymentShort, playerPlan, scheduleOf as planSchedule, secondPayment } from "./payment-flow";
import { depositWaitingSql } from "./payment-flow-jobs";
import { submissionNotFullyPaid } from "./plan-paid";
import { accountForContact, playerIsLive, readLiveState } from "./player-stage";
import { readPlayerNumber, setSheetRow } from "./player-numbers";
import type { PlayerNumber } from "./player-numbers";
import { workflowDenied } from "./player-workflow";
import { dueRule } from "@/lib/payment-plan";
import { requireSameOrigin } from "./security";
import { withinRateLimit } from "./onboarding";
import { cvSummary } from "./cv";
import { migratedBalance } from "./migrated-access";
import { balanceDueMessage, ghlBalanceState } from "@/lib/ghl-balance";
import { footageOpenSql, formHeldSql, videoOpenSql } from "./held-players";
import { videoSummary } from "./videos";
import { playerTasks } from "./player-tasks";

/**
 * Issue #297: the Shortlist (migration 0075). `paymentState` reads the money, `isShortlisted` (lib/shortlist.ts) decides; nothing is stored as a status. Issue #702: the rule also
 * needs the Shortlist form (migration 0127, server/shortlist-form.ts), submitted or grandfathered.
 * Owner decisions 26 Nov 2026: a new-flow split or Custom plan keeps full access once payment 1 is in (the 25 Nov rule), so the `balance_outstanding` lock applies only to
 * old-flow players with a balance and to unpaid players. `readLiveState` is unchanged: stages and Market keep reading it; only this module reads the old-flow ledger.
 * Everything here is behind `shortlist_v1` (`portal_settings`): off, or a failed read, means every new route answers 404 and nobody is locked. Logs carry an event name only.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const NO_STORE = { "cache-control": "no-store" };
const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });
const DEFAULT_ZONE = "Asia/Manila";
type Viewer = Parameters<typeof workflowDenied>[0] & { id: string; actorId?: string };
type Deps = { database: D1Database; zone?: string; now?: () => number };

/** `shortlist_v1` is 'on'. Unset, any other value or a failed read: off. */
export async function shortlistEnabled(database: D1Database): Promise<boolean> {
  try { return (await database.prepare("SELECT value FROM portal_settings WHERE key = ?").bind(SHORTLIST_SETTING).first<{ value: string }>())?.value === "on"; }
  catch { log("shortlist_setting_failed"); return false; }
}

/* ---------- Payment state ---------- */

type Plan = NonNullable<Awaited<ReturnType<typeof playerPlan>>>;
export type PaymentInfo = {
  state: PaymentState; newFlow: boolean;
  /** The registration the state was read from (new flow: the plan's; old flow: the newest one not replaced by a correction), or null without one. */ submissionId: string | null;
  plan: Plan | null; priceMinor: number; verifiedMinor: number;
  /**
   * Issue #501: where the state comes from. `ghl`: a migrated player's GHL balance fields (total above 0; `priceMinor` is the total, `verifiedMinor` paid so far,
   * `ghlDueOn` the next due date). `migrated`: the account is a migrated player (its balance lock applies whatever `shortlist_v1` is).
   */
  source: "plan" | "ghl" | "ledger" | "none"; migrated: boolean; ghlDueOn?: string | null;
  /** The money's currency: EUR for a plan or a GHL balance, the ledger's own for the old flow, "" with none. */ currency: string;
};

/** The account's newest old-flow registration that no correction replaced: by the account, else by the login's stored contact. */
const oldSubmissionSql = (account: string) => `SELECT s.id FROM onboarding_submissions s WHERE (s.player_account_id = ${account} OR (s.player_account_id IS NULL AND s.ghl_contact_id = (SELECT contact_id FROM player_account_contacts WHERE account_id = ${account})))
  AND NOT EXISTS (SELECT 1 FROM onboarding_submissions r WHERE r.resubmitted_from = s.id) ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1`;

const ledgerState = ({ priceMinor, verifiedMinor }: Pick<Summary, "priceMinor" | "verifiedMinor">): PaymentState =>
  priceMinor <= 0 ? "unknown" : verifiedMinor >= priceMinor ? "clear" : verifiedMinor > 0 ? "partial" : "unpaid";

/**
 * New flow: `clear` once the plan has the fully paid stamp (`club_outreach_started_at`, read through `readLiveState`), or its funds are confirmed and the recorded amounts leave
 * nothing to pay (`submissionNotFullyPaid`, #598): a plan paid before the stamp existed (#186, migration 0054) never got one. Else `partial` after Funds received, else `unpaid`.
 * Old flow: the ledger of the newest registration: `unknown` with no price, `clear` when verified covers the price, `partial` with some verified, else `unpaid`. No registration: `unknown`.
 */
export async function paymentState(database: D1Database, accountId: string): Promise<PaymentInfo> {
  const live = await readLiveState(database, accountId);
  if (live.newFlow) {
    const plan = await playerPlan(database, accountId);
    if (plan) {
      const paid = live.fullyPaid || (!!plan.funds_received_at && !(await submissionNotFullyPaid(database, plan.submission_id)));
      const state: PaymentState = paid ? "clear" : plan.funds_received_at ? "partial" : "unpaid";
      return { state, newFlow: true, submissionId: plan.submission_id, plan, priceMinor: 0, verifiedMinor: 0, source: "plan", migrated: false, currency: "EUR" };
    }
  }
  const [submission, contact] = await Promise.all([
    database.prepare(oldSubmissionSql("?1")).bind(accountId).first<{ id: string }>(),
    live.newFlow ? Promise.resolve(null) : migratedBalance(database, accountId),
  ]);
  // Issue #501 (build-note decision 2): a migrated player's GHL fields come first when the total is above 0; else the old-flow ledger; else unknown.
  const ghl = contact ? ghlBalanceState(contact.balance) : null, migrated = !!contact;
  if (ghl) return { state: ghl.state, newFlow: false, submissionId: submission?.id ?? null, plan: null, priceMinor: ghl.totalMinor, verifiedMinor: ghl.paidMinor, source: "ghl", migrated, ghlDueOn: ghl.dueOn, currency: "EUR" };
  if (!submission) return { state: "unknown", newFlow: false, submissionId: null, plan: null, priceMinor: 0, verifiedMinor: 0, source: "none", migrated, currency: "" };
  const summary = summarize(await loadLedger(database, submission.id));
  return { state: ledgerState(summary), newFlow: false, submissionId: submission.id, plan: null, priceMinor: summary.priceMinor, verifiedMinor: summary.verifiedMinor, source: summary.priceMinor > 0 ? "ledger" : "none", migrated, currency: summary.currency };
}

/**
 * The date already agreed for the balance, or null: new flow, the instalment now payable (`secondPayment().dueOn`) while it is not recorded; old flow, the first effective
 * instalment the verified money does not cover yet (`loadInstallments`).
 */
export async function agreedDueOn(database: D1Database, info: PaymentInfo, today: string): Promise<string | null> {
  if (info.state === "clear") return null;
  // Issue #501: GHL's "FXP Next Due Date".
  if (info.source === "ghl") return info.ghlDueOn ?? null;
  if (!info.submissionId) return null;
  if (info.newFlow) {
    const second = info.plan ? await secondPayment(database, info.plan) : null;
    return second && !second.recordedAt ? second.dueOn : null;
  }
  if (info.priceMinor <= 0) return null;
  const schedule = scheduleOf(await loadInstallments(database, info.submissionId));
  return paymentStatus({ priceMinor: info.priceMinor, verifiedMinor: info.verifiedMinor, installments: schedule.effective, today }).nextDue?.dueDate ?? null;
}

const readSettleOn = async (database: D1Database, submissionId: string | null) => submissionId
  ? (await database.prepare("SELECT settle_on FROM balance_settle_dates WHERE submission_id = ?").bind(submissionId).first<{ settle_on: string }>())?.settle_on ?? null : null;

/** An admin's "Payment checked" counts only while it names the registration the state is read from now. */
async function checkedFor(database: D1Database, accountId: string, info: PaymentInfo): Promise<boolean> {
  if (info.state !== "unknown") return false;
  const row = await database.prepare("SELECT submission_id FROM shortlist_payment_checks WHERE account_id = ?").bind(accountId).first<{ submission_id: string }>();
  return !!row && row.submission_id === (info.submissionId ?? "");
}

/** The payment part of the Shortlist rule (`paidForShortlist`) for a state already read. */
const paidBy = async (database: D1Database, accountId: string, info: PaymentInfo) => paidForShortlist({ paymentState: info.state, checkedUnknown: await checkedFor(database, accountId, info) });
/** Issue #897: paid in full, or an unknown payment an admin checked: what opens the Shortlist form (`shortlistFormAccess`), the same test as being shortlisted. */
export const paidInFull = async (database: D1Database, accountId: string): Promise<boolean> => paidBy(database, accountId, await paymentState(database, accountId));

/** The balance as the player and the lock see it. `canSet`: the settle-date question is open (some money in, a balance left, no agreed date). */
export type BalanceView = {
  info: PaymentInfo; locks: boolean; agreedOn: string | null; settleOn: string | null; canSet: boolean; today: string; min: string; max: string;
};
export async function balanceView(deps: Deps, accountId: string): Promise<BalanceView> {
  const database = deps.database, today = businessToday(deps.zone ?? DEFAULT_ZONE, (deps.now ?? Date.now)());
  const info = await paymentState(database, accountId);
  const [agreedOn, settleOn] = await Promise.all([agreedDueOn(database, info, today), readSettleOn(database, info.submissionId)]);
  return {
    info, locks: balanceLocks({ newFlow: info.newFlow, paymentState: info.state }), agreedOn, settleOn: agreedOn ? null : settleOn,
    // Issue #501: a balance read from GHL has no settle-date question (the due date is GHL's; the lock's action opens Messages).
    // Issue #758: a plain Split's date is not the player's to pick (issue #908: 6 weeks after the first payment).
    canSet: info.state === "partial" && !agreedOn && !!info.submissionId && info.source !== "ghl" && !(info.plan && dueRule(info.plan).rule !== "older"), today, min: addDays(today, 1), max: addDays(today, SETTLE_MAX_DAYS),
  };
}

/* ---------- The lock (the third reason of `requestLock`) ---------- */

export type BalanceLock = { locked: true; reason: "balance_outstanding"; title: string; message: string; href: string };
/**
 * Null unless the balance locks requests and either `shortlist_v1` is on or (issue #501) the account is a migrated player, whose lock applies whatever the setting.
 * Computed: no event is written; paying in full (a sync bringing GHL's paid so far up to the total) lifts it with no staff action.
 * A migrated player reads "Balance of €X due by <date>. Message the team or pay to unlock." and the action opens Messages.
 */
export async function balanceLock(deps: Deps, accountId: string): Promise<BalanceLock | null> {
  if (!(await shortlistEnabled(deps.database)) && !(await migratedBalance(deps.database, accountId))) return null;
  const view = await balanceView(deps, accountId);
  if (!view.locks) return null;
  if (view.info.migrated) {
    const owing = Math.max(0, view.info.priceMinor - view.info.verifiedMinor);
    return { locked: true, reason: "balance_outstanding", title: BALANCE_LOCK_TITLE, message: balanceDueMessage(owing, view.agreedOn), href: CONTACT_TEAM_HREF };
  }
  const date = view.agreedOn ? { kind: "agreed" as const, on: view.agreedOn } : view.settleOn ? { kind: "settle" as const, on: view.settleOn } : null;
  return { locked: true, reason: "balance_outstanding", title: BALANCE_LOCK_TITLE, message: balanceLockMessage(date), href: view.info.newFlow ? PAYMENT_HREF : CONTACT_TEAM_HREF };
}

/**
 * Issue #501 (build-note decision 5): club outreach waits for fully paid. A migrated player's balance owing, or null (not migrated, or nothing owing). Whatever
 * `shortlist_v1` is. `changeRequestStatus` refuses Sent to club with it.
 */
export async function migratedOwing(deps: Deps, accountId: string): Promise<{ owingMinor: number; dueOn: string | null } | null> {
  if (!(await migratedBalance(deps.database, accountId))) return null;
  const view = await balanceView(deps, accountId);
  return view.locks ? { owingMinor: Math.max(0, view.info.priceMinor - view.info.verifiedMinor), dueOn: view.agreedOn } : null;
}

/**
 * Issue #862: which of these migrated players with no GHL balance owe by the old ledger, in one read for a page of requests. The caller has checked both conditions; the registration, the
 * state and the lock are the ones `migratedOwing` reads for one player.
 */
export async function ledgerOwing(database: D1Database, accountIds: readonly string[]): Promise<Set<string>> {
  if (!accountIds.length) return new Set();
  const { results } = await database.prepare(`SELECT ids.value AS account_id, p.* FROM json_each(?) ids JOIN payments p ON p.submission_id = (${oldSubmissionSql("ids.value")}) ORDER BY p.created_at, p.rowid`)
    .bind(JSON.stringify(accountIds)).all<{ account_id: string }>();
  const lines = new Map(accountIds.map(id => [id, [] as unknown[]]));
  for (const row of results) lines.get(row.account_id)!.push(row);
  return new Set(accountIds.filter(id => balanceLocks({ newFlow: false, paymentState: ledgerState(summarize(ledgerLines(lines.get(id)!))) })));
}

/** What the settle-date card shows (Home's live screen and the Opportunities lock): the question, or the agreed date. Null: no card. */
export type { SettleCard };
export async function settleCard(deps: Deps, accountId: string): Promise<SettleCard | null> {
  if (!(await shortlistEnabled(deps.database))) return null;
  const view = await balanceView(deps, accountId);
  if (!view.locks || !view.info.submissionId || (!view.canSet && !view.agreedOn)) return null;
  return { submissionId: view.info.submissionId, agreedOn: view.agreedOn, settleOn: view.settleOn, canSet: view.canSet, min: view.min, max: view.max };
}

/* ---------- What is owed ---------- */

/**
 * What the player still owes, in minor units of `info.currency`, or null when it is not known. New flow: the instalment now payable less what is recorded toward it, plus every later instalment of a Custom schedule.
 * Old flow: the ledger's price less the verified money. A balance read from GHL has no instalments here, so its amount is the GHL total less what is paid.
 */
export async function owingMinor(database: D1Database, info: PaymentInfo): Promise<number | null> {
  if (info.state === "clear") return 0;
  if (info.newFlow) {
    const second = info.plan ? await secondPayment(database, info.plan) : null;
    if (!second || !info.plan) return null;
    const later = (planSchedule(info.plan) ?? []).slice(second.seq).reduce((sum, part) => sum + part.amountMinor, 0);
    return Math.max(second.amountMinor - second.recordedMinor, 0) + later;
  }
  return info.priceMinor > 0 ? Math.max(info.priceMinor - info.verifiedMinor, 0) : null;
}

/** Issue #702: the grandfathering's done marker (`portal_settings`), written once the job has checked every contact (server/shortlist-form.ts). */
export const GRANDFATHER_DONE_KEY = "shortlist_grandfather_done";
/**
 * Issue #702: the staff view's form state and whether the Shortlist needs the form yet, read in one statement so a read never sees the done marker without the row the
 * last grandfathering batch wrote with it. The form is not required until the grandfathering's done marker is written: until then a live and paid player counts as
 * shortlisted with no form row (the rule before the form), so nobody loses the status while the job is still working through the contacts. Only the row of `accountId`, the
 * account that owns the contact, counts. Issue #819: `waiting`: the contact's first funds are not confirmed; `sentHeld`: the form was sent then (`formHeldSql`), so for staff it is not
 * sent yet and `form` has no submit. Issue #822: `hasVideo`: the form has the video highlight, or the contact has a portal video the team may see.
 */
export async function readStaffFormState(database: D1Database, contactId: string, accountId: string): Promise<{ form: ShortlistFormState; required: boolean; waiting: boolean; sentHeld: boolean; hasVideo: boolean }> {
  const row = await database.prepare(`SELECT EXISTS (SELECT 1 FROM portal_settings WHERE key = ?1) AS required, f.contact_id, f.submitted_at, f.grandfathered_at,
      NOT ${footageOpenSql("?2")} AS waiting, ${formHeldSql("?2", "f.submitted_at")} AS held,
      (CASE WHEN json_valid(f.answers_json) THEN COALESCE(json_extract(f.answers_json, '$.videoHighlight'), '') <> '' ELSE 0 END OR EXISTS (SELECT 1 FROM player_videos v WHERE v.ghl_contact_id = ?2 AND ${videoOpenSql("v")})) AS has_video
    FROM (SELECT 1) LEFT JOIN shortlist_forms f ON f.contact_id = ?2 AND f.account_id = ?3`).bind(GRANDFATHER_DONE_KEY, contactId, accountId)
    .first<{ waiting: number; held: number; has_video: number; required: number; contact_id: string | null; submitted_at: string | null; grandfathered_at: string | null }>();
  const sentHeld = row?.held === 1;
  return {
    form: row?.contact_id && (!sentHeld || row.grandfathered_at) ? { submittedAt: sentHeld ? null : row.submitted_at, grandfatheredAt: row.grandfathered_at } : null,
    required: row?.required === 1, waiting: row?.waiting === 1, sentHeld, hasVideo: row?.has_video === 1,
  };
}

/** Issue #702: the Shortlist form's dates (migration 0127) of the player's account (its newest row); null when none is stored. */
export async function readFormState(database: D1Database, accountId: string): Promise<ShortlistFormState> {
  const row = await database.prepare("SELECT submitted_at, grandfathered_at FROM shortlist_forms WHERE account_id = ? ORDER BY updated_at DESC LIMIT 1").bind(accountId)
    .first<{ submitted_at: string | null; grandfathered_at: string | null }>();
  return row ? { submittedAt: row.submitted_at, grandfatheredAt: row.grandfathered_at } : null;
}

/** The settle-date card's data from a balance view whose question or agreed date applies. */
const settleOf = (view: BalanceView, submissionId: string): SettleCard => ({ submissionId, agreedOn: view.agreedOn, settleOn: view.settleOn, canSet: view.canSet, min: view.min, max: view.max });

/**
 * Where the player stands by payment, or undefined (nothing to show). Paid in full, or an unknown payment an admin checked: the Shortlist form (issue #702, with its state).
 * A balance with the settle-date question open or an agreed date: the settle-date card, with the amount left. Unpaid or no price on record: nothing, so nobody is told a
 * shortlist is near who is not paid. Computed on every read; nothing is stored. Only an older player with no portal video and no too-few-clips mark reads this one.
 */
export async function formByPayment(deps: Deps, accountId: string): Promise<FormByPayment | undefined> {
  const database = deps.database, view = await balanceView(deps, accountId), { info } = view;
  if (await paidBy(database, accountId, info)) return { kind: "shortlist", form: await readFormState(database, accountId) };
  if (info.state !== "partial" || !info.submissionId || (!view.canSet && !view.agreedOn)) return undefined;
  return { kind: "settle", owingMinor: await owingMinor(database, info).catch(() => null), currency: info.currency, card: settleOf(view, info.submissionId) };
}

/**
 * Issue #769 (Q16): what the player still owes, or null with nothing owing (or no price on record). A plain Split's second payment is paid on the payment step, with no
 * settle date question. Every other balance asks the settle date or shows the agreed one, as before. A waiting proof is being checked, with no new ask. Issue #897: so is a first
 * payment until its funds are confirmed, unless the payment step asks for the rest of it.
 */
export async function shortlistBalance(deps: Deps, accountId: string): Promise<ShortlistBalance | null> {
  const database = deps.database, view = await balanceView(deps, accountId), { info } = view;
  if (info.state !== "partial" && info.state !== "unpaid") return null;
  // A bank deposit that has arrived and is not handled yet (as #762's pay card reads it) is being checked, like a proof.
  const depositWaits = async (plan: Plan) => !await database.prepare(`SELECT 1 FROM onboarding_submissions s WHERE s.id = ? AND ${depositWaitingSql("s")}`).bind(plan.submission_id).first();
  if (info.plan && info.state === "unpaid") return { kind: "first", checking: (info.plan.status === "proof_uploaded" && !(await firstPaymentShort(database, info.plan))) || await depositWaits(info.plan) };
  const minor = await owingMinor(database, info).catch(() => null), owing = owingText(minor, info.currency);
  const second = info.newFlow && info.plan ? await secondPayment(database, info.plan) : null;
  const checking = !!second?.uploadedAt || (!!second && await depositWaits(info.plan!));
  if (info.plan && second && !second.recordedAt && !planSchedule(info.plan)) return { kind: "second", owing, dueOn: second.dueOn, checking };
  const settle = view.canSet && info.submissionId ? { card: settleOf(view, info.submissionId), question: settleRemainingQuestion(minor, info.currency) } : null;
  return { kind: "other", owing, agreedOn: view.agreedOn, checking, settle };
}

/* ---------- Settle date ---------- */

type SettleResult = { ok: true; settleOn: string } | { ok: false; status: 400 | 409; error: string };
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/**
 * The player's date: `{ submissionId, settleOn }`. 409 when the question is not open (paid, nothing in yet, or an agreed date exists), or when `submissionId` is not the
 * registration the balance is read from now ("Payment changed. Reload."). 400 outside tomorrow to 365 days ahead in the business zone. One upsert and a plan event, one batch.
 */
export async function saveSettleDate(deps: Deps, user: { id: string; actorId?: string }, body: unknown): Promise<SettleResult> {
  const input = (body ?? {}) as { submissionId?: unknown; settleOn?: unknown };
  const view = await balanceView(deps, user.id);
  if (typeof input.submissionId !== "string" || input.submissionId !== view.info.submissionId) return { ok: false, status: 409, error: SETTLE_STALE_ERROR };
  if (!view.canSet) return { ok: false, status: 409, error: SETTLE_NOT_ASKED };
  const settleOn = typeof input.settleOn === "string" ? input.settleOn : "";
  if (!DAY.test(settleOn) || addDays(settleOn, 0) !== settleOn || settleOn < view.min || settleOn > view.max) return { ok: false, status: 400, error: SETTLE_RANGE_ERROR };
  const at = new Date((deps.now ?? Date.now)()).toISOString(), database = deps.database;
  await database.batch([
    database.prepare(`INSERT INTO balance_settle_dates (submission_id, settle_on, set_at, set_by) VALUES (?, ?, ?, ?)
      ON CONFLICT(submission_id) DO UPDATE SET settle_on = excluded.settle_on, set_at = excluded.set_at, set_by = excluded.set_by`).bind(input.submissionId, settleOn, at, actorIdOf(user)),
    database.prepare("INSERT INTO plan_events (id, submission_id, at, kind, actor_user_id, detail_json) VALUES (?, ?, ?, 'balance_settle_date_set', ?, ?)")
      .bind(crypto.randomUUID(), input.submissionId, at, actorIdOf(user), JSON.stringify({ settleOn })),
  ]);
  return { ok: true, settleOn };
}

export const SETTLE_RATE_LIMIT = 30;
/** GET or PUT /api/player/settle-date: `player.self`; PUT also same origin and at most 30 an hour. 404 while `shortlist_v1` is off. */
export async function settleDateRoute(request: Request, deps: Deps, user: Viewer | null | undefined): Promise<Response> {
  const write = request.method !== "GET";
  if (write) { try { requireSameOrigin(request); } catch { return answer({ error: "Not allowed." }, 403); } }
  const denied = workflowDenied(user, "player.self");
  if (denied) return denied;
  if (!(await shortlistEnabled(deps.database))) return answer({ error: SETTING_NOT_FOUND }, 404);
  try {
    if (!write) return answer({ card: await settleCard(deps, user!.id) });
    if (!(await withinRateLimit(deps.database, user!.id, (deps.now ?? Date.now)(), "settle-date", SETTLE_RATE_LIMIT))) return answer({ error: "Too many attempts. Try again later." }, 429);
    const result = await saveSettleDate(deps, user!, await request.json().catch(() => undefined));
    return result.ok ? answer({ settleOn: result.settleOn }) : answer({ error: result.error }, result.status);
  } catch { log("settle_date_failed"); return answer({ error: "Your date could not be saved. Try again." }, 500); }
}

/* ---------- YouTube link ---------- */

/** The open video first, else the newest finished one (`readPlayerVideo`'s order). */
const SHOWN_VIDEO_ORDER = "v.status = 'done', v.created_at DESC, v.rowid DESC";
/**
 * The video the player sees (the open one, else the finished one, as `readPlayerVideo` reads it) with its #701 YouTube link ("" with none), or null with
 * no portal video.
 */
export const shownVideo = (database: D1Database, contactId: string) =>
  database.prepare(`SELECT v.id, v.status, COALESCE(y.url, '') AS url FROM player_videos v LEFT JOIN player_video_youtube y ON y.video_id = v.id WHERE v.ghl_contact_id = ?
    ORDER BY ${SHOWN_VIDEO_ORDER} LIMIT 1`).bind(contactId).first<{ id: string; status: string; url: string }>();
export type ShownVideo = NonNullable<Awaited<ReturnType<typeof shownVideo>>>;
/** The ID of the video the player sees, as SQL (its `?` is the contact ID): the Shortlist form's save checks inside its batch that it is still the one it read. */
export const SHOWN_VIDEO_ID_SQL = `SELECT v.id FROM player_videos v WHERE v.ghl_contact_id = ? ORDER BY ${SHOWN_VIDEO_ORDER} LIMIT 1`;
/**
 * Issue #702: the status of the portal video the player sees, or null with none. An older (migrated or old-flow) player with no portal video has no #701 step, so the Shortlist
 * form keeps their video link in its answers only; only a `done` video takes a #701 link.
 */
export const portalVideoStatus = async (database: D1Database, contactId: string) => (await shownVideo(database, contactId))?.status ?? null;

/** The YouTube link of a video, or "". */
export async function readYoutube(database: D1Database, videoId: string): Promise<string> {
  return (await database.prepare("SELECT url FROM player_video_youtube WHERE video_id = ?").bind(videoId).first<{ url: string }>())?.url ?? "";
}
/**
 * The #701 YouTube link of the video the player sees, or "" while that video is not done or has no link: never an older video's link, so a new video is never taken to have one.
 * Staff read `youtubeLinksFor` instead (issue #769): the newest link there is.
 */
export async function contactYoutube(database: D1Database, contactId: string): Promise<string> {
  const video = await shownVideo(database, contactId);
  return video?.status === "done" ? video.url : "";
}
/** YouTube links for a page of contacts (issue #153's Players table, and Player Detail): the newest link of a finished video, by contact ID. A replacement with no link keeps the old one.
 * Issue #819: not a link the player gave while the funds of their registration are not confirmed. */
export async function youtubeLinksFor(database: D1Database, contactIds: readonly string[]): Promise<Record<string, string>> {
  if (!contactIds.length) return {};
  const { results } = await database.prepare(`SELECT v.ghl_contact_id AS contact_id, y.url FROM player_videos v JOIN player_video_youtube y ON y.video_id = v.id
    WHERE v.status = 'done' AND v.ghl_contact_id IN (SELECT value FROM json_each(?)) AND NOT ${formHeldSql("v.ghl_contact_id", "y.set_at")} ORDER BY v.created_at, v.rowid`).bind(JSON.stringify(contactIds)).all<{ contact_id: string; url: string }>();
  return Object.fromEntries(results.map(row => [row.contact_id, row.url]));
}

/**
 * The writes of a YouTube link (`url`, already normalised): the upsert on the video the player sees, and a plan event on the account's newest registration. Null while that video is
 * not done. Issue #702: the Shortlist form's save puts them in its own batch, so the form and the #701 link change together; it passes `ifChanged`, so both writes decide inside
 * that batch, against the stored link, whether the link changes (the event first, then the upsert, which changes nothing for the same link), `guard`, a condition (with its
 * values) every write also needs, and `video`, the shown video it already read (so both use the one read). `upsert`: the upsert's index in `statements`.
 */
export async function youtubeStatements(database: D1Database, contactId: string, actor: { id: string; by?: string }, url: string, now: string,
  options: { ifChanged?: boolean; guard?: { sql: string; values: unknown[] }; video?: ShownVideo } = {}): Promise<{ statements: D1PreparedStatement[]; upsert: number } | null> {
  const video = options.video ?? await shownVideo(database, contactId);
  if (!video || video.status !== "done") return null;
  const submission = await database.prepare("SELECT id FROM onboarding_submissions WHERE player_account_id = ? ORDER BY submitted_at DESC, rowid DESC LIMIT 1").bind(actor.id).first<{ id: string }>();
  const guard = options.guard ? ` AND ${options.guard.sql}` : "", guardValues = options.guard?.values ?? [];
  const changed = options.ifChanged ? " AND (SELECT y.url FROM player_video_youtube y WHERE y.video_id = ?) IS NOT ?" : "", changedValues = options.ifChanged ? [video.id, url] : [];
  const upsert = database.prepare(`INSERT INTO player_video_youtube (video_id, url, set_at, set_by) SELECT id, ?, ?, ? FROM player_videos WHERE id = ? AND status = 'done'${guard}
    ON CONFLICT(video_id) DO UPDATE SET url = excluded.url, set_at = excluded.set_at, set_by = excluded.set_by${options.ifChanged ? " WHERE player_video_youtube.url IS NOT excluded.url" : ""}`)
    .bind(url, now, actor.by ?? actor.id, video.id, ...guardValues);
  const event = submission && database.prepare(`INSERT INTO plan_events (id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?, ?, ?, 'youtube_link_set', ?, '{}' WHERE 1${changed}${guard}`)
    .bind(crypto.randomUUID(), submission.id, now, actor.by ?? actor.id, ...changedValues, ...guardValues);
  if (!event) return { statements: [upsert], upsert: 0 };
  return options.ifChanged ? { statements: [event, upsert], upsert: 1 } : { statements: [upsert, event], upsert: 0 };
}

/* ---------- The admin's Shortlist card ---------- */

export type AdminShortlist = {
  accountId: string; shortlisted: boolean; live: boolean; paymentState: PaymentState; newFlow: boolean; locked: boolean; checked: boolean;
  /** Issue #702: the Shortlist form's dates (null: none stored). */ form: ShortlistFormState;
  /** Issue #822: all that is missing is a video: the form was sent with too few clips, so with no link. */ noVideo?: true;
  /** The registration a "Payment checked" names (the one the state is read from), or null. */ submissionId: string | null;
  agreedOn: string | null; settleOn: string | null; playerId: string | null; number: PlayerNumber | null; youtubeUrl: string;
};

/** Whether an old-flow player's profile is live: `playerIsLive` (every old step done, or a migrated existing player, #487), from the same statuses as the player's own sidebar (`getOwnPlayerSteps`). */
async function oldFlowLive(database: D1Database, accountId: string, contactId: string, videoUrl: string): Promise<boolean> {
  const [submission, cv, video, tasks] = await Promise.all([
    database.prepare("SELECT status FROM onboarding_submissions WHERE player_account_id = ? AND ghl_contact_id = ? ORDER BY submitted_at DESC, rowid DESC LIMIT 1").bind(accountId, contactId).first<{ status: RegistrationStatus }>(),
    cvSummary(database, contactId), videoSummary(database, contactId), playerTasks(database, accountId),
  ]);
  return playerIsLive(database, accountId, playerWizardSteps({ journey: { onboarding: submission?.status ?? null, video: video?.status ?? null, videoDoneBefore: !!video?.doneBefore, tasks }, cv, player: { videoUrl } }));
}

/** Live, the balance as the player sees it, and the admin's payment check: everything `isShortlisted` needs but the form. `videoUrl`: the contact's GHL video link (an old step counts it). */
async function shortlistBasis(deps: Deps, contactId: string, accountId: string, videoUrl: string) {
  const database = deps.database;
  const [view, live] = await Promise.all([balanceView(deps, accountId), readLiveState(database, accountId)]);
  const isLive = live.newFlow ? !!live.liveAt : await oldFlowLive(database, accountId, contactId, videoUrl);
  return { view, live: isLive, checked: await checkedFor(database, accountId, view.info) };
}

/**
 * Issue #702, the grandfathering: whether the rule before the form (live and paid) calls the player shortlisted. The same rule as `adminShortlist`, read in the cheapest order
 * for a job that checks every contact: the payment first, and live (and the contact's GHL video link, `videoUrl`, which an old step counts) only for a paid player. Read only,
 * D1 only; whatever `shortlist_v1` is (the caller checks).
 */
export async function shortlistedBeforeForm(database: D1Database, contactId: string, accountId: string, videoUrl: () => Promise<string>): Promise<boolean> {
  if (!(await paidInFull(database, accountId))) return false;
  const live = await readLiveState(database, accountId);
  return live.newFlow ? !!live.liveAt : oldFlowLive(database, accountId, contactId, await videoUrl());
}

/** The card's data, or null while `shortlist_v1` is off or the contact has no portal account. `videoUrl`: the contact's GHL video link (an old step counts it). */
export async function adminShortlist(deps: Deps, contactId: string, videoUrl = ""): Promise<AdminShortlist | null> {
  if (!(await shortlistEnabled(deps.database))) return null;
  const database = deps.database, accountId = await accountForContact(database, contactId);
  if (!accountId) return null;
  const [{ view, live, checked }, number, links, { form, required, hasVideo }] = await Promise.all([
    shortlistBasis(deps, contactId, accountId, videoUrl), readPlayerNumber(database, contactId), youtubeLinksFor(database, [contactId]), readStaffFormState(database, contactId, accountId),
  ]);
  // Before the grandfathering's done marker the form is not required yet (`readStaffFormState`). Issue #822: a submitted form counts only with a video, in the form, the portal or GHL.
  const formDone = !required || !!form?.grandfatheredAt || (formCounts(form) && (hasVideo || !!videoUrl)), rule = { live, paymentState: view.info.state, checkedUnknown: checked };
  return {
    accountId, live, paymentState: view.info.state, newFlow: view.info.newFlow, locked: view.locks, checked, submissionId: view.info.submissionId, form,
    shortlisted: isShortlisted({ ...rule, formDone }), ...(formCounts(form) && !formDone && isShortlisted({ ...rule, formDone: true }) ? { noVideo: true as const } : {}),
    agreedOn: view.agreedOn, settleOn: view.settleOn, playerId: formatPlayerId(number?.playerNumber), number, youtubeUrl: links[contactId] ?? "",
  };
}

/**
 * "Payment checked" for a player with no price on record (`unknown`): `{ submissionId }`, the registration the card showed (409 when that changed or the state is no longer
 * unknown). One upsert, and a plan event when there is a registration. 404 without a portal account.
 */
export async function markPaymentChecked(deps: Deps, actor: { id: string }, contactId: string, body: unknown): Promise<{ ok: true } | { ok: false; status: 404 | 409; error: string }> {
  const database = deps.database, accountId = await accountForContact(database, contactId);
  if (!accountId) return { ok: false, status: 404, error: "This player has no portal account." };
  const info = await paymentState(database, accountId), asked = (body as { submissionId?: unknown } | null | undefined)?.submissionId ?? null;
  if (info.state !== "unknown") return { ok: false, status: 409, error: "This player has a price on record now. Reload." };
  if ((asked ?? null) !== info.submissionId) return { ok: false, status: 409, error: SETTLE_STALE_ERROR };
  const at = new Date((deps.now ?? Date.now)()).toISOString();
  await database.batch([
    database.prepare(`INSERT INTO shortlist_payment_checks (account_id, submission_id, checked_at, checked_by) VALUES (?, ?, ?, ?)
      ON CONFLICT(account_id) DO UPDATE SET submission_id = excluded.submission_id, checked_at = excluded.checked_at, checked_by = excluded.checked_by`).bind(accountId, info.submissionId ?? "", at, actor.id),
    ...(info.submissionId ? [database.prepare("INSERT INTO plan_events (id, submission_id, at, kind, actor_user_id, detail_json) VALUES (?, ?, ?, 'shortlist_payment_checked', ?, '{}')")
      .bind(crypto.randomUUID(), info.submissionId, at, actor.id)] : []),
  ]);
  return { ok: true };
}

/** POST /api/players/<contact id>/payment-check `{ submissionId }`: `players.list` (admins), same origin; 404 while `shortlist_v1` is off. */
export async function paymentCheckRoute(request: Request, deps: Deps, user: Viewer | null | undefined, contactId: string): Promise<Response> {
  try { requireSameOrigin(request); } catch { return answer({ error: "Not allowed." }, 403); }
  const denied = workflowDenied(user, "players.list");
  if (denied) return denied;
  if (!(await shortlistEnabled(deps.database))) return answer({ error: SETTING_NOT_FOUND }, 404);
  try {
    const result = await markPaymentChecked(deps, user!, contactId, await request.json().catch(() => undefined));
    return result.ok ? answer({ ok: true }) : answer({ error: result.error }, result.status);
  } catch { log("shortlist_payment_check_failed"); return answer({ error: "The check could not be saved. Try again." }, 500); }
}

/** PUT /api/players/<contact id>/player-number `{ sheetRow }`: `players.list` (admins), same origin; 404 while `shortlist_v1` is off. */
export async function sheetRowRoute(request: Request, deps: Deps, user: Viewer | null | undefined, contactId: string): Promise<Response> {
  try { requireSameOrigin(request); } catch { return answer({ error: "Not allowed." }, 403); }
  const denied = workflowDenied(user, "players.list");
  if (denied) return denied;
  if (!(await shortlistEnabled(deps.database))) return answer({ error: SETTING_NOT_FOUND }, 404);
  try {
    const result = await setSheetRow(deps, user!, contactId, await request.json().catch(() => undefined));
    return result.ok ? answer({ sheetRow: result.sheetRow }) : answer({ error: result.error }, result.status);
  } catch { log("player_sheet_row_failed"); return answer({ error: "The sheet row could not be saved. Try again." }, 500); }
}

/** The ID a header shows: undefined while `shortlist_v1` is off (nothing shown), null before activation ("Player ID pending"), else "00350". A failed read shows nothing. */
export async function playerIdFor(database: D1Database, contactId: string): Promise<string | null | undefined> {
  try {
    if (!(await shortlistEnabled(database))) return undefined;
    return formatPlayerId((await readPlayerNumber(database, contactId))?.playerNumber);
  } catch { log("player_id_read_failed"); return undefined; }
}
