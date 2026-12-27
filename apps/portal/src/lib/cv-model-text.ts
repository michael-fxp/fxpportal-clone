import { inRange, valueOfEntry } from "./body-measures";
import type { BodyMeasure } from "./body-measures";
import { CV_FEET, cvDraftSchema, isRealDate } from "./cv-answers";
import type { CvClub } from "./cv-answers";
import { CAREER, HEADING, MONTH, clubCountry, clubName, clubYears, cvPassportText, readBirthDate } from "./cv-import";
import type { CvImportField } from "./cv-import";
import { normalizePassports } from "./field-lists";
import { isFreeAgent } from "./players";

/**
 * Issue #817: what goes to the AI model that reads a CV, and what is taken from its answer. Pure. Both lean one way: a detail too many is cut from the text, and a value that is not
 * wholly right is dropped (the player fills it in).
 */

// ---------- the text sent ----------

/** The marks between the digits of a phone number (every kind of dash, and the invisible spaces are made plain first). */
const GAP = "[ ().\\/\\-‐‑‒–—−·•_]";
const YEAR = "(?:19[5-9]\\d|20[0-3]\\d)", DAY = "(?:0?[1-9]|[12]\\d|3[01])", MON = "(?:0?[1-9]|1[0-2])", CUT = "(?:\\s?[.\\/-]\\s?|\\s)", TO = "\\s*[-‐‑‒–—−\\/]\\s*";
/** A whole date, a month and year, a season (2024/25) or a range of years, inside a run of digits. */
const DATED = new RegExp(`(?<!\\d)(?:${DAY}${CUT}${DAY}${CUT}${YEAR}|${YEAR}${CUT}${MON}${CUT}${DAY}|${MON}[.\\/]${YEAR}|${YEAR}${TO}${YEAR}|${YEAR}${TO}\\d{2})(?!\\d)`, "g");
const isYear = (token: string) => new RegExp(`^${YEAR}$`).test(token);
/** Whether `DATED` text really is one: a season or range must go forward (2012/34 is part of a number). */
function isDated(text: string): boolean {
  const tokens = text.match(/\d+/g)!;
  if (tokens.length !== 2 || !isYear(tokens[0])) return true;
  const from = Number(tokens[0]), to = isYear(tokens[1]) ? Number(tokens[1]) : from - from % 100 + Number(tokens[1]);
  return to >= from && to - from <= 25;
}
/** Digits that can stand in a CV beside a date: a few small numbers (a season's games and goals, a height and a weight), or years. Not a part of a phone or document number. */
function isPlain(digits: string): boolean {
  const tokens = digits.match(/\d+/g) ?? [];
  if (digits.includes("+") || tokens.some(token => token.length > 4 || /^0\d{2}/.test(token) || (token.length === 4 && !isYear(token)))) return false;
  if (tokens.join("").length < 7) return tokens.filter(token => token.length === 3).length < 2;
  const others = tokens.filter(token => !isYear(token));
  return isYear(tokens[0] ?? "") && others.every(token => token.length < 3) && others.join("").length < 7;
}
/** One run of digits without its phone or document numbers. Dates, seasons and years stay. */
function plainDigits(run: string): string {
  if (isPlain(run)) return run;
  let out = "", at = 0;
  const other = (text: string) => { if (isPlain(text)) return text; const year = /^\s*(\d{4})(?!\d)/.exec(text)?.[1]; return year && isYear(year) && !out ? `${year} ` : " "; };
  for (const match of run.matchAll(DATED)) {
    if (!isDated(match[0])) continue;
    out += other(run.slice(at, match.index)) + match[0];
    at = match.index + match[0].length;
  }
  return out + other(run.slice(at));
}

const EMAILS = [/[^\s|]+ @ [^\s|]+\.[^\s|]+/g, /[^\s|]*@\s?[^\s|]+/g, /[^\s|]+\s*[[({<]\s*(?:at|arroba)\s*[\])}>][^\n|]*/gi, /[^\s|]+\s+at\s+[^\s|]+\s+dot\s+[^\s|]+/gi];
const LINKS = /\b(?:https?:\/\/|www\.)\S+|\b[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|io|co|me|eu|uk|es|fr|de|it|pt|br|test|example)\b\S*/gi;
const PHONE_WORD = "(?:phone|mobile|mob|tel(?:ephone|éfono|efono|efon|efone)?|tlf|tfno|whatsapp|cell|cel|m[óo]vil|handy)";
const PHONES = [
  // After a phone word, whatever the digits look like.
  new RegExp(`(?<!\\p{L})${PHONE_WORD}(?!\\p{L})[^\\n\\d+(]{0,12}[+(]*\\d(?:${GAP}{0,3}\\d){4,}`, "giu"),
  // Split over columns: it starts with a country code or a 0.
  new RegExp(`(?:\\+\\s*\\d{1,4}|(?<![\\d.,\\/-])0\\d{2,4})(?:${GAP}*\\|?${GAP}*\\d{2,6}){2,6}`, "g"),
];
const DIGITS = new RegExp(`[+(]*\\d(?:${GAP}{0,3}\\d)*\\)?`, "g");

