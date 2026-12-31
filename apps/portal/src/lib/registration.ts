import { phoneCountries } from "@fxp/design-system/phone";
import { COUNTRY_ZONES } from "./country-zones";
import { isEuPassportCountry, parsePassportCountries } from "./passport-region";
import { customValue, customValues } from "./players";
import { levelOptions, tierChoiceOk, tierOf } from "./levels";
import { MAX_PASSPORTS, fitPositions, normalizePassport, normalizePassports, prefillPositions } from "./field-lists";
import type { GhlContact, GhlField } from "./players";
import { DEFAULT_PATHWAY, routeLabel } from "./letter-fields";
import { settlementCurrency } from "./payment-plan";
import { RECEIVABLE_CURRENCIES } from "./fx";
import { plusOneCountry } from "./area-codes";
import { goalPrefill, regionNames, unmatchedPurpose } from "./player-goals";
import { PARENT_NAME_MAX, emailOk } from "./onboarding";
import { PASSPORT_COUNTRIES_FIELD_ID, RESIDENCE_FIELD_ID, fieldsFor, slotsOf } from "./prefill-sources";
import type { GoalPrefill } from "./player-goals";
import { allRegionsText } from "./regions";
import type { RegionMapping } from "./regions";

/**
 * Issue #173: the prefilled registration (Brief 5.1, 5.2, 5.5 to 5.8). Pure: no database, no clock, no React. The lead prefill from a GHL contact, the time zone of a country,
 * the expiry presets (every offer ends at 23:59 in the player's country), the under-18 rule, the VAT question, the goal and level dropdowns, the route
 * suggestion and the automatic "Why this pathway". The setup form, the API and the tests share it.
 */

/* ---------- Time zone from the country (5.5) ---------- */

/** Countries with several zones use their earliest one: the zone where the day, and so the offer, ends first. Mainland zones (owner to confirm). */
export const MULTI_ZONE: Readonly<Record<string, string>> = {
  US: "America/New_York", CA: "America/St_Johns", AU: "Australia/Sydney", BR: "America/Sao_Paulo", MX: "America/Cancun", RU: "Asia/Kamchatka",
};
const EXTRA_ZONE: Readonly<Record<string, string>> = { XK: "Europe/Belgrade", UA: "Europe/Kyiv" };
/** The player's time zone from the country (ISO alpha-2, any case). UTC for a country the zone table does not know. */
export const countryZone = (country: string): string => {
  const iso = country.trim().toUpperCase();
  return MULTI_ZONE[iso] ?? EXTRA_ZONE[iso] ?? COUNTRY_ZONES[iso] ?? "UTC";
};
/** Every offer ends at this local time in the player's country. */
export const OFFER_END_TIME = "23:59";

/* ---------- Expiry presets (5.6) ---------- */

export const EXPIRY_PRESETS = [
  { value: "48h", label: "48 hours", hours: 48 }, { value: "72h", label: "72 hours", hours: 72 }, { value: "7d", label: "7 days", hours: 168 }, { value: "custom", label: "Custom date", hours: 0 },
] as const;
export type ExpiryPreset = typeof EXPIRY_PRESETS[number]["value"];
export const isExpiryPreset = (value: string): value is ExpiryPreset => EXPIRY_PRESETS.some(item => item.value === value);
/** The local date in `zone` of an instant, YYYY-MM-DD. */
export const dateIn = (zone: string, ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
/** The expiry date for a preset: the day in the player's zone that is 48 h, 72 h or 7 days from now. The offer ends at 23:59 that day. Undefined for a custom date. */
export function presetExpiryDate(preset: string, nowMs: number, zone: string): string | undefined {
  const found = EXPIRY_PRESETS.find(item => item.value === preset);
  return found && found.hours ? dateIn(zone, nowMs + found.hours * 3_600_000) : undefined;
}

/* ---------- Currency (5.6; converted at the Airwallex rate, issue #175) ---------- */

/** Issue #175: the currencies FXP can receive (lib/fx). */
const CURRENCY_CODES = RECEIVABLE_CURRENCIES;
export const OFFER_CURRENCIES = CURRENCY_CODES.map(code => ({ value: code, label: code }));
/** The currency the dropdown starts on: the player's country's local account currency, else EUR. */
export const defaultCurrency = (country: string) => (country ? settlementCurrency(country) : "EUR");
export const currencyOk = (value: string) => (CURRENCY_CODES as readonly string[]).includes(value);

/* ---------- VAT question (5.6) ---------- */

export const VAT_QUESTION = "Is the player's permanent home address in the EU?";
export const VAT_OPTIONS = [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }, { value: "not_sure", label: "Not sure" }] as const;
export const vatOk = (value: string) => VAT_OPTIONS.some(item => item.value === value);

