/** The Worker's bindings (wrangler.jsonc). */
export interface Env {
  /**
   * The portal's own R2 bucket (the same one the portal binds as PORTAL_FILES: portal-files, portal-files-staging, portal-files-production). It is PRIVATE and holds payment receipts, so this Worker
   * writes only under the key prefix `welcome/` and never reads or lists. The portal serves the PDFs itself at /welcome/<id>.pdf.
   */
  WELCOME_FILES: R2Bucket;
}

/** What the portal sends to POST /generate. */
export type WelcomeValues = {
  /** The greeting name: the player's, or the parent's when a guardian filled in the form. */
  recipientName: string;
  /** The sign-in address of the portal (https). */
  portalUrl: string;
  /** The player's login email. */
  playerEmail: string;
  /** The support text, for example an email and a phone number. */
  contact: string;
};

/** One payment of the plan: the amount with its currency symbol and when it is due ("now", "due 28 days after we receive your first payment", "by 15/12/2026"; may be empty). */
export type LetterPlanLine = { amount: string; when: string };
/**
 * The chosen plan only (issue #178). `full`: one line, the full price. `split`: the two amounts of the plan's snapshot, plus `payInFull` (the full price, and `save` only when the
 * split costs more than paying in full). `custom`: each approved amount and date, never a pay-in-full line.
 */
export type LetterPlan = { kind: "full" | "split" | "custom"; lines: LetterPlanLine[]; payInFull?: { amount: string; save?: string } };
/** One currency's bank details, as the funds reviewers keep them in the portal settings. Read at render time, never frozen in the snapshot. */
export type LetterBank = { accountName: string; bankName: string; accountNumber: string; routing: string; address: string; intermediaryBank?: string; intermediaryBic?: string };
/**
 * How to pay (issue #178): the offer currency's bank details, the amount to transfer now. The reference is `reference`. Issue #428 (0.8.0): the bank's optional intermediary
 * bank fields (the EUR SWIFT account), and `note`, one line under the bank details ("Paying from elsewhere? See your portal for other bank details.") when FXP has a second account.
 */
export type LetterPay = { currency: string; amount: string; bank: LetterBank; note?: string };

/** Issue #224, letter section 2: one struggle row, "What we found" and "What we do about it", word for word from the Line library. */
export type LetterStruggleRow = { found: string; fix: string };
/**
 * One staircase step: the small label ("NOW", "WINDOW 1 · EARLY 2027 (JAN TO MAR)"), the level in capitals and the why line (may be empty). Issue #789: window 2 may have no level;
 * with one, `target` is the sentence printed above its why line ("Your next target: Low pro. ...").
 */
export type LetterStep = { label: string; level: string; why: string; target?: string };
/** A coverage line under the staircase: the program ("ONE WINDOW") and what it covers ("window 1"). */
export type LetterCoverage = { label: string; text: string };
/** A price card. `anchor` (crossed out) and `keep` (the saving tag) are empty when the saving is under 15% of the anchor; `note` may be empty. */
export type LetterPriceCard = { label: string; price: string; anchor: string; keep: string; note: string };
/**
 * Issue #224, letter section 3 (pack ch.2): the staircase and the price cards, every string worded by the portal. `full`: two coverage lines (One Window under window 1, Two Window
 * under both) and the One Window card then the Two Window card (the Two Window card alone when the list has no One Window price). `two_only`: one gold coverage line, one investment
 * card and the Two Window extras beside it.
 */
export type LetterPathway = {
  version: "full" | "two_only"; headline: string; intro: string;
  /** Now, window 1, window 2. */
  steps: LetterStep[];
  coverage: LetterCoverage[]; cards: LetterPriceCard[]; extras: string[];
  /** The line from Jay that closes the section, and who says it. */
  quote: string; quoteBy: string;
};
/** Issue #224, letter section 6: the guarantee of each program shown ("One Window", the text) and the note on what an opportunity is. */
export type LetterGuarantee = { rows: { label: string; text: string }[]; note: string };

