import { phoneCountries } from "@fxp/design-system/phone";
import { getPassportRegion } from "./passport-region";

/**
 * Issue #277: the one list module for positions and passports. The closer form, Edit player, the CV form and opportunity matching all pick from these lists and read
 * older free text through the same normalisers, so a value means the same thing everywhere. Pure: no I/O, safe in the browser and on the server.
 *
 * Positions are the 10 codes below in 4 families. Passports are countries of the phone list (ISO 3166 alpha-2), the EU / Non-EU region derived (lib/passport-region.ts).
 * Free text that maps cleanly (a code, a full name, "CB (3/4)" from GHL, "Italian") is read as the list value; anything else is "unrecognised", for a person to fix.
 */

/* ---------- Positions ---------- */

/** The position codes, in pitch order (goalkeeper to striker). */
export const POSITIONS = ["GK", "RB", "CB", "LB", "CDM", "CM", "CAM", "RW", "LW", "ST"] as const;
export type PositionCode = typeof POSITIONS[number];
/** The most positions a player has (Player Portal spec §2). */
export const MAX_POSITIONS = 3;
/** The most passports a profile lists. */
export const MAX_PASSPORTS = 5;

export const POSITION_NAMES: Readonly<Record<PositionCode, string>> = {
  GK: "Goalkeeper", RB: "Right Back", CB: "Centre Back", LB: "Left Back", CDM: "Defensive Midfielder", CM: "Central Midfielder", CAM: "Attacking Midfielder",
  RW: "Right Winger", LW: "Left Winger", ST: "Striker",
};

/** The 4 position families (spec §2), in pitch order. */
export const POSITION_FAMILIES = [
  { key: "goalkeeper", label: "Goalkeeper", codes: ["GK"] },
  { key: "defense", label: "Defense", codes: ["RB", "CB", "LB"] },
  { key: "midfield", label: "Midfield", codes: ["CDM", "CM", "CAM"] },
  { key: "attack", label: "Attack", codes: ["RW", "LW", "ST"] },
] as const satisfies readonly { key: string; label: string; codes: readonly PositionCode[] }[];
export type PositionFamily = typeof POSITION_FAMILIES[number]["key"];

export const isPositionCode = (value: string): value is PositionCode => (POSITIONS as readonly string[]).includes(value);
/** The family of a position code, or null for anything else. */
export const positionFamily = (code: string): PositionFamily | null => POSITION_FAMILIES.find(family => (family.codes as readonly string[]).includes(code))?.key ?? null;
const familyLabel = (code: PositionCode) => POSITION_FAMILIES.find(family => (family.codes as readonly string[]).includes(code))!.label;

/** The picker's options: "Striker (ST)" under its family label. */
export const POSITION_PICKER_OPTIONS: readonly { value: PositionCode; label: string; group: string }[] =
  POSITIONS.map(code => ({ value: code, label: `${POSITION_NAMES[code]} (${code})`, group: familyLabel(code) }));

const fold = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9&]+/g, " ").replace(/\s+/g, " ").trim();
/** Other names in older free text that mean exactly one position. Ambiguous words ("winger", "forward", "defender", "midfielder") are not here: a person picks. */
const POSITION_ALIASES: Readonly<Record<string, PositionCode>> = {
  goalie: "GK", keeper: "GK", "goal keeper": "GK", "right back": "RB", "right fullback": "RB", "right full back": "RB", "center back": "CB", "centre half": "CB", "center half": "CB",
  "central defender": "CB", "centre defender": "CB", "left back": "LB", "left fullback": "LB", "left full back": "LB", dm: "CDM", "defensive midfield": "CDM", "holding midfielder": "CDM",
  "center midfielder": "CM", "centre midfielder": "CM", "central midfield": "CM", am: "CAM", "attacking midfield": "CAM", "number 10": "CAM", "right wing": "RW", "left wing": "LW",
  cf: "ST", "centre forward": "ST", "center forward": "ST",
};
const POSITION_LOOKUP: ReadonlyMap<string, PositionCode> = new Map([
  ...POSITIONS.map(code => [fold(code), code] as const), ...POSITIONS.map(code => [fold(POSITION_NAMES[code]), code] as const),
  ...Object.entries(POSITION_ALIASES).map(([alias, code]) => [fold(alias), code] as const),
]);

/** The code of one position answer ("ST", "Striker", "st", "CB (3/4)" from GHL, "Centre-back"), or null when it does not map to exactly one position. */
export function normalizePosition(value: string): PositionCode | null {
  const text = fold(String(value ?? "").replace(/\([^)]*\)/g, " ").replace(/-/g, " "));
  return text ? POSITION_LOOKUP.get(text) ?? POSITION_LOOKUP.get(text.replace(/ /g, "")) ?? null : null;
}

