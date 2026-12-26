import { TERMS_PATH, TERMS_VERSION, addDays, eurAccountFor, euro, fullPriceMinor, secondDueText, videoDue } from "./payment-plan";
import type { BankDetails } from "./payment-plan";
import { dateOk } from "./onboarding";
import { playerDate } from "./dates";
import { OFFER_END_TIME, countryCode, tierOk } from "./registration";
import { emptyGoalAnswers, moveText, validateGoals } from "./player-goals";
import type { GoalAnswers, PlayerGoals } from "./player-goals";
import { FIX_GROUP_DEFAULT, OPENING_MAX, letterOpening, midSentence, openingText } from "./letter-opening";
import type { OtherLines } from "./letter-opening";
import { LINE_MAX } from "./line-library";
import type { StruggleLine } from "./line-library";
import { OTHER } from "./struggles";
import { pathwaySnapshot } from "./pathway";
import { INCLUDED_EVERY, INCLUDED_TWO_WINDOW, focusParagraphs, guaranteeSection, letterPrograms, pathwaySection, struggleRows } from "./letter-sections";
import type { LetterGuarantee, LetterPathway, StruggleRow } from "./letter-sections";
import type { PathwaySnapshot, PlanPathwayRow } from "./pathway";
import { phoneCountries } from "@fxp/design-system/phone";
import { fullNameOf, letterHeader, nextSteps, parentNameOf, paymentSection, playerTable } from "./letter-header";
import type { LetterHeader, LetterNextSteps, LetterPayment, LetterPlayer, PlanMinors } from "./letter-header";

/**
 * Issue #152, "Acceptance Letter: personalised fields". Pure: the closer's letter fields and their checks, the offer deadline (local date and time in an IANA zone, one UTC instant),
 * the case study choices, the per-package fixed copy and the letter values the welcome-pdf Worker draws (POST /letter). No database, no clock.
 */

/* ---------- Fields and limits (Owner question 7: 200 for rows 6 to 9, 400 for row 10) ---------- */

/** Issue #173: the target and first-move rows are gone. Issue #198: so are the goal dropdown and "In their words" (lib/player-goals.ts has the goal fields and their limits). */
export const LETTER_LIMITS = { playingLevel: 200, playingLevelDetail: 200, pathway: 400 } as const;
/** Issue #334 (3.3, 3.4): the two pre-call letter fields, both optional. Saved in `plan_letter_answers` (migration 0094), never on `payment_plans` (at D1's column limit). */
export const LETTER_ANSWER_LIMITS = { countriesTried: 200, callAnswer: 300 } as const;

/** Routes for case studies (Owner question 6): a controlled list, the same in the picker and on the server. */
export const ROUTES = [
  { value: "north_america_to_oceania", label: "North America to Oceania" },
  { value: "north_america_to_europe", label: "North America to Europe" },
  { value: "europe_to_europe", label: "Within Europe" },
  { value: "oceania_to_europe", label: "Oceania to Europe" },
  { value: "uk_to_europe", label: "UK to Europe" },
  { value: "other", label: "Other route" },
] as const;
export const routeLabel = (value: string) => ROUTES.find(route => route.value === value)?.label ?? value;

/** Row 5 (Owner question 3): the letter's package labels. */
export const LETTER_PACKAGE_LABEL: Record<string, string> = { one_window: "One Window Pathway", two_window: "Two Window Pathway" };

/**
 * Row 10 (Owner question 4): the default "Why this pathway" text. One Window has none until the owner supplies it: the closer writes it. Issue #789: Two Window says "move up"
 * (`two_window_higher`) only when the window 2 level is strictly above window 1.
 */
export const DEFAULT_PATHWAY: Record<string, string> = {
  two_window: "Your goal is two steps, not one. Window one gets you senior minutes. Window two builds on them, with your profile rebuilt from real club feedback in between.",
  two_window_higher: "Your goal is two steps, not one. Window one gets you senior minutes. Window two uses them to move up, with your profile rebuilt from real club feedback in between.",
  one_window: "",
};

/**
 * Issue #224: "What is included" and the guarantee are the pack's copy, word for word (lib/letter-sections.ts): 5.1 Every pathway and 5.2 Added with Two Window, the guarantee of
 * each program the letter speaks for and what an opportunity is. They replace the #152 lists, the guarantee intro and the Brief 9.2 guarantee lines. Frozen in the snapshot.
 */
/**
 * What the closer types for the letter. Strings, like the rest of the setup. Issue #198: the goal is the four fields of Addendum A1 (`GoalAnswers`); `playingLevel` is
 * the tier dropdown; `targetCountry` and the route are suggested from country and passport and confirmed (`routeConfirmed`). `offerExpiresTime` and `offerZone` are not typed any
 * more: the setup sets them from the player's country (23:59 there).
 */
export type LetterAnswers = GoalAnswers & {
  strategyCallOn: string; playingLevel: string; playingLevelDetail: string; pathway: string;
  /**
   * Issue #200: the letter opening (written from the goal and struggle fields until the closer edits it) and, for the "Other, in their words" struggle, the closer's problem
   * line, fix line and fix group ("1", "2" or "3"; empty means 2).
   */
  letterOpening: string; struggleProblemLine: string; struggleFixLine: string; struggleFixGroup: string;
  route: string; targetCountry: string; routeConfirmed: string; caseStudy: string; offerExpiresTime: string; offerZone: string;
  /** Issue #334: "Countries you've already tried" (filled from the pre-call page) and the closer's answer to the player's call question. Optional; blank prints nothing. */
  countriesTried: string; callAnswer: string;
};
export const emptyLetterAnswers = (): LetterAnswers => ({
  ...emptyGoalAnswers(), strategyCallOn: "", playingLevel: "", playingLevelDetail: "", pathway: "", letterOpening: "", struggleProblemLine: "", struggleFixLine: "", struggleFixGroup: "", route: "", targetCountry: "", routeConfirmed: "", caseStudy: "", offerExpiresTime: "", offerZone: "",
  countriesTried: "", callAnswer: "",
});
/** The letter part of the setup as the server stores it. `caseStudy` is resolved later against the library (it needs the database). */
/**
 * Issue #198: `goals` is the checked goal, regions and struggles (saved in `player_goals`). Until the letter sentence (#200), `goal` (the move key, `goal_key`) and `letterGoal`
 * (the move as a line, `letter_goal`) keep the letter's headline working.
 */
