import { MAX_PASSPORTS, PASSPORT_OPTIONS, fitPositions, isPositionCode, normalizePassports, passportName, positionProblem, prefillPositions } from "./field-lists";
import type { PositionCode } from "./field-lists";
import { isFreeAgent } from "./players";
import { normalizeYoutubeUrl } from "./shortlist";
import type { SettleCard } from "./shortlist";

/**
 * Issue #702: the Shortlist form, client-safe. One parser (`parseShortlistAnswers`) for the browser (inline errors only) and the server (every save). The answers are stored in D1
 * (`shortlist_forms.answers_json`); the profile fields and the CV link are read live and never part of them.
 */

export const SHORTLIST_FORM_HREF = "/player/shortlist";
/** Issue #769: where the player's unfinished answers save themselves until the first submit. */
export const SHORTLIST_DRAFT_ENDPOINT = "/api/player/shortlist/draft";
export const FREE_AGENT_CLUB = "Free agent";
export const MAX_COUNTRY_PREFERENCES = 10;
const CLUB_MAX = 120, VISAS_MAX = 200, LINK_MAX = 500;

export type ShortlistAnswers = {
  freeAgent: boolean; currentClub: string; contractExpiry: string;
  passports: string[]; noVisa: boolean; visasHeld: string; visaExpiry: string;
  /** Primary first, then up to two secondary (the onboarding position rules). */ positions: PositionCode[];
  availableDate: string; countryPreferences: string[];
  videoHighlight: string; fullMatch: string; transfermarkt: string;
};
export type ShortlistField = keyof ShortlistAnswers;
export const SHORTLIST_FIELDS: readonly ShortlistField[] = [
  "freeAgent", "currentClub", "contractExpiry", "passports", "noVisa", "visasHeld", "visaExpiry", "positions", "availableDate", "countryPreferences", "videoHighlight", "fullMatch", "transfermarkt",
];
export const SHORTLIST_LABEL: Record<ShortlistField, string> = {
  freeAgent: "Free agent", currentClub: "Current club", contractExpiry: "Contract expiry date", passports: "Passports held", noVisa: "I don't hold a visa",
  visasHeld: "Visas held", visaExpiry: "Visa expiry date", positions: "Positions", availableDate: "Available date", countryPreferences: "Country preferences",
  videoHighlight: "Video highlight", fullMatch: "Full match link", transfermarkt: "Transfermarkt link",
};
export type ShortlistErrors = Partial<Record<ShortlistField, string>>;

export const EMPTY_ANSWERS: ShortlistAnswers = {
  freeAgent: false, currentClub: "", contractExpiry: "", passports: [], noVisa: false, visasHeld: "", visaExpiry: "", positions: [], availableDate: "", countryPreferences: [],
  videoHighlight: "", fullMatch: "", transfermarkt: "",
};

/* ---------- Pieces ---------- */

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A real calendar day, YYYY-MM-DD, from 1990 to 2100. */
export function isDay(value: string): boolean {
  if (!DAY.test(value)) return false;
  const year = Number(value.slice(0, 4)), date = new Date(`${value}T00:00:00Z`);
  return year >= 1990 && year <= 2100 && !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
/** "22 Dec 2026" from YYYY-MM-DD (or an ISO time), else the text as it is. */
export function dayText(value: string | null | undefined): string {
  const day = String(value ?? "").slice(0, 10);
  if (!isDay(day)) return String(value ?? "");
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
}
/** A GHL date (epoch milliseconds or ISO text) as YYYY-MM-DD, or "". */
export function ghlDay(value: unknown): string {
  const raw = Array.isArray(value) ? value[0] : value, text = String(raw ?? "").trim();
  if (!text) return "";
  const date = typeof raw === "number" || /^\d{10,}$/.test(text) ? new Date(Number(text)) : DAY.test(text.slice(0, 10)) ? new Date(`${text.slice(0, 10)}T00:00:00Z`) : null;
  const day = date && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : "";
  return isDay(day) ? day : "";
}

/** An https link with no user or password (and no port unless `port`), up to 500 characters, as a URL; else null. */
function httpsUrl(value: string, port = false): URL | null {
  if (!value || value.length > LINK_MAX) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && (port || !url.port) && url.hostname.includes(".") ? url : null;
  } catch { return null; }
}
const TRANSFERMARKT_HOST = /^(?:[a-z0-9-]+\.)*transfermarkt\.(?:[a-z]{2,}|co\.[a-z]{2}|com\.[a-z]{2})$/;
/** A Transfermarkt link (https, host `transfermarkt.<tld>` or a subdomain of it), as typed and trimmed; else null. */
export function transfermarktUrl(value: string): string | null {
  const url = httpsUrl(value.trim());
  return url && TRANSFERMARKT_HOST.test(url.hostname.toLowerCase()) ? value.trim() : null;
}
/** Any https link, an explicit port included (the full match: Dropbox is ideal), as typed and trimmed; else null. */
export const fullMatchUrl = (value: string): string | null => (httpsUrl(value.trim(), true) ? value.trim() : null);

