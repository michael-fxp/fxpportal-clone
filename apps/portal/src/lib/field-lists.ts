import { phoneCountries } from "@fxp/design-system/phone";
import { getPassportRegion } from "./passport-region";

/**
 * Issue #277: the one list module for positions and passports. The closer form, Edit player, the CV form and opportunity matching all pick from these lists and read
 * older free text through the same normalisers, so a value means the same thing everywhere. Pure: no I/O, safe in the browser and on the server.
 *
 * Positions are the 12 codes below in 4 families (issue #360 added LWB and RWB). Passports are countries of the phone list (ISO 3166 alpha-2), the EU / Non-EU region derived (lib/passport-region.ts).
 * Free text that maps cleanly (a code, a full name, "CB (3/4)" from GHL, "Italian") is read as the list value; anything else is "unrecognised", for a person to fix.
 */

/* ---------- Positions ---------- */

/** The position codes, in pitch order (goalkeeper to striker). */
export const POSITIONS = ["GK", "RB", "CB", "LB", "RWB", "LWB", "CDM", "CM", "CAM", "RW", "LW", "ST"] as const;
export type PositionCode = typeof POSITIONS[number];
/** The most position slots a player has: 1 primary and up to 2 secondary (Player Portal spec §2, R2 §2.3). LW and RW together use one slot (`positionSlots`). */
export const MAX_POSITIONS = 3;
/** The most passports a profile lists. */
export const MAX_PASSPORTS = 5;

export const POSITION_NAMES: Readonly<Record<PositionCode, string>> = {
  GK: "Goalkeeper", RB: "Right Back", CB: "Centre Back", LB: "Left Back", RWB: "Right Wing Back", LWB: "Left Wing Back", CDM: "Defensive Midfielder", CM: "Central Midfielder", CAM: "Attacking Midfielder",
  RW: "Right Winger", LW: "Left Winger", ST: "Striker",
};