/* ---------- Age and payer (5.2) ---------- */

/** Whole years between a YYYY-MM-DD date of birth and `today` (YYYY-MM-DD). Undefined when the date is not a real date. */
export function ageOn(dateOfBirth: string, today: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth) || Number.isNaN(Date.parse(`${dateOfBirth}T00:00:00Z`))) return undefined;
  const [y, m, d] = dateOfBirth.split("-").map(Number), [ty, tm, td] = today.split("-").map(Number);
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
}
export const isMinor = (dateOfBirth: string, today: string) => { const age = ageOn(dateOfBirth, today); return age !== undefined && age < 18; };
export const PAYER_KINDS = [{ value: "parent", label: "Parent" }, { value: "other", label: "Someone else" }] as const;

/* ---------- Level (5.7) ---------- */

// Issue #198: the goal dropdown and "In their words" are gone; the goal, target regions and struggles are in lib/player-goals.ts.

export { LEVEL_TIERS, levelTier, tierOf, tierOk } from "./levels";
export type { LevelTier } from "./levels";
export const LEVEL_OPTIONS = levelOptions();
/* ---------- Route (5.7) ---------- */

const NORTH_AMERICA = ["US", "CA", "MX"], OCEANIA = ["AU", "NZ"], UK = ["GB"];
const EUROPE = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE", "NO", "IS", "CH", "LI"];
/** A country name or code from GHL to its ISO alpha-2 code (upper case), or "". Issue #334: the one parser in lib/field-lists.ts (`normalizePassport`). */
export const countryCode = (name: string): string => normalizePassport(name) ?? "";
/** The route suggested from the player's country and passports; the closer confirms it. An EU passport opens Europe; North America without one goes to Oceania. */
export function suggestRoute(country: string, passports: string): string {
  const iso = country.trim().toUpperCase(), euPassport = parsePassportCountries(passports).some(isEuPassportCountry);
  if (NORTH_AMERICA.includes(iso)) return euPassport ? "north_america_to_europe" : "north_america_to_oceania";
  if (UK.includes(iso)) return "uk_to_europe";
  if (OCEANIA.includes(iso)) return euPassport ? "oceania_to_europe" : "other";
  if (EUROPE.includes(iso)) return "europe_to_europe";
  return iso ? "other" : "";
}

/* ---------- Why this pathway (5.7) ---------- */

/**
 * "Why this pathway", written from the program, the route and every ticked target region by name (issue #790; the longest text, all ten, is within the field's 400 characters).
 * The closer can edit it afterwards. `higher`: window 2 is strictly above window 1 (issue #789).
 */
export function pathwayText(pkg: string, route: string, regions: readonly string[], higher = false): string {
  const base = DEFAULT_PATHWAY[higher && pkg === "two_window" ? "two_window_higher" : pkg] || (pkg === "one_window" ? "One focused push in the next transfer window, aimed at the clubs that fit your level and your goal." : "");
  if (!base) return "";
  const target = allRegionsText(regions);
  const routeLine = route && route !== "other" ? `Your route is ${routeLabel(route)}${target ? `, starting with ${target}` : ""}.` : target ? `We start with ${target}.` : "";
  return [base, routeLine].filter(Boolean).join(" ");
}

