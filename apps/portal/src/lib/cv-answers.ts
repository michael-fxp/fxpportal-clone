import { z } from "zod";
import { canonicalMeasure, measureProblem } from "./body-measures";
import { MAX_PASSPORTS, normalizePassports, normalizePositions, positionProblem } from "./field-lists";

/**
 * Create CV with us (issue #164, plan 0112): the player's CV answers. The shape is the Shopify CV Generator's own (`defaultData`), so the generator needs no field mapping.
 * Pure: the browser form, the routes and the generator handoff all use these rules, so they cannot drift.
 * The draft schema accepts anything blank (autosave); the submit rules decide what must be filled before Send to team.
 */
export const CV_LIMITS = { clubs: 10, languages: 3, achievements: 3, references: 3 } as const;
export const CV_FEET = ["Right", "Left", "Both"] as const;
/** Issue #365 (R2 §6.3): plain language levels in place of "Level 1" to "Level 5". */
export const CV_LANGUAGE_LEVELS = ["Basic", "Conversational", "Fluent", "Native"] as const;
export type CvLanguageLevel = typeof CV_LANGUAGE_LEVELS[number];
/** An answer saved before issue #365 (1 to 5), read as its new name: 1 and 2 Basic, 3 Conversational, 4 Fluent, 5 Native. Stored rows are not rewritten. */
export const OLD_LANGUAGE_LEVEL: Readonly<Record<number, CvLanguageLevel>> = { 1: "Basic", 2: "Basic", 3: "Conversational", 4: "Fluent", 5: "Native" };
/**
 * The Shopify CV Generator still takes a level from 1 to 5 (`apps/shopify-theme/cv-generator`, it draws dots): each name goes as one number.
 * Basic is 2 (old 1 and 2 are both Basic now).
 */
export const GENERATOR_LANGUAGE_LEVEL: Readonly<Record<CvLanguageLevel, number>> = { Basic: 2, Conversational: 3, Fluent: 4, Native: 5 };
/** About me (issue #365): 200 to 400 characters after trimming to send. A draft may hold up to the stored limit (an older, longer answer still loads). */
export const ABOUT_ME_MIN = 200, ABOUT_ME_MAX = 400, ABOUT_ME_STORED_MAX = 3000;
export const ABOUT_ME_COPY = {
  prompt: "How you play, your main strength, and the level you're aiming for.",
  hint: "Keep it about football. No family background or how you started playing.",
  placeholder: "Box to box midfielder who wins the ball back and plays forward quickly. Strong in duels and comfortable on both feet. Looking for regular men's minutes at semi pro level in Europe.",
} as const;
/** The live count under About me: "n / 400", the trimmed length as the server counts it. */
export const aboutMeCount = (value: string) => `${value.trim().length} / ${ABOUT_ME_MAX}`;
/** The About me length problem for Send to team, or "" when 200 to 400 characters after trimming. */
export function aboutMeProblem(value: string): string {
  const length = value.trim().length;
  if (!length) return "Write a few lines about you as a player.";
  if (length < ABOUT_ME_MIN) return `Write at least ${ABOUT_ME_MIN} characters. You have ${length}.`;
  if (length > ABOUT_ME_MAX) return `Keep this to ${ABOUT_ME_MAX} characters. You have ${length}.`;
  return "";
}

export type CvClub = { name: string; country: string; years: string };
export type CvLanguage = { name: string; level: CvLanguageLevel | null };
export type CvReference = { name: string; role: string; phone: string; email: string };
export type CvStats = { season: string; appearances: string; goals: string; assists: string };
export type CvAnswers = {
  name: string; position: string; aboutMe: string;
  personal: { dob: string; pob: string; passport: string; currentClub: string; height: string; weight: string; foot: string };
  contact: { phone: string; email: string };
  stats?: CvStats;
  clubs: CvClub[];
  languages: CvLanguage[];
  achievementTitle: string; achievements: string[];
  references: CvReference[];
  photoFileId: string | null;
};

/** An uploaded CV photo's id: 32 hex and the image extension. Its key is `cvs/<contact>/answers-photo-<id>`. */
export const CV_PHOTO_ID = /^[0-9a-f]{32}\.(jpg|png|webp)$/;
export const cvPhotoKey = (contactId: string, id: string) => `cvs/${contactId}/answers-photo-${id}`;
export const CV_PHOTO_PATH = "/api/player/cv/photo/";