/** The 4 position families (spec §2), in pitch order. */
export const POSITION_FAMILIES = [
  { key: "goalkeeper", label: "Goalkeeper", codes: ["GK"] },
  { key: "defense", label: "Defense", codes: ["RB", "CB", "LB", "RWB", "LWB"] },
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
  // Issue #453 (R2 §6.3): LF and RF are merged into LW and RW, as CF is into ST.
  lf: "LW", "left forward": "LW", rf: "RW", "right forward": "RW",
  // Issue #360: the wing backs, as older answers spell them.
  "right wing back": "RWB", "right wingback": "RWB", "left wing back": "LWB", "left wingback": "LWB",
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
 * A GHL answer that names a role but not a side, mapped to both sides (owner decision, 15 Dec 2026). Only the onboarding prefill from GHL reads it (`prefillPositions`):
 * the closer removes the side the player does not play. Typed answers stay strict (`normalizePositions`).
 */
const BOTH_SIDES: ReadonlyMap<string, readonly PositionCode[]> = new Map([
  ["winger", ["LW", "RW"]], ["wingers", ["LW", "RW"]], ["wide forward", ["LW", "RW"]],
  ["full back", ["LB", "RB"]], ["fullback", ["LB", "RB"]], ["wing back", ["LWB", "RWB"]], ["wingback", ["LWB", "RWB"]],
].map(([word, codes]) => [fold(word as string), codes as readonly PositionCode[]]));

/** `normalizePositions` for a GHL answer: "Winger" fills LW and RW, "Full back" LB and RB; anything else as `normalizePositions`. */
export function prefillPositions(value: unknown): { codes: PositionCode[]; unknown: string[] } {
  const codes: PositionCode[] = [], unknown: string[] = [];
  for (const part of positionParts(value)) {
    const found = normalizePosition(part), text = fold(part.replace(/-/g, " "));
    const parts = found ? [found] : BOTH_SIDES.get(text) ?? BOTH_SIDES.get(text.replace(/ /g, "")) ?? [];
    if (!parts.length) { if (!unknown.includes(part)) unknown.push(part); continue; }
    for (const code of parts) if (!codes.includes(code)) codes.push(code);
  }
  return { codes, unknown };
}

/* ---------- Position rules (issue #360, R2 §2.3 and §6.3) ---------- */

/**
 * One rule set for the closer form, the CV form and Edit player, in the browser (blocked options greyed out with the reason) and on the server (a blocked set is refused with
 * the same reason). The first code is the primary position, the others are secondary. Pure.
 */
const WINGERS: readonly string[] = ["LW", "RW"], FULLBACKS: readonly string[] = ["RB", "LB", "RWB", "LWB"];
export const POSITION_RULE_REASONS = {
  goalkeeper: "A goalkeeper plays in goal only. Pick GK on its own.",
  strikerFullback: "Clubs won't take a striker and fullback profile seriously. Pick the position you play most.",
  cdmWinger: "Clubs won't take a defensive midfielder and winger profile seriously. Pick the position you play most.",
  oppositeSide: "A winger goes with the fullback on the same side, not the opposite one. Pick the side you play most.",
  slots: `All ${MAX_POSITIONS} position slots are used (LW and RW together use one). Remove one to pick another.`,
} as const;

/** The position picker's help on the three forms. */
export const POSITION_HELP = `Primary first, then up to ${MAX_POSITIONS - 1} secondary. LW and RW together count as one.`;

/** Why two positions cannot go together, or "" when they can (either order). GK with anything; ST with a fullback; CDM with a winger; a winger with the opposite fullback. */
export function blockedPair(a: string, b: string): string {
  if (a === b) return "";
  const pair = (one: readonly string[], two: readonly string[]) => (one.includes(a) && two.includes(b)) || (one.includes(b) && two.includes(a));
  if (a === "GK" || b === "GK") return POSITION_RULE_REASONS.goalkeeper;
  if (pair(["ST"], FULLBACKS)) return POSITION_RULE_REASONS.strikerFullback;
  if (pair(["CDM"], WINGERS)) return POSITION_RULE_REASONS.cdmWinger;
  if (pair(["LW"], ["RB", "RWB"]) || pair(["RW"], ["LB", "LWB"])) return POSITION_RULE_REASONS.oppositeSide;
  return "";
}

/** The slots a set of positions uses: one each, but LW and RW together use one. */
export function positionSlots(codes: readonly string[]): number {
  const set = new Set(codes);
  return set.size - (set.has("LW") && set.has("RW") ? 1 : 0);
}

/**
 * The number each picked code shows on its chip (issue #705): its slot, in the order the slots were taken. LW and RW share one slot, so the second of them shows the first's number
 * (CB, RW, LW, CM gives CB 1, RW 2, LW 2, CM 3), and the highest number is `positionSlots`. Removing a code renumbers the rest.
 */
export function positionPlaces(codes: readonly string[]): Record<string, number> {
  const places: Record<string, number> = {};
  let slots = 0;
  for (const code of codes) {
    if (code in places) continue;
    const mate = code === "LW" ? "RW" : code === "RW" ? "LW" : "";
    places[code] = mate && mate in places ? places[mate] : ++slots;
  }
  return places;
}

/** Why a set of positions cannot be saved, or "" when it can: too many slots, or the first blocked pair with its reason. */
export function positionProblem(codes: readonly string[]): string {
  if (positionSlots(codes) > MAX_POSITIONS) return `Pick up to ${MAX_POSITIONS} positions: 1 primary and up to 2 secondary (LW and RW together count as one).`;
  for (let i = 0; i < codes.length; i++) for (let j = i + 1; j < codes.length; j++) {
    const reason = blockedPair(codes[i], codes[j]);
    if (reason) return `${codes[i]} and ${codes[j]} cannot go together. ${reason}`;
  }
  return "";
}

/** The first codes that fit the slots, in order (an older answer with too many). Blocked pairs are kept: the form shows the reason and the save asks for a fix. */
export function fitPositions(codes: readonly PositionCode[]): PositionCode[] {
  const out: PositionCode[] = [];
  for (const code of codes) if (!out.includes(code) && positionSlots([...out, code]) <= MAX_POSITIONS) out.push(code);
  return out;
}

/**
 * What a position picker shows for the picked codes: each option that cannot be added now with its reason (a blocked pair, or no slot left), the Primary and Secondary tags of
 * the picks in order, the slots used, the number each pick shows on a chip (`positionPlaces`) and the problem of the set as it is ("" when it can be saved).
 */
export function positionChoices(codes: readonly string[]): { reasons: Partial<Record<PositionCode, string>>; roles: ("Primary" | "Secondary")[]; slots: number; places: Record<string, number>; problem: string } {
  const reasons: Partial<Record<PositionCode, string>> = {};
  for (const code of POSITIONS) {
    if (codes.includes(code)) continue;
    const blocking = codes.find(picked => blockedPair(picked, code));
    if (blocking) reasons[code] = `With ${blocking}: ${blockedPair(blocking, code)}`;
    else if (positionSlots([...codes, code]) > MAX_POSITIONS) reasons[code] = POSITION_RULE_REASONS.slots;
  }
  return { reasons, roles: codes.map((_, index) => (index === 0 ? "Primary" : "Secondary")), slots: positionSlots(codes), places: positionPlaces(codes), problem: positionProblem(codes) };
}

/** A list of codes from a form ("ST, RW"): every entry must be a code, each once, within the slots and with no blocked pair (the reason is the error). */
export function strictPositions(value: string): { ok: true; codes: PositionCode[] } | { ok: false; error: string } {
  const parts = value.split(",").map(item => item.trim()).filter(Boolean);
  if (parts.some(part => !isPositionCode(part))) return { ok: false, error: "Pick the positions from the list." };
  const codes = [...new Set(parts)] as PositionCode[], problem = positionProblem(codes);
  return problem ? { ok: false, error: problem } : { ok: true, codes };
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
  // Issue #334: the EU nationalities the closer form's own parser had (lib/registration.ts), now in the one parser.
  mt: "maltese", cy: "cypriot", lt: "lithuanian", lv: "latvian", ee: "estonian", lu: "luxembourgish",
}).flatMap(([iso, words]) => words.split(",").map(word => [word, iso])));
/** The words a passport or nationality answer may carry around the country ("German Passport (EU Passport)", "UK citizenship"). */
const COUNTRY_NOISE = /\b(passports?|citizen(ship)?|eu)\b/gi;
const isoOf = (text: string) => (/^[a-z]{2}$/.test(text) && phoneCountries.some(item => item.iso === text) ? text : "");
/** The phone list name, or the passport list name that spells "&" as "and" ("Trinidad and Tobago", as setup stores passports), so a stored list reads back. */
const phoneNameOf = (text: string) => phoneCountries.find(item => item.name.toLowerCase() === text || listName(item.name).toLowerCase() === text)?.iso ?? "";
/**
 * ISO code (lower case) of a country name, nationality ("Canadian") or two-letter code, or "" when unknown. Issue #334: the one country parser. The whole answer is tried first
 * (a code or a phone list name, so "Timor-Leste", "Côte d'Ivoire" and "Trinidad & Tobago" stay whole); then the passport, citizenship and EU words and the punctuation go, so
 * "German Passport (EU Passport)", "Germany (EU)", "Italy passport", "DE (EU)" and "UK citizenship" read as their country. "EU" alone is no country.
 */
export function countryCode(country: string): string {
  const plain = String(country ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!plain) return "";
  const whole = COUNTRY_ALIASES[plain] || NATIONALITIES[plain] || isoOf(plain) || phoneNameOf(plain);
  if (whole) return whole;
  const stripped = plain.replace(COUNTRY_NOISE, " ").replace(/[^a-z\u00c0-\u024f&' -]+/g, " ").replace(/\s+/g, " ").trim();
  if (!stripped) return "";
  return COUNTRY_ALIASES[stripped] || NATIONALITIES[stripped] || isoOf(stripped) || phoneNameOf(stripped);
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
  const code = countryCode(text) || PASSPORT_LOOKUP.get(fold(text.replace(COUNTRY_NOISE, " "))) || "";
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
