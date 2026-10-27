import type { OnboardingAnswers } from "./onboarding";

/**
 * The onboarding form's contact lookup, as plain functions (plan 0027): the debounce and the abort, what a picked match fills, and the row hint. The React
 * hook in components/use-contact-suggest.ts (use-email-lookup.ts before plan 0034) only holds the state; everything that decides behaviour lives here so it can be tested without a browser.
 */

/** Wait this long after the last keystroke before asking the server. */
export const LOOKUP_DELAY_MS = 1000;

/** One contact as the lookup endpoint returns it: nothing else about the contact. */
export type LookupContact = { id: string; email: string; firstName: string; lastName: string };

export const lookupUrl = (email: string) => `/api/onboarding/contacts?email=${encodeURIComponent(email)}`;

/**
 * Starts a lookup for `text` (an email address, or with `urlFor` the text typed in a name field, plan 0034) after `delay` milliseconds. `onStart` runs when the
 * request begins, and `onResult` gets its contacts. A failed request gives no contacts, so the form carries on as if nothing matched. The returned function
 * cancels: before the delay ends, or while the request runs, no answer is reported, because the request is aborted.
 */
export function scheduleLookup(
  text: string,
  onStart: () => void,
  onResult: (contacts: LookupContact[]) => void,
  delay = LOOKUP_DELAY_MS,
  fetcher: typeof fetch = (input, init) => fetch(input, init),
  urlFor: (text: string) => string = lookupUrl,
): () => void {
  const controller = new AbortController();
  const timer = setTimeout(async () => {
    onStart();
    let contacts: LookupContact[] = [];
    try {
      const response = await fetcher(urlFor(text), { signal: controller.signal, headers: { accept: "application/json" } });
      if (response.ok) contacts = ((await response.json()) as { matches?: LookupContact[] }).matches ?? [];
    } catch { /* aborted or unreachable: no matches */ }
    if (!controller.signal.aborted) onResult(contacts);
  }, delay);
  return () => { clearTimeout(timer); controller.abort(); };
}

/** "Jane Doe" from the names a contact holds (empty when it holds neither). */
export const contactName = (contact: Pick<LookupContact, "firstName" | "lastName">) => [contact.firstName, contact.lastName].map(part => part.trim()).filter(Boolean).join(" ");

/**
 * What choosing a contact fills. For a Player, the first and last name (a name the contact does not hold is left alone). For a Guardian, the parent name
 * only; the player's own names are never touched.
 */
export function lookupFill(respondentRole: string, contact: LookupContact): Partial<OnboardingAnswers> {
  if (respondentRole === "guardian") {
    const parentName = contactName(contact);
    return parentName ? { parentName } : {};
  }
  return {
    ...(contact.firstName.trim() ? { firstName: contact.firstName.trim() } : {}),
    ...(contact.lastName.trim() ? { lastName: contact.lastName.trim() } : {}),
  };
}

/** The line under each row: what a pick fills, and that it replaces text already typed there. */
export function lookupFillHint(respondentRole: string, answers: Pick<OnboardingAnswers, "firstName" | "lastName" | "parentName">): string {
  if (respondentRole === "guardian") return answers.parentName.trim() ? "Fills parent name, replacing what is typed" : "Fills parent name";
  return answers.firstName.trim() || answers.lastName.trim() ? "Fills first and last name, replacing what is typed" : "Fills first and last name";
}