const text = (max: number) => z.string().max(max, `Keep this to ${max} characters.`).transform(value => value.trim());
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A real calendar day as YYYY-MM-DD ("2005-02-31" is not). */
export const isRealDate = (value: string) => { if (!DATE.test(value)) return false; const date = new Date(`${value}T00:00:00Z`); return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value; };

const club = z.object({ name: text(120), country: text(100), years: text(30) }).strict();
// Issue #365: an old 1 to 5 is read as its name (autosave of an older page may still send one); nothing else is accepted.
const language = z.object({ name: text(24), level: z.preprocess(value => (typeof value === "number" ? OLD_LANGUAGE_LEVEL[value] ?? value : value), z.enum(CV_LANGUAGE_LEVELS).nullable()) }).strict();
const reference = z.object({ name: text(120), role: text(120), phone: text(40), email: text(254) }).strict();
const stats = z.object({ season: text(40), appearances: text(20), goals: text(20), assists: text(20) }).strict();

/** The body of PUT /api/player/cv/answers: every field may be blank and lists may be empty, but nothing unknown and nothing over its limit. */
export const cvDraftSchema = z.object({
  name: text(120), position: text(120), aboutMe: text(ABOUT_ME_STORED_MAX),
  personal: z.object({ dob: z.string().max(10).transform(value => value.trim()).refine(value => !value || isRealDate(value), "Enter the date as a full date."), pob: text(120), passport: text(120), currentClub: text(120), height: text(20), weight: text(20), foot: z.union([z.literal(""), z.enum(CV_FEET)]) }).strict(),
  contact: z.object({ phone: text(40), email: text(254) }).strict(),
  stats: stats.optional(),
  clubs: z.array(club).max(CV_LIMITS.clubs, `Add up to ${CV_LIMITS.clubs} clubs.`),
  languages: z.array(language).max(CV_LIMITS.languages, `Add up to ${CV_LIMITS.languages} languages.`),
  achievementTitle: text(120),
  achievements: z.array(text(200)).max(CV_LIMITS.achievements, `Add up to ${CV_LIMITS.achievements} achievements.`),
  references: z.array(reference).max(CV_LIMITS.references, `Add up to ${CV_LIMITS.references} references.`),
  photoFileId: z.string().regex(CV_PHOTO_ID).nullable(),
}).strict();

/** A blank set of answers, with one empty club and language row so the form starts with a row to fill. */
export const emptyCvAnswers = (): CvAnswers => ({
  name: "", position: "", aboutMe: "",
  personal: { dob: "", pob: "", passport: "", currentClub: "", height: "", weight: "", foot: "" },
  contact: { phone: "", email: "" },
  stats: { season: "", appearances: "", goals: "", assists: "" },
  clubs: [{ name: "", country: "", years: "" }], languages: [{ name: "", level: null }],
  achievementTitle: "", achievements: [], references: [], photoFileId: null,
});

/** Parses stored answers; a row that cannot be read starts blank rather than failing the page. */
export function readCvAnswers(json: string | null | undefined): CvAnswers {
  if (!json) return emptyCvAnswers();
  try { const parsed = cvDraftSchema.safeParse(JSON.parse(json)); return parsed.success ? parsed.data as CvAnswers : emptyCvAnswers(); } catch { return emptyCvAnswers(); }
}

/** Issue #334: true when the answers hold something beyond the identity fields (name, email, phone, date of birth), so the CV form skips its start choice. */
export const hasProfilePrefill = (answers: CvAnswers) =>
  [answers.position, answers.personal.passport, answers.personal.currentClub, answers.personal.height, answers.personal.weight, answers.personal.foot].some(value => value.trim() !== "");

/** Issue #334: true when any answer is filled (prefilled or typed): the upload screen then offers "Back to form" instead of "Start blank instead". */
export function cvHasAnswers(answers: CvAnswers): boolean {
  const filled = (values: readonly unknown[]) => values.some(value => (typeof value === "string" ? value.trim() !== "" : value !== null && value !== undefined));
  return filled([answers.name, answers.position, answers.aboutMe, answers.achievementTitle, answers.photoFileId, ...Object.values(answers.personal), ...Object.values(answers.contact), ...Object.values(answers.stats ?? {}), ...answers.achievements])
    || answers.clubs.some(row => filled(Object.values(row))) || answers.languages.some(row => filled([row.name, row.level])) || answers.references.some(row => filled(Object.values(row)));
}

