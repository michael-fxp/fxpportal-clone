import { applicantName } from "@/lib/player-approvals";
import { levelTier } from "@/lib/registration";
import { getPassportRegion, parsePassportCountries } from "@/lib/passport-region";
import { OPPORTUNITY_DAYS, matchOpportunities, opportunityCard } from "@/lib/opportunities";
import type { OpportunityCard } from "@/lib/opportunities";
import { pickResults, resultCard } from "@/lib/results";
import type { ResultCard } from "@/lib/results";
import { regionOf } from "@/lib/regions";
import { addDays, todayIn } from "@/lib/payment-plan";
import { cardPosition, eligibleCountries } from "@/lib/player-detail";
import { windowMessage } from "@/lib/window-dates";
import type { WindowMessage } from "@/lib/window-dates";
import { permittedResults, recentOpportunities, windowsForCountry } from "./journey-admin";
import { readWelcomeVideoUrl } from "./player-tasks";

/**
 * The unpaid Home (issue #179): what a new-flow player who has not paid sees in place of the gated pages. Five blocks: the welcome video, the window countdown, the locked
 * journey, the draft CV preview and the recent opportunities, with FXP players' results in the same block (issue #184). Read only; every part may be empty (no tier: no opportunity; no target country: the "All other leagues" rows).
 */
export type DraftCv = { name: string; position: string | null; nationality: string | null; level: string | null };
export type UnpaidHome = { videoUrl: string | null; countdown: WindowMessage; cv: DraftCv; opportunities: OpportunityCard[]; results: ResultCard[] };

/** The plan fields the journey reads. `target_country` and `profile_json` come from the closer form (#194, migration 0044); both are NULL on older plans. */
type JourneyPlan = { answers_json: string; playing_level: string | null; offer_zone: string | null; target_country: string | null; profile_json: string | null };
/** The closer form's lead profile (`profile_json`): nationality, passports (comma separated) and up to three positions. Every part optional; bad JSON reads as empty. */
type PlanProfile = { nationality: string; passports: string[]; positions: string[] };

/** The player's target country (ISO alpha-2) for the countdown, or null (an older plan): the countdown then uses the "All other leagues" rows. */
const targetCountryOf = (plan: JourneyPlan | null): string | null => { const code = (plan?.target_country ?? "").trim().toUpperCase(); return /^[A-Z]{2}$/.test(code) ? code : null; };

export function planProfile(json: string | null | undefined): PlanProfile {
  try {
    const value = JSON.parse(json ?? "null") as { nationality?: unknown; passports?: unknown; positions?: unknown } | null;
    if (!value || typeof value !== "object") return { nationality: "", passports: [], positions: [] };
    const positions = Array.isArray(value.positions) ? value.positions.filter((item): item is string => typeof item === "string" && !!item.trim()) : [];
    return { nationality: typeof value.nationality === "string" ? value.nationality.trim() : "", passports: parsePassportCountries(value.passports), positions };
  } catch { return { nationality: "", passports: [], positions: [] }; }
}

const JOURNEY_PLAN_SQL = `SELECT s.answers_json, p.playing_level, p.offer_zone, p.target_country, p.profile_json FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id
  WHERE s.player_account_id = ? AND s.flow_version = 2 ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1`;

export async function unpaidHome(deps: { database: D1Database; zone: string; now?: () => number }, account: { id: string; name: string },
  profile: { positions: readonly string[]; passports: readonly string[]; passportRegion: "EU" | "Non-EU" | "" }): Promise<UnpaidHome> {
  const database = deps.database, plan = await database.prepare(JOURNEY_PLAN_SQL).bind(account.id).first<JourneyPlan>().catch(() => null);
  // "Today" in the plan's own time zone (the offer's), else the business one.
  const today = todayIn(plan?.offer_zone || deps.zone, (deps.now ?? Date.now)());
  const tier = levelTier(plan?.playing_level), country = targetCountryOf(plan);
  const [videoUrl, windows, recent, results] = await Promise.all([
    readWelcomeVideoUrl(database),
    windowsForCountry(database, country).catch(() => []),
    tier ? recentOpportunities(database, addDays(today, -OPPORTUNITY_DAYS)).catch(() => []) : Promise.resolve([]),
    permittedResults(database).catch(() => []),
  ]);
  // Issue #184: the player's region is the plan's target country's, until #198 stores target regions. No country (or one outside the five regions): FXP's strongest overall.
  const region = regionOf(country);
  let name = account.name;
  try { const answers = JSON.parse(plan?.answers_json ?? "{}") as { firstName?: string; lastName?: string }; name = applicantName({ firstName: answers.firstName ?? "", lastName: answers.lastName ?? "" }) || name; } catch { /* the account name */ }
  // The player's own record first; an unpaid player often has none yet, so the closer form's lead profile fills the gaps (#194).
  const lead = planProfile(plan?.profile_json);
  const positions = profile.positions.length ? profile.positions : lead.positions, passports = profile.passports.length ? profile.passports : lead.passports;
  const passportRegion = profile.passports.length ? profile.passportRegion : getPassportRegion(passports);
  const nationality = lead.nationality || eligibleCountries(passports).map(item => item.name).join(", ") || null;
  return {
    videoUrl,
    countdown: windowMessage({ today, country, rows: windows }),
    cv: { name, position: cardPosition(positions)?.name ?? null, nationality, level: tier ?? (plan?.playing_level?.trim() || null) },
    opportunities: matchOpportunities(recent, { positions, passport: passportRegion, tier }, today).map(opportunityCard),
    results: pickResults(results, region ? [region] : []).map(resultCard),
  };
}
