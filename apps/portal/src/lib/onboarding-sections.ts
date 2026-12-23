import { LETTER_VERSION_LABEL } from "./pathway";
import type { LetterVersion } from "./pathway";

/**
 * Issue #371 and #705: the Onboard Player form's four numbered sections (always open), and which section each answer lives in, so the section header can count the errors of a
 * save, also those in fields that sit in an Edit modal. Consent is not here: it is always shown and has no count.
 */
export const SECTION_KEYS = ["player", "payment", "pathway", "letter"] as const;
export type SectionKey = typeof SECTION_KEYS[number];

const FIELDS: Record<SectionKey, readonly string[]> = {
  player: [
    "firstName", "lastName", "respondentRole", "playerEmail", "parentName", "guardianEmail", "phoneCountry", "whatsappNational",
    "leadContactId", "country", "dateOfBirth", "passports", "positions",
  ],
  payment: [
    "program", "currency", "totalPrice", "paymentPlan", "amountPaid", "paymentDate", "paymentNotes",
    "package", "priceRowId", "paymentOption", "btPrice", "customAmount", "instalments", "splitFirst", "splitSecond", "offerExpiresOn", "offerExpiresTime", "offerZone", "expiryPreset", "euHome",
    "payerIsPlayer", "payerKind", "payerName", "payerEmail", "payerPhoneCountry", "payerWhatsappNational", "billingStreet", "billingCity", "billingPostcode", "billingCountry",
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

/** Issue #705: how many fields of a section have an error ("instalments.1.amount" and "instalments.2.amount" count as two). Errors of no section (consent) count nowhere. */
export const sectionErrorCount = (errors: Readonly<Record<string, string>>, section: SectionKey): number => Object.keys(errors).filter(key => errors[key] && sectionOf(key) === section).length;

/** The Pathway section's tag: the letter version the verbal commitment gives, live. */
export const pathwayTag = (version: LetterVersion) => `Letter: ${LETTER_VERSION_LABEL[version]}`;

/** The form's page header (issue #371: the form draws it). Issue #539: its streamed placeholder draws the same, so the title does not move when the form arrives. */
export const ONBOARDING_TITLE = { title: "Onboard Player", subtitle: "Register a new player, configure payment terms, and prepare their acceptance letter." } as const;