/** Only for a closer form open during the release of issue #790: its generated ending names the target country, so the ticked regions take that place. Any other text stays as typed. */
export const withRegionsForCountry = (text: string, country: string, regions: readonly string[]): string =>
  ["starting with", "We start with"].reduce((result, lead) => result.replace(`${lead} ${country}.`, () => `${lead} ${allRegionsText(regions)}.`), text);

/** Issue #789: an edited "Why this pathway" keeps the closer's words, but its written "to move up" goes when window 2 is no longer above window 1. */
export const withoutMoveUp = (text: string) => text.replace("Window two uses them to move up", "Window two builds on them");

/* ---------- Lead search and prefill (5.1) ---------- */

/** A WhatsApp number typed in the lead search: 6 to 15 digits, with an optional + and spaces or dashes. Returns the digits (with + when typed), else undefined. */
export function phoneQuery(text: string): string | undefined {
  const trimmed = text.trim();
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) return undefined;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 6 && digits.length <= 15 ? `${trimmed.startsWith("+") ? "+" : ""}${digits}` : undefined;
}
export const LEAD_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** What a picked lead prefills. All of it stays editable. Never anything else about the contact. */
export type LeadPrefill = {
  id: string; firstName: string; lastName: string; email: string; phoneCountry: string; whatsappNational: string; country: string;
  /** Issue #907: where `country` came from, for its tag; "" when it is blank. Optional, so an older response still reads. */
  countrySource?: CountrySource | "";
  passports: string; positions: string; level: string; levelDetail: string; dateOfBirth: string;
  /** Issue #198: the goal, target regions and struggles, each from its own GHL field (form strings; empty when the lead has none). */
  goals: GoalPrefill;
  /**
   * Issue #277: `positions` holds the position codes ("ST, RW") and `passports` the ISO codes ("IT, US") the lead's GHL answers map to; the answers that do not map are
   * listed here, as GHL has them, for the closer to fix with the player (shown as a warning under the picker).
   */
  unmapped: { positions: string[]; passports: string[]; purposes?: string[]; regions?: string[]; parentEmail?: string[]; parentPhone?: string[] };
  /**
   * Issue #455 PR 2 (decision 8): the parent payer's details from Parent Name, Parent Email and Parent Phone Number only, never the player's own fields. They fill the payer
   * fields only when a parent pays, and only fields that are empty and never edited (`parentPayerFill` in lib/lead-prefill.ts). Empty strings where GHL has nothing valid.
   */
  parent?: ParentPrefill;
  /**
   * Issue #334 (PRD section 3): the pre-call answers. `strategyCallOn` is the call day when it is a real date, today or earlier (else ""); `countriesTried` fills the letter field;
   * `callQuestion` is shown to the closer only (never stored, never on the letter); `storyPicked` preselects the case study of that name. Optional, so an older response still reads.
   */
  strategyCallOn?: string; countriesTried?: string; callQuestion?: string; storyPicked?: string;
  /**
   * Issue #686: the player's GHL address on one line ("12 Rizal Street, 1200 Makati"), shown as a hint in the closer's Billing details. Never filled or saved from here: the invoice
   * screen reads the address from GHL itself. Optional, so an older response still reads.
   */
  billingHint?: string;
};
/** Issue #334: the GHL fields read by ID before any name. Issue #455: they live in `prefill-sources.ts` with every other source; exported here as before. */
export { PASSPORT_COUNTRIES_FIELD_ID, RESIDENCE_FIELD_ID };
const text = (value: unknown) => (Array.isArray(value) ? value.map(String).join(", ") : String(value ?? "")).trim();
/** Issue #334: free text from the pre-call page, whitespace collapsed, within `max` characters (0: in full). */
const oneLine = (value: unknown, max = 0) => { const line = text(value).replace(/\s+/g, " "); return max ? line.slice(0, max) : line; };
const SHARED_CODE_COUNTRY: Readonly<Record<string, string>> = { "+1": "us", "+44": "gb", "+7": "ru", "+39": "it", "+358": "fi", "+61": "au", "+212": "ma", "+262": "re", "+590": "gp", "+599": "cw", "+47": "no" };
/** The phone as country and national number: the longest dialling code that starts it. */
export function splitPhone(phone: string): { phoneCountry: string; whatsappNational: string } {
  const e164 = phone.replace(/[^\d+]/g, "");
  if (!e164.startsWith("+")) return { phoneCountry: "", whatsappNational: e164 };
  const match = [...phoneCountries].sort((a, b) => b.code.length - a.code.length).find(country => e164.startsWith(country.code));
  if (!match) return { phoneCountry: "", whatsappNational: e164.slice(1) };
  // A shared dialling code (+1, +44, +7…) reads as its main country; the closer changes it when needed.
  return { phoneCountry: SHARED_CODE_COUNTRY[match.code] ?? match.iso, whatsappNational: e164.slice(match.code.length) };
}
/**
 * Issue #455 (open question 4): the WhatsApp number from WhatsApp Number (a PHONE field) before the standard phone. A WhatsApp Number without a known dialling code gives way to
 * a standard phone that has one; with nothing else it is still used as typed.
 */