/** Issue #225, the title block (pack p.3): the letter number, the full name, the FXP contact (the closer's full name) and their first name for the congratulations line. */
export type LetterHeader = { letterRef: string; fullName: string; closerName: string; closerFirstName: string };
/** Issue #225, the player table (pack p.3): each value already worded ("—" when unknown). */
export type LetterPlayer = { player: string; position: string; email: string; whatsapp: string; basedIn: string; passports: string };
/**
 * Issue #225, section 7 (pack p.5): the pathway, the investment in EUR, the converted amount and the rate date (both empty for EUR), the payment plan line and its note (split and
 * custom plans only). The bank details and the currency come from `pay`.
 */
export type LetterPayment = { pathway: string; investment: string; youPay: string; rateOn: string; planLine: string; planNote: string };
/** Issue #225, section 8: the window the place is held for, the day it is held until ("Friday 27 November 2026") and the reopen line. */
export type LetterNextSteps = { window: string; heldUntil: string; reopen: string };

/**
 * What the portal sends to POST /letter (issues #152, #178): the Acceptance Letter, every value already worded by the portal from the plan's letter snapshot (dates DD/MM/YYYY,
 * money with the currency symbol and two decimals, the deadline in the player's or the copy's wording). The Worker only lays it out; it computes nothing.
 * Rollout (issue #178): the #152 payload (fullPrice, selected, amountNow...) is still accepted and turned into `plan` with `pay` null (the portal line) by validate-letter.ts.
 */
export type LetterValues = {
  /** "13/11/2026". */
  issuedOn: string;
  /** "FXP-867JRS", the header and the payment rows. */
  reference: string;
  /** The first name for the headline "[First name], you've been accepted." */
  headlineName: string;
  /** "13/11/2026". */
  strategyCallOn: string;
  /** "Two Window Pathway". */
  packageLabel: string;
  /** The agreed windows, after the package label in the intro line. */
  windows: string;
  /** Goal, current level and why this pathway. `playingLevelDetail` may be empty (then no brackets). */
  goal: string; playingLevel: string; playingLevelDetail: string; pathway: string;
  /**
   * Issue #200 (Addendum A3): the letter opening, the goal sentence and the struggle paragraph, as the closer saved it. When set it prints under "Your goal" in place of the
   * quoted goal line; without it the letter is the same as before (older payloads).
   */
  opening?: string;
  /**
   * Issue #334 (welcome-pdf 0.7.0): the player's "Countries you've already tried" (one line under the player profile) and the closer's answer to the player's call question
   * (under "Your question from the call"). Each optional; left out or blank, nothing prints, so an older payload renders as before. The question itself never comes here.
   */
  countriesTried?: string; callAnswer?: string;
  /** Per-package fixed copy: "What's included" and the guarantee intro (empty: left out). Issue #224: with `includedTwoWindow`, `included` is "Every pathway". */
  included: string[]; guaranteeIntro: string;
  /** Issue #224 (welcome-pdf 0.4.0), each optional so an older payload still renders: section 2 rows (at most 3), section 3, section 4 paragraphs, "Added with Two Window", section 6. */
  struggleRows?: LetterStruggleRow[];
  pathwaySection?: LetterPathway;
  focus?: string[];
  includedTwoWindow?: string[];
  guaranteeSection?: LetterGuarantee;
  /** The program's guarantee, word for word, then the decline line (issue #178). Empty on a #152 payload. */
  guarantee: string[];
  /** The chosen plan only. */
  plan: LetterPlan;
  /** How to pay, or null on a #152 payload: the letter then points to the portal. */
  pay: LetterPay | null;
  /** The public Terms of Service address for the small print; empty on a #152 payload. */
  termsUrl: string;
  /** "17/11/2026, 18:00 your time" or "…, 18:00 Europe/London" on a copy. */
  heldUntil: string;
  /**
   * Issue #225 (welcome-pdf 0.5.0), each optional so an older payload still renders: the title block, the player table, the parent line ("" or absent: no line), section 7 and
   * section 8, and the Player Agreement link of the small print. With `payment` the letter draws sections 7 and 8; without it the #178 investment, How to pay and Next steps.
   */
  header?: LetterHeader;
  player?: LetterPlayer;
  parentName?: string;
  payment?: LetterPayment;
  nextSteps?: LetterNextSteps;
  agreementUrl?: string;
  /** The case study, or null. Issue #224: accepted but no longer drawn (the pack's letter has no case study block). */
  caseStudy: { name: string; text: string; url: string; sameRoute: boolean } | null;
};