export type LetterSetup = {
  goals: PlayerGoals;
  /** Issue #200: the opening the letter prints, the "Other" struggle's lines (null without it) and whether Jaden must review it (an "Other" struggle). */
  opening: string; otherLines: OtherLines | null; needsReview: boolean;
  strategyCallOn: string; goal: string; letterGoal: string; playingLevel: string; playingLevelDetail: string; pathway: string; route: string;
  /** ISO alpha-2 (upper case); it drives the window countdown. `targetLevel` is its name, the letter's "Target for your first move". */
  targetCountry: string; targetLevel: string;
  caseStudy: string; offerExpiresTime: string; offerZone: string; deadlineMs: number;
  /** Issue #334: the two pre-call letter fields, whitespace collapsed ("" when blank). */
  countriesTried: string; callAnswer: string;
};

/* ---------- Time zones and the deadline (row 14) ---------- */

export const TIME_OK = /^([01]\d|2[0-3]):[0-5]\d$/;
/** A real IANA zone name the runtime knows ("UTC" too). */
export function zoneOk(zone: string): boolean {
  if (!zone || zone.length > 64 || !/^[A-Za-z][A-Za-z0-9_+\-/]*$/.test(zone)) return false;
  try { new Intl.DateTimeFormat("en", { timeZone: zone }); return true; } catch { return false; }
}
/** The zones for the picker: the runtime's list, UTC first. */
export function zoneOptions(): { value: string; label: string }[] {
  let zones: string[] = [];
  try { zones = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? []; } catch { zones = []; }
  return ["UTC", ...zones.filter(zone => zone !== "UTC")].map(zone => ({ value: zone, label: zone.replaceAll("_", " ") }));
}
/** "YYYY-MM-DDTHH:MM" of an instant in a zone. */
function localOf(ms: number, zone: string): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(ms)).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}
/**
 * The one instant at which a zone's wall clock reads this local date and time. "gap": the time does not exist there (DST spring forward); "overlap": it happens twice (DST fall back).
 * Works by trying the zone's offsets around that day: every candidate whose wall clock matches is a real instant.
 */
export function zonedInstant(date: string, time: string, zone: string): { ok: true; ms: number } | { ok: false; reason: "invalid" | "gap" | "overlap" } {
  if (!dateOk(date) || !TIME_OK.test(time) || !zoneOk(zone)) return { ok: false, reason: "invalid" };
  const local = Date.parse(`${date}T${time}:00Z`), wanted = `${date}T${time}`;
  const offsets = new Set<number>();
  for (const probe of [local - 36e5 * 36, local - 36e5 * 12, local, local + 36e5 * 12, local + 36e5 * 36]) {
    offsets.add(Date.parse(`${localOf(probe, zone)}:00Z`) - Math.floor(probe / 60_000) * 60_000);
  }
  const hits = [...new Set([...offsets].map(offset => local - offset).filter(ms => localOf(ms, zone) === wanted))];
  if (hits.length === 1) return { ok: true, ms: hits[0] };
  return { ok: false, reason: hits.length ? "overlap" : "gap" };
}
/** "Friday, November 13, 2026" from YYYY-MM-DD: the onboarding date format (owner, 19 Nov 2026, lib/dates.ts) with the weekday. */
export function weekdayDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}
/**
 * Issue #362: how a player reads a time zone: its city, then "time". America/New_York gives "New York time", America/Argentina/Buenos_Aires gives "Buenos Aires time"; UTC gives "UTC time".
 * Never the raw zone name on a player screen.
 */
export function zoneLabel(zone: string): string {
  return `${zoneCity(zone)} time`;
}
/** Issue #595 (R3 4.4): the city of a zone for the payer's link line ("Europe/Lisbon" gives "Lisbon", "America/Argentina/Buenos_Aires" gives "Buenos Aires"); the zone itself when it has no city part ("UTC"). Never the raw zone. */
export function zoneCity(zone: string): string {
  const city = (zone.split("/").pop() ?? zone).replace(/_/g, " ").trim();
  return city || zone;
}
/**
 * Issue #600 (R3 3.3): the words after a time in an email, never a raw zone. The player reads "your time"; a parent or payer reads "{player first name}'s time ({city})", because they may
 * live in another country. Every email builds its time words here (`deadlineText`, the payment link line and the parent's link line).
 */
export const PLAYER_TIME_WORDS = "your time";
export function copyTimeWords(firstName: string, city: string): string {
  const first = firstName.trim().split(/\s+/)[0];
  return `${first ? `${first}'s` : "the player's"} time (${city})`;
}
/**
 * "Tuesday, November 17, 2026, 18:00" in the zone, then "your time" for the player, "{first name}'s time ({city})" for a copy in an email or letter (`firstName` is the player's),
 * (issue #362) "New York time" for a player screen (`zone`), or the zone name for the staff review (`staff`: not an email, so the IANA name stays).
 */
export function deadlineText(ms: number, zone: string, audience: "player" | "copy" | "zone" | "staff", dateText: (iso: string) => string = weekdayDate, firstName = ""): string {
  const [date, time] = localOf(ms, zone).split("T");
  return `${dateText(date)}, ${time} ${audience === "player" ? PLAYER_TIME_WORDS : audience === "zone" ? zoneLabel(zone) : audience === "staff" ? zone : copyTimeWords(firstName, zoneCity(zone))}`;
}

