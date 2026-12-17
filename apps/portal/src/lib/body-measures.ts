/**
 * Issue #622: the player's Height and Weight, in one place. Pure: the CV form, the CV rules, the PDF import, the Players list and its filters all read this table,
 * so the ranges, the stored text ("183 cm", "76 kg") and the unit conversions cannot drift apart.
 *
 * The stored form is canonical metric text, `"<cm> cm"` and `"<kg> kg"`, in the CV answers (`player_cv_answers`). Older answers hold free text ("1.82 m", 5'11"); `readHeight`
 * and `readWeight` read those too. Whole numbers only: a feet and inches or pounds entry is rounded once, when it is converted.
 */
export type BodyMeasure = "height" | "weight";
export type MeasureUnit = "cm" | "ftin" | "kg" | "lbs";

const INCH_CM = 2.54, POUND_KG = 0.45359237;

/** Whole centimetres for feet and inches. */
export const cmFromFeetInches = (feet: number, inches: number) => Math.round((feet * 12 + inches) * INCH_CM);
/** Whole feet and the inches left over, for centimetres (rounded to the inch first, so 183 cm is 6 ft 0 in). */
export function feetInchesFromCm(cm: number) { const total = Math.round(cm / INCH_CM); return { feet: Math.floor(total / 12), inches: total % 12 }; }
/** Whole kilograms for pounds. */
export const kgFromPounds = (pounds: number) => Math.round(pounds * POUND_KG);
/** Whole pounds for kilograms. */
export const poundsFromKg = (kg: number) => Math.round(kg / POUND_KG);

