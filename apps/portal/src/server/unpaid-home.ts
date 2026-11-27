import { applicantName } from "@/lib/player-approvals";
import { levelTier } from "@/lib/registration";
import { getPassportRegion, parsePassportCountries } from "@/lib/passport-region";
import { OPPORTUNITY_DAYS, matchOpportunities, opportunityCard } from "@/lib/opportunities";
import type { OpportunityCard } from "@/lib/opportunities";
import { pickResults, resultCard } from "@/lib/results";
import type { ResultCard } from "@/lib/results";
import { isRegion, regionListText } from "@/lib/regions";
import type { Region } from "@/lib/regions";
import { savedRegions } from "@/lib/player-goals";
import { addDays, todayIn } from "@/lib/payment-plan";
import { cardPosition, countryCode, eligibleCountries } from "@/lib/player-detail";
import { regionCountdown, windowTile } from "@/lib/window-dates";
import type { WindowMessage } from "@/lib/window-dates";
import { countryRegions, listWindows, permittedResults, recentOpportunities } from "./journey-admin";
import { readWelcomeVideoUrl } from "./player-tasks";

/**
 * The unpaid Home (issue #179): what a new-flow player who has not paid sees in place of the gated pages. Blocks (issue #234 reorders them to the pack): the spot held, the welcome video, the locked
 * journey (four tiles), the market line and days to the window, the draft CV preview and the recent opportunities, with FXP players' results in the same block (issue #184). Read only; every part may be empty (no tier: no opportunity; no target country: the "All other leagues" rows).
 * Issue #201: the countdown and results follow the player's ticked target regions when saved (player_goals.regions_json only); older plans keep the target country.
 * Issue #202: the opportunities rank the ticked regions first (same mapping, same read); no regions: newest first. Issue #243: the pack's 8 regions.
 */
export type DraftCv = { name: string; position: string | null; nationality: string | null; level: string | null };
/**
 * Issue #234 (the pack's accepted screen): `spotHeld` is the offer deadline of the payment screen (`paymentScreen`, the one source), null when the offer has expired; `nowMs` is the
 * server's clock, so the first render of the countdown is right. `marketLine` names the target regions (else the target country's region; neither: null). `daysToWindow` is the
 * whole days from today (the offer's zone) to the countdown's date, null with no date. `program` is the package label (One Window or Two Window), null without an offer.
 */
export type SpotHeld = { deadlineMs: number | null; expiresText: string; timed: boolean; nowMs: number };
export type UnpaidHome = { videoUrl: string | null; countdown: WindowMessage; cv: DraftCv; opportunities: OpportunityCard[]; results: ResultCard[];
  spotHeld: SpotHeld | null; marketLine: string | null; daysToWindow: { days: number; label: string } | null; program: string | null;
  /** Issue #272: the player's own values the portal preview's Me card shows, from the same reads (the position code, the nationality's flag, the passports). */
  own?: { positionCode: string | null; nationalityCode: string; passport: { region: "EU" | "Non-EU" | ""; countries: { code: string; name: string }[] } } };
/** The parts of the payment screen the unpaid Home reads (issue #234): the layout already loads it, so no second read. */
export type UnpaidOffer = { deadlineMs?: number; expiresText: string; expired: boolean; timed?: boolean; packageLabel: string };

/** The plan fields the journey reads. `target_country` and `profile_json` come from the closer form (#194, migration 0044); both are NULL on older plans. */
export type JourneyPlan = { answers_json: string; playing_level: string | null; offer_zone: string | null; target_country: string | null; profile_json: string | null;
  /** Issue #201: the ticked target regions (player_goals, migration 0055), NULL on older plans. Only this column of player_goals is read: never the struggles. */
  regions_json: string | null };
/** The closer form's lead profile (`profile_json`): nationality, passports (comma separated), up to three positions and (issue #231) the registration date of birth. Every part optional; bad JSON reads as empty. */
type PlanProfile = { nationality: string; passports: string[]; positions: string[]; dateOfBirth: string };

/** The player's target country (ISO alpha-2) for the countdown, or null (an older plan): the countdown then uses the "All other leagues" rows. */
export const targetCountryOf = (plan: JourneyPlan | null): string | null => { const code = (plan?.target_country ?? "").trim().toUpperCase(); return /^[A-Z]{2}$/.test(code) ? code : null; };

export function planProfile(json: string | null | undefined): PlanProfile {
  try {
    const value = JSON.parse(json ?? "null") as { nationality?: unknown; passports?: unknown; positions?: unknown; dateOfBirth?: unknown } | null;
    if (!value || typeof value !== "object") return { nationality: "", passports: [], positions: [], dateOfBirth: "" };
    const positions = Array.isArray(value.positions) ? value.positions.filter((item): item is string => typeof item === "string" && !!item.trim()) : [];
    return { nationality: typeof value.nationality === "string" ? value.nationality.trim() : "", passports: parsePassportCountries(value.passports), positions,
      dateOfBirth: typeof value.dateOfBirth === "string" ? value.dateOfBirth.trim() : "" };
  } catch { return { nationality: "", passports: [], positions: [], dateOfBirth: "" }; }
}

