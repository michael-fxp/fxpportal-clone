import { applicantName } from "@/lib/player-approvals";
import { levelTier } from "@/lib/registration";
import { getPassportRegion } from "@/lib/passport-region";
import { OPPORTUNITY_DAYS, filterOpportunities } from "@/lib/opportunities";
import { pickResults, resultCard } from "@/lib/results";
import type { ResultCard } from "@/lib/results";
import { isRegion, regionOf } from "@/lib/regions";
import { savedRegions } from "@/lib/player-goals";
import { addDays, todayIn } from "@/lib/payment-plan";
import { regionCountdown, windowTile } from "@/lib/window-dates";
import { STAGE_UNPAID_LINE, firstNameCaps, greeting, oneThingToday, stageMeta, stageShort } from "@/lib/player-stage";
import type { OneThing, StageNumber } from "@/lib/player-stage";
import type { WizardStep } from "@/lib/player-wizard";
import { countryRegions, listWindows, permittedResults, recentOpportunities } from "./journey-admin";
import { JOURNEY_PLAN_SQL, planProfile, targetCountryOf } from "./unpaid-home";
import type { JourneyPlan } from "./unpaid-home";
import { readLiveState, readPlayerStage } from "./player-stage";
import { feedbackForOneThing } from "./market";

/**
 * The live player's Home (issue #229, Premium Directions screen 08): greeting, status, one thing today, two stat tiles and one FXP network result.
 * Every block fails alone: a failed read hides that block (null) and logs its event name; the page never errors.
 * The opportunities tile uses #179's matching rule (`filterOpportunities`) until #231 replaces it. Issue #230: "One thing today" takes the newest open club feedback with an action first.
 */
export type PaidHome = {
  greeting: string; name: string;
  status: { stage: StageNumber; title: string; meta: string } | null;
  /** A split plan live but not fully paid: the line under the status. */ unpaidLine: string | null;
  oneThing: OneThing | null;
  window: { days: number; label: string } | null;
  opportunities: number | null;
  result: ResultCard | null;
};

const log = (event: string) => console.error(JSON.stringify({ event }));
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

  const [status, window, opportunities, result, feedback] = await Promise.all([
    guard("paid_home_status_failed", async () => {
      const live = await readLiveState(database, account.id), stage = await readPlayerStage(database, account.id, live.liveAt);
      return { stage, unpaid: live.newFlow && !live.fullyPaid };
    }),
    guard("paid_home_window_failed", async () => windowTile(regionCountdown({ today, rows: await listWindows(database), regions, mapping, targetCountry: country }), today)),
    guard("paid_home_opportunities_failed", async () => tier
      ? filterOpportunities(await recentOpportunities(database, addDays(today, -OPPORTUNITY_DAYS)), { positions, passport: getPassportRegion(passports), tier }, today).length : 0),
    guard("paid_home_result_failed", async () => {
      const targetRegion = country ? mapping(country) : null;
      const wanted = regions.length ? regions.filter(isRegion) : targetRegion ? [targetRegion] : [];
      const first = pickResults(await permittedResults(database), wanted, mapping)[0];
      return first ? resultCard(first) : null;
    }),
    guard("paid_home_feedback_failed", () => feedbackForOneThing(database, account.id)),
  ]);

  let name = account.name;
  try { const answers = JSON.parse(plan?.answers_json ?? "{}") as { firstName?: string; lastName?: string }; name = applicantName({ firstName: answers.firstName ?? "", lastName: answers.lastName ?? "" }) || name; } catch { /* the account name */ }
  return {
    greeting: greeting(zone, nowMs), name: firstNameCaps(name),
    status: status && { stage: status.stage.stage, title: stageShort(status.stage.stage), meta: stageMeta(status.stage, zone, nowMs) },
    unpaidLine: status?.unpaid ? STAGE_UNPAID_LINE : null,
    oneThing: oneThingToday({ feedback: feedback ?? [], steps }),
    window, opportunities, result,
  };
}
