import { applicantName } from "@/lib/player-approvals";
import { playerTier } from "@/lib/levels";
import { accountTier } from "./player-tier";
import { getPassportRegion, parsePassportCountries } from "@/lib/passport-region";
import { OPPORTUNITY_DAYS, OPPORTUNITY_LIMIT, matchOpportunities, opportunityCard, regionOpportunities } from "@/lib/opportunities";
import type { OpportunityCard } from "@/lib/opportunities";
import { pickPlayersLikeYou, resultCard } from "@/lib/results";
import type { ResultCard } from "@/lib/results";
import { windowSteps } from "@/lib/letter-sections";
import type { LetterStep } from "@/lib/letter-sections";
import { LETTER_PACKAGE_LABEL } from "@/lib/letter-fields";
import { pathwaySnapshot, targetSentence } from "@/lib/pathway";
import type { PlanPathwayRow } from "@/lib/pathway";
import { isRegion, regionListText } from "@/lib/regions";
import type { Region } from "@/lib/regions";
import { savedRegions } from "@/lib/player-goals";
import { addDays, todayIn } from "@/lib/payment-plan";
import { cardPosition, eligibleCountries, nationalityOf } from "@/lib/player-detail";
import { regionCountdown, windowTile } from "@/lib/window-dates";
import type { WindowMessage } from "@/lib/window-dates";
import { countryRegions, listWindows, permittedResults, recentOpportunities } from "./journey-admin";
import { actorIdOf } from "@/lib/portal-context";
import type { HomeWelcomeVideo } from "@/lib/player-tasks";
import { readWelcomeVideo } from "./welcome-video";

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
/**
 * Issue #362: "What is waiting for you". `market` is the Opportunities card: every live row of the last 90 days in the player's target regions (`count`), the regions named
 * (`regionsText`, null with none) and the newest few as the blurred cards. `likeYou` is "Players like you": 2 or 3 results, or none (the card is hidden). `pathway` is the letter's
 * Window 1 and Window 2 steps and its "Window(s)" line, null on a plan without a pathway.
 */
export type HomeMarket = { count: number; regionsText: string | null; cards: OpportunityCard[] };
/** Issue #789: `target` is the window 2 target sentence on the card itself: only for a Two Window plan with an ideal level, else empty. */
export type HomePathway = { label: string; windows: string; steps: LetterStep[]; target: string };
export type UnpaidHome = { welcomeVideo: HomeWelcomeVideo | null; countdown: WindowMessage; cv: DraftCv; opportunities: OpportunityCard[]; market: HomeMarket; likeYou: ResultCard[]; pathway: HomePathway | null;
  spotHeld: SpotHeld | null; marketLine: string | null; daysToWindow: { days: number; label: string } | null; program: string | null;
  /** Issue #272: the player's own values the portal preview's Me card shows, from the same reads (the position code, the first passport's flag, the passports). */
  own?: { positionCode: string | null; nationalityCode: string; passport: { region: "EU" | "Non-EU" | ""; countries: { code: string; name: string }[] } } };
/** The parts of the payment screen the unpaid Home reads (issue #234): the layout already loads it, so no second read. */
export type UnpaidOffer = { deadlineMs?: number; expiresText: string; expired: boolean; timed?: boolean; packageLabel: string };

/** The plan fields the journey reads. `target_country` and `profile_json` come from the closer form (#194, migration 0044); both are NULL on older plans. */
export type JourneyPlan = { answers_json: string; playing_level: string | null; offer_zone: string | null; target_country: string | null; profile_json: string | null;
  /** Issue #201: the ticked target regions (player_goals, migration 0055), NULL on older plans. Only this column of player_goals is read: never the struggles. */
  regions_json: string | null;
  /** Issue #362: the plan's id (its pathway), the player's country (the "from" of the route) and the letter's "Window(s)" line. */
  submission_id?: string; country?: string | null; windows?: string | null; package?: string | null; offer_expires_on?: string | null };
/** The closer form's lead profile (`profile_json`): passports (comma separated), up to three positions and (issue #231) the registration date of birth. Every part optional; bad JSON reads as empty. Issue #658: a `nationality` stored by an older plan is left in the JSON and never read. */
type PlanProfile = { passports: string[]; positions: string[]; dateOfBirth: string };

/** The player's target country (ISO alpha-2) for the countdown, or null (an older plan): the countdown then uses the "All other leagues" rows. */
export const targetCountryOf = (plan: JourneyPlan | null): string | null => { const code = (plan?.target_country ?? "").trim().toUpperCase(); return /^[A-Z]{2}$/.test(code) ? code : null; };

export function planProfile(json: string | null | undefined): PlanProfile {
  try {
    const value = JSON.parse(json ?? "null") as { passports?: unknown; positions?: unknown; dateOfBirth?: unknown } | null;
    if (!value || typeof value !== "object") return { passports: [], positions: [], dateOfBirth: "" };
    const positions = Array.isArray(value.positions) ? value.positions.filter((item): item is string => typeof item === "string" && !!item.trim()) : [];
    return { passports: parsePassportCountries(value.passports), positions,
      dateOfBirth: typeof value.dateOfBirth === "string" ? value.dateOfBirth.trim() : "" };
  } catch { return { passports: [], positions: [], dateOfBirth: "" }; }
}

