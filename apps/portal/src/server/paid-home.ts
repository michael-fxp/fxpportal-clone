import { applicantName } from "@/lib/player-approvals";
import { ageOn, levelTier } from "@/lib/registration";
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
import type { SettleCard } from "./shortlist";
import type { LockReason } from "./opportunity-requests";
import { JOURNEY_PLAN_SQL, planProfile, targetCountryOf } from "./unpaid-home";
import type { JourneyPlan } from "./unpaid-home";
import { readLiveState, readPlayerStage, stageSince } from "./player-stage";
import { feedbackForOneThing } from "./market";
import { checkinOneThing } from "./checkins";

/**
 * The live player's Home (issue #229, Premium Directions screen 08): greeting, status, one thing today, two stat tiles and one FXP network result.
 * Every block fails alone: a failed read hides that block (null) and logs its event name; the page never errors.
 * Issue #231: the opportunities tile counts the open opportunities that fit the player (`fitsOpportunity`) and that they have not requested yet. Issue #230: "One thing today" takes the newest open club feedback with an action first. Issue #264: an overdue payment that locks requests comes before both.
 */
export type PaidHome = {
  greeting: string; name: string;
  status: { stage: StageNumber; title: string; meta: string } | null;
  /** A split plan live but not fully paid: the line under the status. */ unpaidLine: string | null;
  /** Issue #297: under the balance lock, the settle-date question or the agreed date; else null or missing. */ settle?: SettleCard | null;
  oneThing: OneThing | null;
  window: { days: number; label: string } | null;
  opportunities: number | null;
  result: ResultCard | null;
};

const log = (event: string) => console.error(JSON.stringify({ event }));
/** Home's action label per lock reason. */
const LOCK_LABEL: Record<LockReason, (href: string) => string> = {
  payment_overdue: () => "Pay now", onboarding_overdue: () => ONBOARDING_ACTION, balance_outstanding: href => (href === PAYMENT_HREF ? "Pay now" : CONTACT_TEAM_LABEL),
};
const guard = <T>(event: string, work: () => Promise<T>): Promise<T | null> => work().catch(() => { log(event); return null; });

export async function paidHome(deps: { database: D1Database; zone: string; now?: () => number }, account: { id: string; name: string },
  profile: { positions: readonly string[]; passports: readonly string[] }, steps: readonly WizardStep[] | undefined): Promise<PaidHome> {
  const database = deps.database, nowMs = (deps.now ?? Date.now)();
  const plan = await guard("paid_home_plan_failed", () => database.prepare(JOURNEY_PLAN_SQL).bind(account.id).first<JourneyPlan>());
  const zone = plan?.offer_zone || deps.zone, today = todayIn(zone, nowMs);
  const regions = savedRegions(plan?.regions_json), country = targetCountryOf(plan);
  const mapping = await countryRegions(database).catch(() => { log("paid_home_regions_failed"); return regionOf; });
  const lead = planProfile(plan?.profile_json);
  const positions = profile.positions.length ? profile.positions : lead.positions, passports = profile.passports.length ? profile.passports : lead.passports;
  const tier = levelTier(plan?.playing_level);

  const [status, window, opportunities, result, feedback, lock, checkin] = await Promise.all([
    guard("paid_home_status_failed", async () => {
      const live = await readLiveState(database, account.id), stage = await readPlayerStage(database, account.id, stageSince(live));
      return { stage, unpaid: live.newFlow && !live.fullyPaid };
    }),
    guard("paid_home_window_failed", async () => windowTile(regionCountdown({ today, rows: await listWindows(database), regions, mapping, targetCountry: country }), today)),
    guard("paid_home_opportunities_failed", () => newFitCountFor(database, account.id, {
      player: { positions, passport: getPassportRegion(passports), tier, age: ageOn(lead.dateOfBirth, today) ?? null }, regions, mapping,
    })),
    guard("paid_home_result_failed", async () => {
      const targetRegion = country ? mapping(country) : null;
      const wanted = regions.length ? regions.filter(isRegion) : targetRegion ? [targetRegion] : [];
      const first = pickResults(await permittedResults(database), wanted, mapping)[0];
      return first ? resultCard(first) : null;
    }),
    guard("paid_home_feedback_failed", () => feedbackForOneThing(database, account.id)),
    guard("paid_home_lock_failed", () => requestLock({ database, zone: deps.zone, now: () => nowMs }, account.id)),
    guard("paid_home_checkin_failed", () => checkinOneThing(database, account.id)),
  ]);
  const settle = lock?.locked && lock.reason === "balance_outstanding" ? await guard("paid_home_settle_failed", () => settleCard({ database, zone: deps.zone, now: () => nowMs }, account.id)) : null;

  let name = account.name;
  try { const answers = JSON.parse(plan?.answers_json ?? "{}") as { firstName?: string; lastName?: string }; name = applicantName({ firstName: answers.firstName ?? "", lastName: answers.lastName ?? "" }) || name; } catch { /* the account name */ }
  return {
    greeting: greeting(zone, nowMs), name: firstNameCaps(name),
    status: status && { stage: status.stage.stage, title: stageShort(status.stage.stage), meta: stageMeta(status.stage, zone, nowMs) },
    unpaidLine: status?.unpaid ? STAGE_UNPAID_LINE : null,
    // Issue #264: while an overdue payment locks requests, paying it is the one thing today.
    // Issue #297: the balance lock's action pays (new flow) or contacts the team (old flow); while the settle-date question is open, the card asks it instead (`settle`).
    // Issue #265: an open check-in comes after the lock and before club feedback.
    oneThing: lock?.locked ? { title: lock.message, action: { label: LOCK_LABEL[lock.reason](lock.href), href: lock.href } } : checkin ?? oneThingToday({ feedback: feedback ?? [], steps }),
    settle,
    window, opportunities, result,
  };
}
