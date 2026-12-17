import { countryName, euro, quoteMinor, quoteTotalMinor } from "./payment-plan";
import type { FixedQuotes } from "./fx";
import { playerDate } from "./dates";
import { positionName } from "./player-detail";
import { isEuPassportCountry, parsePassportCountries } from "./passport-region";
import { phoneCountries } from "@fxp/design-system/phone";
import type { LetterPlanShape } from "./letter-fields";

/**
 * Issue #225 (Portal Pack p.3 and p.5, ch.5 §6 and §7): the Acceptance Letter's title block, player table, parent line, section 7 (investment and payment) and section 8 (your
 * place and next steps), worded here for the welcome-pdf Worker. Pure: no database, no clock. The letter snapshot freezes what these return, so a later edit of the profile,
 * the rates or the closer's name never changes a sent letter.
 */

/* ---------- The letter number ---------- */

/** "FXP-ACC-2026-0007": the year of issue and the sequence of that year, 4 digits at least. Never the payment reference (FXP-<code>). */
export const letterRefText = (year: number, seq: number) => `FXP-ACC-${year}-${String(seq).padStart(4, "0")}`;
export const LETTER_REF = /^FXP-ACC-\d{4}-\d{4,}$/;

/* ---------- Header and player table (pack p.3) ---------- */

export type LetterHeader = { letterRef: string; fullName: string; closerName: string; closerFirstName: string };
export type LetterPlayer = { player: string; position: string; email: string; whatsapp: string; basedIn: string; passports: string };
/** What the table prints for an unknown value: the row stays. */
export const EMPTY = "—";
/** The closer's name when the plan has none (an older or imported plan). */
export const NO_CLOSER = { name: "The FUTXPERFORM team", firstName: "our team" } as const;

/** Whole years from the date of birth (YYYY-MM-DD) to the issue day (YYYY-MM-DD); null for a missing or impossible date. */
export function ageOn(dateOfBirth: string, issuedOn: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth) || dateOfBirth > issuedOn) return null;
  const [y1, m1, d1] = dateOfBirth.split("-").map(Number), [y2, m2, d2] = issuedOn.split("-").map(Number);
  const age = y2 - y1 - (m2 < m1 || (m2 === m1 && d2 < d1) ? 1 : 0);
  return age >= 0 && age < 100 ? age : null;
}
/** "Portugal, EU; Brazil, non EU" from the closer form's passports. */
export const passportsText = (passports: unknown) => parsePassportCountries(passports).map(country => `${country}, ${isEuPassportCountry(country) ? "EU" : "non EU"}`).join("; ");

type Answers = { firstName?: unknown; lastName?: unknown; phoneCountry?: unknown; whatsappNational?: unknown; parentName?: unknown };
type Profile = { dateOfBirth?: unknown; passports?: unknown; positions?: unknown };
const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const parse = <T>(json: string | null | undefined): T => { try { const value = JSON.parse(json ?? "null") as unknown; return (value && typeof value === "object" ? value : {}) as T; } catch { return {} as T; } };

/** The player's full name from the registration answers. */
export const fullNameOf = (answersJson: string) => { const a = parse<Answers>(answersJson); return [str(a.firstName), str(a.lastName)].filter(Boolean).join(" "); };
/** The parent line's name: the registration's parent name (a guardian filled the form), else "". */
export const parentNameOf = (answersJson: string) => str(parse<Answers>(answersJson).parentName);

/** The player table (pack p.3) from the plan's answers, the closer form's profile, the player's email and country. Every unknown value prints "—". */
export function playerTable(input: { answersJson: string; profileJson: string | null; email: string; country: string; issuedOn: string }): LetterPlayer {
  const answers = parse<Answers>(input.answersJson), profile = parse<Profile>(input.profileJson);
  const name = fullNameOf(input.answersJson), age = ageOn(str(profile.dateOfBirth), input.issuedOn);
  const positions = Array.isArray(profile.positions) ? profile.positions.map(str).filter(Boolean).map(positionName) : [];
  const dial = phoneCountries.find(item => item.iso === str(answers.phoneCountry))?.code, national = str(answers.whatsappNational);
  return {
    player: name ? (age === null ? name : `${name}, ${age}`) : EMPTY,
    position: positions.join(", ") || EMPTY,
    email: input.email.trim() || EMPTY,
    whatsapp: national ? (dial ? `${dial} ${national}` : national) : EMPTY,
    basedIn: input.country ? countryName(input.country) : EMPTY,
    passports: passportsText(profile.passports) || EMPTY,
  };
}
export function letterHeader(letterRef: string, fullName: string, closer: string | null | undefined): LetterHeader {
  const name = str(closer);
  return { letterRef, fullName: fullName || EMPTY, closerName: name || NO_CLOSER.name, closerFirstName: name ? name.split(/\s+/)[0] : NO_CLOSER.firstName };
}

