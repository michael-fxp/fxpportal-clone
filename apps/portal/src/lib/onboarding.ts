import { z } from "zod";
import { phoneCountries, validatePhone } from "@fxp/design-system/phone";

/**
 * Admin onboarding form: the first step of the old wizard (contact details) plus, since plan 0025, the payment details, as one short page.
 * Since plan 0067 it has no payment method and no receipt: the player uploads their own receipt from the payment link (lib/receipt.ts, lib/payment-link.ts).
 * Options, one zod schema, request cap and draft helpers. The same code validates the form in the browser and the submission on the server. Pure: no React, no server APIs.
 */

/** Heading and the short line under it for the contact section. */
export const FORM_SECTION = { title: "Onboarding", description: "Who is applying and how the team can reach them." } as const;
/** The payment details section (plan 0025). Everything in it is optional: older submissions and drafts have none of it. */
export const PAYMENT_SECTION = { title: "Payment details", description: "What was agreed and the latest payment made. Leave blank what is not known yet." } as const;

export const PROGRAMS = ["Single Window", "Double Window", "VSL"] as const;

export const RESPONDENT_ROLES = [{ value: "player", label: "Player" }, { value: "guardian", label: "Guardian" }] as const;

/** How the program price is being paid. The label is what GHL receives (see onboarding-ghl.ts). */
export const PAYMENT_PLANS = [{ value: "full", label: "Full" }, { value: "split", label: "Split" }, { value: "custom", label: "Custom" }] as const;
export const PAYMENT_PLAN_VALUES = PAYMENT_PLANS.map(plan => plan.value);
/** ISO 4217 codes the team invoices in, most common first. The code is what is stored and sent to GHL. */
export const CURRENCIES = [
  { value: "USD", label: "USD · US dollar" }, { value: "EUR", label: "EUR · Euro" }, { value: "GBP", label: "GBP · British pound" }, { value: "AUD", label: "AUD · Australian dollar" },
  { value: "CAD", label: "CAD · Canadian dollar" }, { value: "PHP", label: "PHP · Philippine peso" }, { value: "AED", label: "AED · UAE dirham" }, { value: "SGD", label: "SGD · Singapore dollar" },
  { value: "CHF", label: "CHF · Swiss franc" }, { value: "SEK", label: "SEK · Swedish krona" }, { value: "NOK", label: "NOK · Norwegian krone" }, { value: "DKK", label: "DKK · Danish krone" },
  { value: "NZD", label: "NZD · New Zealand dollar" }, { value: "JPY", label: "JPY · Japanese yen" }, { value: "ZAR", label: "ZAR · South African rand" }, { value: "MXN", label: "MXN · Mexican peso" },
  { value: "BRL", label: "BRL · Brazilian real" }, { value: "INR", label: "INR · Indian rupee" },
] as const;
export const CURRENCY_VALUES = CURRENCIES.map(currency => currency.value);
export const PAYMENT_NOTES_MAX = 1000;
export const PARENT_NAME_MAX = 240;

/** Everything the admin types. Strings throughout, so the form can hold half-typed values; the schema decides what is acceptable. */
export type OnboardingAnswers = {
  firstName: string; lastName: string; program: string; respondentRole: string;
  playerEmail: string;
  /** The parent's name and email, for a guardian only (plan 0027). `guardianEmail` is the stored key of the "Parent Email Address" field. Parent name is never sent to GHL. */
  parentName: string; guardianEmail: string; phoneCountry: string; whatsappNational: string;
  /** Payment details (plan 0025), all optional. Amounts are decimal strings ("1200" or "1200.50"), the date is YYYY-MM-DD. Split and Custom record the latest payment only. */
  currency: string; totalPrice: string; paymentPlan: string; amountPaid: string; paymentDate: string; paymentNotes: string;
};

export const emptyAnswers = (): OnboardingAnswers => ({
  firstName: "", lastName: "", program: "", respondentRole: "player", playerEmail: "", parentName: "", guardianEmail: "", phoneCountry: "us", whatsappNational: "",
  currency: "", totalPrice: "", paymentPlan: "", amountPaid: "", paymentDate: "", paymentNotes: "",
});

/**
 * Stored answers from before plan 0025 lack the payment keys: fill them in so every reader sees the full shape. Keys the form no longer has (the `paymentChannel` that
 * submissions held before plan 0067) are dropped, so an old row can be opened for a correction and sent again through the strict rules.
 */
