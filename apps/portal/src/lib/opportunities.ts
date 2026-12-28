import { z } from "zod";
import { levelField } from "./level-field";
import type { LevelTier } from "./levels";
import { levelBlock } from "./levels";
import type { LevelBlock } from "./levels";
import { addDays, countryName } from "./payment-plan";
import { positionCode, positionName } from "./player-detail";
import { isRegion, regionOf } from "./regions";
import { normalizePositions } from "./field-lists";
import type { RegionMapping } from "./regions";
import { CONTACT_TEAM_LABEL } from "./shortlist";
import { MIGRATED_LOCKS } from "./migrated-access";
import type { MigratedLockReason } from "./migrated-access";

/**
 * The Opportunities log (issue #179): what FXP players were offered recently, entered by an admin. Pure: shared by the admin page, the API, the unpaid Home and the tests.
 * A row has no club name. Issue #489: it may hold an optional salary text, which only a live player's card shows (`liveOpportunityCard`); the unpaid Home's card
 * (`opportunityCard`), the alert emails and the partner views never carry it. Issue #482: optional Perks and Requirements texts, also shown only on a live player's card,
 * and the staff-only source bank row (`bank_id`), which never leaves the staff API.
 */
export const OPPORTUNITY_KINDS = [{ value: "trial", label: "Trial" }, { value: "signing", label: "Direct signing" }] as const;
export type OpportunityKind = typeof OPPORTUNITY_KINDS[number]["value"];
export const PASSPORT_REQUIREMENTS = [{ value: "any", label: "Any passport" }, { value: "eu", label: "EU passport" }, { value: "non_eu", label: "Non-EU passport" }] as const;
export type PassportRequirement = typeof PASSPORT_REQUIREMENTS[number]["value"];
/** The days an opportunity stays "recent": the one window for the unpaid Home's match and its Opportunities card (issue #362: 90 days, R2; was 60). */
export const OPPORTUNITY_DAYS = 90;
/** Issue #764: the level field's name on the forms, the staff table and the player's card. */
export const MINIMUM_LEVEL_LABEL = "Minimum level";
export const MINIMUM_LEVEL_HELP = "Players at this level or higher qualify. College or academy counts as Entry Semi Pro.";
/** The most opportunities the unpaid Home shows. */
export const OPPORTUNITY_LIMIT = 3;
/** The label above the cards: shared with FXP players, never "your opportunities". */
export const OPPORTUNITIES_LABEL = "Recent opportunities shared with FXP players.";

export type Opportunity = {
  id: string; country: string; levelTier: string; position: string; kind: OpportunityKind; opportunityOn: string; passport: PassportRequirement; archived: boolean;
};

/**
 * The player's side of the match. Every part may be missing: no tier or no position matches nothing; an unknown passport matches only "any" rows. Issue #277: positions are
 * read through the shared list (lib/field-lists.ts), so "CB (3/4)", "Centre back" and "CB/LB" match; an answer that does not map matches nothing.
 */
export type OpportunityPlayer = { positions: readonly string[]; passport: "EU" | "Non-EU" | "" | null; tier: LevelTier | null };

/**
 * The matching rule (issue #179): not archived, dated in the last `OPPORTUNITY_DAYS` days (today included, nothing in the future), the position is one of the player's,
 * the player's level is the row's minimum or higher (`levelBlock`, issue #764), and the passport requirement is "any" or the player's passport type. Newest first (id tiebreak), every match.
 */
export function filterOpportunities(rows: readonly Opportunity[], player: OpportunityPlayer, today: string): Opportunity[] {
  const positions = new Set<string>(normalizePositions(player.positions).codes);
  const passport = player.passport === "EU" ? "eu" : player.passport === "Non-EU" ? "non_eu" : null, from = addDays(today, -OPPORTUNITY_DAYS);
  return rows
    .filter(row => !row.archived && row.opportunityOn >= from && row.opportunityOn <= today && positions.has(row.position) && !levelBlock(player.tier, row.levelTier)
      && (row.passport === "any" || row.passport === passport))
    .sort((a, b) => b.opportunityOn.localeCompare(a.opportunityOn) || a.id.localeCompare(b.id));
}

