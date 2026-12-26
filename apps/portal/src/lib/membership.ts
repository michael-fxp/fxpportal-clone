import { upgradeMinor } from "./package-upgrade";
import { targetSentence, windowLabel } from "./pathway";
import { euro, packageLabel } from "./payment-plan";
import { playerDate } from "./dates";

/**
 * Issue #233 (Premium Directions screen 12): the paid player's Membership page. Pure: the member card, the program block, the investment state, the documents and the
 * "Your next move" card from the plan's facts. The server (server/membership.ts) reads the facts for the session's own plan only.
 */

export const MEMBERSHIP_COPY = {
  title: "Membership",
  settingUp: "Your membership details are being set up",
  settingUpLine: "If you need anything in the meantime, contact the FUTXPERFORM team using the details in your Welcome guide.",
  failed: "Your membership could not be loaded. Try again.",
  memberNumber: "Member number",
  /** Screen 12: the Black Card's short label before the number. */
  memberShort: "Member",
  program: "Program",
  window1: "Window 1",
  window2: "Window 2",
  investment: "Investment",
  documents: "Documents",
  agreement: "Player Agreement",
  agreementLine: "Your Acceptance Letter and the Terms of Service",
  /** Screen 12: the Agreement's link in the Documents row. */
  agreementShort: "Agreement",
  /** Screen 12: the Black Card's eyebrow, opposite the logo. */
  cardEyebrow: "Pathway",
  /** Screen 12: the window the Two Window upgrade adds, in the progression box. */
  nextWindow: "Next window",
  stepUp: "Step up",
  noInvoice: "Your invoice shows here once it is issued.",
  /** Issue #285: the empty line while ZOHO_BOOKS_ENABLED is off (no invoice is issued in the portal). */
  noInvoiceOff: "FXP will send your invoice.",
  nextMove: "Your next move",
  upgradeTitle: "Upgrade to Two Window",
  offerTitle: "Add window 2",
  upgradeLine: "Add window 2 to your program: the same team, a window 1 debrief and a guaranteed opportunity in your next window.",
  /** Issue #363: the price is the difference between the Two Window and the One Window price on the player's own list; nothing is charged by the request itself. */
  priceNote: "Nothing is charged now: your closer contacts you about the payment and the next steps.",
  upgradeButton: "Request the upgrade",
  requestSent: "Request sent",
  requestSentLine: "Your closer will contact you about the upgrade.",
  requestFailed: "Your request could not be sent. Try again.",
  /** Issue #337 (email 23, Senior Developer decision 9): the line while the 3-day upgrade offer is open. */
  offerEnds: "Offer ends",
} as const;

/** Issue #363 (R2 §5.2): the upgrade pop-up and banner while the 3-day offer is open. */
export const UPGRADE_PROMPT_COPY = {
  label: "Two Window upgrade offer",
  title: (price: string) => `Upgrade to Two Window for ${price}`,
  line: "Your highlight video is done. Add window 2 to your program: the same team, a window 1 debrief and a guaranteed opportunity in your next window. This offer is open for 3 days only.",
  countdown: "Offer ends in",
  ended: "Offer ended",
  button: "See the upgrade",
  later: "Not now",
  href: "/player/membership",
  /** Where the pop-up claims its one sight. */
  seenPath: "/api/player/membership/offer-seen",
} as const;

/** The upgrade request answers (the same text on the page and from the server). */
export const UPGRADE_REQUEST_MESSAGES = {
  notMember: "Your membership is not active yet.",
  notOneWindow: "The upgrade is for One Window members.",
  /** Issue #363: the offer is open for 3 days from the delivery of the final highlight video; after that the request is refused. */
  closed: "The upgrade offer is not open. Contact your closer.",
  noPrice: "The upgrade is not available for your plan. Contact your closer.",
} as const;

/**
 * Issue #363 (R2 §5.2, decision Q4): the upgrade price, the one place it is worked out: the Two Window price minus the One Window price frozen on the player's own plan
 * (`plan_pathway`, EUR cents), for example €2,500 - €1,600 = €900. Null (no offer) when the plan has no frozen prices or Two Window is not dearer.
 */
export const membershipUpgradePrice = (oneWindowMinor: number | null | undefined, twoWindowMinor: number | null | undefined): number | null =>
  oneWindowMinor && twoWindowMinor && oneWindowMinor > 0 && twoWindowMinor > oneWindowMinor ? upgradeMinor(oneWindowMinor, twoWindowMinor) : null;
export const UPGRADE_CURRENCY = "EUR";