const PASSPORT_CODES = new Set(PASSPORT_OPTIONS.map(option => option.value));
const text = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
/** A date as sent, trimmed and capped (never cut to its first 10 characters): `isDay` then checks all of it, so "2026-12-31garbage" fails. */
const day = (value: unknown) => (typeof value === "string" ? value.trim().slice(0, 20) : "");
const codes = (value: unknown, max: number) => (Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === "string").map(item => item.trim().toUpperCase()).filter(Boolean))].slice(0, max) : []);

/**
 * Any value read as answers, leniently: wrong types become empty, text is trimmed, lists keep strings only. For the stored JSON (a grandfathered row holds GHL answers that may
 * not pass the rules yet) and as the parser's first step. Never throws.
 */
export function shortlistDraft(value: unknown): ShortlistAnswers {
  const input = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  return {
    freeAgent: input.freeAgent === true, currentClub: text(input.currentClub, CLUB_MAX), contractExpiry: day(input.contractExpiry),
    passports: codes(input.passports, MAX_PASSPORTS + 5), noVisa: input.noVisa === true, visasHeld: text(input.visasHeld, VISAS_MAX), visaExpiry: day(input.visaExpiry),
    positions: codes(input.positions, 12).filter(isPositionCode), availableDate: day(input.availableDate), countryPreferences: codes(input.countryPreferences, MAX_COUNTRY_PREFERENCES + 5),
    videoHighlight: text(input.videoHighlight, LINK_MAX), fullMatch: text(input.fullMatch, LINK_MAX), transfermarkt: text(input.transfermarkt, LINK_MAX),
  };
}
/**
 * Issue #769: what a draft keeps of the browser's values: the lenient reading of `shortlistDraft` (text trimmed and capped, half-typed values kept), with the country lists cut to
 * codes the pickers can send. Never a check of a submit.
 */
export function draftAnswers(value: unknown): ShortlistAnswers {
  const answers = shortlistDraft(value), listed = (list: string[]) => list.filter(code => PASSPORT_CODES.has(code));
  return { ...answers, passports: listed(answers.passports), countryPreferences: listed(answers.countryPreferences) };
}
/** The stored JSON as answers; bad JSON reads as empty answers. */
export function storedAnswers(json: string | null | undefined): ShortlistAnswers {
  try { return shortlistDraft(JSON.parse(json ?? "{}")); } catch { return { ...EMPTY_ANSWERS }; }
}

/* ---------- The rules ---------- */

export const SHORTLIST_ERRORS = {
  currentClub: "Enter your current club, or tick Free agent.",
  clubPlaceholder: "Tick Free agent when you have no club.",
  contractExpiry: "Pick the date your contract ends.",
  passports: `Pick 1 to ${MAX_PASSPORTS} passports from the list.`,
  visasHeld: "Enter the visas you hold, or tick I don't hold a visa.",
  visaExpiry: "Pick the date your visa ends.",
  positions: "Pick your primary position.",
  availableDate: "Pick the date you can join a club.",
  countryPreferences: `Pick 1 to ${MAX_COUNTRY_PREFERENCES} countries from the list.`,
  videoHighlight: "Use the link of your highlights video on YouTube.",
  fullMatch: "Use a full https link, for example a Dropbox link.",
  transfermarkt: "Use the link of your Transfermarkt profile (transfermarkt.com or another Transfermarkt site).",
} as const;

/**
 * The server's check of every field, and the browser's inline errors. Free Agent ticked: Current Club and Contract Expiry are not required and not kept, and Current Club is saved
 * as "Free agent". "I don't hold a visa" ticked: Visas Held and Visa Expiry are not required and not kept. The video highlight is stored in the #701 form
 * (`https://www.youtube.com/watch?v=ID`). Issue #819: with `linkLater` (`ShortlistView.linkLater`) it may be left empty; a link that is typed is still checked.
 */