/** The parts of a free-text or list answer: commas, semicolons, bars, slashes and new lines separate them. GHL's "(3/4)" notes are dropped first. */
const positionParts = (value: unknown): string[] =>
  (Array.isArray(value) ? value.map(item => String(item ?? "")) : [String(value ?? "")]).flatMap(item => item.replace(/\([^)]*\)/g, " ").split(/[,;|/\n]+/)).map(item => item.trim()).filter(Boolean);

/** Known codes (in order, each once) and the answers that do not map, as typed. */
export function normalizePositions(value: unknown): { codes: PositionCode[]; unknown: string[] } {
  const codes: PositionCode[] = [], unknown: string[] = [];
  for (const part of positionParts(value)) {
    const code = normalizePosition(part);
    if (code) { if (!codes.includes(code)) codes.push(code); } else if (!unknown.includes(part)) unknown.push(part);
  }
  return { codes, unknown };
}

/**
 * The inline message for positions from clashing families (spec §2), or "" when they go together. A goalkeeper with any outfield position, or Attack with Defense, clash.
 * Senior Developer decision (issue #277): it warns, it never blocks, so a closer is never stopped mid-call.
 */
export function positionClash(codes: readonly string[]): string {
  const families = new Set(codes.map(positionFamily).filter(Boolean));
  if (families.has("goalkeeper") && families.size > 1) return "A goalkeeper is rarely also an outfield player. Check with the player and pick similar positions if you can.";
  if (families.has("attack") && families.has("defense")) return "Attack and defense positions rarely go together (for example ST and CB). Check with the player and pick similar positions if you can.";
  return "";
}

/** A list of codes from a form ("ST, RW"): every entry must be a code, at most 3, each once. */
export function strictPositions(value: string): { ok: true; codes: PositionCode[] } | { ok: false; error: string } {
  const parts = value.split(",").map(item => item.trim()).filter(Boolean);
  if (parts.some(part => !isPositionCode(part))) return { ok: false, error: "Pick the positions from the list." };
  const codes = [...new Set(parts)] as PositionCode[];
  return codes.length > MAX_POSITIONS ? { ok: false, error: `Pick up to ${MAX_POSITIONS} positions.` } : { ok: true, codes };
}

/* ---------- Passports (countries) ---------- */

/** GHL passport answers that are not country names in the phone list. */
const COUNTRY_ALIASES: Record<string, string> = { england: "gb", scotland: "gb", wales: "gb", "northern ireland": "gb", uk: "gb", "great britain": "gb", usa: "us", "united states of america": "us", america: "us", korea: "kr", "south korea": "kr", "ivory coast": "ci", "czech republic": "cz", holland: "nl" };
/** GHL passport answers given as a nationality ("Canadian"): the common ones, comma separated, by ISO code. */
const NATIONALITIES: Record<string, string> = Object.fromEntries(Object.entries({
  us: "american", ca: "canadian", mx: "mexican", br: "brazilian", ar: "argentine,argentinian,argentinean", cl: "chilean", co: "colombian", uy: "uruguayan", pe: "peruvian",
  ec: "ecuadorian,ecuadorean", py: "paraguayan", ve: "venezuelan", bo: "bolivian", cr: "costa rican", jm: "jamaican", ht: "haitian", tt: "trinidadian", pa: "panamanian", hn: "honduran",
  sv: "salvadoran,salvadorian", gt: "guatemalan", gb: "british,english,scottish,welsh,northern irish", ie: "irish", fr: "french", de: "german", es: "spanish", pt: "portuguese", it: "italian",
  nl: "dutch", be: "belgian", ch: "swiss", at: "austrian", se: "swedish", no: "norwegian", dk: "danish", fi: "finnish", is: "icelandic", pl: "polish", cz: "czech", sk: "slovak,slovakian",
  hu: "hungarian", ro: "romanian", bg: "bulgarian", gr: "greek", hr: "croatian", rs: "serbian", si: "slovenian,slovene", ba: "bosnian", al: "albanian", ua: "ukrainian", ru: "russian",
  tr: "turkish", il: "israeli", ng: "nigerian", gh: "ghanaian,ghanian", ci: "ivorian", sn: "senegalese", cm: "cameroonian", ke: "kenyan", za: "south african", eg: "egyptian", ma: "moroccan",
  dz: "algerian", tn: "tunisian", ml: "malian", gn: "guinean", ug: "ugandan", tz: "tanzanian", zw: "zimbabwean", zm: "zambian", et: "ethiopian", cd: "congolese", lr: "liberian",
  sl: "sierra leonean", gm: "gambian", au: "australian,aussie", nz: "kiwi,new zealander", jp: "japanese", kr: "korean,south korean", cn: "chinese", ph: "filipino,filipina,philippine",
  th: "thai", vn: "vietnamese", id: "indonesian", my: "malaysian", sg: "singaporean", in: "indian", pk: "pakistani", sa: "saudi", ae: "emirati", ir: "iranian", iq: "iraqi", jo: "jordanian",
  lb: "lebanese", fj: "fijian", ws: "samoan", to: "tongan",
}).flatMap(([iso, words]) => words.split(",").map(word => [word, iso])));
/** ISO code of a country name, nationality ("Canadian") or two-letter code, or "" when unknown. */
export function countryCode(country: string): string {
  const name = country.trim().toLowerCase().replace(/\s+(passport|citizen)$/, "").replace(/\s+/g, " ");
  if (!name) return "";
  if (COUNTRY_ALIASES[name]) return COUNTRY_ALIASES[name];
  if (NATIONALITIES[name]) return NATIONALITIES[name];
  if (/^[a-z]{2}$/.test(name) && phoneCountries.some(item => item.iso === name)) return name;
  return phoneCountries.find(item => item.name.toLowerCase() === name)?.iso ?? "";
}

