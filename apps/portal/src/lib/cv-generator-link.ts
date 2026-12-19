import { GENERATOR_LANGUAGE_LEVEL } from "./cv-answers";
import type { CvAnswers, CvLanguageLevel } from "./cv-answers";
import { GENERATOR_ORIGIN } from "./cv-generator-handoff";

/**
 * Issue #675: the CV Generator link that carries the submitted CV form answers in the URL (`?cv=`), the format the old GHL workflow sent. Pure: no I/O, so CV Review builds it
 * on the server each time it loads (a resubmission is a new link by itself) and the tests feed it to the generator's own loader. The token button (issue #164) is the private path;
 * this link holds personal data (email, phone, date of birth, references) in a URL, so only admins are given it (`cv.generatorLink`).
 */
export const GENERATOR_PAGE_URL = `${GENERATOR_ORIGIN}/pages/admin-cv-generator-2026`;
/** A link longer than this may not paste or open whole: CV Review warns and points to Open CV Generator. */
export const GENERATOR_LINK_MAX = 8000;
export const NO_GHL_PHOTO_NOTE = "No GHL photo: use Open CV Generator for the form photo.";
export const LINK_TOO_LONG_NOTE = "This link is longer than 8,000 characters, so it may not paste or open whole. Use Open CV Generator instead.";

/** The JSON the generator's `?cv=` loader (`readWorkflowPayloadFromUrl`, `mapWorkflowPayloadToEditor`) reads. Every field is a string, a list of strings or a list of rows; a blank field is `""`. */
export type LegacyCvPayload = {
  personal: {
    fullName: string; dateOfBirth: string; placeOfBirth: string; currentCountryOfResidence: string; passport: string; currentClub: string;
    primaryPosition: string; secondaryPosition: string; height: string; weight: string; preferredFoot: string; education: string;
    /** The photo URL on the player's GHL contact, "" with none. */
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

export type GeneratorLink = { url: string; payload: LegacyCvPayload; /** Longer than `GENERATOR_LINK_MAX`. */ tooLong: boolean; /** No GHL photo: `payload.personal.photo` is "". */ photoMissing: boolean };
/** What CV Review's browser side gets: the URL and the two notes' conditions, not the payload. */
export type CvGeneratorLinkView = Pick<GeneratorLink, "url" | "tooLong" | "photoMissing">;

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

/** The link for one CV's submitted answers and the photo URL on the player's GHL contact (`null`: none). */
export function buildGeneratorLink(answers: CvAnswers, ghlPhotoUrl: string | null): GeneratorLink {
  const photo = ghlPhotoUrl?.trim() ?? "";
  const payload = legacyCvPayload(answers, photo);
  const url = `${GENERATOR_PAGE_URL}?cv=${encodeURIComponent(JSON.stringify(payload))}`;
  return { url, payload, tooLong: url.length > GENERATOR_LINK_MAX, photoMissing: photo === "" };
}
