import { readHeight, readWeight } from "./body-measures";
import { CV_LIMITS, cvSubmitErrors } from "./cv-answers";
import type { CvAnswers, CvClub } from "./cv-answers";
import { MAX_PASSPORTS, normalizePassports, passportName } from "./field-lists";
import { isFreeAgent } from "./players";

/**
 * Issue #235: "Upload my CV" prefills the FXP CV form from the PDF's text layer, by field rules. Pure: the server reads the rows, the browser merges the facts.
 * Issue #817: with the admin setting on, a Workers AI model reads the facts these rules missed (`server/cv-ai.ts`); its answers pass the same rules (`readFact`, `readClubFact`).
 * Facts only (owner decision 4): date of birth, passports, current club, height, weight, foot and career history. The summary, About me and every other free text are never filled:
 * FXP writes the summary. A value that does not pass its rule is left out, so the player fills it in.
 */
export const CV_IMPORT_FIELDS = ["dob", "passport", "currentClub", "height", "weight", "foot", "clubs"] as const;
export type CvImportField = typeof CV_IMPORT_FIELDS[number];
export type CvFacts = { dob?: string; passport?: string; currentClub?: string; height?: string; weight?: string; foot?: "Right" | "Left" | "Both"; clubs?: CvClub[] };
export const CV_IMPORT_LABEL: Record<CvImportField, string> = { dob: "Date of birth", passport: "Passports", currentClub: "Current club", height: "Height", weight: "Weight", foot: "Preferred foot", clubs: "Club history" };

/** What the player reads when a PDF cannot be used (owner decision 3: a scan is refused, and the player continues with the empty form). */
export const CV_IMPORT_MESSAGES = {
  noText: "We could not find any text in this PDF. It looks like a scan or a photo of your CV, which we cannot read. Fill in the form below instead.",
  unreadable: "We could not read this PDF. Fill in the form below instead.",
  protected: "This PDF is password protected, so we cannot read it. Fill in the form below instead.",
  tooLarge: "This PDF has too many pages to read. Fill in the form below instead.",
} as const;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const pad = (value: number) => String(value).padStart(2, "0");
const monthOf = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