/** The regions the results and the market line follow: the saved ones (known keys only), else the target country's region, else none. */
export const homeRegions = (saved: readonly string[], targetRegion: Region | null): Region[] => (saved.length ? saved.filter(isRegion) : targetRegion ? [targetRegion] : []);
/** Issue #234: the spot held from the payment screen's offer; null with no offer or once it has expired (the payment step shows "Offer expired"). */
export const spotHeldOf = (offer: UnpaidOffer | null, nowMs: number): SpotHeld | null =>
  offer && !offer.expired ? { deadlineMs: offer.deadlineMs ?? null, expiresText: offer.expiresText, timed: !!offer.timed, nowMs } : null;
/** Issue #234: "Your market: Scandinavia, Asia and Oceania", or null with no region. */
export const marketLine = (regions: readonly string[]): string | null => { const text = regionListText(regions); return text ? `Your market: ${text}` : null; };

export const JOURNEY_PLAN_SQL = `SELECT s.answers_json, p.playing_level, p.offer_zone, p.target_country, p.profile_json, g.regions_json FROM onboarding_submissions s
  JOIN payment_plans p ON p.submission_id = s.id LEFT JOIN player_goals g ON g.submission_id = s.id
  WHERE s.player_account_id = ? AND s.flow_version = 2 ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1`;

export async function unpaidHome(deps: { database: D1Database; zone: string; now?: () => number }, account: { id: string; name: string },
  profile: { positions: readonly string[]; passports: readonly string[]; passportRegion: "EU" | "Non-EU" | "" }, offer: UnpaidOffer | null = null): Promise<UnpaidHome> {
  const database = deps.database, plan = await database.prepare(JOURNEY_PLAN_SQL).bind(account.id).first<JourneyPlan>().catch(() => null);
  // "Today" in the plan's own time zone (the offer's), else the business one.
  const nowMs = (deps.now ?? Date.now)(), today = todayIn(plan?.offer_zone || deps.zone, nowMs);
  const tier = levelTier(plan?.playing_level), country = targetCountryOf(plan);
  const regions = savedRegions(plan?.regions_json);
  const [videoUrl, windows, recent, results, mapping] = await Promise.all([
    readWelcomeVideoUrl(database),
    listWindows(database).catch(() => []),
    tier ? recentOpportunities(database, addDays(today, -OPPORTUNITY_DAYS)).catch(() => []) : Promise.resolve([]),
    permittedResults(database).catch(() => []),
    countryRegions(database),
  ]);
  // Results (#184, #201): the ticked regions (issue #243: the pack's 8). No regions saved (older plans): the target country's region.
  // No country, or one outside the eight regions: FXP's strongest overall.
  const resultRegions = homeRegions(regions, country ? mapping(country) : null);
  let name = account.name;
  try { const answers = JSON.parse(plan?.answers_json ?? "{}") as { firstName?: string; lastName?: string }; name = applicantName({ firstName: answers.firstName ?? "", lastName: answers.lastName ?? "" }) || name; } catch { /* the account name */ }
  // The player's own record first; an unpaid player often has none yet, so the closer form's lead profile fills the gaps (#194).
  const lead = planProfile(plan?.profile_json);
  const positions = profile.positions.length ? profile.positions : lead.positions, passports = profile.passports.length ? profile.passports : lead.passports;
  const passportRegion = profile.passports.length ? profile.passportRegion : getPassportRegion(passports);
  const countries = eligibleCountries(passports), nationality = lead.nationality || countries.map(item => item.name).join(", ") || null;
  const position = cardPosition(positions);
  const countdown = regionCountdown({ today, rows: windows, regions, mapping, targetCountry: country });
  return {
    videoUrl,
    countdown,
    cv: { name, position: position?.name ?? null, nationality, level: tier ?? (plan?.playing_level?.trim() || null) },
    opportunities: matchOpportunities(recent, { positions, passport: passportRegion, tier }, today, regions, mapping).map(opportunityCard),
    results: pickResults(results, resultRegions, mapping).map(resultCard),
    // Issue #234: the same regions as the results (saved, else the target country's), named for the market line.
    spotHeld: spotHeldOf(offer, nowMs),
    marketLine: marketLine(resultRegions),
    daysToWindow: windowTile(countdown, today),
    program: offer?.packageLabel || null,
    own: { positionCode: position?.code ?? null, nationalityCode: (lead.nationality ? countryCode(lead.nationality) : countries[0]?.code) ?? "", passport: { region: passportRegion, countries } },
  };
}
