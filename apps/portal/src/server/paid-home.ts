import { applicantName } from "@/lib/player-approvals";
import { ageOn } from "@/lib/registration";
import { getPassportRegion } from "@/lib/passport-region";
import { pickResults, resultCard } from "@/lib/results";
import type { ResultCard } from "@/lib/results";
import { isRegion, regionOf } from "@/lib/regions";
import { savedRegions } from "@/lib/player-goals";
import { todayIn } from "@/lib/payment-plan";
import { regionCountdown, windowTile } from "@/lib/window-dates";
import { STAGE_UNPAID_LINE, firstNameCaps, greeting, oneThingToday, stageMeta, stageShort } from "@/lib/player-stage";
import type { OneThing, StageNumber } from "@/lib/player-stage";
import type { WizardStep } from "@/lib/player-wizard";
import { countryRegions, listWindows, permittedResults } from "./journey-admin";
import { newFitCountFor, requestLock } from "./opportunity-requests";
import { ONBOARDING_ACTION } from "@/lib/onboard-by";
import { CONTACT_TEAM_LABEL } from "@/lib/shortlist";
import { PAYMENT_HREF } from "@/lib/opportunities";
import { settleCard } from "./shortlist";
import { completedShortlistCard, ownShortlistCard } from "./shortlist-form";
import type { ShortlistCardData } from "@/lib/shortlist-form";
import type { SettleCard } from "./shortlist";
import type { LockReason } from "./opportunity-requests";
import { JOURNEY_PLAN_SQL, planProfile, targetCountryOf } from "./unpaid-home";
import type { JourneyPlan } from "./unpaid-home";
import { readLiveState, readMigratedLiveAt, readPlayerStage, stageSince } from "./player-stage";
import { onePayButton, readPayRest } from "./pay-early";
import type { PayRest } from "./pay-early";
import { accountTier } from "./player-tier";
import { MIGRATED_LOCKS, UNLOCK_REASONS } from "@/lib/migrated-access";
import type { MigratedLockReason } from "@/lib/migrated-access";
import type { UnlockItem } from "@fxp/design-system";
import { accountCompleted } from "./migrated-access";
import { nextWindowCard } from "@/lib/next-window";
import type { NextWindowCardData } from "@/lib/next-window";
import { ownNextWindow } from "./next-window";
import { feedbackForOneThing } from "./market";
import { checkinOneThing } from "./checkins";

/**
 * The live player's Home (issue #229, Premium Directions screen 08): greeting, status, one thing today, two stat tiles and one FXP network result.
 * Every block fails alone: a failed read hides that block (null) and logs its event name; the page never errors.
 * Issue #793: a completed player, live or not, gets this Home without its live-market parts (the opportunities tile, feedback to act on, the unpaid line, the Shortlist form).
 * Issue #231: the opportunities tile counts the open opportunities that fit the player (`fitsOpportunity`) and that they have not requested yet. Issue #230: "One thing today" takes the newest open club feedback with an action first. Issue #264: an overdue payment that locks requests comes before both.
 */
export type PaidHome = {
  greeting: string; name: string;
  status: { stage: StageNumber; title: string; meta: string } | null;
  /** A split plan live but not fully paid: the line under the status. */ unpaidLine: string | null;
  /** Issue #297: under the balance lock, the settle-date question or the agreed date; else null or missing. */ settle?: SettleCard | null;
  /** Issue #502: the "To unlock Apply" card's rows, only what is missing (approved CV, linked video), each with its link; [] or missing: no card. */ unlock?: UnlockItem[];
  /** Issue #502 QA fix: why the unlock rows have no links (the read-only membership line); missing otherwise. */ unlockNote?: string;
  /**
   * Issue #702: the Shortlist form's card (`shortlistCard`: `shortlist_v1` on and, issue #819, the footage sent or, issue #822, too few clips to send; an older player with neither: paid
   * in full). Issue #897: locked, with what is left to pay, until the player is paid in full. Missing: no card.
   */
  shortlist?: ShortlistCardData;
  /** Issue #762: "Pay the rest now" on a split or Custom plan with money left (`readPayRest`); missing: no card. */
  payRest?: PayRest;
  /** Issue #794: a completed player's way back for another window; missing for anyone else. No price set: no price in here. */
  nextWindow?: NextWindowCardData;
  oneThing: OneThing | null;
  window: { days: number; label: string } | null;
  opportunities: number | null;
  result: ResultCard | null;
};