export const CV_REQUIRED_MESSAGES = {
  name: "Enter your full name.", position: "Choose your position.", photoFileId: "Add a photo of yourself.",
  "personal.dob": "Enter your date of birth.", "personal.pob": "Enter your place of birth.", "personal.passport": "Choose your passport countries.",
  "personal.height": "Enter your height.", "personal.weight": "Enter your weight.", "personal.foot": "Choose your preferred foot.", "contact.phone": "Enter your phone number.", "contact.email": "Enter your email address.",
  clubs: "Add at least one club.", languages: "Add at least one language.",
} as const;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The rules for Send to team: required fields not blank; About me 200 to 400 characters; a club needs name, country and years; a language needs a name and a level. Answers `{ <path>: message }`, empty when it may be sent.
 * Rows that are entirely blank are ignored (the form keeps an empty row to type in); a part-filled row must be completed.
 */
export function cvSubmitErrors(answers: CvAnswers): Record<string, string> {
  const errors: Record<string, string> = {}, need = (path: keyof typeof CV_REQUIRED_MESSAGES, value: unknown) => { if (!value || (typeof value === "string" && !value.trim())) errors[path] = CV_REQUIRED_MESSAGES[path]; };
  need("name", answers.name); need("position", answers.position); need("photoFileId", answers.photoFileId);
  need("personal.dob", answers.personal.dob); need("personal.pob", answers.personal.pob); need("personal.passport", answers.personal.passport);
  need("personal.foot", answers.personal.foot);
  // Issue #622: height (140 to 220 cm) and weight (40 to 130 kg) are required and must read as a number in range. A draft may hold anything (autosave), older free text included.
  for (const measure of ["height", "weight"] as const) { const problem = measureProblem(measure, answers.personal[measure]); if (problem) errors[`personal.${measure}`] = problem; }
  need("contact.phone", answers.contact.phone); need("contact.email", answers.contact.email);
  if (answers.contact.email && !EMAIL.test(answers.contact.email)) errors["contact.email"] = "Enter a valid email address.";
  // Issue #365: About me is required, 200 to 400 characters. An older, longer answer loads unchanged and must be shortened before it is sent.
  const about = aboutMeProblem(answers.aboutMe);
  if (about) errors.aboutMe = about;
  // Issue #277: the position and passports come from the lists. A draft may hold older free text (autosave takes anything); Send to team needs list values.
  const positions = normalizePositions(answers.position), passports = normalizePassports(answers.personal.passport);
  if (answers.position.trim() && positions.unknown.length) errors.position = "Pick your positions from the list.";
  // Issue #360: the one position rule set (slots and blocked pairs), with its reason.
  else if (positionProblem(positions.codes)) errors.position = positionProblem(positions.codes);
  if (answers.personal.passport.trim() && (passports.unknown.length || passports.codes.length > MAX_PASSPORTS)) errors["personal.passport"] = `Pick up to ${MAX_PASSPORTS} passport countries from the list.`;
  const clubs = answers.clubs.map((row, index) => ({ row, index })).filter(({ row }) => row.name || row.country || row.years);
  if (!clubs.length) errors.clubs = CV_REQUIRED_MESSAGES.clubs;
  for (const { row, index } of clubs) {
    if (!row.name) errors[`clubs.${index}.name`] = "Enter the club name.";
    if (!row.country) errors[`clubs.${index}.country`] = "Enter the country or division.";
    if (!row.years) errors[`clubs.${index}.years`] = "Enter the years, for example 2022 to 2024.";
  }
  const languages = answers.languages.map((row, index) => ({ row, index })).filter(({ row }) => row.name || row.level !== null);
  if (!languages.length) errors.languages = CV_REQUIRED_MESSAGES.languages;
  for (const { row, index } of languages) {
    if (!row.name) errors[`languages.${index}.name`] = "Enter the language.";
    if (row.level === null) errors[`languages.${index}.level`] = "Choose a level.";
  }
  answers.references.forEach((row, index) => { if (row.email && !EMAIL.test(row.email)) errors[`references.${index}.email`] = "Enter a valid email address."; });
  return errors;
}

/** The submitted copy: blank rows dropped, so admins and the generator read only what was filled in. Height and weight are written as "<cm> cm" and "<kg> kg" (issue #622). */
export function compactCvAnswers(answers: CvAnswers): CvAnswers {
  return {
    ...answers,
    personal: { ...answers.personal, height: canonicalMeasure("height", answers.personal.height), weight: canonicalMeasure("weight", answers.personal.weight) },
    clubs: answers.clubs.filter(row => row.name || row.country || row.years),
    languages: answers.languages.filter(row => row.name || row.level !== null),
    achievements: answers.achievements.filter(Boolean),
    references: answers.references.filter(row => row.name || row.role || row.phone || row.email),
  };
}