export function parseShortlistAnswers(body: unknown, { linkLater = false }: { linkLater?: boolean } = {}): { ok: true; answers: ShortlistAnswers } | { ok: false; errors: ShortlistErrors } {
  const draft = shortlistDraft(body), errors: ShortlistErrors = {};
  if (!draft.freeAgent) {
    if (!draft.currentClub) errors.currentClub = SHORTLIST_ERRORS.currentClub;
    else if (isFreeAgent(draft.currentClub)) errors.currentClub = SHORTLIST_ERRORS.clubPlaceholder;
    if (!isDay(draft.contractExpiry)) errors.contractExpiry = SHORTLIST_ERRORS.contractExpiry;
  }
  if (!draft.passports.length || draft.passports.length > MAX_PASSPORTS || draft.passports.some(code => !PASSPORT_CODES.has(code))) errors.passports = SHORTLIST_ERRORS.passports;
  if (!draft.noVisa) {
    if (!draft.visasHeld) errors.visasHeld = SHORTLIST_ERRORS.visasHeld;
    if (!isDay(draft.visaExpiry)) errors.visaExpiry = SHORTLIST_ERRORS.visaExpiry;
  }
  const raw = Array.isArray((body as { positions?: unknown } | null)?.positions) ? (body as { positions: unknown[] }).positions : [];
  if (!draft.positions.length) errors.positions = SHORTLIST_ERRORS.positions;
  else if (raw.length !== draft.positions.length) errors.positions = "Pick the positions from the list.";
  else if (positionProblem(draft.positions)) errors.positions = positionProblem(draft.positions);
  if (!isDay(draft.availableDate)) errors.availableDate = SHORTLIST_ERRORS.availableDate;
  if (!draft.countryPreferences.length || draft.countryPreferences.length > MAX_COUNTRY_PREFERENCES || draft.countryPreferences.some(code => !PASSPORT_CODES.has(code))) errors.countryPreferences = SHORTLIST_ERRORS.countryPreferences;
  const video = linkLater && !draft.videoHighlight ? "" : normalizeYoutubeUrl(draft.videoHighlight);
  if (video === null) errors.videoHighlight = SHORTLIST_ERRORS.videoHighlight;
  if (draft.fullMatch && !fullMatchUrl(draft.fullMatch)) errors.fullMatch = SHORTLIST_ERRORS.fullMatch;
  if (draft.transfermarkt && !transfermarktUrl(draft.transfermarkt)) errors.transfermarkt = SHORTLIST_ERRORS.transfermarkt;
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, answers: {
    ...draft,
    currentClub: draft.freeAgent ? FREE_AGENT_CLUB : draft.currentClub, contractExpiry: draft.freeAgent ? "" : draft.contractExpiry,
    visasHeld: draft.noVisa ? "" : draft.visasHeld, visaExpiry: draft.noVisa ? "" : draft.visaExpiry, videoHighlight: video!,
  } };
}

/** The fields a submit of these answers would refuse, in the form's order. */
export function missingFields(answers: ShortlistAnswers, options?: { linkLater?: boolean }): ShortlistField[] {
  const parsed = parseShortlistAnswers(answers, options);
  return parsed.ok ? [] : SHORTLIST_FIELDS.filter(field => parsed.errors[field]);
}

/** The names of the fields that differ (the event log keeps names, never values). No earlier answers: every field with a value. */
export function changedFields(before: ShortlistAnswers | null, after: ShortlistAnswers): ShortlistField[] {
  const base = before ?? EMPTY_ANSWERS;
  return SHORTLIST_FIELDS.filter(field => JSON.stringify(base[field]) !== JSON.stringify(after[field]));
}

/* ---------- The prefill ---------- */

/**
 * Where a form with no saved answers starts. Onboarding first (the plan's positions and passports, and the target country of a plan from before issue #790), then the GHL contact. Raw values: this maps them.
 * `youtube`: the #701 link ("" when none); the GHL video link (`ghl.videoUrl`) and the GHL Full Match Link (`ghl.fullMatch`) are the legacy links an older player gave in GHL.
 */
export type ShortlistSources = {
  club: string; tmUrl: string; youtube: string;
  onboarding: { positions: readonly string[]; passports: readonly string[]; targetCountry: string | null };
  ghl: { positions: unknown; passports: unknown; preferredCountries: unknown; contractExpiry: unknown; visasHeld: unknown; availableDate: unknown; videoUrl?: unknown; fullMatch?: unknown };
};
const linkText = (value: unknown) => String(Array.isArray(value) ? value[0] ?? "" : value ?? "").trim();
/**
 * Pure. Free Agent is ticked for a blank or placeholder club (`isFreeAgent`). Values that do not map (an unknown country, a non-Transfermarkt link) are left out. The video
 * highlight is the #701 link, else the GHL video link when `normalizeYoutubeUrl` takes it; the full match is the GHL Full Match Link when it is an https link.
 */
