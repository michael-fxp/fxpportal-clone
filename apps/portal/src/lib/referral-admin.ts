import type { StatusTone } from "@fxp/design-system";
import { playerDate } from "./dates";
import { euroText } from "./ghl-balance";
import { searchText } from "./search-term";
import type { ReferralRejection } from "./referral";
import type { FreeWindow, Payee, RewardKind, RewardLine } from "./referral-rewards";

/**
 * Issue #797 (epic #787): the words and shapes of the admin's Referrals page. Pure, and safe for the browser. Every amount and state comes from `readReferralStanding`; this file only names them.
 */

/** The list's filters. What is owed, held or lost is decided by the ledger (`readReferralStanding`), never by the filter's own query. */
export const REFERRAL_FILTERS = [
  { value: "all", label: "All referrals" },
  { value: "unpaid", label: "Applied, not paid yet" },
  { value: "cash_open", label: "Cash not marked as paid" },
  { value: "credit", label: "Credit" },
  { value: "held", label: "Held" },
  { value: "to_confirm", label: "To confirm" },
  { value: "five", label: "Referrer has 5 rewards or more" },
  { value: "removed", label: "Removed" },
] as const;
export type ReferralFilter = (typeof REFERRAL_FILTERS)[number]["value"];
export const REFERRAL_TABS = [{ value: "referrals", label: "Referrals" }, { value: "not_counted", label: "Not counted" }] as const;
export type ReferralTab = (typeof REFERRAL_TABS)[number]["value"];
/** Each row on a page can be another referrer, and each referrer is a read of its own, so the largest page is small. */
export const REFERRAL_PAGE_SIZES = [10, 25] as const;

export type ReferralQuery = { tab: ReferralTab; show: ReferralFilter; q: string; page: number; size: number };
const one = <T extends string>(options: readonly { value: T }[], value: string | null | undefined): T => options.find(option => option.value === value)?.value ?? options[0].value;
/** The list's state from the address. Anything unknown is the default, never an error. */
export function readReferralQuery(params: URLSearchParams): ReferralQuery {
  const page = Number(params.get("page")), size = Number(params.get("size"));
  return {
    tab: one(REFERRAL_TABS, params.get("tab")), show: one(REFERRAL_FILTERS, params.get("show")), q: searchText(params.get("q")),
    page: Number.isInteger(page) && page >= 1 && page <= 10_000 ? page : 1, size: REFERRAL_PAGE_SIZES.find(option => option === size) ?? REFERRAL_PAGE_SIZES[1],
  };
}
export function referralsHref(query: Partial<ReferralQuery>): string {
  const { tab = "referrals", show = "all", q = "", page = 1, size = REFERRAL_PAGE_SIZES[1] } = query, params = new URLSearchParams();
  if (tab !== "referrals") params.set("tab", tab);
  if (tab === "referrals" && show !== "all") params.set("show", show);
  if (q) params.set("q", q);
  if (page > 1) params.set("page", String(page));
  if (size !== REFERRAL_PAGE_SIZES[1]) params.set("size", String(size));
  return params.size ? `/referrals?${params}` : "/referrals";
}
/** One referrer on the page: their rewards, the actions and the history. */
export const referrerHref = (accountId: string) => `/referrals?referrer=${encodeURIComponent(accountId)}`;

/** Why an application counts for nobody, in plain words. */
export const REJECTION_TEXT: Record<ReferralRejection, string> = {
  unknown_code: "The link has a code that no player has.",
  own_link: "The player, or their parent, used the player's own link.",
  earlier_link: "The same person applied before through a link. The first link counts.",
  existing_player: "This person was already a player.",
  existing_lead: "The team already had this person as a lead.",
  referrer_not_eligible: "The referrer was not Active or Completed when this person applied.",
};
/** An application that is credited to a referrer, but the plan on its contact already gave its one reward through another application. */
export const DUPLICATE_TEXT = "The player on this GHL contact already has a reward through another application. One friend gives one reward. A brother or sister counts when they register with their own email.";
export const SHARED_CONTACT_TEXT = "The email of the plan is not the email of the application. They only share a GHL contact, as families do. Confirm the reward if the person who paid is the friend who applied.";