/** `YYYY-MM-DD` as the generator's `DD/MM/YYYY`; anything else unchanged. */
export const generatorDate = (value: string) => { const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value); return match ? `${match[3]}/${match[2]}/${match[1]}` : value; };

/** The generator's `defaultData` shape, always complete. `photo` is filled by the page from the signed URL. */
export type GeneratorData = {
  name: string; position: string; summary: string;
  personal: CvAnswers["personal"]; contact: CvAnswers["contact"];
  achievementTitle: string; achievements: string[]; clubs: CvClub[]; languages: GeneratorLanguage[]; references: CvReference[];
  photo: null;
};
/** A language as the Shopify generator takes it: a level from 1 to 5 (see `GENERATOR_LANGUAGE_LEVEL`). */
export type GeneratorLanguage = { name: string; level: number | null };
/** The generator paths that must not be blank on the CV. `summary` is always blank here: the admin writes it from About me. */
const GENERATOR_REQUIRED = ["name", "position", "summary", "personal.dob", "personal.pob", "personal.passport", "personal.height", "personal.foot", "contact.phone", "contact.email"] as const;

/**
 * Submitted answers as the generator's data, with the blank required paths in `missing` (for example `summary` or `languages.0.level`). Blank optional fields stay blank;
 * an empty required list gets one blank row so the admin has a row to fill. No sample defaults are added.
 */
export function toGeneratorData(answers: CvAnswers): { data: GeneratorData; aboutMe: string; missing: string[] } {
  const data: GeneratorData = {
    name: answers.name, position: answers.position, summary: "",
    personal: { ...answers.personal, dob: generatorDate(answers.personal.dob) }, contact: { ...answers.contact },
    achievementTitle: answers.achievementTitle, achievements: [...answers.achievements],
    clubs: answers.clubs.length ? answers.clubs.map(row => ({ ...row })) : [{ name: "", country: "", years: "" }],
    languages: answers.languages.length ? answers.languages.map(row => ({ name: row.name, level: row.level ? GENERATOR_LANGUAGE_LEVEL[row.level] : null })) : [{ name: "", level: null }],
    references: answers.references.map(row => ({ ...row })),
    photo: null,
  };
  const missing: string[] = GENERATOR_REQUIRED.filter(path => !String(path.split(".").reduce<unknown>((value, key) => (value as Record<string, unknown>)?.[key], data) ?? "").trim());
  data.clubs.forEach((row, index) => { for (const key of ["name", "country", "years"] as const) if (!row[key]) missing.push(`clubs.${index}.${key}`); });
  data.languages.forEach((row, index) => { if (!row.name) missing.push(`languages.${index}.name`); if (row.level === null) missing.push(`languages.${index}.level`); });
  if (!answers.photoFileId) missing.push("photo");
  return { data, aboutMe: answers.aboutMe, missing };
}

/** The form's section titles, in the generator's order. The admin's read-only panel uses them too. */
export const CV_SECTIONS = ["Player identity", "Personal details", "Stats", "Club history", "Languages", "Achievements", "References", "About me"] as const;

/** The section each error path belongs to (Send to team opens the sections with a problem; the journey tracker counts the finished ones). */
export function cvSectionOf(path: string): typeof CV_SECTIONS[number] {
  if (path === "name" || path === "position" || path === "photoFileId") return "Player identity";
  if (path.startsWith("personal.") || path.startsWith("contact.")) return "Personal details";
  if (path.startsWith("stats.")) return "Stats";
  if (path.startsWith("clubs")) return "Club history";
  if (path.startsWith("languages")) return "Languages";
  if (path.startsWith("achievement")) return "Achievements";
  if (path.startsWith("references")) return "References";
  return "About me";
}
/** The sections Send to team needs something in: those an empty form has a problem in (Player identity, Personal details, Club history, Languages, About me). */
export const CV_REQUIRED_SECTIONS: readonly typeof CV_SECTIONS[number][] = CV_SECTIONS.filter(section => Object.keys(cvSubmitErrors(emptyCvAnswers())).some(path => cvSectionOf(path) === section));
/** Issue #368: how many of the required sections are ready to send ("3 of 5 sections" in the journey tracker): no problem left in them. */
export function cvSectionsDone(answers: CvAnswers): { done: number; total: number } {
  const problems = new Set(Object.keys(cvSubmitErrors(answers)).map(cvSectionOf));
  return { done: CV_REQUIRED_SECTIONS.filter(section => !problems.has(section)).length, total: CV_REQUIRED_SECTIONS.length };
}