/* ---------- Section 7, investment and payment (pack p.5) ---------- */

export type LetterPayment = { pathway: string; investment: string; youPay: string; rateOn: string; planLine: string; planNote: string };
/** The note after a split or custom plan line (pack p.5). Issue #391 (R2 §6.2): club outreach starts once the CV and the video are approved, not at payment. */
export const SPLIT_NOTE = "Your first payment covers your CV, profile and highlight video. Once your CV and highlight video are approved, we start presenting you to clubs.";
/** "USD 2,935.00": another currency by its code, so the dollars stay apart; EUR with its sign ("€2,500.00"). */
export const codeMoney = (minor: number, currency: string) => (currency === "EUR" ? euro(minor) : `${currency} ${(minor / 100).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
/** The plan's payments in EUR cents with their "when" words, in order (the letter's plan shape carries the words; the row carries the amounts). */
export type PlanMinors = { kind: LetterPlanShape["kind"]; lines: { minor: number; when: string }[] };
/**
 * Section 7 and the 7.1 amount in one currency. The currency is the offer currency (`offerCurrencyOf`, the payment screen's rule) worked out at snapshot time; every amount is
 * the locked quote of that payment (`quoteMinor`, rounded up to 5 units like the screen), so the letter and the screen agree. `rateOn` is the day the rates were taken
 * (DD/MM/YYYY); EUR has no "You pay" line. `payBy` is the offer deadline's day (YYYY-MM-DD): the first payment is due by then.
 */
export function paymentSection(input: { pathway: string; plan: PlanMinors; currency: string; perEur: Partial<Record<string, string>>; rateOn: string; payBy: string; fixed?: Partial<Record<string, FixedQuotes>> }): { payment: LetterPayment; amount: string } | null {
  const { plan, currency } = input;
  // Issue #257: a fixed-price currency quotes the admin's fixed amounts (`fixed`); the others the live rate.
  const quotes = plan.lines.map(line => quoteMinor(line.minor, currency, input.perEur, input.fixed));
  if (quotes.some(quote => quote === undefined)) return null;
  const amounts = quotes.map(quote => codeMoney(quote!, currency)), by = playerDate(input.payBy);
  // Issue #257: with every amount at a fixed price, the letter leaves out the "You pay ... converted from EUR at the live rate" line (it would not be true); the plan line keeps the amounts.
  const fixedPrice = plan.lines.every(line => typeof input.fixed?.[currency]?.[String(line.minor)] === "number");
  const total = plan.lines.reduce((sum, line) => sum + line.minor, 0), foreign = currency !== "EUR" && !fixedPrice;
  const planLine = plan.kind === "full" ? `Paid in full by ${by}`
    : plan.kind === "split" ? `Split, ${amounts[0]} by ${by} then ${amounts[1]} ${plan.lines[1].when || "later"}.`
      : `Payment plan, ${amounts.map((amount, index) => `${amount} ${plan.lines[index].when}`.trim()).join(", ").replace(/, ([^,]*)$/, " and $1")}.`;
  return {
    payment: {
      pathway: input.pathway, investment: euro(total), youPay: foreign ? codeMoney(quoteTotalMinor(plan.lines.map(line => line.minor), currency, input.perEur, input.fixed)!, currency) : "", rateOn: foreign ? input.rateOn : "",
      planLine, planNote: plan.kind === "full" ? "" : SPLIT_NOTE,
    },
    amount: amounts[0],
  };
}

/* ---------- Section 8, your place and next steps (pack p.5) ---------- */

export type LetterNextSteps = { window: string; heldUntil: string; reopen: string };
/**
 * The reopen line, matching the rule in `reopenDeadline` (one reopen, until 23:59 the next day in the player's time zone). The pack says "for 24 hours": JAY to confirm the
 * wording or the rule; both live in one place each.
 */
export const REOPEN_LINE = "If your date passes, your onboarding locks. You can request to reopen it once, which holds the same price until 23:59 the next day in your time zone.";
/** "Friday 27 November 2026" from YYYY-MM-DD (pack p.5). */
export const placeDate = (iso: string) => {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).replace(",", "");
};
export const nextSteps = (window: string, deadlineDay: string): LetterNextSteps => ({ window, heldUntil: placeDate(deadlineDay), reopen: REOPEN_LINE });