/** Height as "<cm> cm": 1.82 m, 1,82m, 182 cm, 182cm, 6'0", 6 ft 1 in, or a bare 182. Outside 140 to 220 cm is not a player's height. */
export function readHeight(value: string): string {
  const cm = (() => {
    let match = /\b([12])[.,](\d{1,2})\s*m\b/i.exec(value);
    if (match) return Math.round(Number(`${match[1]}.${match[2].padEnd(2, "0")}`) * 100);
    match = /\b(\d{3})\s*cm\b/i.exec(value);
    if (match) return Number(match[1]);
    match = /\b([4-7])\s*(?:'|’|′|ft\.?|feet|foot)\s*(?:(\d{1,2})\s*(?:"|”|″|''|in\.?|inch(?:es)?)?)?/i.exec(value);
    if (match) return cmFromFeetInches(Number(match[1]), Number(match[2] ?? 0));
    match = /^\s*(\d{3})\s*$/.exec(value);
    return match ? Number(match[1]) : 0;
  })();
  return inRange("height", cm) ? `${cm} cm` : "";
}

/** Weight as "<kg> kg": 78 kg, 78kgs, 172 lbs, 172 lb, or a bare 78 (kilograms), whole numbers (76.5 kg is 77 kg). Outside 40 to 130 kg is not a player's weight. */
export function readWeight(value: string): string {
  const number = "(\\d{2,3}(?:[.,]\\d+)?)", read = (text: string) => Number(text.replace(",", "."));
  const kg = (() => {
    let match = new RegExp(`\\b${number}\\s*(?:kgs?|kilos?|kilograms?)\\b`, "i").exec(value);
    if (match) return Math.round(read(match[1]));
    match = new RegExp(`\\b${number}\\s*(?:lbs?|pounds?)\\b`, "i").exec(value);
    if (match) return kgFromPounds(read(match[1]));
    match = new RegExp(`^\\s*${number}\\s*$`).exec(value);
    return match ? Math.round(read(match[1])) : 0;
  })();
  return inRange("weight", kg) ? `${kg} kg` : "";
}

export const BODY_MEASURES = {
  height: {
    label: "Height", unit: "cm", min: 140, max: 220, read: readHeight,
    units: [{ value: "cm", label: "cm" }, { value: "ftin", label: "ft / in" }],
  },
  weight: {
    label: "Weight", unit: "kg", min: 40, max: 130, read: readWeight,
    units: [{ value: "kg", label: "kg" }, { value: "lbs", label: "lbs" }],
  },
} as const satisfies Record<BodyMeasure, { label: string; unit: string; min: number; max: number; read: (value: string) => string; units: readonly { value: MeasureUnit; label: string }[] }>;
export const BODY_MEASURE_KEYS = Object.keys(BODY_MEASURES) as BodyMeasure[];

/** Whether a whole number is a player's height or weight (inclusive). */
export const inRange = (measure: BodyMeasure, value: number) => Number.isFinite(value) && value >= BODY_MEASURES[measure].min && value <= BODY_MEASURES[measure].max;
/** The canonical text for a number: "183 cm", "76 kg"; "" for none. */
export const formatMeasure = (measure: BodyMeasure, value: number | null | undefined) => (value === null || value === undefined ? "" : `${value} ${BODY_MEASURES[measure].unit}`);
/** "140 to 220 cm". */
export const measureRange = (measure: BodyMeasure) => `${BODY_MEASURES[measure].min} to ${BODY_MEASURES[measure].max} ${BODY_MEASURES[measure].unit}`;

/** The canonical text this form wrote, even out of range ("300 cm"): a draft keeps what was typed until Send to team. */
const CANONICAL = { height: /^(\d{1,4}) cm$/, weight: /^(\d{1,4}) kg$/ } as const;
const canonicalNumber = (measure: BodyMeasure, text: string) => { const match = CANONICAL[measure].exec(text.trim()); return match ? Number(match[1]) : null; };

/** The number in a value (a CV answer as typed, a GHL field), or null when it is blank, unreadable or outside the range. */
export function measureNumber(measure: BodyMeasure, value: unknown): number | null {
  const text = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
  const read = BODY_MEASURES[measure].read(text);
  return read ? Number.parseInt(read, 10) : null;
}

/** The first of these values (in the order given) that holds a height or weight in range. Source priority: submitted CV, draft CV, GHL. */
export function firstMeasure(measure: BodyMeasure, values: readonly unknown[]): number | null {
  for (const value of values) { const number = measureNumber(measure, value); if (number !== null) return number; }
  return null;
}

/**
 * Where a player's height or weight can come from, best first (issue #622 decision 4): the submitted CV, the draft CV, then GHL (the snapshot's copy of the contact field,
 * and for a snapshot that predates the change, the contact's own `contact_json`). The first that holds a number in range wins.
 */
export type MeasureSources = { submitted?: unknown; draft?: unknown; snapshot?: unknown; ghl?: unknown };
export const resolveMeasure = (measure: BodyMeasure, sources: MeasureSources) => firstMeasure(measure, [sources.submitted, sources.draft, sources.snapshot, sources.ghl]);

/** The problem with a CV answer for Send to team, or "" when it is readable and in range. Blank is its own message. */
export function measureProblem(measure: BodyMeasure, text: string): string {
  const { label, min, max, unit } = BODY_MEASURES[measure], word = label.toLowerCase();
  if (!text.trim()) return `Enter your ${word}.`;
  if (BODY_MEASURES[measure].read(text.trim())) return "";
  const typed = canonicalNumber(measure, text);
  return typed === null ? `Enter your ${word} as a number from ${min} to ${max} ${unit}.` : `${label} must be from ${min} to ${max} ${unit}. You entered ${typed}.`;
}

/** The answer stored on Send to team: canonical text when it reads, else as it was. */
export const canonicalMeasure = (measure: BodyMeasure, text: string) => BODY_MEASURES[measure].read(text.trim()) || text;

/**
 * What the CV form's inputs hold: `main` is centimetres, feet, kilograms or pounds by `unit`; `inches` only for feet and inches. Typed text, so a part-typed value
 * ("5" feet and no inches) is kept as it is while the player types.
 */
export type MeasureEntry = { unit: MeasureUnit; main: string; inches: string };

/** The inputs for a stored answer, in this unit. A legacy answer that cannot be read gives blank inputs (the form shows the old text as a note). */
export function entryOf(measure: BodyMeasure, stored: string, unit: MeasureUnit): MeasureEntry {
  const number = measureNumber(measure, stored) ?? canonicalNumber(measure, stored);
  if (number === null) return { unit, main: "", inches: "" };
  if (unit === "ftin") { const { feet, inches } = feetInchesFromCm(number); return { unit, main: String(feet), inches: String(inches) }; }
  return { unit, main: String(unit === "lbs" ? poundsFromKg(number) : number), inches: "" };
}

const numberOf = (text: string) => (text.trim() === "" ? null : Number(text.replace(",", ".")));
/** The canonical text for the inputs: "" when they are blank (or not a number), else the rounded metric value even when out of range, so Send to team can say so. */
export function valueOfEntry(entry: MeasureEntry): string {
  const main = numberOf(entry.main), inches = numberOf(entry.inches);
  if (entry.unit === "ftin") {
    if (main === null && inches === null) return "";
    return Number.isFinite(main ?? 0) && Number.isFinite(inches ?? 0) ? `${cmFromFeetInches(main ?? 0, inches ?? 0)} cm` : "";
  }
  if (main === null || !Number.isFinite(main)) return "";
  return entry.unit === "cm" ? `${Math.round(main)} cm` : entry.unit === "kg" ? `${Math.round(main)} kg` : `${kgFromPounds(main)} kg`;
}
