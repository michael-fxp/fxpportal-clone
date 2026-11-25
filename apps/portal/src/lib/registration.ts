import { phoneCountries } from "@fxp/design-system/phone";
import { COUNTRY_ZONES } from "./country-zones";
import { isEuPassportCountry, parsePassportCountries } from "./passport-region";
import { customValue, customValues, matchLabels, FIELD_LABELS } from "./players";
import { MAX_PASSPORTS, MAX_POSITIONS, normalizePassports, normalizePositions } from "./field-lists";
import type { GhlContact, GhlField } from "./players";
import { DEFAULT_PATHWAY, routeLabel } from "./letter-fields";
import { settlementCurrency } from "./payment-plan";
import { RECEIVABLE_CURRENCIES } from "./fx";
import { GOAL_GHL_FIELDS, goalPrefill } from "./player-goals";
import type { GoalPrefill } from "./player-goals";

/**
 * Issue #173: the prefilled registration (Brief 5.1, 5.2, 5.5 to 5.8). Pure: no database, no clock, no React. The lead prefill from a GHL contact, the time zone of a country,
 * the expiry presets (every offer ends at 23:59 in the player's country), the under-18 rule, the VAT question, the goal and level dropdowns, the route and target country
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

export const LEVEL_TIERS = ["Amateur", "Low semi pro", "Semi pro", "Low pro", "Mid pro", "College or academy"] as const;
export const LEVEL_OPTIONS = LEVEL_TIERS.map(tier => ({ value: tier, label: tier }));
export type LevelTier = typeof LEVEL_TIERS[number];
export const tierOk = (value: string): value is LevelTier => (LEVEL_TIERS as readonly string[]).includes(value);
/** The tier a free-text level names (case and spaces ignored), or null: an older plan's free text that is not a tier matches no opportunity (issue #179). */
export function levelTier(value: string | null | undefined): LevelTier | null {
  const text = (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  return LEVEL_TIERS.find(tier => tier.toLowerCase() === text) ?? null;
}

/** The tier a free-text level from GHL or the pre-call form names, when it names one ("Semi-pro" is Semi pro). Empty when it names none. */
export function tierOf(text: string): string {
  const plain = text.toLowerCase().replace(/[^a-z]+/g, " ").trim();
  if (!plain) return "";
  const rules: [RegExp, string][] = [
    [/\b(college|academy|university|ncaa|youth)\b/, "College or academy"], [/\blow(er)? semi\b/, "Low semi pro"], [/\bsemi\b/, "Semi pro"],
    [/\blow(er)? pro/, "Low pro"], [/\b(mid|middle) pro/, "Mid pro"], [/\bamateur\b/, "Amateur"], [/\bpro(fessional)?\b/, "Mid pro"],
  ];
  return rules.find(([pattern]) => pattern.test(plain))?.[1] ?? "";
}
/* ---------- Route and target country (5.7) ---------- */

const NORTH_AMERICA = ["US", "CA", "MX"], OCEANIA = ["AU", "NZ"], UK = ["GB"];
const EUROPE = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE", "NO", "IS", "CH", "LI"];
/** A country name or code from GHL to its ISO alpha-2 code, or "". */
export function countryCode(name: string): string {
  const plain = name.trim().toLowerCase();
  if (!plain) return "";
  if (/^[a-z]{2}$/.test(plain) && phoneCountries.some(country => country.iso === plain)) return plain.toUpperCase();
  const aliases: Record<string, string> = {
    usa: "US", "united states of america": "US", america: "US", american: "US", uk: "GB", england: "GB", scotland: "GB", wales: "GB", "great britain": "GB", british: "GB",
    irish: "IE", italian: "IT", spanish: "ES", german: "DE", french: "FR", portuguese: "PT", dutch: "NL", belgian: "BE", polish: "PL", greek: "GR", swedish: "SE", danish: "DK",
    finnish: "FI", austrian: "AT", croatian: "HR", czech: "CZ", hungarian: "HU", romanian: "RO", bulgarian: "BG", slovak: "SK", slovenian: "SI", maltese: "MT", cypriot: "CY",
    lithuanian: "LT", latvian: "LV", estonian: "EE", luxembourgish: "LU", canadian: "CA", australian: "AU", "new zealander": "NZ", mexican: "MX", brazilian: "BR",
  };
  const words = plain.replace(/\b(passport|citizen(ship)?|eu)\b/g, " ").replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
  if (aliases[words]) return aliases[words];
  if (aliases[plain]) return aliases[plain];
  return phoneCountries.find(country => country.name.toLowerCase() === plain)?.iso.toUpperCase() ?? "";
}
/**
 * The route and target country suggested from the player's country and passports; the closer confirms them. An EU passport opens Europe; North America without one goes to
 * Oceania. The target is the EU passport's country for a Europe route, Australia for Oceania, else empty (the closer picks).
 */
export function suggestRoute(country: string, passports: string): { route: string; targetCountry: string } {
  const iso = country.trim().toUpperCase(), list = parsePassportCountries(passports);
  const euPassport = list.find(isEuPassportCountry), euTarget = euPassport ? countryCode(euPassport) : "";
  const europeTarget = euTarget && EUROPE.includes(euTarget) && euTarget !== iso ? euTarget : "";
  if (NORTH_AMERICA.includes(iso)) return euPassport ? { route: "north_america_to_europe", targetCountry: europeTarget } : { route: "north_america_to_oceania", targetCountry: "AU" };
  if (UK.includes(iso)) return { route: "uk_to_europe", targetCountry: europeTarget };
  if (OCEANIA.includes(iso)) return euPassport ? { route: "oceania_to_europe", targetCountry: europeTarget } : { route: "other", targetCountry: "" };
  if (EUROPE.includes(iso)) return { route: "europe_to_europe", targetCountry: europeTarget };
  return { route: iso ? "other" : "", targetCountry: "" };
}

/* ---------- Why this pathway (5.7) ---------- */

const countryLabel = (iso: string) => phoneCountries.find(country => country.iso === iso.toLowerCase())?.name ?? "";
/** "Why this pathway", written from the program and the route (and the target country when known). The closer can edit it afterwards. */
export function pathwayText(pkg: string, route: string, targetCountry: string): string {
  const base = DEFAULT_PATHWAY[pkg] || (pkg === "one_window" ? "One focused push in the next transfer window, aimed at the clubs that fit your level and your goal." : "");
  if (!base) return "";
  const target = countryLabel(targetCountry);
  const routeLine = route && route !== "other" ? `Your route is ${routeLabel(route)}${target ? `, starting with ${target}` : ""}.` : target ? `We start with ${target}.` : "";
  return [base, routeLine].filter(Boolean).join(" ").slice(0, 400);
}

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
  nationality: string; passports: string; positions: string; level: string; levelDetail: string; dateOfBirth: string;
  /** Issue #198: the goal, target regions and struggles, each from its own GHL field (form strings; empty when the lead has none). */
  goals: GoalPrefill;
  /**
   * Issue #277: `positions` holds the position codes ("ST, RW") and `passports` the ISO codes ("IT, US") the lead's GHL answers map to; the answers that do not map are
   * listed here, as GHL has them, for the closer to fix with the player (shown as a warning under the picker).
   */
  unmapped: { positions: string[]; passports: string[] };
};
const LEAD_LABELS = {
  nationality: ["Nationality", "Citizenship"], passports: FIELD_LABELS.passportCountry, primary: FIELD_LABELS.primaryPosition, secondary: FIELD_LABELS.secondaryPosition,
  positions: ["Positions", "Playing Positions", "Position"], level: ["Application Playing Level", "Current Level", "Playing Level"], ...GOAL_GHL_FIELDS,
} as const;
const text = (value: unknown) => (Array.isArray(value) ? value.map(String).join(", ") : String(value ?? "")).trim();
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
/** A GHL date of birth (ISO text or epoch ms) as YYYY-MM-DD, else "". */
export function birthDate(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) return new Date(value).toISOString().slice(0, 10);
  const raw = String(value ?? "").trim(), iso = raw.match(/^(\d{4}-\d{2}-\d{2})/)?.[1];
  return iso && !Number.isNaN(Date.parse(`${iso}T00:00:00Z`)) ? iso : "";
}
/**
 * The prefill from a GHL contact and the location's field list. Fields the location does not have stay empty (the closer types them).
 * Issue #199: `activeStruggles` (the active Line library keys) limits the struggles filled; without it every known struggle may be filled.
 */