/**
 * Issue #202: rows (newest first) whose country's region is one of the player's ticked regions first, the rest after, each group keeping its order.
 * A country with no region goes in the second group. No regions: the order is unchanged.
 */
export function rankByRegions(rows: readonly Opportunity[], regions: readonly string[], mapping: RegionMapping = regionOf): Opportunity[] {
  const wanted = new Set(regions.filter(isRegion));
  if (!wanted.size) return [...rows];
  const inRegion = (row: Opportunity) => { const region = mapping(row.country); return region !== null && wanted.has(region); };
  return [...rows.filter(inRegion), ...rows.filter(row => !inRegion(row))];
}

/** What the unpaid Home shows: filter, then region first (#202), then at most 3. The groups are ranked before the cut, so an older region row still shows. */
export function matchOpportunities(rows: readonly Opportunity[], player: OpportunityPlayer, today: string, regions: readonly string[] = [],
  mapping: RegionMapping = regionOf): Opportunity[] {
  return rankByRegions(filterOpportunities(rows, player, today), regions, mapping).slice(0, OPPORTUNITY_LIMIT);
}

/**
 * Issue #362: the unpaid Home's Opportunities card counts every live row of the last `OPPORTUNITY_DAYS` days (today included, nothing in the future) whose country is in one of the
 * player's target regions (no regions: every row), newest first. Not the profile match: the card says what FXP players were offered in the market the player wants.
 */
export function regionOpportunities(rows: readonly Opportunity[], regions: readonly string[], today: string, mapping: RegionMapping = regionOf): Opportunity[] {
  const wanted = new Set(regions.filter(isRegion)), from = addDays(today, -OPPORTUNITY_DAYS);
  return rows
    .filter(row => !row.archived && row.opportunityOn >= from && row.opportunityOn <= today && (!wanted.size || (() => { const region = mapping(row.country); return region !== null && wanted.has(region); })()))
    .sort((a, b) => b.opportunityOn.localeCompare(a.opportunityOn) || a.id.localeCompare(b.id));
}
/** "23 opportunities in Nordics and Baltics in the last 90 days" (`regionsText` from `regionListText`; null: no "in" part). */
export const opportunitiesLine = (count: number, regionsText: string | null) =>
  `${count} ${count === 1 ? "opportunity" : "opportunities"}${regionsText ? ` in ${regionsText}` : ""} in the last ${OPPORTUNITY_DAYS} days`;
/** Issue #362: the words on each blurred opportunity card the unpaid Home's Opportunities card opens. */
export const REQUEST_LOCKED = "Complete onboarding to request";