/** The facts the page reads from the player's own plan. */
export type MembershipFacts = {
  name: string;
  reference: string;
  fundsReceivedAt: string;
  zone: string | null;
  package: string;
  /** plan_pathway (NULL on a plan made before #223): the windows then come from `windows`, the letter's line. */
  window1: string | null; /** Issue #789: the ideal level of window 2; empty or NULL without one. */ window2Level: string | null; windows: string;
  oneWindowMinor: number | null;
  /** Issue #363: the frozen Two Window price (the upgrade is the difference). */
  twoWindowMinor?: number | null;
  /** Split facts: `split` false for a plan paid in one go (or a split paid in full). */
  split: boolean;
  /** How many parts the plan has (2 for a plain split) and how many are recorded in full. */
  parts: number; paidParts: number;
  /** The part now payable, when one is open. */
  next: { amountMinor: number; dueOn: string | null } | null;
  /** The player's own issued invoices (rows with a stored PDF). */
  invoices: { paymentId: string; number: string | null; issuedAt: string | null; seq: number }[];
  /** The upgrade request already sent, if any. */
  upgradeRequestedAt: string | null;
  /** Issue #337: the close time of the upgrade offer (migration 0083) while it is open, else null or absent. */
  upgradeOfferClosesAt?: string | null;
  /** Issue #363: the price frozen on the open offer, when there is one. */
  upgradeOfferPriceMinor?: number | null;
};

export type MembershipView = {
  name: string; memberNumber: string; memberSince: string;
  program: { label: string; window1: string; window2: string | null };
  investment: { label: string; next: string | null };
  invoices: { paymentId: string; label: string; date: string | null; href: string }[];
  upgrade: { price: string; requested: boolean; requestedOn: string | null; offerEndsOn?: string; /** Issue #363: the offer's close time (ISO) for the countdown. */ closesAt?: string } | null;
};

export const isOneWindow = (pkg: string) => pkg === "one_window";

/** "Paid in full"; a split: "Part 1 of 2 paid" with the next amount and due date, or "All parts paid". */
export function investmentState(facts: Pick<MembershipFacts, "split" | "parts" | "paidParts" | "next">): MembershipView["investment"] {
  if (!facts.split) return { label: "Paid in full", next: null };
  if (facts.paidParts >= facts.parts || !facts.next) return { label: "All parts paid", next: null };
  const amount = euro(facts.next.amountMinor);
  return { label: `Part ${facts.paidParts} of ${facts.parts} paid`, next: facts.next.dueOn ? `Next: ${amount} due on ${playerDate(facts.next.dueOn)}` : `Next: ${amount}` };
}

/** The program block: One Window or Two Window, window 1, and for Two Window the target of window 2 when it has an ideal level (issue #789: never a date). */
export function programBlock(facts: Pick<MembershipFacts, "package" | "window1" | "window2Level" | "windows">): MembershipView["program"] {
  if (!facts.window1) return { label: packageLabel(facts.package), window1: facts.windows, window2: null };
  const target = facts.package === "two_window" ? targetSentence(facts.window2Level ?? "") : "";
  return { label: packageLabel(facts.package), window1: windowLabel(facts.window1), window2: target || null };
}

/** "Invoice INV-000123"; before its number "Invoice, part 2" on a split, else "Invoice". Also the parent's view (issue #270). */
export const invoiceLabel = (invoice: { number: string | null; seq: number }, parts: number) => invoice.number ? `Invoice ${invoice.number}` : parts > 1 ? `Invoice, part ${invoice.seq}` : "Invoice";
export const invoiceHref = (paymentId: string) => `/api/player/invoices/${encodeURIComponent(paymentId)}`;

export function membershipView(facts: MembershipFacts): MembershipView {
  // Issue #363: the upgrade shows only while its 3-day offer is open (or once requested, as "Request sent"), at the offer's frozen price.
  const price = isOneWindow(facts.package) ? facts.upgradeOfferPriceMinor ?? membershipUpgradePrice(facts.oneWindowMinor, facts.twoWindowMinor) : null;
  const open = !!facts.upgradeOfferClosesAt && !facts.upgradeRequestedAt;
  return {
    name: facts.name,
    memberNumber: facts.reference,
    memberSince: playerDate(facts.fundsReceivedAt, facts.zone ?? undefined),
    program: programBlock(facts),
    investment: investmentState(facts),
    invoices: facts.invoices.map(invoice => ({
      paymentId: invoice.paymentId,
      label: invoiceLabel(invoice, facts.parts),
      date: invoice.issuedAt ? playerDate(invoice.issuedAt, facts.zone ?? undefined) : null,
      href: invoiceHref(invoice.paymentId),
    })),
    upgrade: price === null || (!open && !facts.upgradeRequestedAt) ? null : {
      price: euro(price), requested: !!facts.upgradeRequestedAt,
      requestedOn: facts.upgradeRequestedAt ? playerDate(facts.upgradeRequestedAt, facts.zone ?? undefined) : null,
      // Issue #337: "Offer ends" only while the offer is open and no request was sent. Issue #363: after it closes the card and the request are gone.
      ...(open ? { offerEndsOn: playerDate(facts.upgradeOfferClosesAt!, facts.zone ?? undefined), closesAt: facts.upgradeOfferClosesAt! } : {}),
    },
  };
}