/**
 * Issue #173: emails show the date only; the portal shows the time and a live countdown. The day is the deadline's local day, read one minute before it, so a deadline at the
 * start of a day (old date-only plans) names the day that ended. Issue #361: every date in every email reads DD/MM/YYYY ("17/11/2026").
 */
export const deadlineDateText = (ms: number, zone: string) => playerDate(localOf(ms - 60_000, zone).split("T")[0]);
/** As `timedDeadlineText`, for emails and WhatsApp: the date only. Null for a date-only plan. */
export const timedDeadlineDate = (plan: { offer_deadline_at?: string | null; offer_zone?: string | null }) =>
  plan.offer_deadline_at && plan.offer_zone ? deadlineDateText(Date.parse(plan.offer_deadline_at), plan.offer_zone) : null;

/**
 * The one effective deadline (Offer expiry): the UTC deadline when the plan has one, else (old date-only plans) the end of the expiry date in the business zone, that is the start
 * of the next day there.
 */
export function effectiveDeadlineMs(plan: { offer_expires_on: string; offer_deadline_at?: string | null }, businessZone: string): number {
  if (plan.offer_deadline_at) { const ms = Date.parse(plan.offer_deadline_at); if (Number.isFinite(ms)) return ms; }
  const next = addDays(plan.offer_expires_on, 1);
  for (const time of ["00:00", "01:00", "02:00", "03:00"]) { const found = zonedInstant(next, time, businessZone); if (found.ok) return found.ms; }
  return Date.parse(`${next}T00:00:00Z`);
}
/**
 * Issue #185: the deadline of an offer reopened on the player's request: 23:59 tomorrow in the player's zone, counted from the reopen (`nowMs`), DST-safe through `zonedInstant`.
 * JAY to confirm the rule (23:59 tomorrow, or now + 24 hours): it lives only here. `date` is the local day (YYYY-MM-DD), `ms` the UTC instant.
 */
export function reopenDeadline(nowMs: number, zone: string): { date: string; ms: number } {
  const date = addDays(localOf(nowMs, zone).slice(0, 10), 1);
  const found = zonedInstant(date, OFFER_END_TIME, zone);
  // 23:59 never falls in a clock change in a real zone; should it, the end of that day in UTC is the fallback.
  return { date, ms: found.ok ? found.ms : Date.parse(`${date}T${OFFER_END_TIME}:00Z`) };
}
export const deadlinePassed = (plan: { offer_expires_on: string; offer_deadline_at?: string | null }, businessZone: string, nowMs: number) => nowMs >= effectiveDeadlineMs(plan, businessZone);
/** How a deadline reads on the portal and in reminders: the exact time and zone for a timed offer; null for a date-only plan (the caller keeps the end-of-day wording). */
export const timedDeadlineText = (plan: { offer_deadline_at?: string | null; offer_zone?: string | null }, dateText?: (iso: string) => string) =>
  plan.offer_deadline_at && plan.offer_zone ? deadlineText(Date.parse(plan.offer_deadline_at), plan.offer_zone, "staff", dateText) : null;
/** Issue #362: as `timedDeadlineText`, for the player's screens (Spot held, the payment screen and the wizard): the zone reads "New York time". */
export const playerDeadlineText = (plan: { offer_deadline_at?: string | null; offer_zone?: string | null }, dateText?: (iso: string) => string) =>
  plan.offer_deadline_at && plan.offer_zone ? deadlineText(Date.parse(plan.offer_deadline_at), plan.offer_zone, "zone", dateText) : null;

/* ---------- Validation ---------- */

/** Issue #334: a letter line as saved: trimmed, whitespace (new lines too) collapsed to single spaces. */
export const letterLine = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();
const freeText = (value: string, max: number, label: string): string | undefined => {
  if (!value) return `Enter ${label}.`;
  if (value.length > max) return `Keep this under ${max} characters.`;
  return undefined;
};

/**
 * The letter fields of a setup (Validation): trimmed, rows 4, 6, 8, 9 and 10 required, row 7 confirmed or typed, row 4 not in the future, the deadline one future instant in the
 * confirmed zone, the route from the list. `expiresOn` is the setup's offer expiry date (the local date in the player's zone). The case study is checked later against the library.
 */
/**
 * Issue #200: `lines` is the Line library (the server reads it; the form passes what it shows). The opening is the closer's text as one paragraph, or, when blank, written again
 * from the fields; it must fit the letter (1200 characters). An "Other" struggle needs its problem and fix lines (1 to 200 characters, lower case first, no final full stop).
 */