/** The regions the results and the market line follow: the saved ones (known keys only), else the target country's region, else none. */
export const homeRegions = (saved: readonly string[], targetRegion: Region | null): Region[] => (saved.length ? saved.filter(isRegion) : targetRegion ? [targetRegion] : []);
/** Issue #234: the spot held from the payment screen's offer; null with no offer or once it has expired (the payment step shows "Offer expired"). */
export const spotHeldOf = (offer: UnpaidOffer | null, nowMs: number): SpotHeld | null =>
  offer && !offer.expired ? { deadlineMs: offer.deadlineMs ?? null, expiresText: offer.expiresText, timed: !!offer.timed, nowMs } : null;
/**
 * Issue #362: the "Your pathway" card from the plan's pathway (`plan_pathway`), in the letter's words (`windowSteps`, the same function the letter uses), with the letter's
 * "Window(s)" line. Null without a pathway (a plan saved before #223).
 */
export function homePathway(row: PlanPathwayRow | null, plan: Pick<JourneyPlan, "playing_level" | "windows" | "package" | "offer_expires_on"> | null): HomePathway | null {
  if (!row || !plan) return null;
  const path = pathwaySnapshot(row, plan.playing_level ?? "", plan.offer_expires_on ?? "");
  return { label: LETTER_PACKAGE_LABEL[plan.package ?? ""] ?? "Your pathway", windows: plan.windows ?? "", steps: windowSteps(path),
    target: plan.package === "two_window" ? targetSentence(path.window2.level) : "" };
}
/** Issue #234: "Your market: Scandinavia, Asia and Oceania", or null with no region. */
export const marketLine = (regions: readonly string[]): string | null => { const text = regionListText(regions); return text ? `Your market: ${text}` : null; };

export const JOURNEY_PLAN_SQL = `SELECT s.answers_json, p.playing_level, p.offer_zone, p.target_country, p.profile_json, g.regions_json,
  s.id AS submission_id, p.country, p.windows, p.package, p.offer_expires_on FROM onboarding_submissions s
  JOIN payment_plans p ON p.submission_id = s.id LEFT JOIN player_goals g ON g.submission_id = s.id
  WHERE s.player_account_id = ? AND s.flow_version = 2 ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1`;

export async function unpaidHome(deps: { database: D1Database; zone: string; now?: () => number }, account: { id: string; name: string; actorId?: string },
  profile: { positions: readonly string[]; passports: readonly string[]; passportRegion: "EU" | "Non-EU" | "" }, offer: UnpaidOffer | null = null): Promise<UnpaidHome> {
  const database = deps.database, plan = await database.prepare(JOURNEY_PLAN_SQL).bind(account.id).first<JourneyPlan>().catch(() => null);
  // "Today" in the plan's own time zone (the offer's), else the business one.
  const nowMs = (deps.now ?? Date.now)(), today = todayIn(plan?.offer_zone || deps.zone, nowMs);
  // Issue #635: matching uses the GHL tier first (the level an admin sets), then the plan's. Issue #777: the card shows the plan's only; the admin's level is internal.
  const tier = await accountTier(database, account.id, plan?.playing_level), country = targetCountryOf(plan);
  const regions = savedRegions(plan?.regions_json);
  // Issue #362: the Opportunities card counts the target regions' rows whatever the tier, so the rows are read for every player (the profile match still needs a tier).
  const [welcomeVideo, windows, recent, results, mapping, pathwayRow] = await Promise.all([
    readWelcomeVideo(database, actorIdOf(account)),
    listWindows(database).catch(() => []),
    recentOpportunities(database, addDays(today, -OPPORTUNITY_DAYS)).catch(() => []),
    permittedResults(database).catch(() => []),
    countryRegions(database),
    plan?.submission_id ? database.prepare("SELECT * FROM plan_pathway WHERE submission_id = ?").bind(plan.submission_id).first<PlanPathwayRow>().catch(() => null) : Promise.resolve(null),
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
  const countries = eligibleCountries(passports), nationality = nationalityOf(passports);
  const position = cardPosition(positions);
  const countdown = regionCountdown({ today, rows: windows, regions, mapping, targetCountry: country });
  const inMarket = regionOpportunities(recent, resultRegions, today, mapping);
  return {
    welcomeVideo,
    countdown,
    cv: { name, position: position?.name ?? null, nationality: nationality?.name ?? null, level: playerTier(null, plan?.playing_level) ?? (plan?.playing_level?.trim() || null) },
    opportunities: matchOpportunities(recent, { positions, passport: passportRegion, tier }, today, regions, mapping).map(opportunityCard),
    market: { count: inMarket.length, regionsText: regionListText(resultRegions), cards: inMarket.slice(0, OPPORTUNITY_LIMIT).map(opportunityCard) },
    likeYou: pickPlayersLikeYou(results, { from: plan?.country ? mapping(plan.country) : null, to: resultRegions, tier }).map(resultCard),
    pathway: homePathway(pathwayRow, plan),
    // Issue #234: the same regions as the results (saved, else the target country's), named for the market line.
    spotHeld: spotHeldOf(offer, nowMs),
    marketLine: marketLine(resultRegions),
    daysToWindow: windowTile(countdown, today),
    program: offer?.packageLabel || null,
    own: { positionCode: position?.code ?? null, nationalityCode: nationality?.code ?? "", passport: { region: passportRegion, countries } },
  };
}