export function leadWhatsapp(whatsappNumber: string, standardPhone: string): { phoneCountry: string; whatsappNational: string } {
  const fromWhatsapp = splitPhone(whatsappNumber), fromPhone = splitPhone(standardPhone);
  if (fromWhatsapp.phoneCountry) return fromWhatsapp;
  if (fromPhone.whatsappNational) return fromPhone;
  return fromWhatsapp;
}
/** Issue #907: what a lead's country was read from: their residence answer or their phone's country code. */
export type CountrySource = "application" | "phone";
/**
 * Issue #907: the lead's country (ISO, upper case) and its source: the residence answer when it names a country, else the country code of the phone the form shows, else blank for
 * the closer to pick. GHL's standard Country is never read: it is mostly the location's default. A shared code reads as its main country (`splitPhone`), +1 by its area code.
 */
export function leadCountry(residence: string, phone: { phoneCountry: string; whatsappNational: string }): { country: string; countrySource: CountrySource | "" } {
  const answered = countryCode(residence);
  if (answered) return { country: answered, countrySource: "application" };
  if (!phone.whatsappNational) return { country: "", countrySource: "" };
  const dialled = phone.phoneCountry === "us" ? plusOneCountry(phone.whatsappNational) : phone.phoneCountry.toUpperCase();
  return { country: dialled, countrySource: dialled ? "phone" : "" };
}
/** Issue #455 PR 2: the parent payer's fields as the closer form holds them. */
export type ParentPrefill = { payerName: string; payerEmail: string; payerPhoneCountry: string; payerWhatsappNational: string };
/**
 * Issue #455 PR 2 (decision 8): the parent payer from Parent Name (trimmed, within 240), Parent Email (trimmed, lower case, a valid address) and Parent Phone Number (E.164 split
 * into country and national number; a number without a known dialling code is not used). A value that fails its rule is left empty and comes back in `invalid` as GHL has it,
 * for the hint (never filled, never saved, never logged). `defs` are the location's fields per slot (`fieldsFor`).
 */
