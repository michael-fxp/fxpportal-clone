import type { SetupAnswers } from "./payment-plan";

/**
 * Issue #705: the Onboard Player form's 5 Edit modals and the fields each one holds. The page shows a summary of these fields; a save with an error in one of them opens its modal
 * and puts focus on the field. Pure: no React, so the form and the tests share the routing.
 */
export const MODAL_IDS = ["player", "custom", "payer", "why", "letter"] as const;
export type ModalId = typeof MODAL_IDS[number];

/** The fields of each modal (the issue's table), by the key their errors come in. */
export const MODAL_FIELDS: Record<ModalId, readonly string[]> = {
  player: ["firstName", "lastName", "playerEmail", "phoneCountry", "whatsappNational", "country", "dateOfBirth"],
  custom: ["customAmount", "offerExpiresOn", "offerExpiresTime"],
  payer: ["payerKind", "payerName", "payerEmail", "payerPhoneCountry", "payerWhatsappNational"],
  why: ["window1Why", "window2Why"],
  letter: ["strategyCallOn", "playingLevelDetail", "countriesTried", "callAnswer", "route", "targetCountry", "caseStudy", "letterOpening", "pathway"],
};

export const MODAL_TITLE: Record<ModalId, string> = {
  player: "Edit player details", custom: "Custom amount & deadline", payer: "Edit payer details", why: "Edit staircase rationale", letter: "Edit acceptance letter & route",
};

/**
 * Every answer key in the order it sits on the page (and in its modal), so "the first error" is the one a person meets first reading down the form. Keys the form never draws
 * (the old form's) are not here and come last.
 */
export const PAGE_ORDER: readonly string[] = [
  "leadContactId", "firstName", "lastName", "playerEmail", "phoneCountry", "whatsappNational", "country", "dateOfBirth", "passports", "positions",
  "package", "priceRowId", "paymentOption", "customAmount", "splitFirst", "splitSecond", "instalments", "expiryPreset", "offerExpiresOn", "offerExpiresTime", "euHome", "currency",
  "payerIsPlayer", "payerKind", "payerName", "payerEmail", "payerPhoneCountry", "payerWhatsappNational", "billingStreet", "billingCity", "billingPostcode", "billingCountry",
  "commitment", "provenSpender", "window1", "window1Level", "window1Why", "window2Months", "window2Level", "window2Why",
  "strategyCallOn", "route", "targetCountry", "caseStudy", "playingLevelDetail", "countriesTried", "callAnswer", "routeConfirmed", "letterOpening", "pathway",
  "playingLevel", "goalMove", "goalMoveOther", "goalPurposes", "goalPurposeOther", "targetRegions", "struggles", "struggleOther", "struggleProblemLine", "struggleFixLine", "struggleFixGroup",
  "consent",
];
const baseKey = (key: string) => key.split(".")[0];
const rank = (key: string) => { const at = PAGE_ORDER.indexOf(baseKey(key)); return at < 0 ? PAGE_ORDER.length : at; };

/** The error key a person meets first on the page: lowest in page order; keys the page does not know keep their given order, after the others. */
export function firstErrorKey(errors: Readonly<Record<string, string>>): string | undefined {
  const keys = Object.keys(errors).filter(key => errors[key]);
  return keys.map((key, index) => ({ key, index })).sort((a, b) => rank(a.key) - rank(b.key) || a.index - b.index)[0]?.key;
}

/**
 * The modal that holds the field of an error key, or undefined when the field stays on the page. The onboard-by date is in the Custom modal only while the Custom date segment is
 * chosen (otherwise its error is shown under the Onboard by segments).
 */
export function modalOf(key: string, setup: Pick<SetupAnswers, "expiryPreset">): ModalId | undefined {
  const base = baseKey(key);
  if ((base === "offerExpiresOn" || base === "offerExpiresTime") && setup.expiryPreset !== "custom") return undefined;
  return MODAL_IDS.find(id => MODAL_FIELDS[id].includes(base));
}

/** The errors of the fields in one modal (the summary of the page shows them in red). */
export function modalErrors(errors: Readonly<Record<string, string>>, id: ModalId, setup: Pick<SetupAnswers, "expiryPreset">): Record<string, string> {
  return Object.fromEntries(Object.entries(errors).filter(([key]) => errors[key] && modalOf(key, setup) === id));
}
