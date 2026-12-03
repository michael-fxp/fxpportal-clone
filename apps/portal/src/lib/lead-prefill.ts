import type { OnboardingAnswers } from "./onboarding";
import type { SetupAnswers } from "./payment-plan";
import { LEAD_RESET_PATCH, countryZone, defaultCurrency, isMinor, prefillPatches, presetExpiryDate } from "./registration";
import type { LeadPrefill } from "./registration";

/**
 * Issue #334 (PRD section 1, "Lead-switching, draft reset and race safety"): the closer form's lead pick as pure steps, so the form and the tests share them. No React, no fetch.
 *
 * - A pick or "Not this lead" clears the form first (`resetForLead`, `LEAD_RESET_PATCH`), so lead B never keeps lead A's values, also after a restored draft.
 * - `LeadSession` numbers each pick: a slow answer for an earlier pick, or one that lands after "Not this lead", is stale and changes nothing.
 * - While a lead loads, the keys the closer edits are kept (`edited`): the lead's answer and the soft derived values (currency, offer expiry, route, target country, pathway,
 *   letter opening, case study) never overwrite them. The hard rules always apply: a minor date of birth makes a parent the payer, an invalid case study is replaced and the
 *   route confirmation resets when the route or the target country changes.
 */

export type FormState = { answers: OnboardingAnswers; setup: SetupAnswers };

/** Issue #334: the derived values a user edit of a key frees again (the transitive closure), once the lead has loaded. */
const DOWNSTREAM: Readonly<Record<string, readonly string[]>> = {
  country: ["route", "targetCountry", "pathway", "caseStudy", "currency", "offerExpiresOn"], passports: ["route", "targetCountry", "pathway", "caseStudy"],
  route: ["caseStudy", "pathway"], package: ["caseStudy", "pathway"], targetCountry: ["pathway"],
  goalMove: ["letterOpening"], goalMoveOther: ["letterOpening"], goalPurposes: ["letterOpening"], goalPurposeOther: ["letterOpening"], struggles: ["letterOpening"],
  struggleProblemLine: ["letterOpening"], struggleFixLine: ["letterOpening"], struggleFixGroup: ["letterOpening"],
};

/** One lead pick at a time. `pick` and `clear` start a new turn (older answers become stale) and forget the edits; `finish` ends the loading of the current turn only. */
export class LeadSession {
  private seq = 0;
  loading = false;
  /** The keys the closer changed while the current lead loaded. Kept after it loads, so the form's derived effects still respect them; cleared on the next pick or clear. */
  readonly edited = new Set<string>();
  pick(): number { this.seq++; this.loading = true; this.edited.clear(); return this.seq; }
  clear(): void { this.seq++; this.loading = false; this.edited.clear(); }
  current(turn: number): boolean { return turn === this.seq; }
  finish(turn: number): boolean { if (!this.current(turn)) return false; this.loading = false; return true; }
  /** A closer's own edit: while loading it is kept from the lead; after, the key and what derives from it are free again. */
  userEdit(keys: Iterable<string>): void {
    for (const key of keys) {
      if (this.loading) this.edited.add(key);
      else for (const freed of [key, ...(DOWNSTREAM[key] ?? [])]) this.edited.delete(freed);
    }
  }
  /** A programmatic patch without the keys the closer changed while the lead loaded. */
  keep<T extends Record<string, unknown>>(patch: T): Partial<T> {
    return Object.fromEntries(Object.entries(patch).filter(([key]) => !this.edited.has(key))) as Partial<T>;
  }
}

/**
 * The setup after a patch, with its derived values: the currency follows the country until the closer changes it (a country cleared clears it), a preset sets the expiry date in
 * the player's zone, and under 18 a parent pays. `protect` holds the keys the closer changed while a lead loaded: the currency and the expiry are then left alone. The parent
 * rule is a hard rule and always applies.
 */
export function nextSetup(current: SetupAnswers, patch: Partial<SetupAnswers>, context: { nowMs: number; today: string; protect?: ReadonlySet<string> }): SetupAnswers {
  const next = { ...current, ...patch }, protect = context.protect ?? new Set<string>();
  if ("country" in patch && !("currency" in patch) && !protect.has("currency")) {
    if (!next.country) next.currency = "";
    else if (!current.currency || current.currency === defaultCurrency(current.country)) next.currency = defaultCurrency(next.country);
  }
  if (next.country && next.expiryPreset !== "custom" && !protect.has("offerExpiresOn")) next.offerExpiresOn = presetExpiryDate(next.expiryPreset, context.nowMs, countryZone(next.country)) ?? next.offerExpiresOn;
  if ("dateOfBirth" in patch && isMinor(next.dateOfBirth, context.today)) { next.payerIsPlayer = "no"; next.payerKind = "parent"; }
  return next;
}

/** The answers after a lead pick or "Not this lead", before any lead answer: the names, email and WhatsApp blank, the phone country "us". */
export const resetLeadAnswers = (answers: OnboardingAnswers): OnboardingAnswers => ({ ...answers, ...LEAD_RESET_PATCH.answers });
/** The setup after a lead pick or "Not this lead": every lead field and what derives from it blank, the payer back to the player, the strategy call date back to today. */
export const resetLeadSetup = (setup: SetupAnswers, today: string, leadContactId = ""): SetupAnswers => ({ ...setup, ...LEAD_RESET_PATCH.setup, strategyCallOn: today, leadContactId });
/** The form after a pick or "Not this lead", before any lead answer. */
export const resetForLead = (state: FormState, today: string, leadContactId = ""): FormState => ({ answers: resetLeadAnswers(state.answers), setup: resetLeadSetup(state.setup, today, leadContactId) });

type Keeper = Pick<LeadSession, "keep" | "edited">;
/** The answer and setup values the lead fills, without the keys the closer changed while it loaded. */
function leadPatches(lead: Partial<LeadPrefill> & { id: string }, session: Keeper) {
  const patches = prefillPatches(lead);
  return { answers: session.keep(patches.answers) as Partial<OnboardingAnswers>, setup: session.keep(patches.setup) as Partial<SetupAnswers> };
}
/** The keys the lead filled, for the "from application" tags (R2 §2.1): every field it wrote, not the lead ID or the phone country (the WhatsApp field carries the tag). */
export function leadFilled(lead: Partial<LeadPrefill> & { id: string }, session: Keeper): string[] {
  const { answers, setup } = leadPatches(lead, session);
  return [...Object.keys(answers), ...Object.keys(setup)].filter(key => key !== "leadContactId" && key !== "phoneCountry");
}
/** The answers after the lead's answer. With no prefill (a failed load) only the names and email of the search match fill. */
export const leadAnswers = (answers: OnboardingAnswers, lead: Partial<LeadPrefill> & { id: string }, session: Keeper): OnboardingAnswers => ({ ...answers, ...leadPatches(lead, session).answers });
/**
 * The setup after the lead's answer: what the lead holds, without the keys the closer changed while it loaded, then the derived values (`nextSetup`, the closer's edits
 * protected). Hard rule: a minor date of birth on the form makes a parent the payer, whoever typed it; the payer's details stay as they are.
 */
export function leadSetup(setup: SetupAnswers, lead: Partial<LeadPrefill> & { id: string }, session: Keeper, context: { nowMs: number; today: string }): SetupAnswers {
  const next = nextSetup(setup, { ...leadPatches(lead, session).setup, leadContactId: lead.id }, { ...context, protect: session.edited });
  return isMinor(next.dateOfBirth, context.today) ? { ...next, payerIsPlayer: "no", payerKind: "parent" } : next;
}