export function parentPrefill(contact: GhlContact, defs: { parentName: readonly GhlField[]; parentEmail: readonly GhlField[]; parentPhone?: readonly GhlField[] }): { values: ParentPrefill; invalid: { email: string[]; phone: string[] } } {
  const name = text(customValue(contact, defs.parentName)).replace(/\s+/g, " ").slice(0, PARENT_NAME_MAX);
  const rawEmail = text(customValue(contact, defs.parentEmail)), email = rawEmail.toLowerCase();
  const rawPhone = defs.parentPhone ? text(customValue(contact, defs.parentPhone)) : "", phone = splitPhone(rawPhone);
  const phoneOk = !!phone.phoneCountry && phone.whatsappNational.length >= 4;
  return {
    values: { payerName: name, payerEmail: emailOk(email) ? email : "", payerPhoneCountry: phoneOk ? phone.phoneCountry : "", payerWhatsappNational: phoneOk ? phone.whatsappNational : "" },
    invalid: { email: rawEmail && !emailOk(email) ? [rawEmail.slice(0, 254)] : [], phone: rawPhone && !phoneOk ? [rawPhone.slice(0, 40)] : [] },
  };
}
/** A GHL date of birth (ISO text or epoch ms) as YYYY-MM-DD, else "". */
export function birthDate(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) return new Date(value).toISOString().slice(0, 10);
  const raw = String(value ?? "").trim(), iso = raw.match(/^(\d{4}-\d{2}-\d{2})/)?.[1];
  return iso && !Number.isNaN(Date.parse(`${iso}T00:00:00Z`)) ? iso : "";
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const realDate = (year: number, month: number, day: number) => {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : "";
};
/**
 * Issue #334 (3.1, decisions 5 and 11): the pre-call "Call Day" as the strategy call date, YYYY-MM-DD, or "" to keep today. ISO dates and day-month-year text ("Tuesday 2 December
 * 2026", "2 Dec 2026", also "December 2, 2026") read; a date without a year takes the year that makes it today or earlier. Only a real date, today or earlier (`today`, the
 * business day), fills; a weekday alone, a future date or anything else gives "".
 */
export function callDayDate(value: unknown, today: string): string {
  let found = "";
  if (typeof value === "number" && Number.isFinite(value)) found = new Date(value).toISOString().slice(0, 10);
  const raw = typeof value === "number" ? "" : text(value).toLowerCase();
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) found = realDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  else if (raw) {
    const words = raw.replace(/(\d+)(st|nd|rd|th)\b/g, "$1").replace(/[^a-z0-9]+/g, " ").trim().split(" ");
    const monthAt = words.findIndex(word => word.length >= 3 && MONTHS.some(month => word.startsWith(month) && month.startsWith(word.slice(0, 3))));
    const month = monthAt >= 0 ? MONTHS.indexOf(words[monthAt].slice(0, 3)) + 1 : 0;
    const numbers = words.map((word, index) => ({ word, index })).filter(item => /^\d{1,4}$/.test(item.word));
    const day = numbers.find(item => item.word.length <= 2 && Number(item.word) >= 1 && Number(item.word) <= 31 && Math.abs(item.index - monthAt) === 1);
    const year = numbers.find(item => item.word.length === 4);
    if (month && day) {
      const todayYear = Number(today.slice(0, 4));
      if (year) found = realDate(Number(year.word), month, Number(day.word));
      else { found = realDate(todayYear, month, Number(day.word)); if (found > today) found = realDate(todayYear - 1, month, Number(day.word)); }
    }
  }
  return found && found <= today ? found : "";
}
/**
 * The prefill from a GHL contact and the location's field list. Fields the location does not have stay empty (the closer types them).
 * Issue #199: `activeStruggles` (the active Line library keys) limits the struggles filled; without it every known struggle may be filled.
 * Issue #334: `options.today` (the business day) checks the call day; `options.regions` maps the preferred countries to regions (the admin's overrides, else `regionOf`).
 */
