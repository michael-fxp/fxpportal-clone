import { LETTER_VERSION_LABEL } from "./pathway";
import type { LetterVersion } from "./pathway";

/**
 * Issue #371: the Onboard Player form's four numbered sections that open and close (the owner's mockup), and which section each answer lives in, so a save with an
 * error in a closed section opens that section before focus moves to the first error. Consent is not here: it is always shown.
 */
export const SECTION_KEYS = ["player", "payment", "pathway", "letter"] as const;
export type SectionKey = typeof SECTION_KEYS[number];
export type OpenSections = Record<SectionKey, boolean>;

/** Player and Payment setup open, Pathway and Acceptance Letter closed: the form starts short. */
export const DEFAULT_OPEN: OpenSections = { player: true, payment: true, pathway: false, letter: false };

export const allOpen = (open: OpenSections) => SECTION_KEYS.every(key => open[key]);
export const setAll = (value: boolean): OpenSections => ({ player: value, payment: value, pathway: value, letter: value });

const FIELDS: Record<SectionKey, readonly string[]> = {
  player: [
    "firstName", "lastName", "respondentRole", "playerEmail", "parentName", "guardianEmail", "phoneCountry", "whatsappNational",
    "leadContactId", "country", "dateOfBirth", "nationality", "passports", "positions",
  ],
  payment: [
    "program", "currency", "totalPrice", "paymentPlan", "amountPaid", "paymentDate", "paymentNotes",
    "package", "priceRowId", "paymentOption", "btPrice", "customAmount", "instalments", "splitFirst", "splitSecond", "offerExpiresOn", "offerExpiresTime", "offerZone", "expiryPreset", "euHome",
    "payerIsPlayer", "payerKind", "payerName", "payerEmail", "payerPhoneCountry", "payerWhatsappNational",
  ],
  pathway: ["commitment", "provenSpender", "windows", "window1", "window1Level", "window1Why", "window2Months", "window2Level", "window2Why"],
  letter: [
    "strategyCallOn", "playingLevel", "playingLevelDetail", "goalMove", "goalMoveOther", "goalPurposes", "goalPurposeOther", "targetRegions", "struggles", "struggleOther",
    "struggleProblemLine", "struggleFixLine", "struggleFixGroup", "letterOpening", "route", "targetCountry", "caseStudy", "routeConfirmed", "pathway",
    "countriesTried", "callAnswer",
  ],
};
const SECTION_OF = new Map(SECTION_KEYS.flatMap(section => FIELDS[section].map(field => [field, section] as const)));

/** The section an error key belongs to ("instalments.2.amount" reads as "instalments"); undefined for consent and unknown keys. */
export const sectionOf = (key: string): SectionKey | undefined => SECTION_OF.get(key.split(".")[0]);

/** The open state after a save with these errors: every section holding one opens, the others stay as they were. */
export function openForErrors(open: OpenSections, errorKeys: Iterable<string>): OpenSections {
  const next = { ...open };
  for (const key of errorKeys) { const section = sectionOf(key); if (section) next[section] = true; }
  return next;
}

/** The Pathway section's tag: the letter version the verbal commitment gives, live. */
export const pathwayTag = (version: LetterVersion) => `Letter: ${LETTER_VERSION_LABEL[version]}`;

/** The form's page header (issue #371: the form draws it). Issue #539: its streamed placeholder draws the same, so the title does not move when the form arrives. */
export const ONBOARDING_TITLE = { title: "Onboard Player", subtitle: "Register a new player, configure payment terms, and prepare their acceptance letter." } as const;