export function validateLetterSetup(s: LetterAnswers & { expiresOn: string }, today: string, nowMs: number, lines: readonly StruggleLine[] = []): { setup?: LetterSetup; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  if (!dateOk(s.strategyCallOn)) errors.strategyCallOn = "Enter the date of the strategy call.";
  else if (s.strategyCallOn > today) errors.strategyCallOn = "The strategy call date cannot be in the future.";
  const checked = validateGoals(s);
  Object.assign(errors, checked.errors);
  let otherLines: OtherLines | null = null, opening = "";
  if (checked.goals?.struggles.includes(OTHER)) {
    const problemLine = midSentence(s.struggleProblemLine), fixLine = midSentence(s.struggleFixLine), group = s.struggleFixGroup || String(FIX_GROUP_DEFAULT);
    if (!problemLine) errors.struggleProblemLine = "Write the problem line for the player's struggle.";
    else if (problemLine.length > LINE_MAX) errors.struggleProblemLine = `Keep this under ${LINE_MAX} characters.`;
    if (!fixLine) errors.struggleFixLine = "Write the fix line for the player's struggle.";
    else if (fixLine.length > LINE_MAX) errors.struggleFixLine = `Keep this under ${LINE_MAX} characters.`;
    if (!["1", "2", "3"].includes(group)) errors.struggleFixGroup = "Choose group 1, 2 or 3.";
    otherLines = { problemLine, fixLine, fixGroup: Number(group) };
  }
  if (checked.goals) {
    opening = openingText(s.letterOpening) || letterOpening(checked.goals, lines, otherLines);
    if (opening.length > OPENING_MAX) errors.letterOpening = `Keep the letter opening under ${OPENING_MAX} characters.`;
  }
  const pathway = freeText(s.pathway, LETTER_LIMITS.pathway, "why this pathway");
  if (pathway) errors.pathway = pathway;
  if (!tierOk(s.playingLevel)) errors.playingLevel = "Choose the player's current level.";
  if (s.playingLevelDetail.length > LETTER_LIMITS.playingLevelDetail) errors.playingLevelDetail = `Keep this under ${LETTER_LIMITS.playingLevelDetail} characters.`;
  // Issue #334: the pre-call letter fields, one line each (the letter prints them as one paragraph).
  const countriesTried = letterLine(s.countriesTried), callAnswer = letterLine(s.callAnswer);
  if (countriesTried.length > LETTER_ANSWER_LIMITS.countriesTried) errors.countriesTried = `Keep this under ${LETTER_ANSWER_LIMITS.countriesTried} characters.`;
  if (callAnswer.length > LETTER_ANSWER_LIMITS.callAnswer) errors.callAnswer = `Keep this under ${LETTER_ANSWER_LIMITS.callAnswer} characters.`;
  if (!ROUTES.some(route => route.value === s.route)) errors.route = "Choose the player's route.";
  const target = countryCode(s.targetCountry);
  if (!target) errors.targetCountry = "Choose the target country.";
  if (s.routeConfirmed !== "yes") errors.routeConfirmed = "Confirm the route, target country and case study with the player.";
  if (!s.caseStudy) errors.caseStudy = "Choose a case study, or No case study.";
  let deadlineMs = 0;
  if (!zoneOk(s.offerZone)) errors.offerZone = "Choose the player's time zone.";
  else if (!TIME_OK.test(s.offerExpiresTime)) errors.offerExpiresTime = "Enter the time the offer ends, for example 18:00.";
  else if (dateOk(s.expiresOn)) {
    const found = zonedInstant(s.expiresOn, s.offerExpiresTime, s.offerZone);
    if (!found.ok) errors.offerExpiresTime = found.reason === "gap" ? "That time does not exist on that day in this time zone (the clocks change). Choose another time."
      : found.reason === "overlap" ? "That time happens twice on that day in this time zone (the clocks change). Choose another time." : "Enter the time the offer ends, for example 18:00.";
    else if (found.ms <= nowMs) errors.offerExpiresTime = "The offer must end in the future.";
    else deadlineMs = found.ms;
  }
  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    setup: {
      goals: checked.goals!, opening, otherLines, needsReview: !!otherLines, strategyCallOn: s.strategyCallOn, goal: checked.goals!.move, letterGoal: moveText(checked.goals!), playingLevel: s.playingLevel, playingLevelDetail: s.playingLevelDetail,
      targetCountry: target, targetLevel: phoneCountries.find(country => country.iso === target.toLowerCase())?.name ?? target, pathway: s.pathway, route: s.route, caseStudy: s.caseStudy, offerExpiresTime: s.offerExpiresTime, offerZone: s.offerZone, deadlineMs,
      countriesTried, callAnswer,
    },
  };
}

/* ---------- Case study selection (rows 17 and 18) ---------- */

export type CaseStudy = { id: string; route_key: string; package: string; name: string; text: string; url: string; is_default: number };
export const NO_CASE_STUDY = "none";
/** An https address with a host and no credentials (row 18). */
export function httpsOk(value: string): boolean {
  try { const url = new URL(value); return url.protocol === "https:" && !!url.hostname && !url.username && !url.password; } catch { return false; }
}
/**
 * The allowed choices for a route and package, and the preselected one. Stories matching both; else the package default; always "no case study". One match or (no match) a default
 * is preselected; several matches are listed with no pick. Stories without a valid https link are never offered.
 */
export function caseStudyChoices(stories: readonly CaseStudy[], route: string, pkg: string): { choices: (CaseStudy & { match: boolean })[]; preselect: string } {
  const valid = stories.filter(story => httpsOk(story.url) && story.package === pkg);
  const matches = valid.filter(story => story.route_key === route).map(story => ({ ...story, match: true }));
  if (matches.length) return { choices: matches, preselect: matches.length === 1 ? matches[0].id : "" };
  const fallback = valid.find(story => story.is_default === 1);
  return fallback ? { choices: [{ ...fallback, match: false }], preselect: fallback.id } : { choices: [], preselect: NO_CASE_STUDY };
}
/**
 * Issue #334 (3.5, decisions 4 and 12): the case study the form preselects. The player's pre-call story (`storyPicked`) wins when it is the name of one of the choices for the route
 * and package (trimmed, any case); otherwise the server's preselect stays.
 */
export function storyPreselect(choices: readonly { id: string; name: string }[], preselect: string, storyPicked: string | null | undefined): string {
  const story = (storyPicked ?? "").trim().toLowerCase();
  return (story && choices.find(choice => choice.name.trim().toLowerCase() === story)?.id) || preselect;
}
/** The story the server saves on the plan, or null for "no case study"; undefined when the submitted choice is not allowed. */
export function resolveCaseStudy(stories: readonly CaseStudy[], route: string, pkg: string, chosen: string): { name: string; text: string; url: string; match: boolean } | null | undefined {
  if (chosen === NO_CASE_STUDY) return null;
  const story = caseStudyChoices(stories, route, pkg).choices.find(item => item.id === chosen);
  return story ? { name: story.name.trim(), text: story.text.trim(), url: story.url, match: story.match } : undefined;
}

/* ---------- The letter values (the snapshot; welcome-pdf POST /letter) ---------- */

