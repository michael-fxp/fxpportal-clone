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
/**
 * "140 to 220 cm", or the same range in another unit: "4 ft 7 in to 7 ft 2 in" (issue #833). An imperial end is the lowest or highest whole inch or pound that is stored in range
 * once rounded to metric, so both ends are accepted when typed. Converting 220 cm itself gives 7 ft 3 in, which is stored as 221 cm and refused.
 */
export function measureRange(measure: BodyMeasure, unit: MeasureUnit = BODY_MEASURES[measure].unit): string {
  const { min, max } = BODY_MEASURES[measure];
  if (unit === "cm" || unit === "kg") return `${min} to ${max} ${unit}`;
  const step = unit === "ftin" ? INCH_CM : POUND_KG, lowest = Math.ceil((min - 0.5) / step), highest = Math.ceil((max + 0.5) / step) - 1;
  if (unit === "lbs") return `${lowest} to ${highest} lbs`;
  const feetInches = (total: number) => `${Math.floor(total / 12)} ft ${total % 12} in`;
  return `${feetInches(lowest)} to ${feetInches(highest)}`;
}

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
 * ("5" feet and no inches) is kept as it is while the player types. A box also takes a value with its own unit (5'11", 170 lbs, 11 st 4), whatever `unit` is.
 */
export type MeasureEntry = { unit: MeasureUnit; main: string; inches: string };

/** The inputs that show this many centimetres or kilograms (whole or exact) in this unit. */
function entryFrom(metric: number, unit: MeasureUnit): MeasureEntry {
  if (unit === "ftin") { const { feet, inches } = feetInchesFromCm(metric); return { unit, main: String(feet), inches: String(inches) }; }
  return { unit, main: String(unit === "lbs" ? poundsFromKg(metric) : Math.round(metric)), inches: "" };
}

/** The inputs for a stored answer, in this unit. A legacy answer that cannot be read gives blank inputs (the form shows the old text as a note). */
export function entryOf(measure: BodyMeasure, stored: string, unit: MeasureUnit): MeasureEntry {
  const number = measureNumber(measure, stored) ?? canonicalNumber(measure, stored);
  return number === null ? { unit, main: "", inches: "" } : entryFrom(number, unit);
}

const FOOT_MARK = "(?:['’‘′]|ft\\.?|feet|foot)", INCH_MARK = "(?:[\"”“″]|''|’’|in\\.?|inch(?:es)?)", POUND_MARK = "(?:lbs?\\.?|pounds?)";
/** At most 4 digits before the point: a longer number is a slip, and its stored text would be over the answer's 20 characters. */
const NUMBER = "(\\d{1,4}(?:[.,]\\d*)?)";
const whole = (pattern: string) => new RegExp(`^\\s*${pattern}\\s*$`, "i");
/**
 * The values a player may type with their own unit, each with its exact centimetres or kilograms. Unlike `readHeight` and `readWeight`, which look for a value inside older free
 * text, the whole text must match: 5'110 is refused, not read as 5'11. Inches stop below 12 and the pounds after stone below 14.
 */
const TYPED: Record<BodyMeasure, readonly { pattern: RegExp; metric: (first: number, second: number) => number }[]> = {
  height: [
    { pattern: whole(`${NUMBER}\\s*(?:cms?|centimet(?:re|er)s?)`), metric: cm => cm },
    { pattern: whole(`${NUMBER}\\s*(?:m|met(?:re|er)s?)`), metric: metres => metres * 100 },
    { pattern: whole(`(\\d{1,2})\\s*${FOOT_MARK}\\s*(?:((?:0?\\d|1[01])(?:[.,]\\d+)?)\\s*${INCH_MARK}?)?`), metric: (feet, inches) => (feet * 12 + inches) * INCH_CM },
  ],
  weight: [
    { pattern: whole(`${NUMBER}\\s*(?:kgs?|kilos?|kilograms?)`), metric: kg => kg },
    { pattern: whole(`${NUMBER}\\s*${POUND_MARK}`), metric: pounds => pounds * POUND_KG },
    { pattern: whole(`${NUMBER}\\s*(?:st\\.?|stones?)\\s*(?:((?:0?\\d|1[0-3])(?:[.,]\\d+)?)\\s*${POUND_MARK}?)?`), metric: (stone, pounds) => (stone * 14 + pounds) * POUND_KG },
  ],
};
const numberOf = (text: string) => Number(text.replace(",", "."));
function typedMetric(measure: BodyMeasure, text: string): number | null {
  for (const { pattern, metric } of TYPED[measure]) { const match = pattern.exec(text); if (match) return metric(numberOf(match[1]), numberOf(match[2] ?? "0")); }
  return null;
}

const PLAIN = whole(NUMBER), FEET_BOX = whole(`${NUMBER}\\s*${FOOT_MARK}?`), INCHES_BOX = whole(`${NUMBER}\\s*${INCH_MARK}?`);
/** The number in a box that holds only its own unit; a blank box is 0. */
const boxNumber = (pattern: RegExp, text: string) => { if (!text.trim()) return 0; const match = pattern.exec(text); return match ? numberOf(match[1]) : null; };

const measureOf = (unit: MeasureUnit): BodyMeasure => (unit === "cm" || unit === "ftin" ? "height" : "weight");
const isBlank = (entry: MeasureEntry) => !entry.main.trim() && !entry.inches.trim();
/** The exact centimetres or kilograms of the inputs, or null when they cannot be read. A plain number is in the chosen unit; a value typed with its own unit wins over it. */
function metricOf(entry: MeasureEntry): number | null {
  if (entry.unit === "ftin") {
    const feet = boxNumber(FEET_BOX, entry.main), inches = boxNumber(INCHES_BOX, entry.inches);
    return feet !== null && inches !== null ? (feet * 12 + inches) * INCH_CM : typedMetric("height", entry.main) ?? typedMetric("height", entry.inches);
  }
  const number = boxNumber(PLAIN, entry.main);
  return number === null ? typedMetric(measureOf(entry.unit), entry.main) : entry.unit === "lbs" ? number * POUND_KG : number;
}

/** The canonical text for the inputs: "" when they are blank (or cannot be read), else the rounded metric value even when out of range, so Send to team can say so. */
export function valueOfEntry(entry: MeasureEntry): string {
  const metric = isBlank(entry) ? null : metricOf(entry);
  return metric === null ? "" : formatMeasure(measureOf(entry.unit), Math.round(metric));
}

/** The inputs as the player leaves them: a value typed with its own unit becomes plain numbers in the chosen unit (5'11" in the cm box shows 180). Anything else stays as typed. */
export function settledEntry(entry: MeasureEntry): MeasureEntry {
  if ([entry.main, entry.inches].every(text => !text.trim() || PLAIN.test(text))) return entry;
  const metric = metricOf(entry);
  return metric !== null && inRange(measureOf(entry.unit), Math.round(metric)) ? entryFrom(metric, entry.unit) : entry;
}

/** The inputs in words, for a message: "300 lbs", "4 ft 6 in", or the text of a value typed with its own unit. */
function typedText({ unit, main, inches }: MeasureEntry): string {
  const inUnit = (text: string, suffix: string) => (PLAIN.test(text) ? `${text.trim()} ${suffix}` : text.trim());
  if (unit !== "ftin") return inUnit(main, unit);
  return boxNumber(FEET_BOX, main) === null ? main.trim() : [inUnit(main, "ft"), inUnit(inches, "in")].filter(Boolean).join(" ");
}

/** The problem to show once the player leaves the inputs: what they typed cannot be read, or is out of range. "" when it is fine, or blank (Send to team asks for it). */
export function entryProblem(entry: MeasureEntry): string {
  if (isBlank(entry)) return "";
  const measure = measureOf(entry.unit), metric = metricOf(entry), { label } = BODY_MEASURES[measure], typed = typedText(entry), stored = valueOfEntry(entry);
  if (metric === null) return `"${typed}" could not be read. Enter your ${label.toLowerCase()} from ${measureRange(measure)}.`;
  if (inRange(measure, Math.round(metric))) return "";
  return `${label} must be from ${measureRange(measure)}. You entered ${typed}${typed === stored ? "" : `, which is ${stored}`}.`;
}