/** What a player's card shows: country, level, position, trial or signing, and month. Nothing else leaves the server. */
export type OpportunityCard = { id: string; country: string; level: string; position: string; kind: string; month: string };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const opportunityCard = (row: Opportunity): OpportunityCard => ({
  id: row.id, country: countryName(row.country), level: row.levelTier, position: positionName(row.position),
  kind: row.kind === "trial" ? "Trial" : "Signing", month: `${MONTHS[Number(row.opportunityOn.slice(5, 7)) - 1]} ${row.opportunityOn.slice(0, 4)}`,
});

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Issue #231: the most positions one opportunity names. */
export const OPPORTUNITY_POSITIONS_MAX = 4;
/** Issue #231: the longest division and timing texts. */
export const OPPORTUNITY_TEXT_MAX = 40;
/** Words that mark a club name, which the division field must never hold (issue #231). A hint, not a full check: the admin form says so too. */
const CLUB_WORDS = /\b(fc|cf|sc|ac|afc|club|united|city|athletic|sporting|real|dynamo|dinamo|inter|calcio|ik|if|bk|fk|sk|tsv|vfb|vfl|sv)\b/i;
export const looksLikeClub = (text: string) => CLUB_WORDS.test(text);
const optionalText = (what: string) => z.string().trim().max(OPPORTUNITY_TEXT_MAX, `Keep the ${what} to ${OPPORTUNITY_TEXT_MAX} characters.`).nullish().transform(value => value || null);
/** Issue #489: the longest salary text. The column's CHECK holds the same limit (migration 0101). */
export const OPPORTUNITY_SALARY_MAX = 40;
/** Issue #482: the longest Perks and Requirements texts (the bank's caps; the columns' CHECKs hold the same limits, migration 0103). */
export const OPPORTUNITY_PERKS_MAX = 120;
export const OPPORTUNITY_REQUIREMENTS_MAX = 200;
const longText = (what: string, max: number) => z.string().trim().max(max, `Keep the ${what} to ${max} characters.`).nullish().transform(value => value || null);
/** Issue #489: the 409 when staff change the salary of a row that has a request. */
export const SALARY_LOCKED = "The salary cannot be changed after a request.";
/** Issue #489: the form's help under Salary. */
export const SALARY_HELP = "Shown to live players on the card. It cannot be changed once a player has requested the role.";
/** Issue #489: the live card's salary line. */
export const salaryLine = (salary: string) => `Salary: ${salary}`;
/** Issue #489: the request tick on the live card; the API's refusal without it quotes the same words. */
export const REQUEST_TICK = "I believe I meet the requirements";
const optionalAge = z.union([z.number(), z.string()]).nullish().transform((value, context) => {
  if (value === null || value === undefined || value === "") return null;
  const age = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(age) || age < 10 || age > 60) { context.addIssue({ code: "custom", message: "Enter an age from 10 to 60, in whole years." }); return z.NEVER; }
  return age;
});
/**
 * The admin form's body (create and edit). Archive is its own PATCH `{ archived }`, open or close its own PATCH `{ status }`.
 * Issue #231: one or more positions (the first is also stored as the old single position), and the optional division (never a club name), age range and timing.
 * Issue #815: `storedLevel` is the level of the record being edited or published, so a stored College or academy is accepted unchanged (`levelField`).
 */
export const opportunitySchemaFor = (storedLevel?: string | null) => z.strictObject({
  country: z.string().trim().regex(/^[A-Za-z]{2}$/, "Choose the country.").transform(value => value.toUpperCase()),
  levelTier: levelField("Choose the minimum level.", storedLevel),
  positions: z.array(z.string().refine(value => positionCode(value) === value, "Choose the position."), { message: "Choose at least one position." })
    .min(1, "Choose at least one position.").max(OPPORTUNITY_POSITIONS_MAX, `Choose at most ${OPPORTUNITY_POSITIONS_MAX} positions.`).transform(values => [...new Set(values)]),
  kind: z.enum(["trial", "signing"], { message: "Choose trial or direct signing." }),
  opportunityOn: z.string().regex(DAY, "Enter the opportunity date.").refine(value => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), "Enter the opportunity date."),
  passport: z.enum(["any", "eu", "non_eu"], { message: "Choose the passport requirement." }),
  division: optionalText("league or division").refine(value => !value || !looksLikeClub(value), "Enter the league or division, never a club name."),
  ageMin: optionalAge, ageMax: optionalAge,
  timing: optionalText("timing"),
  /** Issue #489: optional; trimmed, blank is null, at most 40 characters. Locked once the row has a request (the PATCH refuses a change). */
  salary: z.string().trim().max(OPPORTUNITY_SALARY_MAX, `Keep the salary to ${OPPORTUNITY_SALARY_MAX} characters.`).nullish().transform(value => value || null),
  /** Issue #482: optional; trimmed, blank is null. Shown only on a live player's card. */
  perks: longText("perks", OPPORTUNITY_PERKS_MAX),
  requirements: longText("requirements", OPPORTUNITY_REQUIREMENTS_MAX),
}).refine(value => value.ageMin === null || value.ageMax === null || value.ageMin <= value.ageMax, { message: "The minimum age must not be above the maximum age.", path: ["ageMax"] });
/** The body of a new row: the seven tiers only. */
export const opportunitySchema = opportunitySchemaFor();
export type OpportunityInput = z.infer<typeof opportunitySchema>;