/** One payment of the plan: the amount and when it is due ("now", "due 28 days after we receive your first payment", "by 15/12/2026"; may be empty). */
export type LetterPlanLine = { amount: string; when: string };
/**
 * Issue #178: the chosen plan only. `full`: the full price. `split`: the two amounts from the plan's snapshot, and the pay-in-full line (`save` only when the split costs more).
 * `custom`: each approved amount and date of the Price Book schedule (issue #174, `schedule_json`), no pay-in-full line.
 */
export type LetterPlanShape = { kind: "full" | "split" | "custom"; lines: LetterPlanLine[]; payInFull?: { amount: string; save?: string } };
/**
 * How to pay: the offer currency's bank details (read from the settings at render time), the amount to transfer now. Issue #428 (welcome-pdf 0.8.0): `bank` carries the
 * intermediary bank fields only when they are set, and `note` is the "Paying from elsewhere?" line, only when FXP has a second EUR account; a letter without either is the payload
 * an older Worker accepts.
 */
export type LetterPay = { currency: string; amount: string; bank: BankDetails; note?: string };
/** Issue #428 (decision 3), word for word: under the one EUR account the letter prints when FXP has two. */
export const PAY_ELSEWHERE_LINE = "Paying from elsewhere? See your portal for other bank details.";
/** What the Worker draws: the same shape as `LetterValues` in apps/welcome-pdf/src/types.ts. */
export type LetterValues = {
  issuedOn: string; reference: string; headlineName: string; strategyCallOn: string; packageLabel: string; windows: string;
  goal: string; playingLevel: string; playingLevelDetail: string; pathway: string;
  /** Issue #200: the letter opening (welcome-pdf 0.3.0 and later); left out on a plan saved before it, so the letter keeps the quoted goal. */
  opening?: string;
  /** Issue #334 (welcome-pdf 0.7.0): "Countries you've already tried" and the closer's answer to the call question. Each left out when blank or on a plan without them. */
  countriesTried?: string; callAnswer?: string;
  included: string[]; guaranteeIntro: string; guarantee: string[];
  /**
   * Issue #224 (welcome-pdf 0.4.0): section 2 rows, section 3 (`pathwaySection`; `pathway` stays the closer's "Why this pathway" text), section 4 paragraphs, 5.2 Added with Two
   * Window (then `included` is 5.1 Every pathway) and section 6. Each left out on a snapshot frozen before #224, which still renders.
   */
  struggleRows?: StruggleRow[]; pathwaySection?: LetterPathway; focus?: string[]; includedTwoWindow?: string[]; guaranteeSection?: LetterGuarantee;
  /**
   * Issue #225 (welcome-pdf 0.5.0): the title block, the player table, the parent line, section 7, section 8 and the Player Agreement link. Left out on a snapshot frozen
   * before #225, which keeps the #178 blocks.
   */
  header?: LetterHeader; player?: LetterPlayer; parentName?: string; payment?: LetterPayment; nextSteps?: LetterNextSteps; agreementUrl?: string;
  plan: LetterPlanShape; pay: LetterPay | null; termsUrl: string;
  heldUntil: string;
  caseStudy: { name: string; text: string; url: string; sameRoute: boolean } | null;
};
/**
 * The letter values as frozen in the snapshot: How to pay keeps the currency and the amount only; the bank details are read when the PDF is made (issue #178).
 * Issue #225: `eurFallback` is section 7 and the amount in EUR, frozen with the rest, for a currency whose bank details are gone when the PDF is made. Never sent to the Worker.
 */
export type SnapshotValues = Omit<LetterValues, "pay"> & { pay: { currency: string; amount: string }; eurFallback?: { amount: string; payment: LetterPayment } };
/** The plan as the letter reads it. */
export type LetterPlanRow = {
  reference: string; package: string; windows: string; payment_option: string; bt_price_minor: number; split_first_minor: number | null; split_second_minor: number | null;
  /** Issue #174: the full price (Price Book plans; with no saving) and an approved Custom schedule (JSON of `{ amountMinor, dueOn }[]`). Optional for rows saved before. */
  standard_price_minor?: number; saving_minor?: number; schedule_json?: string | null;
  /** Issue #186: 1 when the player picks the second date in the portal (the letter then says so instead of the 28-day default). */
  second_due_pick_required?: number;
  /** Issue #758: the second date follows the video approval (see `videoDue`). */
  second_due_after_video?: number; video_approved_at?: string | null; country?: string;
  split_due_date: string | null; first_funds_on: string | null; offer_expires_on: string; offer_deadline_at: string | null; offer_zone: string | null;
  strategy_call_on: string | null; letter_goal: string | null; playing_level: string | null; playing_level_detail: string | null; target_level: string | null; first_move: string | null;
  pathway_text: string | null; case_study_choice: string | null; case_study_name: string | null; case_study_text: string | null; case_study_url: string | null; case_study_match: number | null;
  /** Issue #200: the saved letter opening (`player_goals.letter_opening`); NULL or missing on a plan saved before it. */
  letter_opening?: string | null;
  /** Issue #223: the plan's pathway (`plan_pathway`, joined as `pw_*`); NULL or missing on a plan saved before it. */
  pw_commitment?: string | null; pw_proven_spender?: number | null; pw_window1?: string | null; pw_window1_level?: string | null; pw_window1_why?: string | null;
  pw_window2_level?: string | null; pw_window2_why?: string | null; pw_letter_version?: string | null;
  pw_one_window_minor?: number | null; pw_two_window_minor?: number | null;
  /** Issue #334: the plan's pre-call letter fields (`plan_letter_answers`, joined as `la_*`); NULL or missing on a plan without a row. */
  la_countries_tried?: string | null; la_call_answer?: string | null;
};
/** Issue #223: the pathway columns of a plan as a `plan_pathway` row, or null when the plan has none. */
export function pathwayRowOf(plan: LetterPlanRow): PlanPathwayRow | null {
  if (!plan.pw_commitment || !plan.pw_window1 || !plan.pw_letter_version) return null;
  return {
    commitment: plan.pw_commitment, proven_spender: plan.pw_proven_spender ?? 0, window1: plan.pw_window1, window1_level: plan.pw_window1_level ?? "", window1_why: plan.pw_window1_why ?? "",
    window2_level: plan.pw_window2_level ?? "", window2_why: plan.pw_window2_why ?? "", letter_version: plan.pw_letter_version,
    one_window_minor: plan.pw_one_window_minor ?? null, two_window_minor: plan.pw_two_window_minor ?? null,
  };
}
/**
 * The letter snapshot (Letter snapshot): saved on the plan before the first delivery attempt. `personalised` holds the Worker's values with the player's deadline wording; a copy
 * swaps in `pdfCopyHeldUntil`. `plain` is the legacy letter (Fallbacks). Both carry the issue date and the deadline (UTC and zone) used.
 * Issue #178: the PDF's dates read DD/MM/YYYY (`pdfCopyHeldUntil`, the values); `heldUntil` and `copyHeldUntil` keep the email's wording. `termsVersion` is the Terms of Service
 * version the letter's small print points to. A snapshot frozen before #178 has the #152 values (no `plan`): it is sent as it is and the Worker still draws it.
 */