export function leadPrefill(contact: GhlContact & { country?: string }, fields: readonly GhlField[], activeStruggles?: readonly string[]): LeadPrefill {
  const defs = matchLabels(fields, LEAD_LABELS);
  // Issue #277: known answers become list values; the rest are returned as unmapped, never typed into the form.
  const mapped = normalizePositions([...customValues(contact, defs.primary), ...customValues(contact, defs.secondary), ...customValues(contact, defs.positions)]);
  const passports = normalizePassports(customValues(contact, defs.passports));
  const level = text(customValue(contact, defs.level)).slice(0, 200);
  const goals = goalPrefill({ goalMove: customValue(contact, defs.goalMove), goalPurpose: customValue(contact, defs.goalPurpose), targetRegions: customValue(contact, defs.targetRegions),
    struggles: customValue(contact, defs.struggles), legacyGoal: customValue(contact, defs.legacyGoal) }, activeStruggles);
  const tier = tierOf(level), phone = splitPhone(contact.phone ?? "");
  return {
    id: contact.id, firstName: (contact.firstName ?? "").trim(), lastName: (contact.lastName ?? "").trim(), email: (contact.email ?? "").trim().toLowerCase(), ...phone,
    country: countryCode(contact.country ?? ""), nationality: text(customValue(contact, defs.nationality)).slice(0, 80),
    passports: passports.codes.slice(0, MAX_PASSPORTS).join(", "), positions: mapped.codes.slice(0, MAX_POSITIONS).join(", "),
    level: tier, levelDetail: tier || !level ? "" : level, dateOfBirth: birthDate(contact.dateOfBirth), goals,
    unmapped: { positions: mapped.unknown, passports: passports.unknown },
  };
}
/** The entries of a comma separated form value. */
export const positionList = (value: string) => value.split(",").map(item => item.trim()).filter(Boolean);