/**
 * The staff form's draft: every field as the inputs hold it (text). Shared by the Opportunities log, the partner Publish and, issue #482, the Opportunity Bank's
 * "Publish to players" (`components/opportunity-form.tsx`). `opportunityBody` turns it into the schema's body.
 */
export type OpportunityDraft = {
  country: string; levelTier: string; positions: string[]; kind: string; opportunityOn: string; passport: string; division: string; ageMin: string; ageMax: string; timing: string;
  salary: string; perks: string; requirements: string;
};
export const blankOpportunityDraft = (): OpportunityDraft => ({
  country: "", levelTier: "", positions: [], kind: "trial", opportunityOn: "", passport: "any", division: "", ageMin: "", ageMax: "", timing: "", salary: "", perks: "", requirements: "",
});
export const opportunityBody = (draft: OpportunityDraft) => ({
  ...draft, ageMin: draft.ageMin.trim() || null, ageMax: draft.ageMax.trim() || null, division: draft.division.trim() || null, timing: draft.timing.trim() || null,
  salary: draft.salary.trim() || null, perks: draft.perks.trim() || null, requirements: draft.requirements.trim() || null,
});

/* ---------- Issue #231: live opportunities for live players (Premium Directions screen 10) ---------- */

export type OpportunityStatus = "open" | "closed";
/**
 * A log row with the live fields (migration 0065). `positions` is never empty: an older row has its single position. Issue #489: `salary` (migration 0101).
 * Issue #482: `perks` and `requirements` (migration 0103).
 */
export type LiveOpportunity = Opportunity & {
  status: OpportunityStatus; division: string | null; positions: string[]; ageMin: number | null; ageMax: number | null; timing: string | null; salary: string | null;
  perks: string | null; requirements: string | null;
};
/** The positions of a stored row: the JSON list when it holds known codes, else the old single position. */
export function storedPositions(json: string | null | undefined, position: string): string[] {
  try {
    const value = JSON.parse(json ?? "null") as unknown;
    const codes = Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && positionCode(item) === item) : [];
    if (codes.length) return [...new Set(codes)];
  } catch { /* the single position */ }
  return [position];
}

/** The player's side of the fit: the #179 player and the age in whole years (null: unknown, from the registration date of birth). */
export type FitPlayer = OpportunityPlayer & { age: number | null };
const playerPassport = (passport: FitPlayer["passport"]) => (passport === "EU" ? "eu" : passport === "Non-EU" ? "non_eu" : null);
/**
 * Fits (Senior Developer decision 3): a position of the row is one of the player's, the passport is OK, the age is inside the range and the player's level is the row's
 * minimum or higher (issue #764).
 * Passport: "any" fits everyone; "eu" (EU only) fits an EU passport; "non_eu" (Non EU ok: the club can take a non-EU player) fits any known passport. An unknown passport fits only "any".
 * Age: no range fits everyone; with a range, an unknown age never fits (decision 2).
 */
export function fitsOpportunity(row: LiveOpportunity, player: FitPlayer): boolean {
  return !levelBlock(player.tier, row.levelTier) && fitsProfile(row, player);
}
/**
 * Issue #764: what the player is told about their level, only when the level is the one thing keeping them out. A role that also fails on position, passport or age carries
 * no hint, so roles that do not fit tell nothing about the level. The card and the request's answer both read it.
 */