const log = (event: string) => console.error(JSON.stringify({ event }));
/** Home's action label per lock reason. */
const LOCK_LABEL: Record<LockReason, (href: string) => string> = {
  payment_overdue: () => "Pay now", onboarding_overdue: () => ONBOARDING_ACTION, balance_outstanding: href => (href === PAYMENT_HREF ? "Pay now" : CONTACT_TEAM_LABEL), plan_not_paid: () => "Pay now", program_paused: () => "Pay now",
  membership_paused: () => MIGRATED_LOCKS.membership_paused.action, membership_completed: () => MIGRATED_LOCKS.membership_completed.action,
  level_missing: () => MIGRATED_LOCKS.level_missing.action, cv_missing: () => MIGRATED_LOCKS.cv_missing.action, video_missing: () => MIGRATED_LOCKS.video_missing.action,
};
/** Issue #502: the unlock card's icon per missing item. */
const UNLOCK_ICON = { level_missing: "trophy", cv_missing: "file-text", video_missing: "video-camera", balance_outstanding: "wallet" } as const;
/** Issue #501: the balance item's link (Messages: a migrated player has no payment page). */
const BALANCE_UNLOCK_ACTION = "Message the team";
const guard = <T>(event: string, work: () => Promise<T>): Promise<T | null> => work().catch(() => { log(event); return null; });

