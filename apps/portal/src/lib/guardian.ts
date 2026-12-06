import { z } from "zod";
import { phoneCountries, validatePhone } from "@fxp/design-system/phone";
import { PARENT_NAME_MAX, emailOk } from "./onboarding";

/** Pure rules for the guardian card in a player's Settings (plan 0073). The age comes from the live GHL date of birth, on the server. */
export const GUARDIAN_MAX_AGE = 16;
export const GUARDIAN_RELATIONSHIPS = ["Parent", "Legal guardian", "Other"] as const;
export type GuardianAccess = "eligible" | "over_age" | "unknown";

/** `eligible` from 0 to the cutoff, `over_age` above it, `unknown` without a date of birth. */
export const guardianAccess = (age: number | null): GuardianAccess => (age === null ? "unknown" : age <= GUARDIAN_MAX_AGE ? "eligible" : "over_age");

export const GUARDIAN_MESSAGES = {
  over_age: `Guardian details can be managed by players aged ${GUARDIAN_MAX_AGE} or under.`,
  unknown: "We do not have your date of birth yet. Contact the FUTXPERFORM team to add it.",
  not_ready: "Your profile is being set up, so guardian details are not available yet. Contact the FUTXPERFORM team using the details in your Welcome guide.",
} as const;

/** Countries that share a calling code: the one a stored number opens with. Only the flag depends on it; the number itself stays the same. */
const MAIN_COUNTRY: Record<string, string> = { "+1": "us", "+7": "ru", "+44": "gb", "+61": "au" };
const stripPhone = (value: string) => value.replace(/[\s().-]/g, "");

/** A stored "+639171234567" as its country and national number (the longest matching calling code), or null when no calling code matches. */
export function splitPhone(value: string): { country: string; national: string } | null {
  const number = stripPhone(value);
  const code = phoneCountries.map(country => country.code).filter(prefix => number.startsWith(prefix)).sort((a, b) => b.length - a.length)[0];
  if (!code) return null;
  return { country: MAIN_COUNTRY[code] ?? phoneCountries.find(country => country.code === code)!.iso, national: number.slice(code.length) };
}

const NAME_MISSING = "Enter the guardian's name.", EMAIL_INVALID = "Enter a valid email address for the guardian.", PHONE_MISSING = "Enter the guardian's phone number.", RELATIONSHIP_MISSING = "Choose the guardian's relationship to you.";

/** The four fields, all required. Strict: a body naming anything else, such as a contact or account ID, is refused. The phone is the full number with its calling code. */
export const guardianSchema = z.object({
  name: z.string(NAME_MISSING).trim().min(1, NAME_MISSING).max(PARENT_NAME_MAX, `Keep the name under ${PARENT_NAME_MAX} characters.`),
  email: z.string(EMAIL_INVALID).trim().toLowerCase().refine(emailOk, EMAIL_INVALID),
  phone: z.string(PHONE_MISSING).transform(stripPhone).superRefine((value, context) => {
    const parts = value ? splitPhone(value) : null;
    const message = !value ? PHONE_MISSING : parts ? validatePhone(parts.country, parts.national, true) : "Enter a valid phone number with its country code.";
    if (message) context.addIssue({ code: "custom", message });
  }),
  relationship: z.enum(GUARDIAN_RELATIONSHIPS, RELATIONSHIP_MISSING),
}).strict();
export type GuardianDetails = z.output<typeof guardianSchema>;

/** The message for a refused body: the first field's own message; a body that is not the expected shape (extra fields, not an object) gets the plain one. */
export const guardianProblem = (error: z.ZodError) => (error.issues[0]?.path.length ? error.issues[0].message : "Invalid request.");

/**
 * What the card needs: the access, the saved values, what a guardian's registration prefills, and an error for this card only.
 * Issue #455 PR 4: `prefill.phone` is Parent Phone Number from GHL in E.164 when it passes the card's phone rule; `phoneHint` when GHL had a number that does not.
 */
export type GuardianCardState = {
  access: GuardianAccess | "unavailable";
  saved: GuardianDetails | null;
  prefill: { name: string; email: string; phone?: string; phoneHint?: boolean } | null;
  error?: string;
};

/** The note under the phone when Parent Phone Number could not be used. */
export const GUARDIAN_PHONE_HINT = "The parent phone number on file is not a valid number with its country code. Enter it here.";

/** Issue #455 PR 4, pure: Parent Phone Number as the card stores it (E.164, the card's own phone rule), `invalid` when GHL had a number that fails it, or nothing for a blank. */
export function guardianPhonePrefill(raw: string): { phone: string } | { invalid: true } | Record<string, never> {
  if (!raw.trim()) return {};
  const parsed = guardianSchema.shape.phone.safeParse(raw.trim());
  return parsed.success ? { phone: parsed.data } : { invalid: true };
}