export function levelHint(row: LiveOpportunity, player: FitPlayer): LevelBlock | null {
  return fitsProfile(row, player) ? levelBlock(player.tier, row.levelTier) : null;
}
/** The position and passport part of the fit (issue #793: the locked roles preview has no age rule). */
export function fitsPositionAndPassport(row: Pick<LiveOpportunity, "positions" | "passport">, player: OpportunityPlayer): boolean {
  const positions = new Set<string>(normalizePositions(player.positions).codes);
  if (!row.positions.some(code => positions.has(code))) return false;
  const passport = playerPassport(player.passport);
  return row.passport === "eu" ? passport === "eu" : row.passport === "non_eu" ? passport !== null : true;
}
/** The fit without the level: position, passport and age. */
function fitsProfile(row: LiveOpportunity, player: FitPlayer): boolean {
  if (!fitsPositionAndPassport(row, player)) return false;
  if (row.ageMin === null && row.ageMax === null) return true;
  if (player.age === null) return false;
  return (row.ageMin === null || player.age >= row.ageMin) && (row.ageMax === null || player.age <= row.ageMax);
}
/** Strong fit: it fits and its country is in one of the player's target regions (the #239 mapping). */
export function strongFit(row: LiveOpportunity, player: FitPlayer, regions: readonly string[], mapping: RegionMapping = regionOf): boolean {
  if (!fitsOpportunity(row, player)) return false;
  const region = mapping(row.country);
  return region !== null && regions.filter(isRegion).includes(region);
}

/** The open rows the player page lists: open and not archived, #202 region ranking over newest first (id tiebreak). */
export function openOpportunities(rows: readonly LiveOpportunity[], regions: readonly string[] = [], mapping: RegionMapping = regionOf): LiveOpportunity[] {
  const open = rows.filter(row => row.status === "open" && !row.archived).sort((a, b) => b.opportunityOn.localeCompare(a.opportunityOn) || a.id.localeCompare(b.id));
  return rankByRegions(open, regions, mapping) as LiveOpportunity[];
}
/** Home's "New opportunities that fit you" (decision 4): open rows that fit and that the player has not requested. */
export function newFitCount(rows: readonly LiveOpportunity[], player: FitPlayer, requested: ReadonlySet<string>): number {
  return openOpportunities(rows).filter(row => !requested.has(row.id) && fitsOpportunity(row, player)).length;
}

export const PASSPORT_CHIP: Record<PassportRequirement, string> = { eu: "EU only", non_eu: "Non EU ok", any: "Any passport" };
export const KIND_LABEL: Record<OpportunityKind, string> = { trial: "Trial", signing: "Direct signing" };
/** "Age 19 to 24", "Age 19+", "Age up to 24"; null without a range. */
export function ageChip(min: number | null, max: number | null): string | null {
  if (min !== null && max !== null) return min === max ? `Age ${min}` : `Age ${min} to ${max}`;
  if (min !== null) return `Age ${min}+`;
  return max !== null ? `Age up to ${max}` : null;
}
/** "Winger or striker": the position names joined by "or", the first capitalised. */
export function positionsText(codes: readonly string[]): string {
  return codes.map(positionName).map((name, index) => (index ? name.toLowerCase() : name)).join(" or ");
}

