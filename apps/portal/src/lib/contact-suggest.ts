import { searchText } from "./search-term";
import type { OnboardingAnswers } from "./onboarding";
import { lookupFill, lookupFillHint } from "./email-lookup";
import type { LookupContact } from "./email-lookup";

/**
 * Contact suggestions for the onboarding form (plan 0034), as plain functions so they can be tested without a browser: what text may be searched, which
 * form fields suggest, what a pick fills and what the row says. The 1 second debounce, the abort and the stale-answer rule are `scheduleLookup`'s
 * (src/lib/email-lookup.ts); the React hook that holds the state is components/use-contact-suggest.ts.
 */

/** What the search engine accepts: 2 to 100 characters in up to 3 words. A longer text is cut to that (issue #642), so only a text under 2 characters is refused, here and in the route. */
export const SUGGEST_MIN_CHARS = 2, SUGGEST_MAX_CHARS = 100, SUGGEST_MAX_WORDS = 3;

/** The text to search for: trimmed, inner spacing collapsed, cut to 3 words and 100 characters. Undefined when it is not worth asking (under 2 characters). */
export function suggestQuery(text: unknown): string | undefined {
  if (typeof text !== "string") return undefined;
  const query = searchText(text.trim().split(/\s+/).slice(0, SUGGEST_MAX_WORDS).join(" "), SUGGEST_MAX_CHARS);
  return query.length >= SUGGEST_MIN_CHARS ? query : undefined;
}

export const suggestUrl = (query: string) => `/api/onboarding/contacts/suggest?q=${encodeURIComponent(query)}`;

/** A form field that suggests contacts. */
export type SuggestField = "firstName" | "lastName" | "playerEmail" | "guardianEmail";

/**
 * The fields that suggest for the respondent. A Player's own first name, last name and email. For a Guardian only the parent's email, as in plan 0027: the
 * player's names and email are typed for the player and a pick never touches them.
 */
export const suggestFields = (respondentRole: string): readonly SuggestField[] => (respondentRole === "guardian" ? ["guardianEmail"] : ["firstName", "lastName", "playerEmail"]);

/**
 * What choosing a contact fills, from whichever field it was chosen in: the names by the plan 0027 rules (`lookupFill`: first and last name for a Player, the
 * parent name for a Guardian) and the email of the respondent's email field. A contact without an email leaves the email as typed.
 */
export function suggestPatch(respondentRole: string, contact: LookupContact): Partial<OnboardingAnswers> {
  const email = contact.email.trim();
  return { ...lookupFill(respondentRole, contact), ...(email ? { [respondentRole === "guardian" ? "guardianEmail" : "playerEmail"]: email } : {}) };
}

/** The line under each row: what a pick fills, and that it replaces text already typed in the fields it fills. */
export function suggestFillHint(respondentRole: string, field: SuggestField, answers: Pick<OnboardingAnswers, "firstName" | "lastName" | "playerEmail" | "parentName">): string {
  if (field === "playerEmail" || field === "guardianEmail") return lookupFillHint(respondentRole, answers);
  const others = field === "firstName" ? [answers.lastName, answers.playerEmail] : [answers.firstName, answers.playerEmail];
  return others.some(value => value.trim()) ? "Fills first name, last name and email, replacing what is typed" : "Fills first name, last name and email";
}
