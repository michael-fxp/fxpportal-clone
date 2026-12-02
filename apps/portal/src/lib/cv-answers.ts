import { z } from "zod";
import { MAX_PASSPORTS, normalizePassports, normalizePositions, positionProblem } from "./field-lists";

/**
 * Create CV with us (issue #164, plan 0112): the player's CV answers. The shape is the Shopify CV Generator's own (`defaultData`), so the generator needs no field mapping.
 * Pure: the browser form, the routes and the generator handoff all use these rules, so they cannot drift.
 * The draft schema accepts anything blank (autosave); the submit rules decide what must be filled before Send to team.
 */
export const CV_LIMITS = { clubs: 10, languages: 3, achievements: 3, references: 3 } as const;
export const CV_FEET = ["Right", "Left", "Both"] as const;
export const CV_LANGUAGE_LEVELS = [1, 2, 3, 4, 5] as const;
export type CvLanguageLevel = typeof CV_LANGUAGE_LEVELS[number];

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
const isRealDate = (value: string) => { if (!DATE.test(value)) return false; const date = new Date(`${value}T00:00:00Z`); return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value; };

const club = z.object({ name: text(120), country: text(100), years: text(30) }).strict();
const language = z.object({ name: text(24), level: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.null()]) }).strict();
const reference = z.object({ name: text(120), role: text(120), phone: text(40), email: text(254) }).strict();
const stats = z.object({ season: text(40), appearances: text(20), goals: text(20), assists: text(20) }).strict();

/** The body of PUT /api/player/cv/answers: every field may be blank and lists may be empty, but nothing unknown and nothing over its limit. */
export const cvDraftSchema = z.object({
  name: text(120), position: text(120), aboutMe: text(3000),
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

/** What the GHL contact gives the form at the start (name, email, phone, date of birth). Blank values stay blank. */
export function prefillCvAnswers(contact: { name?: string; email?: string; phone?: string; dateOfBirth?: string | number | null }): CvAnswers {
  const answers = emptyCvAnswers(), dob = contact.dateOfBirth;
  answers.name = (contact.name ?? "").trim().slice(0, 120);
  answers.contact.email = (contact.email ?? "").trim().slice(0, 254);
  answers.contact.phone = (contact.phone ?? "").trim().slice(0, 40);
  if (dob !== null && dob !== undefined && dob !== "") { const date = new Date(dob); if (!Number.isNaN(date.getTime())) answers.personal.dob = date.toISOString().slice(0, 10); }
  return answers;
}

export const CV_REQUIRED_MESSAGES = {
  name: "Enter your full name.", position: "Choose your position.", photoFileId: "Add a photo of yourself.",
  "personal.dob": "Enter your date of birth.", "personal.pob": "Enter your place of birth.", "personal.passport": "Choose your passport countries.",
  "personal.height": "Enter your height.", "personal.foot": "Choose your preferred foot.", "contact.phone": "Enter your phone number.", "contact.email": "Enter your email address.",
  clubs: "Add at least one club.", languages: "Add at least one language.",
} as const;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The rules for Send to team: required fields not blank; a club needs name, country and years; a language needs a name and a level. Answers `{ <path>: message }`, empty when it may be sent.
 * Rows that are entirely blank are ignored (the form keeps an empty row to type in); a part-filled row must be completed.
 */
export function cvSubmitErrors(answers: CvAnswers): Record<string, string> {
  const errors: Record<string, string> = {}, need = (path: keyof typeof CV_REQUIRED_MESSAGES, value: unknown) => { if (!value || (typeof value === "string" && !value.trim())) errors[path] = CV_REQUIRED_MESSAGES[path]; };
  need("name", answers.name); need("position", answers.position); need("photoFileId", answers.photoFileId);
  need("personal.dob", answers.personal.dob); need("personal.pob", answers.personal.pob); need("personal.passport", answers.personal.passport);
  need("personal.height", answers.personal.height); need("personal.foot", answers.personal.foot);
  need("contact.phone", answers.contact.phone); need("contact.email", answers.contact.email);
  if (answers.contact.email && !EMAIL.test(answers.contact.email)) errors["contact.email"] = "Enter a valid email address.";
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

/** The submitted copy: blank rows dropped, so admins and the generator read only what was filled in. */
export function compactCvAnswers(answers: CvAnswers): CvAnswers {
  return {
    ...answers,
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
  achievementTitle: string; achievements: string[]; clubs: CvClub[]; languages: CvLanguage[]; references: CvReference[];
  photo: null;
};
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
    languages: answers.languages.length ? answers.languages.map(row => ({ ...row })) : [{ name: "", level: null }],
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