/** Request statuses (decision 5). */
export const REQUEST_STATUSES = ["requested", "sent_to_club", "not_a_fit", "closed"] as const;
export type RequestStatus = typeof REQUEST_STATUSES[number];
export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = { requested: "Requested", sent_to_club: "Sent to club", not_a_fit: "Not a fit", closed: "Closed" };
/** What an admin can set: every status but Requested. */
export const ADMIN_REQUEST_STATUSES = ["sent_to_club", "not_a_fit", "closed"] as const;
export type AdminRequestStatus = typeof ADMIN_REQUEST_STATUSES[number];
export const isAdminRequestStatus = (value: unknown): value is AdminRequestStatus => (ADMIN_REQUEST_STATUSES as readonly unknown[]).includes(value);
/** Issue #862: the staff link to one request: the Player requests tab with its preview open. */
export const requestAdminHref = (requestId: string) => `/opportunities?tab=requests&request=${encodeURIComponent(requestId)}`;
/* Issue #862: what the server answers when staff cannot set a status, and the page shows as it is. */
export const REQUEST_CLOSED_REFUSAL = "This request is closed, so its status cannot change.";
export const REQUEST_COMPLETED_REFUSAL = "This player's membership is completed, so the request cannot be sent to a club. Renew the player first.";
export const REQUEST_ARCHIVED_REFUSAL = "This opportunity is archived, so the request cannot be sent to the club.";
export const REQUEST_CHANGED_REFUSAL = "Someone else changed this request. Nothing was saved. Check its status and try again.";
export const REQUEST_NOTE_REPEATED = "This request is already Not a fit. Your note was not saved.";
export const REQUEST_NOTE_ANONYMISED = "This player's data was removed, so a note cannot be saved. Clear the note to set Not a fit.";
/** Issue #862: the longest staff-only note of a Not a fit. The column's CHECK holds the same limit (migration 0144). */
export const REQUEST_NOTE_MAX = 500;
/** The player's bell line for a status change. */
export const REQUEST_NOTICE_TITLE: Record<AdminRequestStatus, string> = {
  sent_to_club: "Your opportunity request was sent to the club", not_a_fit: "Your opportunity request was not a fit", closed: "Your opportunity request was closed",
};
/** "Not a fit" requests since the last unpause that pause a player's requests (decision 6). */
export const MISMATCH_PAUSE_AT = 3;
export const AUTO_PAUSE_REASON = `${MISMATCH_PAUSE_AT} requests were marked Not a fit.`;
export const PAUSE_NOTICE_TITLE = "Your opportunity requests are paused";
export const UNPAUSE_NOTICE_TITLE = "You can request opportunities again";
/* Issue #264: the request lock's words (client-safe: the staff review and the player pages share them). */
export const PAYMENT_HREF = "/player/payment";
/** The player's line, the same on the Opportunities page, on Home and in the API's 409. `title` is "Second payment" or "Instalment 3 of 4". */
export const overdueLockMessage = (title: string) => `Your ${title.charAt(0).toLowerCase()}${title.slice(1)} is overdue, so new requests are locked. Pay it to request again.`;
/** The staff line on /approvals/<id> and the player record. */
export const STAFF_LOCK_LINE = "Requests locked: payment overdue";
/**
 * Issue #598 (R3.1 spec 4.7, decision D2: reverses the 25 Nov decision of #264): a new-flow split or Custom plan with payment 1 in is not fully paid, so requests, matching and Sent to
 * club wait for the last payment. The player's line says why in plain words and links to the payment screen.
 */
export const PLAN_NOT_PAID_TITLE = "Plan not fully paid";
export const PLAN_NOT_PAID_MESSAGE = "Your plan is not fully paid yet. We start presenting you to clubs, and you can request opportunities, once your program is fully paid.";
export const STAFF_PLAN_NOT_PAID_LINE = "Requests locked: plan not fully paid";
export const STAFF_PLAN_NOT_PAID_BODY = "The first payment is in but the plan is not fully paid. Under the Program Terms, club outreach starts only after full payment, so requests, matching and Sent to club wait until the last payment is recorded.";
/** The 409 when staff move a request to Sent to club, or match an opportunity to a player, for a player whose plan is not fully paid. */
export const CLUB_OUTREACH_UNPAID_REFUSAL = "Club outreach is locked: the plan is not fully paid. Try again once the last payment is recorded.";
/**
 * Issue #599 (R3.1 spec 4.8, decision D5): 28 days after a payment's due date unpaid, the program pauses fully. A plan-level pause that keeps requests locked, refuses matching and shows
 * to staff; it is computed from the due date, so recording the balance lifts it. Nothing ends automatically: the team sends the written notice.
 */