export type LetterSnapshot = {
  issuedOn: string; deadlineAt: string; zone: string; heldUntil: string; copyHeldUntil: string;
  /** Rows 11 and 12 as text (also the plain letter's price line). */
  priceLine: string;
  pdfCopyHeldUntil?: string; termsVersion?: string;
  personalised: SnapshotValues | null;
  /** Issue #223: the Pathway section as saved on the plan (version, staircase, prices, onboard-by date), for #224 to draw. Missing on a plan from before it. */
  pathway?: PathwaySnapshot;
};
/** Has every required new field: else it is a legacy plan and keeps the plain letter. */
export const personalised = (plan: LetterPlanRow) => !!(plan.strategy_call_on && plan.letter_goal?.trim() && plan.playing_level?.trim() && plan.target_level?.trim()
  && plan.pathway_text?.trim() && plan.offer_deadline_at && plan.offer_zone && plan.case_study_choice);
/** The headline's name (issue #178, "[First name], you've been accepted."): the first name, trimmed; Player when blank. */
export const headlineName = (firstName: unknown) => (typeof firstName === "string" && firstName.trim() ? firstName.trim() : "Player");

/** Issue #174: an approved Custom schedule from `schedule_json`, else null. */
export function letterSchedule(json: string | null | undefined): { amountMinor: number; dueOn: string }[] | null {
  if (!json) return null;
  try {
    const value = JSON.parse(json) as unknown;
    return Array.isArray(value) && value.length && value.every(item => item && typeof item.amountMinor === "number" && typeof item.dueOn === "string" && dateOk(item.dueOn)) ? value : null;
  } catch { return null; }
}

/**
 * Issue #178: the chosen plan only. A split reads its amounts from the plan row (the snapshot freezes them); the pay-in-full line is the full price, with the saving only when the
 * split total is above it (on the 50/50 split of the bank transfer price it is not, so no saving shows). The second date in DD/MM/YYYY.
 * Issue #174: the full price is the Price Book's (`fullPriceMinor`: `standard_price_minor` on a plan with no saving), and a Custom schedule is the `custom` kind, one line per
 * instalment with its due date in DD/MM/YYYY ("by 01/12/2026").
 */
export function letterPlan(plan: Pick<LetterPlanRow, "payment_option" | "bt_price_minor" | "split_first_minor" | "split_second_minor" | "split_due_date" | "first_funds_on" | "standard_price_minor" | "saving_minor" | "schedule_json" | "second_due_pick_required" | "second_due_after_video" | "video_approved_at" | "offer_zone" | "country">): LetterPlanShape {
  const schedule = plan.payment_option === "split" ? letterSchedule(plan.schedule_json) : null;
  if (schedule) return { kind: "custom", lines: schedule.map(item => ({ amount: euro(item.amountMinor), when: `by ${playerDate(item.dueOn)}` })) };
  const fullMinor = fullPriceMinor({ bt_price_minor: plan.bt_price_minor, standard_price_minor: plan.standard_price_minor ?? 0, saving_minor: plan.saving_minor ?? 0 });
  if (plan.payment_option !== "split" || !plan.split_first_minor || !plan.split_second_minor) return { kind: "full", lines: [{ amount: euro(plan.bt_price_minor), when: "" }] };
  const second = secondDueText({ splitSecondMinor: plan.split_second_minor, splitDueDate: plan.split_due_date, firstFundsOn: plan.first_funds_on, pickRequired: plan.second_due_pick_required === 1, ...videoDue(plan) }, playerDate);
  const saving = plan.split_first_minor + plan.split_second_minor - fullMinor;
  return {
    kind: "split",
    lines: [{ amount: euro(plan.split_first_minor), when: "now" }, { amount: euro(plan.split_second_minor), when: second.slice(euro(plan.split_second_minor).length).trim() }],
    payInFull: { amount: euro(fullMinor), ...(saving > 0 ? { save: euro(saving) } : {}) },
  };
}

/**
 * Builds the snapshot from the live plan. `issuedOn` (YYYY-MM-DD, business zone) is kept from an earlier snapshot. Row 14 for a date-only plan: the end of the day in the business
 * zone, labelled with that zone, never "your time". `baseUrl` (APP_URL) gives the absolute Terms of Service link.
 */
/**
 * Issue #224: `lines` are the Line library rows of the plan's struggles (`letterLines`: at most 3, library order), `regions` the target regions and `passports` the closer form's
 * passports. They are read when the snapshot is built and frozen with it, so a later library or profile edit never changes a sent letter.
 */