export function shortlistPrefill(sources: ShortlistSources): ShortlistAnswers {
  const freeAgent = isFreeAgent(sources.club);
  const positions = fitPositions(prefillPositions(sources.onboarding.positions.length ? sources.onboarding.positions : sources.ghl.positions).codes);
  const passports = normalizePassports(sources.onboarding.passports.length ? sources.onboarding.passports : sources.ghl.passports).codes.slice(0, MAX_PASSPORTS);
  const countries = [...new Set([...(sources.onboarding.targetCountry ? [sources.onboarding.targetCountry.toUpperCase()] : []), ...normalizePassports(sources.ghl.preferredCountries).codes])]
    .filter(code => PASSPORT_CODES.has(code)).slice(0, MAX_COUNTRY_PREFERENCES);
  const visas = typeof sources.ghl.visasHeld === "string" ? text(sources.ghl.visasHeld, VISAS_MAX) : Array.isArray(sources.ghl.visasHeld) ? text(sources.ghl.visasHeld.map(String).join(", "), VISAS_MAX) : "";
  return {
    ...EMPTY_ANSWERS, freeAgent, currentClub: freeAgent ? "" : text(sources.club, CLUB_MAX), contractExpiry: freeAgent ? "" : ghlDay(sources.ghl.contractExpiry),
    passports, visasHeld: visas, positions, availableDate: ghlDay(sources.ghl.availableDate), countryPreferences: countries,
    videoHighlight: normalizeYoutubeUrl(sources.youtube) ?? normalizeYoutubeUrl(linkText(sources.ghl.videoUrl)) ?? "", fullMatch: fullMatchUrl(linkText(sources.ghl.fullMatch)) ?? "",
    transfermarkt: transfermarktUrl(sources.tmUrl) ?? "",
  };
}

/* ---------- What the player and the staff see ---------- */

/** The read-only part: the player's profile and the approved CV's portal link ("" when there is none). */
export type ShortlistProfile = { firstName: string; lastName: string; email: string; dateOfBirth: string; whatsapp: string; residence: string; cvUrl: string };
/**
 * `saved`: a stored form exists (a draft or the prefill is not one).
 * Issue #769: `formKey` names what the answers were read for (the account, the contact and the video), sent back with every save. `newVideo` (the player only): the approved video has no
 * link yet although their form is submitted or holds another one, so the video highlight is empty and marked; `previousLink` is that other link ("" when there is none).
 * Issue #819: `linkLater`: the highlights video is not approved yet, so the form can be sent without its link.
 */
export type ShortlistView = {
  profile: ShortlistProfile; answers: ShortlistAnswers; saved: boolean; submittedAt: string | null; grandfatheredAt: string | null; updatedAt: string | null;
  formKey?: string; newVideo?: { previousLink: string }; linkLater?: true;
  /** Issue #769, staff only: the stored form and draft the Edit window opened with, sent back with its save. */
  version?: ShortlistVersion;
};
/** Issue #819: `held`: the player's links were not shown, because the footage waits for funds. */
export type ShortlistVersion = { form: string | null; draft: string | null; held?: true };
/** Issue #824: the old flow's Shortlist step while the form is on: its card, or (`card` null) the line that says when the form opens, when that is known. */
export type ShortlistStepData = { card: ShortlistCardData | null; opens?: string };
/** The form's state on the cards: not stored yet (null) or its two dates. */
export type ShortlistFormState = { submittedAt: string | null; grandfatheredAt: string | null } | null;
/** The form counts for the Shortlist once it was submitted, or when the player was grandfathered. */
export const formCounts = (state: ShortlistFormState) => !!state && (!!state.submittedAt || !!state.grandfatheredAt);

/**
 * Issue #769 (Q16): what the player still owes. Issue #897: `first`: a new-flow plan whose first funds are not confirmed. `second`: a plain Split's second payment (#758), paid on the
 * payment step, with no settle date question. `other`: every other balance: the settle-date question (`settle`), else the agreed date. `checking`: a payment proof is waiting, so
 * nothing is asked. `owing`: the amount left, or null.
 */
export type ShortlistBalance =
  | { kind: "first"; checking: boolean }
  | { kind: "second"; owing: string | null; dueOn: string | null; checking: boolean }
  | { kind: "other"; owing: string | null; agreedOn: string | null; checking: boolean; settle: { card: SettleCard; question: string } | null };
/**
 * The Shortlist card on Home, the video step and the form's page. `linkOnly`: an unsubmitted draft that misses only the YouTube link. `newVideo`: submitted, but the newly approved
 * video has no link. Issue #897: `locked`: the player is not paid in full, so there is no way into the form, submitted or not; `balance` is the card under it (what is left and the
 * next payment step), left out where the page already shows that balance or it is not known.
 */