export const PROGRAM_PAUSE_DAYS = 28;
export const PROGRAM_PAUSED_TITLE = "Program paused";
export const PROGRAM_PAUSED_MESSAGE = "Your program is paused because a payment is more than 28 days overdue. Pay the balance and it starts again.";
export const STAFF_PROGRAM_PAUSED_LINE = "Program paused: payment 28 days overdue";
export const STAFF_PROGRAM_PAUSED_BODY = "A payment is 28 days overdue, so the whole program is paused and requests and matching are refused. Send the written end notice; the program can end 7 days after it. Nothing ends automatically, and recording the balance in full lifts the pause.";
/** The link under the lock's line, per reason (issue #276 adds the onboarding lock): to the payment page, or to Home's readiness score. */
/** Issue #297: the balance lock links to the payment page (new flow) or to the player's messages with the team (old flow, no payment page). */
/** Issue #502: the migrated player's four reasons link to the messages (membership) or to the CV and video steps. */
export const LOCK_ACTION: Record<"payment_overdue" | "onboarding_overdue" | "balance_outstanding" | "plan_not_paid" | "program_paused" | MigratedLockReason, string> = {
  payment_overdue: "Go to payment", onboarding_overdue: "Finish onboarding", balance_outstanding: "Go to payment", plan_not_paid: "Go to payment", program_paused: "Go to payment",
  membership_paused: MIGRATED_LOCKS.membership_paused.action, membership_completed: MIGRATED_LOCKS.membership_completed.action,
  level_missing: MIGRATED_LOCKS.level_missing.action, cv_missing: MIGRATED_LOCKS.cv_missing.action, video_missing: MIGRATED_LOCKS.video_missing.action,
};
/** The link's words for a lock: the balance lock's old-flow link opens the messages. */
export const lockActionLabel = (lock: { reason: keyof typeof LOCK_ACTION; href: string }) => lock.reason === "balance_outstanding" && lock.href !== PAYMENT_HREF ? CONTACT_TEAM_LABEL : LOCK_ACTION[lock.reason];
/** Issue #502: the title of the Opportunities alert when more than one reason locks Apply. */
export const LOCKED_TITLE = "Apply is locked";
export const MISMATCH_NOTICE = "Only request roles you meet. Repeated mismatches pause your requests.";
export const pausedLine = (reason: string | null) => `Your requests are paused${reason ? `: ${reason.replace(/\.$/, "")}` : ""}. Contact the FXP team to talk it through.`;

/**
 * What a player's live card shows (decision 7). Never a club name: the row has none. Issue #489: the salary text when staff set one, else null.
 * Issue #482: `facts`, the labelled Perks and Requirements lines when staff set them (never pay: the row has none).
 */
export type LiveOpportunityCard = {
  id: string; title: string; detail: string; salary: string | null; chips: string[]; facts: { label: string; text: string }[]; fits: boolean; strong: boolean;
  /** Issue #764: set when the level is the only thing keeping the player out (`levelHint`; never the level itself). */ levelBlock: LevelBlock | null;
  /** The player's request status for this row, or null. */ request: RequestStatus | null;
  /** Issue #593 (spec 7.1): the team matched this opportunity to the player; the card is tagged "Matched for you". */ matched: boolean;
};
export function liveOpportunityCard(row: LiveOpportunity, player: FitPlayer, regions: readonly string[], mapping: RegionMapping, request: RequestStatus | null, matched = false): LiveOpportunityCard {
  return {
    id: row.id, title: [countryName(row.country), row.division].filter(Boolean).join(" · "),
    detail: [positionsText(row.positions), KIND_LABEL[row.kind], row.timing].filter(Boolean).join(" · "), salary: row.salary ?? null,
    chips: [ageChip(row.ageMin, row.ageMax), PASSPORT_CHIP[row.passport], `${MINIMUM_LEVEL_LABEL}: ${row.levelTier}`].filter((chip): chip is string => !!chip),
    facts: opportunityFacts(row),
    fits: fitsOpportunity(row, player), strong: strongFit(row, player, regions, mapping), levelBlock: levelHint(row, player), request, matched,
  };
}

/** Issue #482: the live card's labelled lines, Perks then Requirements, each only when set. */
export function opportunityFacts(row: Pick<LiveOpportunity, "perks" | "requirements">): { label: string; text: string }[] {
  const facts: { label: string; text: string }[] = [];
  if (row.perks) facts.push({ label: "Perks", text: row.perks });
  if (row.requirements) facts.push({ label: "Requirements", text: row.requirements });
  return facts;
}