export const KIND_LABEL: Record<RewardKind, string> = { cash: "Cash", credit: "Credit", held: "Held" };

export type ReferralStatus = { label: string; tone: StatusTone };
const total = (lines: readonly RewardLine[], value: (line: RewardLine) => number) => lines.reduce((sum, line) => sum + value(line), 0);
/** Already paid out or used: money of its own, or part of a free window that was used. */
const taken = (lines: readonly RewardLine[], window: FreeWindow | undefined) => lines.some(line => line.settledMinor > 0) || (window?.state === "used" && lines.some(line => line.state === "replaced"));

/** The status of one referral. `lines`: its base and upgrade parts from the standing, none before the friend paid. `window`: the free window that took its place. */
export function referralStatus({ lines, window, removed, duplicate }: { lines: readonly RewardLine[]; window?: FreeWindow; removed: boolean; duplicate: boolean }): ReferralStatus {
  const base = lines.find(line => line.part === "base");
  if (!base) return { label: duplicate ? "Counted once already" : "Applied, not paid yet", tone: "neutral" };
  const open = total(lines, line => line.openMinor), settled = total(lines, line => line.settledMinor);
  if (removed) return { label: !taken(lines, window) ? "Removed" : base.kind === "cash" ? "Removed after payment" : "Removed after use", tone: "neutral" };
  if (base.state === "to_confirm") return { label: "To confirm", tone: "warning" };
  if (base.state === "withdrawn") return { label: `${settled ? `${base.kind === "cash" ? "Paid" : "Used"}, friend no longer` : "No longer"} paid in full`, tone: "neutral" };
  if (open) return base.kind === "held" ? { label: "Held", tone: "info" }
    : base.kind === "cash" ? { label: settled ? `${euroText(open)} still to pay` : "To pay", tone: "warning" } : { label: settled ? `${euroText(open)} still to use` : "To use", tone: "info" };
  if (base.state === "replaced") return window?.state === "used" ? { label: "Used in the free window", tone: "success" } : window?.state === "expired" ? { label: "Expired", tone: "neutral" } : { label: "In the free window", tone: "info" };
  if (lines.some(line => line.state === "expired")) return { label: settled ? "Rest expired" : "Expired", tone: "neutral" };
  return { label: base.kind === "cash" ? "Paid" : "Used", tone: "success" };
}
export const bonusStatus = (line: RewardLine): ReferralStatus => (line.state === "settled" ? { label: "Paid", tone: "success" } : line.kind === "held" ? { label: "Held", tone: "info" } : { label: "To pay", tone: "warning" });
export const windowStatus = (window: Pick<FreeWindow, "state">): ReferralStatus => (window.state === "used" ? { label: "Used", tone: "success" } : window.state === "expired" ? { label: "Expired", tone: "neutral" } : { label: "To use", tone: "info" });

export type PersonLink = { name: string; /** Player Detail, when the portal knows the contact. */ contactId: string | null };
export type ReferralRow = {
  applicationId: string; appliedAt: string; referrer: PersonLink & { accountId: string }; /** What is open for this referrer in all, for the list: "€350 to pay". */ open: string;
  friend: PersonLink; /** Who paid, when the portal knows them only by a shared contact: maybe not the friend. */ paidBy?: PersonLink; /** Both people, to compare. */ pair?: string; window: string | null; paidAt: string | null; payee: string | null; amountMinor: number | null; kind: RewardKind | null; status: ReferralStatus; /** Why it needs a look. */ note?: string;
};
export type RejectedRow = { applicationId: string; appliedAt: string; friend: PersonLink; /** Whose link it was; null for an unknown code. */ referrer: (PersonLink & { accountId: string }) | null; code: string; reason: string };
export type ReferralList = ({ tab: "referrals"; rows: ReferralRow[] } | { tab: "not_counted"; rows: RejectedRow[] }) & { total: number; /** Not every referrer that can match was read. */ limited?: { read: number; of: number } };

