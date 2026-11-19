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

/**
 * What the portal sends to POST /letter (issue #152): the Acceptance Letter, every value already worded by the portal from the plan's letter snapshot (dates, money with the currency
 * symbol and two decimals, the deadline in the player's or the copy's wording). The Worker only lays it out; it computes nothing.
 */
export type LetterValues = {
  /** Row 1: "November 13, 2026". */
  issuedOn: string;
  /** Row 2: "FXP-867JRS", the header and the payment table. */
  reference: string;
  /** Row 3: the first name in upper case, or PLAYER. */
  headlineName: string;
  /** Row 4: "Friday, November 13, 2026". */
  strategyCallOn: string;
  /** Row 5: "Two Window Pathway". */
  packageLabel: string;
  /** The agreed windows, after the package label in the intro line. */
  windows: string;
  /** Rows 6 to 9. `playingLevelDetail` may be empty (then no brackets). */
  goal: string; playingLevel: string; playingLevelDetail: string; targetLevel: string; firstMove: string;
  /** Row 10. */
  pathway: string;
  /** Per-package fixed copy: "What's included" and the guarantee intro (empty: the block is left out). */
  included: string[]; guaranteeIntro: string;
  /** Row 11: the two boxes. `splitIsQuote`: pay in full was chosen, the split box is a quote. */
  fullPrice: string; splitPrice: string; splitCaption: string; selected: "full" | "split"; splitIsQuote: boolean;
  /** Row 12: "€1,600.00", the note "(first of two payments)" (split only) and the second payment line (split only). */
  amountNow: string; amountNowNote: string; secondPayment: string;
  /** Row 14: "Tuesday, November 17, 2026, 18:00 your time" or "…, 18:00 Europe/London" on a copy. */
  heldUntil: string;
  /** Rows 17 and 18, or null: the block is left out. `sameRoute` adds "Same route, same plan." */
  caseStudy: { name: string; text: string; url: string; sameRoute: boolean } | null;
};