export type SnapshotSources = { lines?: readonly Pick<StruggleLine, "problemLine" | "fixLine">[]; regions?: readonly string[]; passports?: readonly string[]; letter?: LetterSources };
/**
 * Issue #225: what the title block, the player table and sections 7 and 8 read, all at snapshot time and then frozen: the letter number (assigned once), the closer's name, the
 * registration answers and the closer form's profile, the offer currency (`offerCurrencyOf` with the bank details and the locked rates now) with its rates and the day they
 * were taken (YYYY-MM-DD, business zone; null: the issue day).
 */
export type LetterSources = {
  letterRef: string; closerName: string | null; answersJson: string; profileJson: string | null; email: string; country: string;
  currency: string; perEur: Partial<Record<string, string>>; ratesOn: string | null;
  /** Issue #257: the fixed amounts locked on the offer (by currency, then EUR cents); absent or empty for live-rate pricing. */
  fixed?: Partial<Record<string, Record<string, number>>>;
};
/** Issue #225: the plan's payments in EUR cents with the letter's "when" words. */
export function planMinors(plan: Parameters<typeof letterPlan>[0], shape: LetterPlanShape = letterPlan(plan)): PlanMinors {
  const schedule = shape.kind === "custom" ? letterSchedule(plan.schedule_json) : null;
  const minors = schedule ? schedule.map(item => item.amountMinor) : shape.kind === "split" ? [plan.split_first_minor ?? 0, plan.split_second_minor ?? 0] : [plan.bt_price_minor];
  return { kind: shape.kind, lines: minors.map((minor, index) => ({ minor, when: shape.lines[index]?.when ?? "" })) };
}
/** Issue #225: the title block, the player table, the parent line and sections 7 and 8 for the snapshot, or {} when the sources are missing (a caller before #225). */
function packSections(plan: LetterPlanRow, input: { issuedOn: string; baseUrl: string; letter?: LetterSources }, shape: LetterPlanShape, deadlineDay: string, window: string): Partial<SnapshotValues> {
  const source = input.letter;
  if (!source) return {};
  const minors = planMinors(plan, shape), pathway = LETTER_PACKAGE_LABEL[plan.package] ?? plan.package, rateOn = playerDate(source.ratesOn ?? input.issuedOn);
  const eur = paymentSection({ pathway, plan: minors, currency: "EUR", perEur: {}, rateOn, payBy: deadlineDay })!;
  // The offer currency, or EUR when its rate is missing (the payment screen would show EUR too).
  const local = source.currency !== "EUR" ? paymentSection({ pathway, plan: minors, currency: source.currency, perEur: source.perEur, fixed: source.fixed, rateOn, payBy: deadlineDay }) : null;
  const chosen = local ?? eur, parentName = parentNameOf(source.answersJson);
  return {
    header: letterHeader(source.letterRef, fullNameOf(source.answersJson), source.closerName),
    player: playerTable({ answersJson: source.answersJson, profileJson: source.profileJson, email: source.email, country: source.country, issuedOn: input.issuedOn }),
    ...(parentName ? { parentName } : {}),
    payment: chosen.payment, nextSteps: nextSteps(window, deadlineDay), agreementUrl: new URL(AGREEMENT_PATH, input.baseUrl).href,
    pay: { currency: local ? source.currency : "EUR", amount: chosen.amount },
    ...(local ? { eurFallback: { amount: eur.amount, payment: eur.payment } } : {}),
  };
}
/** Issue #225: the player's own agreement page (their letter and the terms version), the Player Agreement link of the small print. */
export const AGREEMENT_PATH = "/player/agreement";
export function buildSnapshot(plan: LetterPlanRow, input: { firstName: unknown; issuedOn: string; businessZone: string; priceLine: string; baseUrl: string } & SnapshotSources): LetterSnapshot {
  const deadlineMs = effectiveDeadlineMs(plan, input.businessZone), timed = !!(plan.offer_deadline_at && plan.offer_zone);
  const zone = timed ? plan.offer_zone! : input.businessZone;
  const heldUntil = timed ? deadlineText(deadlineMs, zone, "player") : `${DATE_ONLY_PREFIX}${weekdayDate(plan.offer_expires_on)} (${zone})`;
  const playerFirst = typeof input.firstName === "string" ? input.firstName : "";
  const copyHeldUntil = timed ? deadlineText(deadlineMs, zone, "copy", weekdayDate, playerFirst) : heldUntil;
  const pdfHeldUntil = timed ? deadlineText(deadlineMs, zone, "player", playerDate) : `${DATE_ONLY_PREFIX}${playerDate(plan.offer_expires_on)} (${zone})`;
  const pdfCopyHeldUntil = timed ? deadlineText(deadlineMs, zone, "copy", playerDate, playerFirst) : pdfHeldUntil;
  const base = { issuedOn: input.issuedOn, deadlineAt: new Date(deadlineMs).toISOString(), zone, heldUntil, copyHeldUntil, priceLine: input.priceLine, pdfCopyHeldUntil, termsVersion: TERMS_VERSION };
  const row = pathwayRowOf(plan), frozen = row ? pathwaySnapshot(row, plan.playing_level ?? "", plan.offer_expires_on) : null, path = frozen ? { pathway: frozen } : {};
  if (!personalised(plan)) return { ...base, ...path, personalised: null };
  const rows = struggleRows(input.lines ?? []), name = headlineName(input.firstName);
  const section = frozen ? pathwaySection(frozen, name, rows[0]?.found ?? "") : null, programs = letterPrograms(frozen?.version ?? null, plan.package);
  const focus = focusParagraphs(input.regions ?? [], input.passports ?? []), guarantee = guaranteeSection(programs);
  const shape = letterPlan(plan);
  const pack = packSections(plan, input, shape, offerDeadlineDay({ deadlineAt: base.deadlineAt, zone, heldUntil }), frozen?.window1.label ?? plan.windows);
  const story = plan.case_study_choice !== NO_CASE_STUDY && plan.case_study_name && plan.case_study_text && plan.case_study_url
    ? { name: plan.case_study_name, text: plan.case_study_text, url: plan.case_study_url, sameRoute: plan.case_study_match === 1 } : null;
  return {
    ...base, ...path,
    personalised: {
      issuedOn: playerDate(input.issuedOn), reference: plan.reference, headlineName: name, strategyCallOn: playerDate(plan.strategy_call_on!),
      packageLabel: LETTER_PACKAGE_LABEL[plan.package] ?? plan.package, windows: plan.windows,
      goal: plan.letter_goal!, playingLevel: plan.playing_level!, playingLevelDetail: plan.playing_level_detail?.trim() ?? "", pathway: plan.pathway_text!,
      // Issue #200: the saved opening, never rebuilt from the Line library here, so a library edit after the save does not change this plan's letter.
      ...(plan.letter_opening?.trim() ? { opening: plan.letter_opening.trim() } : {}),
      // Issue #334: the pre-call letter fields, only when not blank, so a plan without them (and its resends) keeps the same letter.
      ...(letterLine(plan.la_countries_tried) ? { countriesTried: letterLine(plan.la_countries_tried) } : {}), ...(letterLine(plan.la_call_answer) ? { callAnswer: letterLine(plan.la_call_answer) } : {}),
      // Issue #224: sections 2 to 6. `guarantee` and `guaranteeIntro` stay empty: `guaranteeSection` replaces them.
      included: [...INCLUDED_EVERY], includedTwoWindow: programs.includes("two_window") ? [...INCLUDED_TWO_WINDOW] : [], guaranteeIntro: "", guarantee: [],
      ...(guarantee.rows.length ? { guaranteeSection: guarantee } : {}),
      ...(rows.length ? { struggleRows: rows } : {}), ...(section ? { pathwaySection: section } : {}), ...(focus.length ? { focus } : {}),
      // Issue #178, How to pay: the offer currency (EUR: every offer is priced in euros) and the amount due now. The bank details are added at render time.
      plan: shape, pay: { currency: "EUR", amount: shape.lines[0].amount }, termsUrl: new URL(TERMS_PATH, input.baseUrl).href,
      heldUntil: pdfHeldUntil, caseStudy: story,
      // Issue #225: the title block, the player table, sections 7 and 8, and How to pay in the offer currency.
      ...pack,
    },
  };
}
/**
 * Issue #177: the offer deadline's day (YYYY-MM-DD) in the snapshot's zone, for the email summary. A date-only plan's deadline is the start of the next day there, so its day is the
 * one before (the expiry date); a timed offer's is the deadline's own day.
 */