type WindowTerms = { priceMinor: number; friends: number; expiresAt: string };
/** What a removal does, in words the server worked out: open amounts that end, what opens in their place, and what stays. `window`: a free window that stays open on other terms. */
export type Removal = { goes: string[]; comes: string[]; stays: string[]; window?: { before: WindowTerms; after: WindowTerms } };
/** Each term that changes, in words. */
export function windowChanges(window: Removal["window"], zone: string): string[] {
  if (!window) return [];
  const { before, after } = window, ends = [before, after].map(item => playerDate(item.expiresAt, zone));
  return [
    ...(before.priceMinor === after.priceMinor ? [] : [`The player pays ${euroText(after.priceMinor)} for the free window, not ${euroText(before.priceMinor)}`]),
    ...(before.friends === after.friends ? [] : [`The free window takes the place of the credit of ${after.friends} friends, not ${before.friends}`]),
    ...(ends[0] === ends[1] ? [] : [`The free window ends on ${ends[1]}, not ${ends[0]}`]),
  ];
}

/** What an admin can do with one referral now. The server checks each one again. */
export type ReferralActions = {
  /** The plan to confirm. */ confirm: { submissionId: string } | null; /** The reward to remove, by its plan, and what that does. */ remove: { submissionId: string; removal: Removal } | null; /** Cash owed for this friend, 0 for none. */ cashMinor: number; /** The accounts that get it. */ cashTo: string[];
  /** A One Window friend whose upgrade is not recorded. `priceMinor`: what the portal knows it costs. */ upgrade: { submissionId: string; priceMinor: number | null } | null;
};
export type ReferrerReferral = ReferralRow & { actions: ReferralActions };
export type ReferrerBonus = { applicationId: string; kind: RewardKind; payee: string; amountMinor: number; openMinor: number; /** The accounts that get it. */ cashTo: string[]; earnedAt: string; status: ReferralStatus };
export type ReferrerWindow = { applicationId: string; earnedAt: string; expiresAt: string; state: FreeWindow["state"]; status: ReferralStatus; friends: number; /** What the player pays for it now. */ priceMinor: number };
/** One change on the page. `undo`: how to undo it, only while it stands. */
export type ReferralChange = { id: string; at: string; by: string; text: string; /** The admin's own words. */ reason?: string; undo?: ReferralUndo };
export type ReferralUndo = { action: "undo"; useId: string; what: string } | { action: "upgrade_undone"; paymentId: string; what: string };
export type ReferrerView = {
  referrer: PersonLink & { accountId: string }; parent: string | null;
  cash: { payee: Payee; name: string; openMinor: number }[]; creditMinor: number; heldMinor: number; earnedMinor: number; period: { paid: number; endsAt: string } | null;
  referrals: ReferrerReferral[]; bonuses: ReferrerBonus[]; windows: ReferrerWindow[]; changes: ReferralChange[];
};

/** What the page sends to `POST /api/referrals`: `action`, and the input of the admin function behind it. */
export const REFERRAL_ACTIONS = ["cash_paid", "credit_used", "window_used", "undo", "confirm", "remove", "upgrade_paid", "upgrade_undone"] as const;
export type ReferralAction = (typeof REFERRAL_ACTIONS)[number];
/** Under every money confirmation (AC11). */
export const RECORDS_ONLY = "This only records what you did. The portal does not send, take or refund money, and it tells nobody.";
/** The parent who got cash, as far as the portal knows: with two linked parents it records only that one of them did. Null without a name. */
export const parentText = (names: readonly string[]) => (names.length > 1 ? `a parent (${names.join(" or ")})` : names.length ? `${names[0]} (parent)` : null);
export const payeeText = (payee: Payee, names: { player: string; parents: readonly string[] }) => (payee === "player" ? names.player : parentText(names.parents) ?? `Parent of ${names.player}`);
