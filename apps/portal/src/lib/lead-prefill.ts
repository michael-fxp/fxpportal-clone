import type { OnboardingAnswers } from "./onboarding";
import type { SetupAnswers } from "./payment-plan";
import { LEAD_RESET_PATCH, countryZone, defaultCurrency, isMinor, leadCountry, prefillPatches, presetExpiryDate } from "./registration";
import type { LeadPrefill, ParentPrefill } from "./registration";

/**
 * Issue #334 (PRD section 1, "Lead-switching, draft reset and race safety"): the closer form's lead pick as pure steps, so the form and the tests share them. No React, no fetch.
 *
 * - A pick or "Not this lead" clears the form first (`resetForLead`, `LEAD_RESET_PATCH`), so lead B never keeps lead A's values, also after a restored draft.
 * - `LeadSession` numbers each pick: a slow answer for an earlier pick, or one that lands after "Not this lead", is stale and changes nothing.
 * - While a lead loads, the keys the closer edits are kept (`edited`): the lead's answer and the soft derived values (currency, offer expiry, route, pathway,
 *   letter opening, case study) never overwrite them. The hard rules always apply: a minor date of birth makes a parent the payer, an invalid case study is replaced and the
 *   route confirmation resets when the route changes.
 */

export type FormState = { answers: OnboardingAnswers; setup: SetupAnswers };

/** Issue #334: the derived values a user edit of a key frees again (the transitive closure), once the lead has loaded. */
const DOWNSTREAM: Readonly<Record<string, readonly string[]>> = {
  country: ["route", "pathway", "caseStudy", "currency", "offerExpiresOn"], passports: ["route", "pathway", "caseStudy"],
  route: ["caseStudy", "pathway"], package: ["caseStudy", "pathway"], targetRegions: ["pathway"],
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
/**
 * Issue #907: the lead with its country read from the phone the form keeps. When the closer changed the phone while the lead loaded, the lead's own phone is not used, so a country
 * read from it is not either. A residence answer stands, and a lead that could not be loaded (no `countrySource`) stays without a country.
 */
export function withFormPhone<T extends Partial<LeadPrefill>>(lead: T, answers: OnboardingAnswers, session: Keeper): T {
  const changed = session.edited.has("phoneCountry") || session.edited.has("whatsappNational");
  return changed && phoneDecides(lead.countrySource) ? { ...lead, ...leadCountry("", answers) } : lead;
}
/** Issue #907: the lead gave no residence answer, so the phone on the form decides the country, until the closer picks one. */
export const phoneDecides = (source: LeadPrefill["countrySource"]): boolean => source === "phone" || source === "";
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

/** Issue #455 PR 2: the payer fields a parent payer fills from the lead. A closer edit of any of them (`typed`) keeps that field from being filled again. */
export const PARENT_PAYER_KEYS = ["payerName", "payerEmail", "payerPhoneCountry", "payerWhatsappNational"] as const;
/**
 * Issue #455 PR 2 (decisions 5 and 8): what the lead's parent fills in the payer fields, only while a parent pays (forced under 18, or chosen in Who pays), and only into fields
 * that are empty and were never edited since the lead pick. The country and the number fill together. Never the player's own fields; switching back to the player clears nothing.
 */
export function parentPayerFill(setup: SetupAnswers, parent: ParentPrefill | undefined, typed: ReadonlySet<string>): Partial<SetupAnswers> {
  if (!parent || setup.payerIsPlayer === "yes" || setup.payerKind !== "parent") return {};
  const free = (key: "payerName" | "payerEmail" | "payerWhatsappNational") => !setup[key].trim() && !typed.has(key);
  const patch: Partial<SetupAnswers> = {};
  if (parent.payerName && free("payerName")) patch.payerName = parent.payerName;
  if (parent.payerEmail && free("payerEmail")) patch.payerEmail = parent.payerEmail;
  if (parent.payerWhatsappNational && free("payerWhatsappNational") && !typed.has("payerPhoneCountry")) {
    patch.payerPhoneCountry = parent.payerPhoneCountry; patch.payerWhatsappNational = parent.payerWhatsappNational;
  }
  return patch;
}
/** The setup with the parent payer filled (`parentPayerFill`). */
export const withParentPayer = (setup: SetupAnswers, parent: ParentPrefill | undefined, typed: ReadonlySet<string>): SetupAnswers => ({ ...setup, ...parentPayerFill(setup, parent, typed) });
/** Issue #455 PR 2: a payer field shows "from application" while it holds the parent's value and the closer has not edited it. */
export const parentPayerTagged = (setup: SetupAnswers, parent: ParentPrefill | undefined, typed: ReadonlySet<string>, key: (typeof PARENT_PAYER_KEYS)[number]): boolean =>
  !!parent && !typed.has(key) && setup.payerIsPlayer !== "yes" && setup.payerKind === "parent" && !!setup[key] && setup[key] === parent[key];

/**
 * Issue #455 PR 2 (decision 13): the legacy correction form fills Parent Name and Parent Email Address only, from the contact's Parent Name and Parent Email, for a guardian
 * respondent, and only where the sent-back answers are empty (a saved value always wins). The keys it fills get the "from application" label.
 */
export function correctionParentFill(answers: OnboardingAnswers, parent: Pick<ParentPrefill, "payerName" | "payerEmail"> | undefined): Partial<OnboardingAnswers> {
  if (!parent || answers.respondentRole !== "guardian") return {};
  const patch: Partial<OnboardingAnswers> = {};
  if (parent.payerName && !answers.parentName.trim()) patch.parentName = parent.payerName;
  if (parent.payerEmail && !answers.guardianEmail.trim()) patch.guardianEmail = parent.payerEmail;
  return patch;
}