export function leadPrefill(contact: GhlContact, fields: readonly GhlField[], activeStruggles?: readonly string[], options: { today?: string; regions?: RegionMapping } = {}): LeadPrefill {
  // Issue #455: every GHL name comes from the one table (`prefill-sources.ts`), by ID first where #334 confirmed one.
  const defs = fieldsFor(fields, slotsOf("closer"));
  // Issue #277: known answers become list values; the rest are returned as unmapped, never typed into the form. "Winger" and "Full back" fill both sides (`prefillPositions`).
  const mapped = prefillPositions([...customValues(contact, defs.primaryPosition), ...customValues(contact, defs.secondaryPosition), ...customValues(contact, defs.positions)]);
  const passports = normalizePassports(customValues(contact, defs.passports));
  const level = text(customValue(contact, defs.level)).slice(0, 200);
  // Issue #455: Goal Move, Goal Purpose, Target Regions and Struggles are not GHL fields (`REMOVED_READS`); the move, purposes and regions come from their real sources.
  const goals = goalPrefill({ legacyGoal: customValue(contact, defs.legacyGoal), nextMovePurpose: customValue(contact, defs.nextMovePurpose),
    countriesPreferred: customValues(contact, defs.preferredCountries), preferredRegion: customValue(contact, defs.preferredRegion) }, activeStruggles, options.regions);
  const parent = parentPrefill(contact, defs);
  // Issue #815: an application that reads as College or academy picks no tile (it is not offered); its words fill the level detail when there is no playing history.
  const read = tierOf(level), tier = tierChoiceOk(read) ? read : "", phone = leadWhatsapp(text(customValue(contact, defs.whatsapp)), contact.phone ?? "");
  // Issue #334 (3.2, decision 2): the pre-call playing history fills the level detail in full; the closer shortens it to 200 before sending.
  const history = oneLine(customValue(contact, defs.playingInfo), PREFILL_TEXT_MAX);
  return {
    id: contact.id, firstName: (contact.firstName ?? "").trim(), lastName: (contact.lastName ?? "").trim(), email: (contact.email ?? "").trim().toLowerCase(), ...phone,
    ...leadCountry(text(customValue(contact, defs.country)), phone),
    passports: passports.codes.slice(0, MAX_PASSPORTS).join(", "), positions: fitPositions(mapped.codes).join(", "),
    level: tier, levelDetail: history || (tier || !level ? "" : level), dateOfBirth: birthDate(contact.dateOfBirth), goals,
    // Issue #455: a Next Move Purpose that names no option fills nothing; its raw text comes back only as a hint (never in a patch, never saved).
    unmapped: { positions: mapped.unknown, passports: passports.unknown, purposes: unmatchedPurpose(customValue(contact, defs.nextMovePurpose)),
      regions: regionNames(customValue(contact, defs.preferredRegion), options.regions).unknown, parentEmail: parent.invalid.email, parentPhone: parent.invalid.phone },
    parent: parent.values,
    strategyCallOn: options.today ? callDayDate(customValue(contact, defs.callDay), options.today) : "",
    countriesTried: oneLine(customValue(contact, defs.countriesTried), PREFILL_TEXT_MAX),
    callQuestion: oneLine(customValue(contact, defs.callQuestion), CALL_QUESTION_MAX), storyPicked: oneLine(customValue(contact, defs.storyPicked), 200),
    billingHint: addressLine(contact),
  };
}
/** Issue #686: the contact's standard address on one line, the given parts only. */
function addressLine(contact: GhlContact): string {
  const place = contact as GhlContact & { address1?: unknown; city?: unknown; postalCode?: unknown };
  return [oneLine(place.address1, 300), [oneLine(place.postalCode, 30), oneLine(place.city, 120)].filter(Boolean).join(" ")].filter(Boolean).join(", ");
}
/** Issue #334 (3.4): the player's call question is shown in full up to this length; it is never stored. */
export const CALL_QUESTION_MAX = 1000;
/** Issue #334 (3.2, 3.3): pre-call text fills in full (the form shows the count and the send waits until the closer shortens it); this only bounds the response. */
const PREFILL_TEXT_MAX = 2000;
/** The entries of a comma separated form value. */
export const positionList = (value: string) => value.split(",").map(item => item.trim()).filter(Boolean);