/** A real calendar day as YYYY-MM-DD, or "" (a 31 February, a future day or an age under 5 is not a date of birth). */
function birthDay(year: number, month: number, day: number, today: Date) {
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1950) return "";
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "";
  if (year > today.getUTCFullYear() - 5) return "";
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** The date of birth in a value: 14/03/2005, 14.03.2005, 2005-03-14, 14 March 2005, March 14th, 2005. Numbers are day first unless the second number cannot be a month. */
export function readBirthDate(value: string, today = new Date()): string {
  let match = /\b((?:19|20)\d{2})-(\d{1,2})-(\d{1,2})\b/.exec(value);
  if (match) return birthDay(Number(match[1]), Number(match[2]), Number(match[3]), today);
  match = /\b(\d{1,2})[./-](\d{1,2})[./-]((?:19|20)\d{2})\b/.exec(value);
  if (match) {
    const first = Number(match[1]), second = Number(match[2]), year = Number(match[3]);
    return second > 12 && first <= 12 ? birthDay(year, first, second, today) : birthDay(year, second, first, today);
  }
  match = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\.?,?\\s+((?:19|20)\\d{2})\\b`, "i").exec(value);
  if (match) return birthDay(Number(match[3]), monthOf(match[2]), Number(match[1]), today);
  match = new RegExp(`\\b${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+((?:19|20)\\d{2})\\b`, "i").exec(value);
  if (match) return birthDay(Number(match[3]), monthOf(match[1]), Number(match[2]), today);
  return "";
}

/** The preferred foot: Right, Left, or Both (both, either, two-footed, ambidextrous, or right and left named together). */
export function readFoot(value: string): NonNullable<CvFacts["foot"]> | "" {
  const text = value.toLowerCase();
  if (/\b(both|either|two[- ]?footed|ambidextrous)\b/.test(text)) return "Both";
  const left = /\bleft\b/.test(text), right = /\bright\b/.test(text);
  return left && right ? "Both" : left ? "Left" : right ? "Right" : "";
}

/** Issue #334: the CV's passport text, country names, at most 5, cut at a whole country so it stays within the form's 120 characters. */
export function cvPassportText(codes: readonly string[]): string {
  let out = "";
  for (const code of codes.slice(0, MAX_PASSPORTS)) {
    const next = out ? `${out}, ${passportName(code)}` : passportName(code);
    if (next.length > 120) break;
    out = next;
  }
  return out;
}

/**
 * Passports or nationalities as the form's country names ("Brazilian, Portuguese" gives "Brazil, Portugal"). Issue #334: brackets separate, the EU and passport words go, and
 * "&" or "and" inside a name are kept, so "Trinidad & Tobago" and "Bosnia and Herzegovina" stay whole (`normalizePassports`). Answers that are not a country are left out,
 * so a passport number is never kept.
 */
export function readPassports(value: string): string {
  const cleaned = value.replace(/[()]/g, ",").replace(/\b(eu|passports?)\b/gi, " ").replace(/[ \t]+/g, " ");
  return cvPassportText(normalizePassports(cleaned).codes);
}

/** A club or team name: letters, up to 120 characters, not a date or a sentence. */
const clubName = (value: string) => { const text = value.replace(/\s+/g, " ").trim().replace(/^[|:,–—-]+\s*|\s*[|:,–—-]+$/g, ""); return /\p{L}{2}/u.test(text) && text.length <= 120 && text.split(" ").length <= 8 ? text : ""; };

type Label = { field: Exclude<CvImportField, "clubs">; pattern: RegExp; /** A short, common word: only as "Label:" or on its own, never "Label value" run together. */ strict?: boolean };
const LABELS: readonly Label[] = [
  { field: "dob", pattern: /^(?:date\s+of\s+birth|birth\s*date|d\.?\s?o\.?\s?b\.?|born|birthday)/i },
  { field: "passport", pattern: /^(?:passports?(?:\s*\(s\))?|nationalit(?:y|ies)|citizenships?|eu\s+passport)/i },
  { field: "currentClub", pattern: /^(?:current\s+(?:club|team)|present\s+club)/i },
  { field: "currentClub", pattern: /^(?:club|team)/i, strict: true },
  { field: "height", pattern: /^height/i },
  { field: "weight", pattern: /^weight/i },
  { field: "foot", pattern: /^(?:preferred|strong(?:er|est)?|dominant)\s+foot|^footedness/i },
  { field: "foot", pattern: /^foot/i, strict: true },
];
const READ: Record<Label["field"], (value: string, today: Date) => string> = {
  dob: readBirthDate, passport: value => readPassports(value), currentClub: value => (isFreeAgent(value) ? "" : clubName(value)), height: value => readHeight(value), weight: value => readWeight(value), foot: value => readFoot(value) || "",
};

/** A section heading for career history (the rows under it, until the next heading, are clubs). */
const CAREER = /^(?:career(?:\s+history)?|club\s+(?:history|career)|playing\s+(?:career|history|experience)|football\s+(?:career|experience|history)|previous\s+clubs|clubs|teams|experience)\s*:?$/i;
/** Any other section heading: it ends the career history. */
const HEADING = /^(?:education|languages?|achievements?|honou?rs|awards|references?|referees|profile|summary|about(?:\s+me)?|personal(?:\s+(?:details|information|profile|statement))?|contact(?:\s+(?:details|information))?|skills|key\s+skills|statistics|stats|interests|hobbies|qualifications|attributes|strengths|coaching(?:\s+badges)?|certifications?|player\s+(?:profile|information|details)|highlights?|video)\s*:?$/i;
const YEARS = /\b((?:19|20)\d{2})(?:\/(\d{2}))?\s*(?:-|–|—|to|until|till)\s*((?:19|20)\d{2}(?:\/\d{2})?|present|current|now|today|date)\b|\b((?:19|20)\d{2})(?:\/(\d{2}))?\b/i;

/** The years of a club as the form writes them ("2022 to 2024", "2024 to present", "2025/26"), and where they are in the text; null without a year. */
function clubYears(text: string): { years: string; current: boolean; index: number; length: number } | null {
  const match = YEARS.exec(text);
  if (!match) return null;
  const end = match[3]?.toLowerCase(), current = Boolean(end && /^(present|current|now|today|date)$/.test(end));
  const years = match[1] ? `${match[1]}${match[2] ? `/${match[2]}` : ""} to ${current ? "present" : match[3] ?? ""}` : `${match[4]}${match[5] ? `/${match[5]}` : ""}`;
  return { years: years.slice(0, 30), current, index: match.index, length: match[0].length };
}
/** A club's country or division, or "" when it is not one (a number, a sentence). */
const clubCountry = (value: string) => { const text = value.replace(/\s+/g, " ").trim(); return /^[\p{L}][\p{L}0-9 .'&/-]{1,99}$/u.test(text) ? text : ""; };

/** One club row of the career history, or null: it needs a year (a range or a season) and a club name; the country comes from "(Country)", the next column or "Club, Country". */
export function readClubRow(row: readonly string[], nextRow?: readonly string[]): (CvClub & { current: boolean }) | null {
  const text = row.join(" | "), when = clubYears(text);
  if (!when) return null;
  let rest = (text.slice(0, when.index) + " | " + text.slice(when.index + when.length)).replace(/\(\s*\)/g, " ");
  rest = rest.split("|").map(part => part.trim().replace(/^[:,–—-]+\s*|\s*[:,–—-]+$/g, "").trim()).filter(Boolean).join(" | ");
  if (!rest && nextRow && !YEARS.test(nextRow.join(" "))) rest = nextRow.join(" | ");
  let name = "", country = "";
  const bracket = /^(.*?)\s*\(([^()]{2,60})\)\s*(?:\|.*)?$/.exec(rest);
  const parts = rest.split(" | ");
  if (bracket) { name = bracket[1]; country = bracket[2]; }
  else if (parts.length > 1) { name = parts[0]; country = parts[1]; }
  else { const split = /^(.*?)\s*(?:,|\s[–—-]\s)\s*(.+)$/.exec(rest); if (split) { name = split[1]; country = split[2]; } else name = rest; }
  name = clubName(name);
  return name ? { name, country: clubCountry(country), years: when.years, current: when.current } : null;
}

/** Issue #817: one fact from a text value by its field's rule, "" when it does not pass. */
export const readFact = (field: Label["field"], value: string, today = new Date()): string => READ[field](value, today);
/** Issue #817: a club given as separate parts, by the same rules as a club row; null without a club name. Months go: the form holds years ("Aug 2019 - 05/2021" is "2019 to 2021"). */
export function readClubFact(club: CvClub): CvClub | null {
  const name = clubName(club.name), years = club.years.replace(new RegExp(`\\b${MONTH}\\b\\.?`, "gi"), " ").replace(/\b\d{1,2}[/.](?=(?:19|20)\d{2}\b)/g, "");
  return name ? { name, country: clubCountry(club.country), years: clubYears(years)?.years ?? "" } : null;
}

const REFERENCES = /^(?:references?|referees)\s*:?$/i;
/**
 * Issue #817: the CV text a model may read, at most `max` characters: one line per row, columns apart with " | ". Left out, because no fact needs them: the references section
 * (other people's details), email addresses, links and phone numbers.
 */
export function cvTextForModel(rows: readonly (readonly string[])[], max: number): string {
  let inReferences = false;
  const kept = rows.filter(row => {
    const whole = row.join(" ").trim();
    if (REFERENCES.test(whole)) inReferences = true;
    else if (CAREER.test(whole) || HEADING.test(whole)) inReferences = false;
    return !inReferences;
  });
  return kept.map(row => row.join(" | ")).join("\n")
    .replace(/[^\s@|]+@[^\s@|]+\.[^\s@|]+/g, "").replace(/\b(?:https?:\/\/|www\.)\S+/gi, "")
    .replace(/\b(?:phone|mobile|tel(?:ephone)?|whatsapp|cell)\b[^\n|\d+(]{0,12}[+(\d][\d ().\/-]{6,}/gi, "").replace(/\+\d[\d ().-]{7,}\d/g, "")
    .replace(/[ \t]+\n/g, "\n").trim().slice(0, max);
}

/** The label at the start of a segment, and what follows it ("" when the segment is the label alone). */
function labelled(segment: string): { label: Label; rest: string } | null {
  for (const label of LABELS) {
    const match = label.pattern.exec(segment);
    if (!match) continue;
    const after = segment.slice(match[0].length);
    if (after && /^\p{L}/u.test(after)) continue; // "Clubs", "Footwork": a longer word, not this label
    const separated = /^\s*[:\-–—]/.test(after), rest = after.replace(/^\s*[:\-–—]?\s*/, "").trim();
    if (label.strict && rest && !separated) continue;
    return { label, rest };
  }
  return null;
}

/**
 * The facts in a CV's text rows (top to bottom, each row's segments left to right, as `readPdfText` gives them). Layouts read:
 * "Label: value" in one segment, "Label" with the value in the next column, "Label" with the value on the next row, and a career section of club rows with years.
 * The first value found for a field wins. Nothing else is read: a summary or profile paragraph is never returned.
 */
export function readCvFacts(rows: readonly (readonly string[])[], today = new Date()): CvFacts {
  const facts: CvFacts = {}, clubs: (CvClub & { current: boolean })[] = [];
  let inCareer = false;
  rows.forEach((row, index) => {
    const whole = row.join(" ").trim();
    if (CAREER.test(whole)) { inCareer = true; return; }
    if (HEADING.test(whole)) { inCareer = false; return; }
    if (inCareer && clubs.length < CV_LIMITS.clubs) {
      const club = readClubRow(row, rows[index + 1]);
      if (club) { clubs.push(club); return; }
    }
    row.forEach((segment, at) => {
      const found = labelled(segment);
      if (!found || facts[found.label.field]) return;
      // The value on the next row only when that row is not a label or a heading itself (stacked labels with no values).
      const below = rows[index + 1]?.[0] ?? "", belowFree = below && !labelled(below) && !CAREER.test(below) && !HEADING.test(below);
      const value = found.rest || (row[at + 1] && !labelled(row[at + 1]) ? row[at + 1] : "") || (at === row.length - 1 && belowFree ? below : "");
      const read = READ[found.label.field](value, today);
      if (read) (facts as Record<string, string>)[found.label.field] = read;
    });
  });
  if (clubs.length) facts.clubs = clubs.map(({ name, country, years }) => ({ name, country, years }));
  if (!facts.currentClub) { const now = clubs.find(club => club.current && !isFreeAgent(club.name)); if (now) facts.currentClub = now.name; }
  return facts;
}

/** The fields a set of facts has, in the form's order. */
export const factFields = (facts: CvFacts): CvImportField[] => CV_IMPORT_FIELDS.filter(field => field === "clubs" ? Boolean(facts.clubs?.length) : Boolean(facts[field]));

/**
 * Fills only the gaps: a fact goes in where the form is blank, and clubs only when every club row is blank. Nothing the player typed is replaced, and nothing outside the seven facts changes.
 * `filled` names what was filled. The caller shows it and does not save it: the player saves the form (owner decision 7).
 */
export function applyCvFacts(answers: CvAnswers, facts: CvFacts): { answers: CvAnswers; filled: CvImportField[] } {
  const personal = { ...answers.personal }, filled: CvImportField[] = [];
  for (const field of ["dob", "passport", "currentClub", "height", "weight", "foot"] as const) {
    const value = facts[field];
    if (value && !personal[field].trim()) { personal[field] = value; filled.push(field); }
  }
  let clubs = answers.clubs;
  if (facts.clubs?.length && clubs.every(row => !row.name && !row.country && !row.years)) { clubs = facts.clubs.slice(0, CV_LIMITS.clubs).map(row => ({ ...row })); filled.push("clubs"); }
  return { answers: { ...answers, personal, clubs }, filled };
}

/** What the form still needs before Send to team, as short names (the photo, phone and the other fields the CV cannot give). */
export function cvStillNeeded(answers: CvAnswers): string[] {
  const names: Record<string, string> = {
    name: "Full name", position: "Position", photoFileId: "Photo", "personal.dob": "Date of birth", "personal.pob": "Place of birth", "personal.passport": "Passports",
    "personal.height": "Height", "personal.weight": "Weight", "personal.foot": "Preferred foot", "contact.phone": "Phone", "contact.email": "Email", clubs: "Club history", languages: "Languages",
  };
  const errors = Object.keys(cvSubmitErrors(answers));
  return [...new Set(errors.map(path => names[path] ?? (path.startsWith("clubs.") ? "Club history" : path.startsWith("languages.") ? "Languages" : "")).filter(Boolean))];
}

/** Issue #334: the values of the filled fields before an import, so "Clear the filled details" puts back exactly those (a blank club row too), and nothing else. */
export type CvImportPrevious = Partial<{ dob: string; passport: string; currentClub: string; height: string; weight: string; foot: string; clubs: CvClub[] }>;
export function snapshotFields(answers: CvAnswers, fields: readonly CvImportField[]): CvImportPrevious {
  const previous: CvImportPrevious = {};
  for (const field of fields) {
    if (field === "clubs") previous.clubs = answers.clubs.map(row => ({ ...row }));
    else previous[field] = answers.personal[field];
  }
  return previous;
}
/** The answers with the fields of `previous` put back; every other field as it is now. */
export function restoreFields(answers: CvAnswers, previous: CvImportPrevious): CvAnswers {
  const personal = { ...answers.personal };
  for (const field of ["dob", "passport", "currentClub", "height", "weight", "foot"] as const) if (previous[field] !== undefined) personal[field] = previous[field];
  return { ...answers, personal, clubs: previous.clubs ? previous.clubs.map(row => ({ ...row })) : answers.clubs };
}

/** Issue #334: the browser's mark that the pre-call CV of this player and file was read in this session (the key is a short hash, no personal data). */
export const intakeAttemptKey = (key: string) => `fxp-cv-intake-attempted:${key}`;
/**
 * Issue #334: whether a pre-call import answer may still change the form. Not after a reload (a 409 or Try again: `gen` moved on), a switch to the upload screen, Send to team,
 * an unmount or an abort.
 */
export const intakeAnswerCurrent = (state: { gen: number; currentGen: number; mode: string; sending: boolean; mounted: boolean; aborted: boolean }) =>
  state.gen === state.currentGen && state.mode !== "upload" && !state.sending && state.mounted && !state.aborted;
