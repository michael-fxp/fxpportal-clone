import { GENERATOR_LANGUAGE_LEVEL } from "./cv-answers";
import type { CvAnswers, CvLanguageLevel } from "./cv-answers";

/**
 * Issue #675, changed by issue #695: the CV Generator link that carries the submitted CV form answers in the URL (`?cv=`), the format the old GHL workflow sent. It is the only way an admin reaches the
 * generator from CV Review (the token handoff, Open CV Generator, is gone). Pure: no I/O, so CV Review builds it on the server each time it loads (a resubmission is a new link by itself) and the tests
 * feed it to the generator's own loader. The link holds personal data (email, phone, date of birth, references) in a URL, so only admins are given it (`cv.generatorLink`).
 * The photo is a URL, never image data, so the link stays far under the length limit.
 */
export const GENERATOR_ORIGIN = "https://futxperform.com";
export const GENERATOR_PAGE_URL = `${GENERATOR_ORIGIN}/pages/admin-cv-generator-2026`;
/** A link longer than this may not paste or open whole: CV Review warns. */
export const GENERATOR_LINK_MAX = 8000;
export const NO_PHOTO_NOTE = "No photo on the CV form or in GHL. Ask the player for one.";
export const LINK_TOO_LONG_NOTE = "This link is longer than 8,000 characters, so it may not paste or open whole. Ask the player to shorten their About me or references.";

/** The JSON the generator's `?cv=` loader (`readWorkflowPayloadFromUrl`, `mapWorkflowPayloadToEditor`) reads. Every field is a string, a list of strings or a list of rows; a blank field is `""`. */
export type LegacyCvPayload = {
  personal: {
    fullName: string; dateOfBirth: string; placeOfBirth: string; currentCountryOfResidence: string; passport: string; currentClub: string;
    primaryPosition: string; secondaryPosition: string; height: string; weight: string; preferredFoot: string; education: string;
    /** The photo's URL: the form photo's public copy, else the photo on the player's GHL contact, "" with neither (`generatorPhoto`). */
    photo: string;
  };
  contact: { email: string; phone: string };
  /** The player's About me as written (issue #675 decision 5), no AI step. */
  profile: { generatedSummary: string };
  /** Parallel lists: row `i` is `clubNames[i]`, `countries[i]`, `years[i]`. The loader drops a blank cell from its list, so a row must be complete: Send to team requires all three (`cvSubmitErrors`). */
  clubHistory: { clubNames: string[]; countries: string[]; years: string[] };
  languages: { names: { language: string; proficiency: string }[]; proficiencies: string };
  /** `achievementTitle` is read by the loader too (the player's own heading above their achievements). */
  additional: { achievementTitle: string; achievements: string[]; references: { name: string; role: string; phone: string; email: string }[] };
};

/** Where the link's photo came from: the form's public copy first, the GHL contact's photo only when the form has none (older submissions), else none. */
export type GeneratorPhotoSource = "form" | "ghl" | "none";
export type GeneratorLink = { url: string; /** Longer than `GENERATOR_LINK_MAX`. */ tooLong: boolean; photo: GeneratorPhotoSource };
/** The photo URLs the portal knows for a player, each null with none. */
export type GeneratorPhotos = { form: string | null; ghl: string | null };

export function generatorPhoto(photos: GeneratorPhotos): { url: string; source: GeneratorPhotoSource } {
  const form = photos.form?.trim() ?? "", ghl = photos.ghl?.trim() ?? "";
  return form ? { url: form, source: "form" } : ghl ? { url: ghl, source: "ghl" } : { url: "", source: "none" };
}


/**
 * A language level as the loader reads it: the generator's level number (`GENERATOR_LANGUAGE_LEVEL`) then a word, "5 — Native or Bilingual" (the issue's own example). The loader takes the
 * number (its own `normalizeIncomingLanguageLevel`); the other three words are the portal's level names, which the loader also recognises.
 */
const PROFICIENCY_WORD: Readonly<Record<CvLanguageLevel, string>> = { Basic: "Basic", Conversational: "Conversational", Fluent: "Fluent", Native: "Native or Bilingual" };
export const legacyProficiency = (level: CvLanguageLevel | null) => (level ? `${GENERATOR_LANGUAGE_LEVEL[level]} — ${PROFICIENCY_WORD[level]}` : "");

/** `"ST, CAM, LW"`: the first is the primary position, the rest are secondary (the order the form saves them in). */
const positionParts = (value: string) => value.split(",").map(part => part.trim()).filter(Boolean);

export function legacyCvPayload(answers: CvAnswers, photo: string): LegacyCvPayload {
  const [primary = "", ...secondary] = positionParts(answers.position);
  const clubs = answers.clubs.filter(row => row.name || row.country || row.years);
  const languages = answers.languages.filter(row => row.name);
  return {
    personal: {
      fullName: answers.name, dateOfBirth: answers.personal.dob, placeOfBirth: answers.personal.pob, currentCountryOfResidence: "", passport: answers.personal.passport, currentClub: answers.personal.currentClub,
      primaryPosition: primary, secondaryPosition: secondary.join(", "), height: answers.personal.height, weight: answers.personal.weight, preferredFoot: answers.personal.foot, education: "", photo,
    },
    contact: { email: answers.contact.email, phone: answers.contact.phone },
    profile: { generatedSummary: answers.aboutMe },
    clubHistory: { clubNames: clubs.map(row => row.name), countries: clubs.map(row => row.country), years: clubs.map(row => row.years) },
    languages: { names: languages.map(row => ({ language: row.name, proficiency: legacyProficiency(row.level) })), proficiencies: languages.map(row => legacyProficiency(row.level)).join(" | ") },
    additional: {
      achievementTitle: answers.achievementTitle, achievements: answers.achievements.filter(Boolean),
      references: answers.references.filter(row => row.name || row.role || row.phone || row.email).map(row => ({ name: row.name, role: row.role, phone: row.phone, email: row.email })),
    },
  };
}

/** The link for one CV's submitted answers and the photos the portal knows for the player. */
export function buildGeneratorLink(answers: CvAnswers, photos: GeneratorPhotos): GeneratorLink {
  const photo = generatorPhoto(photos);
  const url = `${GENERATOR_PAGE_URL}?cv=${encodeURIComponent(JSON.stringify(legacyCvPayload(answers, photo.url)))}`;
  return { url, tooLong: url.length > GENERATOR_LINK_MAX, photo: photo.source };
}