/** Where the lead search asks: a WhatsApp number goes to GHL (contacts/phone), anything else to the search engine (`nameUrl`, contacts/suggest). */
export const leadSearchUrl = (text: string, nameUrl: (query: string) => string) => {
  const phone = phoneQuery(text);
  return phone ? `/api/onboarding/contacts/phone?q=${encodeURIComponent(phone)}` : nameUrl(text);
};
/**
 * What a picked lead changes on the form: the answers (names, email, WhatsApp) and the setup (country, profile, level, goal and the lead's ID). Only values the lead holds are
 * written, so a field the lead leaves empty keeps what the closer typed. Everything stays editable. Issue #334: a pick first clears the form with `LEAD_RESET_PATCH`, so a field
 * lead B leaves empty never keeps lead A's value; the pre-call answers (call day, countries tried) fill the letter fields.
 */
export function prefillPatches(lead: Partial<LeadPrefill> & { id: string }): { answers: Record<string, string>; setup: Record<string, string> } {
  const goals = Object.entries(lead.goals ?? {}) as [string, string | undefined][];
  const pick = (entries: [string, string | undefined][]) => Object.fromEntries(entries.filter((entry): entry is [string, string] => !!entry[1]?.trim()));
  return {
    answers: pick([["firstName", lead.firstName], ["lastName", lead.lastName], ["playerEmail", lead.email], ["phoneCountry", lead.whatsappNational ? lead.phoneCountry : undefined], ["whatsappNational", lead.whatsappNational]]),
    setup: { leadContactId: lead.id, ...pick([["country", lead.country], ["dateOfBirth", lead.dateOfBirth], ["passports", lead.passports], ["positions", lead.positions],
      ["playingLevel", lead.level], ["playingLevelDetail", lead.levelDetail], ["strategyCallOn", lead.strategyCallOn], ["countriesTried", lead.countriesTried], ...goals]) },
  };
}
/**
 * Issue #334: what every lead pick (and "Not this lead") clears first: each answer and setup key a lead can fill, the letter fields worked out from them (route,
 * case study, pathway, letter opening, the "Other" struggle lines), the currency, the VAT answer, the offer expiry and the payer. The phone countries go back to "us", never "".
 * `strategyCallOn` goes back to today (the caller's default). The package, price and pathway choices are the closer's own and stay.
 */
export const LEAD_RESET_PATCH = {
  answers: { firstName: "", lastName: "", playerEmail: "", phoneCountry: "us", whatsappNational: "" },
  setup: {
    country: "", dateOfBirth: "", passports: "", positions: "", playingLevel: "", playingLevelDetail: "", countriesTried: "", callAnswer: "",
    goalMove: "", goalMoveOther: "", goalPurposes: "", goalPurposeOther: "", targetRegions: "", struggles: "", struggleOther: "",
    route: "", caseStudy: "", pathway: "", letterOpening: "", struggleProblemLine: "", struggleFixLine: "", struggleFixGroup: "",
    currency: "", euHome: "", offerExpiresOn: "",
    payerIsPlayer: "yes", payerKind: "", payerName: "", payerEmail: "", payerPhoneCountry: "us", payerWhatsappNational: "",
    billingStreet: "", billingCity: "", billingPostcode: "", billingCountry: "",
  },
} as const;

/**
 * Issue #173 (5.2): the answers' contact role from the payer. A parent payer is the registration's guardian (parent name and email), so the parent's copy and account follow; any
 * other payer leaves the player as the contact. Nothing for a setup from before the payer choice (no `payerIsPlayer` key).
 */
export function payerContactPatch(setup: unknown): Record<string, string> {
  const s = (typeof setup === "object" && setup !== null ? setup : {}) as Record<string, unknown>;
  if (s.payerIsPlayer === undefined) return {};
  const parent = s.payerIsPlayer !== "yes" && s.payerKind === "parent";
  return parent ? { respondentRole: "guardian", parentName: String(s.payerName ?? "").trim(), guardianEmail: String(s.payerEmail ?? "").trim() } : { respondentRole: "player", parentName: "", guardianEmail: "" };
}