export type ShortlistCardData = { form: ShortlistFormState; linkOnly?: true; newVideo?: true; locked?: true; /** Issue #793: a completed player: the balance only, no way into the form. */ readOnly?: true; balance?: ShortlistBalance; /** Home already has the button for the payment the balance card names. */ noPay?: true };

export const NEW_VIDEO_LINK = "Add the link of your new video";
/** Issue #819: the help of the video highlight while there is no approved video. */
/** Issue #819: why the admin's Edit answers is closed. */
export const EDIT_AFTER_FUNDS = "You can edit the answers when the player's first payment is confirmed.";
export const LINK_LATER_HELP = "Leave this empty for now. We ask for the link once you approve your highlights video.";
export const SHORTLIST_CARD = {
  continueLine: "Add your YouTube link. Your other answers are saved.", continueAction: "Continue", action: "Open Shortlist form",
  reviewLine: "You are on the Shortlist. We copied your earlier answers: check them and save any change.", edit: "View / Edit", submitted: "Submitted", view: "View Shortlist form",
} as const;
/**
 * Issue #819: what staff see of a player's saved form (`adminShortlistForm`). `none`: it was sent before the first funds were confirmed. `answers`: it was sent under an earlier, funded
 * registration and a newer one waits for funds, so staff see each edit but not every video link. `all`: nothing waits for funds.
 */
export type TeamSees = "none" | "answers" | "all";
const SAVED_LINES: Record<TeamSees, string> = {
  none: "Saved. The team can see your answers once your payment is confirmed.",
  answers: "Saved. The team can see your answers. Video links may stay hidden until your payment is confirmed.",
  all: "Saved. The team can see your answers.",
};
/** What a save says. `teamSees`: the player's save answers it; unknown: no claim about the team. */
export const savedLine = (teamSees?: TeamSees) => (teamSees && SAVED_LINES[teamSees]) ?? "Saved.";
export const SHORTLIST_NOT_OPEN = "The Shortlist form opens once your payment is complete.";

/** Issue #769: the staff lines for a draft (never submitted): what it is, then what a submit of it would refuse. */
export const draftStatusLine = (state: ShortlistFormState) => (state?.grandfatheredAt ? "Draft, not submitted (shortlisted before the form, so not required)" : "Draft, not submitted");
export const draftMissingLine = (missing: readonly ShortlistField[]) => (missing.length ? `Missing: ${missing.map(field => SHORTLIST_LABEL[field]).join(", ")}` : "Nothing missing: waiting for the player to submit");

/** The staff line: "Submitted on 22 Dec 2026", grandfathered, or not submitted. */
export function formStatusLine(state: ShortlistFormState): string {
  if (state?.submittedAt) return `Submitted on ${dayText(state.submittedAt)}`;
  if (state?.grandfatheredAt) return "Not submitted: shortlisted before the form, so not required";
  return "Not submitted";
}

/** Each answer as one line of text, for the summary views. */
export function answerRows(answers: ShortlistAnswers): { field: ShortlistField; label: string; text: string }[] {
  const list = (items: readonly string[]) => items.map(passportName).join(", ");
  const value: Record<ShortlistField, string> = {
    freeAgent: answers.freeAgent ? "Yes" : "No", currentClub: answers.currentClub, contractExpiry: answers.freeAgent ? "" : dayText(answers.contractExpiry),
    passports: list(answers.passports), noVisa: answers.noVisa ? "Yes" : "No", visasHeld: answers.noVisa ? "None" : answers.visasHeld, visaExpiry: answers.noVisa ? "" : dayText(answers.visaExpiry),
    positions: answers.positions.map((code, index) => `${code}${index === 0 ? " (primary)" : ""}`).join(", "), availableDate: dayText(answers.availableDate),
    countryPreferences: list(answers.countryPreferences), videoHighlight: answers.videoHighlight, fullMatch: answers.fullMatch, transfermarkt: answers.transfermarkt,
  };
  return SHORTLIST_FIELDS.filter(field => field !== "freeAgent" && field !== "noVisa" && !(answers.freeAgent && field === "contractExpiry") && !(answers.noVisa && field === "visaExpiry"))
    .map(field => ({ field, label: SHORTLIST_LABEL[field], text: value[field] }));
}

/** Where the bell notice (and issue #764's level link) opens: Player Detail with its Shortlist card open and in view. */
export const shortlistNoticeHref = (contactId: string) => `/players/${encodeURIComponent(contactId)}?open=shortlist#shortlist`;