/** A country's name for the list: the phone list's name with "&" spelled "and" (a stored list is split on "&"). */
const listName = (name: string) => name.replace(/\s*&\s*/g, " and ");
/** The passport picker's options: every country of the phone list, ISO code (upper case) and name. */
export const PASSPORT_OPTIONS: readonly { value: string; label: string }[] = phoneCountries.map(country => ({ value: country.iso.toUpperCase(), label: listName(country.name) }));
const PASSPORT_LOOKUP: ReadonlyMap<string, string> = new Map(phoneCountries.flatMap(country => [[fold(country.name), country.iso], [fold(listName(country.name)), country.iso]] as const));

/** "Italy" for "IT"; anything else as it is. */
export const passportName = (code: string) => PASSPORT_OPTIONS.find(option => option.value === code.trim().toUpperCase())?.label ?? code;

/** The ISO code (upper case) of one passport answer: a code, a country name, a nationality ("Italian") or "Italy passport". null when it does not map to one country. */
export function normalizePassport(value: string): string | null {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const code = countryCode(text) || PASSPORT_LOOKUP.get(fold(text.replace(/\b(passport|citizen(ship)?)\b/gi, " "))) || "";
  return code ? code.toUpperCase() : null;
}

/**
 * Known passport codes (in order, each once) and the answers that do not map, as typed. Commas, semicolons, bars and new lines separate answers; an answer that does not
 * map as a whole ("Italy/Spain", "Italy & Brazil") is tried in parts split on "/", "&" and "+", so "Trinidad & Tobago" stays one country.
 */
export function normalizePassports(value: unknown): { codes: string[]; unknown: string[] } {
  const codes: string[] = [], unknown: string[] = [];
  const add = (code: string) => { if (!codes.includes(code)) codes.push(code); };
  const parts = (Array.isArray(value) ? value.map(item => String(item ?? "")) : [String(value ?? "")]).flatMap(item => item.split(/[,;|\n]+/)).map(item => item.trim()).filter(Boolean);
  for (const part of parts) {
    const whole = normalizePassport(part);
    if (whole) { add(whole); continue; }
    for (const piece of part.split(/\s*[/&+]\s*|\s+and\s+/i).map(item => item.trim()).filter(Boolean)) {
      const code = normalizePassport(piece);
      if (code) add(code); else if (!unknown.includes(piece)) unknown.push(piece);
    }
  }
  return { codes, unknown };
}

/** A list of ISO codes from a form ("IT, US"): every entry must be a country of the list, at most 5, each once. */
export function strictPassports(value: string): { ok: true; codes: string[] } | { ok: false; error: string } {
  const parts = value.split(",").map(item => item.trim().toUpperCase()).filter(Boolean);
  if (parts.some(part => !PASSPORT_OPTIONS.some(option => option.value === part))) return { ok: false, error: "Pick the passports from the country list." };
  const codes = [...new Set(parts)];
  return codes.length > MAX_PASSPORTS ? { ok: false, error: `Pick up to ${MAX_PASSPORTS} passports.` } : { ok: true, codes };
}

/** The stored text of a passport list: the country names, comma separated ("Italy, United States"). */
export const passportsText = (codes: readonly string[]) => codes.map(passportName).join(", ");
/** EU when any passport is an EU country, Non-EU otherwise, "" with none (lib/passport-region.ts). */
export const passportRegionOf = (codes: readonly string[]): "EU" | "Non-EU" | "" => getPassportRegion(codes.map(passportName));