export function offerDeadlineDay(snapshot: Pick<LetterSnapshot, "deadlineAt" | "zone" | "heldUntil">): string {
  const ms = Date.parse(snapshot.deadlineAt), dateOnly = snapshot.heldUntil.startsWith(DATE_ONLY_PREFIX);
  return localOf(dateOnly ? ms - 1 : ms, snapshot.zone).slice(0, 10);
}
/** How a date-only plan's deadline starts ("the end of Monday, November 30, 2026 (Asia/Manila)"). */
const DATE_ONLY_PREFIX = "the end of ";
/**
 * The Worker's values for one recipient: the player reads "your time", a copy (payer, parent) "{first name}'s time ({city})" (issue #600). Issue #178: the bank details of the snapshot's currency come from
 * the settings now; "missing_bank" when there are none (the letter step fails and is retried). Null for a legacy plan (the plain letter). A snapshot frozen before #178 goes as it is.
 */
/**
 * Issue #225: a snapshot with section 7 is the same letter for every reader (section 8 names the day only, never "your time"), so the player's PDF can be stored and attached to
 * the copies. A currency whose bank details are gone falls back to the EUR account with the EUR amounts frozen in the snapshot (`eurFallback`).
 */
/**
 * Issue #428: EUR prints one account only, the player's default by `country` (`eurAccountFor`: SEPA, or SWIFT outside the SEPA zone when FXP has a SWIFT account), with the
 * "Paying from elsewhere?" line when a second account exists. Read now, so a letter made after the switch shows the new account.
 */
export function valuesFor(snapshot: LetterSnapshot, audience: "player" | "copy", banks: Partial<Record<string, BankDetails>>, country = ""): LetterValues | null | "missing_bank" {
  const values = snapshot.personalised;
  if (!values) return null;
  const heldUntil = audience === "player" || values.payment ? values.heldUntil : snapshot.pdfCopyHeldUntil ?? snapshot.copyHeldUntil;
  if (!("plan" in values)) return { ...(values as unknown as LetterValues), heldUntil: audience === "player" ? snapshot.heldUntil : snapshot.copyHeldUntil };
  const { eurFallback, ...rest } = values;
  const fallback = !banks[values.pay.currency] && eurFallback && banks.EUR;
  const sent = fallback ? { ...rest, pay: { currency: "EUR", amount: eurFallback.amount }, payment: eurFallback.payment } : rest;
  const eur = sent.pay.currency === "EUR" ? eurAccountFor(banks, country) : null, bank = eur ? eur.details : banks[sent.pay.currency];
  if (!bank) return "missing_bank";
  const { accountName, bankName, accountNumber, routing, address, intermediaryBank, intermediaryBic } = bank;
  return {
    ...sent, heldUntil,
    pay: {
      ...sent.pay,
      bank: { accountName, bankName, accountNumber, routing: routing ?? "", address: address ?? "", ...(intermediaryBank?.trim() ? { intermediaryBank: intermediaryBank.trim() } : {}), ...(intermediaryBic?.trim() ? { intermediaryBic: intermediaryBic.trim() } : {}) },
      ...(eur?.other ? { note: PAY_ELSEWHERE_LINE } : {}),
    },
  };
}