export async function paidHome(deps: { database: D1Database; zone: string; now?: () => number }, account: { id: string; name: string },
  profile: { positions: readonly string[]; passports: readonly string[] }, steps: readonly WizardStep[] | undefined): Promise<PaidHome> {
  const database = deps.database, nowMs = (deps.now ?? Date.now)(), completed = await accountCompleted(database, account.id);
  const plan = await guard("paid_home_plan_failed", () => database.prepare(JOURNEY_PLAN_SQL).bind(account.id).first<JourneyPlan>());
  const zone = plan?.offer_zone || deps.zone, today = todayIn(zone, nowMs);
  const regions = savedRegions(plan?.regions_json), country = targetCountryOf(plan);
  const mapping = await countryRegions(database).catch(() => { log("paid_home_regions_failed"); return regionOf; });
  const lead = planProfile(plan?.profile_json);
  const positions = profile.positions.length ? profile.positions : lead.positions, passports = profile.passports.length ? profile.passports : lead.passports;
  // Issue #635: the GHL tier first (the level an admin sets), then the plan's.
  const tier = await accountTier(database, account.id, plan?.playing_level);

  const payRest = readPayRest(database, account.id, { zone: deps.zone, nowMs });
  const [status, window, opportunities, result, feedback, lock, checkin, shortlist] = await Promise.all([
    guard("paid_home_status_failed", async () => {
      const live = await readLiveState(database, account.id), stage = await readPlayerStage(database, account.id, stageSince(live));
      return live.newFlow && !live.liveAt ? null : { stage, unpaid: live.newFlow && !live.fullyPaid && !completed };
    }),
    guard("paid_home_window_failed", async () => windowTile(regionCountdown({ today, rows: await listWindows(database), regions, mapping, targetCountry: country }), today)),
    completed ? null : guard("paid_home_opportunities_failed", () => newFitCountFor(database, account.id, {
      player: { positions, passport: getPassportRegion(passports), tier, age: ageOn(lead.dateOfBirth, today) ?? null }, regions, mapping,
    })),
    guard("paid_home_result_failed", async () => {
      const targetRegion = country ? mapping(country) : null;
      const wanted = regions.length ? regions.filter(isRegion) : targetRegion ? [targetRegion] : [];
      const first = pickResults(await permittedResults(database), wanted, mapping)[0];
      return first ? resultCard(first) : null;
    }),
    completed ? null : guard("paid_home_feedback_failed", () => feedbackForOneThing(database, account.id)),
    guard("paid_home_lock_failed", () => requestLock({ database, zone: deps.zone, now: () => nowMs }, account.id)),
    guard("paid_home_checkin_failed", () => checkinOneThing(database, account.id)),
    guard("paid_home_shortlist_failed", () => (completed ? completedShortlistCard : ownShortlistCard)({ database, zone: deps.zone, now: () => nowMs }, account.id)),
  ]);
  const nextWindow = completed ? await guard("paid_home_next_window_failed", () => ownNextWindow(database, account.id)) : null;
  // Issue #502 decision 2: a migrated player never sees the onboarding steps, so their CV and video steps are not "one thing today" (the unlock card lists them).
  const migrated = !!(await guard("paid_home_migrated_failed", () => readMigratedLiveAt(database, account.id)));
  // Issue #501: a migrated player's balance is an unlock-card item (its line has the amount and the due date), so there is no settle-date card for them.
  const settle = !migrated && lock?.locked && lock.reasons.some(item => item.reason === "balance_outstanding") ? await guard("paid_home_settle_failed", () => settleCard({ database, zone: deps.zone, now: () => nowMs }, account.id)) : null;

  const onCard = (reason: LockReason) => (UNLOCK_REASONS as readonly string[]).includes(reason) || (migrated && reason === "balance_outstanding");
  const reasons = lock?.locked ? lock.reasons : [], unlock = reasons.filter(item => onCard(item.reason));
  // Issue #598: a plan not fully paid locks requests (Opportunities says why) but never replaces the step the player is on: the CV and video are covered by the first payment.
  // Issue #793: an open settle-date question keeps its own title; the completed membership leads otherwise.
  const first = (settle?.canSet && reasons.find(item => item.reason === "balance_outstanding")) || reasons.find(item => !unlock.includes(item) && item.reason !== "plan_not_paid"), readOnly = reasons.find(item => item.reason === "membership_paused" || item.reason === "membership_completed");
  // Issue #769: one ask per payment. A balance the lock or the settle-date card already shows gets no second card, and an overdue instalment keeps its one button.
  const balanceShown = !!settle || reasons.some(item => item.reason === "balance_outstanding");
  const shown = onePayButton(await payRest, shortlist && (shortlist.balance && shortlist.balance.kind !== "second" && balanceShown ? { ...shortlist, balance: undefined } : shortlist), first?.reason);
  let name = account.name;
  try { const answers = JSON.parse(plan?.answers_json ?? "{}") as { firstName?: string; lastName?: string }; name = applicantName({ firstName: answers.firstName ?? "", lastName: answers.lastName ?? "" }) || name; } catch { /* the account name */ }
  return {
    greeting: greeting(zone, nowMs), name: firstNameCaps(name),
    status: status && { stage: status.stage.stage, title: stageShort(status.stage.stage), meta: stageMeta(status.stage, zone, nowMs) },
    unpaidLine: status?.unpaid ? STAGE_UNPAID_LINE : null,
    // Issue #264: while an overdue payment locks requests, paying it is the one thing today.
    // Issue #297: the balance lock's action pays (new flow) or contacts the team (old flow); while the settle-date question is open, the card asks it instead (`settle`).
    // Issue #265: an open check-in comes after the lock and before club feedback.
    // Issue #502: what is missing (approved CV, linked video) goes on the unlock card, not here; the membership lock (Paused, Completed) is the one thing today.
    oneThing: first ? { title: first.message, action: { label: LOCK_LABEL[first.reason](first.href), href: first.href } } : checkin ?? oneThingToday({ feedback: feedback ?? [], steps: migrated ? [] : steps }),
    settle,
    // Issue #502 QA fix: under a Paused or Completed membership the card still lists what is missing, without links (the forms are read-only), and says why.
    unlock: unlock.map(item => ({ title: item.title, description: item.message, icon: UNLOCK_ICON[item.reason as keyof typeof UNLOCK_ICON],
      ...(readOnly ? {} : { href: item.href, action: item.reason === "balance_outstanding" ? BALANCE_UNLOCK_ACTION : MIGRATED_LOCKS[item.reason as MigratedLockReason].action }) })),
    ...(readOnly && unlock.length ? { unlockNote: readOnly.message } : {}),
    ...(shown.shortlist ? { shortlist: shown.shortlist } : {}),
    ...(shown.payRest ? { payRest: shown.payRest } : {}),
    ...(nextWindow ? { nextWindow: nextWindowCard(nextWindow) } : {}),
    window, opportunities, result,
  };
}