/** A word for a referee or a reference, in the languages the CVs come in (accents are taken off first): "My references", "Referees and contacts", "Referencias", "Recommended by". */
const REFEREE = /(?<!\p{L})(?:refer|recom+[ea]nd|empfehl|testimonial|рекоменд|референ)/iu, SPACED_REFEREE = /(?<!p)refer(?:en|ee)/i;
/** Somebody else named on a line with contact details. */
const THIRD_PARTY = /\b(?:coach|manager|agent|scout|trainer|director|parent|father|mother|guardian|teacher)\b/i;
/** Headings that also stand inside a reference ("Contact", "Coaching"), so they do not end it. */
const INSIDE_REFERENCE = /^(?:contact|coaching)/i;
const plainLetters = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "");
/** Whether a line names a reference, also with its letters spaced out ("R E F E R E N C E S"). */
const namesReference = (line: string) => REFEREE.test(plainLetters(line)) || (/(?:\p{L}\s+){4}\p{L}(?!\p{L})/u.test(line) && SPACED_REFEREE.test(plainLetters(line).replace(/\s+/g, "")));

const withoutContacts = (line: string) => {
  let text = line;
  for (const pattern of [...EMAILS, LINKS, ...PHONES]) text = text.replace(pattern, " ");
  return text.replace(DIGITS, plainDigits);
};
/** Plain spaces and digits, so a number in another script or with odd spaces reads as one. */
const plainText = (text: string) => text.replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, "").replace(/\p{Zs}/gu, " ").replace(/＠/g, "@").replace(/＋/g, "+")
  .replace(/[٠-٩۰-۹０-９]/g, digit => String((digit.codePointAt(0)! - (digit >= "０" ? 0xff10 : digit >= "۰" ? 0x6f0 : 0x660))));

/**
 * The CV text a model may read, at most `max` characters: one line per row, columns apart with " | ". Left out, because no fact needs them:
 * a reference and everything after it until the next known heading, however it is headed (other people's details), any line that names a coach, agent or parent beside contact details, and
 * email addresses, links and phone numbers wherever they are, with or without a label or a country code. Long numbers go too (a passport number). Heights, weights, years and dates stay.
 */
export function cvTextForModel(rows: readonly (readonly string[])[], max: number): string {
  let inReferences = false;
  const lines: string[] = [];
  for (const row of rows) {
    const whole = plainText(row.join(" ")).trim(), line = plainText(row.join(" | "));
    if (namesReference(whole)) inReferences = true;
    else if ((CAREER.test(whole) || HEADING.test(whole)) && !INSIDE_REFERENCE.test(whole)) inReferences = false;
    if (inReferences) continue;
    const kept = withoutContacts(line);
    if (kept !== line && THIRD_PARTY.test(line)) continue;
    lines.push(kept.replace(/ {2,}/g, " ").trim());
  }
  return lines.join("\n").trim().slice(0, max);
}

// ---------- the answer ----------

/** A height or weight the form's own box accepts, typed whole ("182 cm", 5'11", "11 st 4"), as the form stores it; "" for anything else (5'110, "about 182 cm"). */
function typedMeasure(measure: BodyMeasure, text: string): string {
  const stored = valueOfEntry({ unit: measure === "height" ? "cm" : "kg", main: text, inches: "" });
  return stored && inRange(measure, Number.parseInt(stored, 10)) ? stored : "";
}
/** A date of birth as the form's date box holds it (YYYY-MM-DD). `printed` only settles which number is the day: 03/04/2005 is 3 April, as the rules read it. */
function typedBirthDate(value: string, printed: string): string {
  const day = value.trim();
  if (!isRealDate(day)) return "";
  const parts = (date: string) => [date.slice(0, 4), ...[date.slice(5, 7), date.slice(8)].sort()].join();
  const dayFirst = /^\s*\d{1,2}[./-]\d{1,2}[./-]\d{4}\s*$/.test(printed) ? readBirthDate(printed) : "";
  return dayFirst && parts(dayFirst) === parts(day) ? dayFirst : readBirthDate(day);
}
const TYPED: Record<Exclude<CvImportField, "clubs" | "passport">, (value: string, printed: string) => string> = {
  dob: typedBirthDate,
  currentClub: value => (isFreeAgent(value) ? "" : clubName(value)),
  height: value => typedMeasure("height", value),
  weight: value => typedMeasure("weight", value),
  foot: value => CV_FEET.find(foot => foot === value.trim()) ?? "",
};
const { personal, clubs } = cvDraftSchema.shape;

/** One fact from a model's text value, by the rules a typed one passes: the whole value must be right. "" drops it. */
export function modelFact(field: keyof typeof TYPED, value: string, printed = ""): string {
  const read = TYPED[field](value, printed);
  return read && personal.shape[field].safeParse(read).success ? read : "";
}
/** The passport countries among a model's items, as the form's list writes them: an item that holds anything but countries is dropped whole. */
export function modelPassports(items: readonly string[]): string {
  const codes = items.flatMap(item => { const read = normalizePassports(item.replace(/[()]/g, ",").replace(/\b(?:eu|passports?)\b/gi, " ")); return read.unknown.length ? [] : read.codes; });
  return cvPassportText([...new Set(codes)]);
}
/** One club from a model's parts, or null without a club name. Months go: the form holds years ("Aug 2019 - 05/2021" is "2019 to 2021"); years that hold anything else are left blank. */
export function modelClub(club: CvClub): CvClub | null {
  const name = clubName(club.name), text = club.years.replace(new RegExp(`\\b${MONTH}\\b\\.?`, "gi"), " ").replace(/\b\d{1,2}[/.](?=(?:19|20)\d{2}\b)/g, "").trim();
  const when = clubYears(text), read = { name, country: clubCountry(club.country), years: when && when.index === 0 && when.length === text.length ? when.years : "" };
  return name && clubs.element.safeParse(read).success ? read : null;
}