export const withDefaults = (answers: Partial<OnboardingAnswers>): OnboardingAnswers => {
  const base = emptyAnswers(), source = answers as Record<string, unknown>;
  return Object.fromEntries(Object.entries(base).map(([key, value]) => [key, key in source && source[key] !== undefined ? source[key] : value])) as unknown as OnboardingAnswers;
};

const oneOf = <T extends string>(values: readonly T[], message: string) => z.string().refine(value => (values as readonly string[]).includes(value), message);
const optionalOneOf = <T extends string>(values: readonly T[], message: string) => z.string().trim().refine(value => !value || (values as readonly string[]).includes(value), message);
const text = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters.`);
const required = (message: string, max: number) => text(max).min(1, message);
/** A valid email address of at most 254 characters: the form's own check, also used by the contact lookup before anything reaches GHL. */
export const emailOk = (value: string) => z.email().safeParse(value).success && value.length <= 254;

/**
 * An amount as typed: digits, optional thousands groups (comma or space) and up to two decimals after a point, above zero. "1,200.50" and "1 200" are
 * fine; "0", "12.345" and a decimal comma ("600,00", which would be read as 60000) are not.
 */
export const normalizeAmount = (value: string) => value.replace(/[,\s]/g, "");
export const amountOk = (value: string) => /^(\d{1,9}|\d{1,3}(,\d{3}){1,2})(\.\d{1,2})?$/.test(value.replace(/\s/g, "")) && Number(normalizeAmount(value)) > 0;
const amount = (message: string) => z.string().trim().refine(value => !value || amountOk(value), message);
/** The date as the date input gives it (YYYY-MM-DD) and a real calendar day. */
export const isoDate = (date: Date) => date.toISOString().slice(0, 10);
export const dateOk = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && isoDate(new Date(time)) === value;
};
/** The latest payment date accepted: today anywhere on earth (UTC+14), so a date typed in the morning east of the server is not refused. */
export const latestPaymentDate = (now = Date.now()) => isoDate(new Date(now + 14 * 60 * 60 * 1000));

/** The whole form. Rules that span fields run in addition to the field checks, so every problem is reported at once. */
export const onboardingSchema = z.strictObject({
  firstName: required("Enter the player's first name.", 120), lastName: required("Enter the player's last name.", 120),
  program: oneOf(PROGRAMS, "Choose the program."),
  respondentRole: oneOf(RESPONDENT_ROLES.map(item => item.value), "Choose Player or Guardian."),
  playerEmail: text(254).refine(emailOk, "Enter a valid player's email address."),
  parentName: text(PARENT_NAME_MAX),
  guardianEmail: text(254),
  phoneCountry: z.string().refine(iso => phoneCountries.some(country => country.iso === iso), "Choose a country code."),
  whatsappNational: text(22),
  currency: optionalOneOf(CURRENCY_VALUES, "Choose a currency from the list."),
  totalPrice: amount("Enter the total price as a number with up to two decimals."),
  paymentPlan: optionalOneOf(PAYMENT_PLAN_VALUES, "Choose Full, Split or Custom."),
  amountPaid: amount("Enter the amount paid as a number with up to two decimals."),
  paymentDate: z.string().trim().refine(value => !value || dateOk(value), "Enter a real payment date."),
  paymentNotes: text(PAYMENT_NOTES_MAX),
}).superRefine((a, ctx) => {
  const guardian = a.respondentRole === "guardian", guardianEmail = a.guardianEmail.trim();
  if (guardian && !a.parentName) ctx.addIssue({ code: "custom", path: ["parentName"], message: "Enter the parent's name." });
  if ((guardian || guardianEmail) && !emailOk(guardianEmail)) ctx.addIssue({ code: "custom", path: ["guardianEmail"], message: "Enter a valid parent's email address." });
  const phoneProblem = validatePhone(a.phoneCountry, a.whatsappNational, true);
  if (phoneProblem) ctx.addIssue({ code: "custom", path: ["whatsappNational"], message: phoneProblem });
  if (a.paymentDate && dateOk(a.paymentDate) && a.paymentDate > latestPaymentDate()) ctx.addIssue({ code: "custom", path: ["paymentDate"], message: "The payment date cannot be in the future." });
});

export type FieldErrors = Record<string, string>;

/** Answers an open form may still send that the server ignores. Issue #791: `consent`, the removed closer tick (the player ticks the Privacy Policy when they set their password). */
export const IGNORED_ANSWER_KEYS: readonly string[] = ["consent"];

/** Field errors for the whole form, keyed by field name ("firstName"). */
export function validateAll(answers: unknown): { ok: true; answers: OnboardingAnswers } | { ok: false; errors: FieldErrors } {
  const known = typeof answers === "object" && answers !== null && !Array.isArray(answers) ? Object.fromEntries(Object.entries(answers).filter(([key]) => !IGNORED_ANSWER_KEYS.includes(key))) : answers;
  const result = onboardingSchema.safeParse(known);
  if (result.success) return { ok: true, answers: normalizeAnswers(result.data) };
  const errors: FieldErrors = {};
  for (const issue of result.error.issues) { const key = issue.path.join("."); if (!(key in errors)) errors[key] = issue.message; }
  return { ok: false, errors };
}

/** Trimmed answers, emails lower-cased, amounts without separators, and no parent name or email unless the respondent is the guardian. */
export function normalizeAnswers(a: OnboardingAnswers): OnboardingAnswers {
  const guardian = a.respondentRole === "guardian";
  return {
    ...a, firstName: a.firstName.trim(), lastName: a.lastName.trim(), playerEmail: a.playerEmail.trim().toLowerCase(),
    parentName: guardian ? a.parentName.trim() : "", guardianEmail: guardian ? a.guardianEmail.trim().toLowerCase() : "", whatsappNational: a.whatsappNational.trim(),
    currency: a.currency.trim(), totalPrice: normalizeAmount(a.totalPrice), paymentPlan: a.paymentPlan.trim(), amountPaid: normalizeAmount(a.amountPaid),
    paymentDate: a.paymentDate.trim(), paymentNotes: a.paymentNotes.trim(),
  };
}

/** The display name of a payment plan value (the value itself when unknown, empty stays empty). */
export const paymentPlanLabel = (value: string) => PAYMENT_PLANS.find(plan => plan.value === value)?.label ?? value;

/** The player's WhatsApp number as +<country code><digits>. */
export function whatsappNumber(answers: Pick<OnboardingAnswers, "phoneCountry" | "whatsappNational">): string {
  const country = phoneCountries.find(item => item.iso === answers.phoneCountry);
  const digits = answers.whatsappNational.replace(/[\s().-]/g, "");
  return country && digits ? country.code + digits : "";
}

/* ---------- Request limits ---------- */

/** The answers JSON string alone is a few hundred bytes. */
export const MAX_ANSWERS_BYTES = 16 * 1024;
/** The whole multipart request of the onboarding form: the answers (and a correction's id) plus a little room for the multipart framing. There is no file in it (plan 0067). */
export const MAX_REQUEST_BYTES = 64 * 1024;

/** The reference the applicant and the team quote for a submission (from its ID). */
export const submissionReference = (id: string) => `FXP-${id.replaceAll("-", "").slice(0, 8).toUpperCase()}`;

/* ---------- Drafts (browser only) ---------- */

export const DRAFT_KEY = "fxp-onboarding-draft";
export const DRAFT_VERSION = 1;
export type Draft = { version: number; answers: OnboardingAnswers };

/**
 * Restore a saved draft, ignoring anything malformed or from another version. Unknown fields (for example from the longer earlier form) are dropped,
 * missing ones filled in: a draft saved before the payment details existed loads with them blank, so the version does not change.
 */
export function parseDraft(raw: string | null): Draft | undefined {
  if (!raw) return undefined;
  try {
    const data = JSON.parse(raw) as Partial<Draft>;
    if (data?.version !== DRAFT_VERSION || typeof data.answers !== "object" || data.answers === null) return undefined;
    const base = emptyAnswers(), source = data.answers as unknown as Record<string, unknown>, merged: Record<string, unknown> = { ...base };
    for (const key of Object.keys(base) as (keyof OnboardingAnswers)[]) if (typeof source[key] === typeof base[key]) merged[key] = source[key];
    // A choice that is no longer offered is dropped (a draft saved before plan 0067 may hold a payment method: the key is not read).
    if (!PAYMENT_PLAN_VALUES.includes(merged.paymentPlan as never)) merged.paymentPlan = "";
    if (!CURRENCY_VALUES.includes(merged.currency as never)) merged.currency = "";
    return { version: DRAFT_VERSION, answers: merged as unknown as OnboardingAnswers };
  } catch { return undefined; }
}
