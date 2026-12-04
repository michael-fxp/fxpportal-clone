/**
 * Issue #428: the SEPA countries, so a player paying in EUR opens on the right FXP account. SEPA-zone countries open on the SEPA account (`bank:EUR`); every other country opens on
 * the SWIFT account (`bank:EUR:swift`). The player can switch on the payment screen.
 *
 * Source: European Payments Council, "EPC List of SEPA Scheme Countries" (EPC409-09 v8.0, 24 December 2025), 41 countries:
 * https://www.europeanpaymentscouncil.eu/document-library/other/epc-list-sepa-scheme-countries
 * - the 27 EU member states;
 * - the other EEA states: Iceland, Liechtenstein and Norway;
 * - Switzerland, the United Kingdom, Monaco, San Marino, Vatican City State and Andorra;
 * - Albania, Montenegro (admitted 21 Nov 2024), Moldova, North Macedonia (6 Mar 2025) and Serbia (22 May 2025).
 * The same list names territories that have their own ISO code: Åland (Finland); French Guiana, Guadeloupe, Martinique, Mayotte, Réunion, Saint Barthélemy, Saint Martin and
 * Saint Pierre and Miquelon (France); Gibraltar, Guernsey, Jersey and the Isle of Man (United Kingdom). The Azores, Madeira, the Canary Islands, Ceuta and Melilla share their
 * country's code.
 */
const EU = ["at", "be", "bg", "hr", "cy", "cz", "dk", "ee", "fi", "fr", "de", "gr", "hu", "ie", "it", "lv", "lt", "lu", "mt", "nl", "pl", "pt", "ro", "sk", "si", "es", "se"] as const;
const EEA = ["is", "li", "no"] as const;
const OTHER = ["ch", "gb", "mc", "sm", "va", "ad", "al", "me", "md", "mk", "rs"] as const;
const TERRITORIES = ["ax", "gf", "gp", "mq", "yt", "re", "bl", "mf", "pm", "gi", "gg", "je", "im"] as const;
/** ISO 3166-1 alpha-2 codes (lower case) of the SEPA scheme countries and territories. */
export const SEPA_COUNTRIES: readonly string[] = [...EU, ...EEA, ...OTHER, ...TERRITORIES];
const SEPA = new Set<string>(SEPA_COUNTRIES);

export const isSepaCountry = (country: string) => SEPA.has(country.trim().toLowerCase());

/** The two FXP EUR accounts: SEPA (`bank:EUR`) and SWIFT (`bank:EUR:swift`). */
export const EUR_ACCOUNTS = ["sepa", "swift"] as const;
export type EurAccount = typeof EUR_ACCOUNTS[number];
/** The payment screen's tab labels (issue #428, decision 1), word for word. */
export const EUR_ACCOUNT_LABEL: Record<EurAccount, string> = { sepa: "From the EU (SEPA)", swift: "From outside the EU (SWIFT)" };

/**
 * The EUR account a player opens on (issue #428, decision 2): SEPA for a SEPA country, SWIFT for any other. A blank country (a plan saved without one) keeps SEPA, the one EUR
 * account players had before.
 */
export function defaultEurAccount(country: string | null | undefined): EurAccount {
  const code = (country ?? "").trim();
  return !code || isSepaCountry(code) ? "sepa" : "swift";
}