/** Where the lead search asks: a WhatsApp number goes to GHL (contacts/phone), anything else to the search engine (`nameUrl`, contacts/suggest). */
export const leadSearchUrl = (text: string, nameUrl: (query: string) => string) => {
  const phone = phoneQuery(text);
  return phone ? `/api/onboarding/contacts/phone?q=${encodeURIComponent(phone)}` : nameUrl(text);
};
/**
 * What a picked lead changes on the form: the answers (names, email, WhatsApp) and the setup (country, profile, level, goal and the lead's ID). Only values the lead holds are
 * written, so a field the lead leaves empty keeps what the closer typed. Everything stays editable.
 */
export function prefillPatches(lead: Partial<LeadPrefill> & { id: string }): { answers: Record<string, string>; setup: Record<string, string> } {
  const goals = Object.entries(lead.goals ?? {}) as [string, string | undefined][];
  const pick = (entries: [string, string | undefined][]) => Object.fromEntries(entries.filter((entry): entry is [string, string] => !!entry[1]?.trim()));
  return {
    answers: pick([["firstName", lead.firstName], ["lastName", lead.lastName], ["playerEmail", lead.email], ["phoneCountry", lead.whatsappNational ? lead.phoneCountry : undefined], ["whatsappNational", lead.whatsappNational]]),
    setup: { leadContactId: lead.id, ...pick([["country", lead.country], ["dateOfBirth", lead.dateOfBirth], ["nationality", lead.nationality], ["passports", lead.passports], ["positions", lead.positions],
      ["playingLevel", lead.level], ["playingLevelDetail", lead.levelDetail], ...goals]) },
  };
}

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
