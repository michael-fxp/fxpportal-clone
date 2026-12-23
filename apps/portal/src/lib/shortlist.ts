import { euroText } from "./ghl-balance";
import { formatMinor } from "./payments";
import { onboardByText } from "./readiness";
import type { ShortlistFormState } from "./shortlist-form";

/**
 * Issue #297: the Shortlist, client-safe. A player is shortlisted (clubs see them) when they are live and paid in full, or live with no price on record that an admin checked.
 * Issue #702: and their Shortlist form is submitted (or they were grandfathered: shortlisted when the form arrived).
 * Nothing is stored as a status: `paymentState` (server/shortlist.ts) and `isShortlisted` work it out on every read.
 */

/** `portal_settings` key: everything new in issue #297 stays off (404, no lock, no card, no ID) until its value is 'on'. */
export const SHORTLIST_SETTING = "shortlist_v1";
/** What every new route answers while the setting is off. */
export const SETTING_NOT_FOUND = "Not found.";

/** `clear`: paid in full. `partial`: some money is in, a balance is left. `unpaid`: nothing is in. `unknown`: no price on record (an old registration, or none). */
export type PaymentState = "clear" | "partial" | "unpaid" | "unknown";
export const PAYMENT_STATES: readonly PaymentState[] = ["clear", "partial", "unpaid", "unknown"];
export const PAYMENT_STATE_LABEL: Record<PaymentState, string> = { clear: "Paid in full", partial: "Balance outstanding", unpaid: "Not paid", unknown: "No price on record" };

/** Paid in full, or an unknown payment an admin checked: the payment part of the rule (and, with live, the whole rule before issue #702). */
export const paidForShortlist = (input: { paymentState: PaymentState; checkedUnknown: boolean }) =>
  input.paymentState === "clear" || (input.paymentState === "unknown" && input.checkedUnknown);
/** Issue #702: live, paid (`paidForShortlist`) and the Shortlist form counts (`formDone`: submitted, or grandfathered). Pure. */
export function isShortlisted(input: { live: boolean; paymentState: PaymentState; checkedUnknown: boolean; formDone: boolean }): boolean {
  return input.live && paidForShortlist(input) && input.formDone;
}

/**
 * What the balance lock covers (the player pages and Home): an unpaid new-flow plan, and an old-flow player with any balance left (partial or unpaid). `unknown` and `clear` never lock.
 * A new-flow split or Custom plan with payment 1 in keeps full access to the pages but is not fully paid: opportunity requests, matching and Sent to club wait for the last payment
 * (issue #598, `plan-paid.ts`; `requestLock` shows it as its own lock line), so this lock stays off for it.
 */
export const balanceLocks = (input: { newFlow: boolean; paymentState: PaymentState }) =>
  input.newFlow ? input.paymentState === "unpaid" : input.paymentState === "partial" || input.paymentState === "unpaid";

/* ---------- The lock's words (the player pages, Home, the API's 409 and the staff card share them) ---------- */
export const BALANCE_LOCK_TITLE = "Balance outstanding";
export const STAFF_BALANCE_LOCK_LINE = "Requests locked: balance outstanding";
export const STAFF_BALANCE_LOCK_BODY = "The player cannot send requests until the balance is paid in full.";
export const CONTACT_TEAM_LABEL = "Contact the team";
/** The player's messages with the team: the old-flow player has no payment page, so the lock's action opens their thread. */
export const CONTACT_TEAM_HREF = "/player/messages";
/** The player's line. `date` is the agreed due date, else the date the player said they will settle by (YYYY-MM-DD), else none. */
export function balanceLockMessage(date: { kind: "agreed" | "settle"; on: string } | null): string {
  const lead = "Your balance is outstanding, so new requests are locked.";
  const day = date ? (date.kind === "settle" ? settleDayText(date.on) : onboardByText(date.on)) : "";
  if (date && day) return date.kind === "agreed" ? `${lead} It is due ${day}. Pay it to request again.` : `${lead} You said you will settle it by ${day}.`;
  return `${lead} Pay it to request again.`;
}

/* ---------- Settle date ---------- */
export const SETTLE_MAX_DAYS = 365;
export const SETTLE_QUESTION = "When will you settle your balance?";
export const SETTLE_RANGE_ERROR = "Pick a date from tomorrow to a year from today.";
export const SETTLE_STALE_ERROR = "Payment changed. Reload.";
export const SETTLE_NOT_ASKED = "A settle date is not needed for this payment.";
export const SETTLE_SAVED = "Saved. The team can see your date.";
export const agreedDueLine = (on: string) => `Agreed due date: ${onboardByText(on) || on}`;
/** "Fri 4 Dec 2026": a settle date can be up to a year ahead, so it carries the year. */
export const settleDayText = (on: string) => { const day = onboardByText(on); return day ? `${day} ${on.slice(0, 4)}` : on; };
export const settleDateLine = (on: string) => `You plan to settle by ${settleDayText(on)}`;

/* ---------- YouTube link ---------- */
export const YOUTUBE_ERROR = "Use the link of your highlights video on YouTube";
export const YOUTUBE_HINT = "Upload the video to your own YouTube account first";
export const YOUTUBE_NOT_DONE = "Add the YouTube link once your video is approved.";
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
/** The note under the YouTube link when the application's Youtube Link is not a link to a YouTube video. */
export const YOUTUBE_PREFILL_HINT = "The YouTube link from your application is not a link to a YouTube video. Paste the link of your highlights video.";
/**
 * Issue #455 PR 4, pure: the field's value with the application's Youtube Link. A saved link always wins (nothing changes); else a link that passes `normalizeYoutubeUrl` fills
 * the box in its stored form (`prefill`, saved only when the player presses Save), and any other non-blank value sets `invalid` (the box stays empty).
 */
export function youtubePrefill(saved: string, raw: string): { url: string; prefill?: string; invalid?: true } {
  if (saved || !raw.trim()) return { url: saved };
  const normalized = normalizeYoutubeUrl(raw.trim());
  return normalized ? { url: saved, prefill: normalized } : { url: saved, invalid: true };
}

/* ---------- The step after the approved video (issue #701) ---------- */
export const YOUTUBE_STEP_TITLE = "Upload your video to YouTube";
export const YOUTUBE_CONFIRM_LABEL = "I've uploaded it";
export const YOUTUBE_UPLOADED_LABEL = "Uploaded";
export const YOUTUBE_EDIT_LABEL = "Edit link";
/**
 * The how-to between the download and the link, in order. A video approved before the five items (#699) has no YouTube Cover, so its thumbnail line does not name one.
 */
export const youtubeHowTo = (hasCover: boolean) => [
  { id: "channel", title: "Upload the video to your YouTube channel" },
  { id: "thumbnail", title: hasCover ? "Use the YouTube Cover as its thumbnail" : "Choose a thumbnail for it" },
  { id: "visibility", title: "Set the visibility to Public or Unlisted" },
] as const;

/** What the link box holds: nothing, a link `normalizeYoutubeUrl` accepts, or text that is not the link of a YouTube video. The button is on only for `valid`; `invalid` also shows the message. */
export const youtubeFieldState = (value: string): "blank" | "valid" | "invalid" => (!value.trim() ? "blank" : normalizeYoutubeUrl(value) ? "valid" : "invalid");

/** What the settle-date card shows (Home's live screen, the Opportunities lock and the step after the YouTube link): the question, or the agreed date. */
export type SettleCard = { submissionId: string; agreedOn: string | null; settleOn: string | null; canSet: boolean; min: string; max: string };
/**
 * Where the player goes after the YouTube link is saved: a balance owing (the settle date, with the amount left when known), or paid in full (issue #702: the Shortlist form, with its
 * state: not stored yet, submitted or grandfathered). No third case: nothing shows.
 */
export type YoutubeNext = { kind: "settle"; card: SettleCard; owingMinor: number | null; /** The ledger's currency (an old-flow plan may be in USD, GBP...); EUR for a new-flow plan or a GHL balance; "" when not known. */ currency: string }
  | { kind: "shortlist"; form?: ShortlistFormState };
/** The amount left in its own currency ("€800", "$800"), or null when the amount or its currency is not known. */
export const owingText = (owingMinor: number | null, currency: string) => (owingMinor && owingMinor > 0 && currency ? (currency === "EUR" ? euroText(owingMinor) : formatMinor(owingMinor, currency)) : null);
/** "When can you settle the remaining €1,200?" (in the plan's currency), or the plain question when the amount left is not known. */
export const settleRemainingQuestion = (owingMinor: number | null, currency = "EUR") => { const owing = owingText(owingMinor, currency); return owing ? `When can you settle the remaining ${owing}?` : SETTLE_QUESTION; };

/**
 * The #162 rule: https only; youtube.com, www.youtube.com, m.youtube.com or youtu.be; `/watch?v=ID`, `/shorts/ID`, `/embed/ID` or `youtu.be/ID` with an 11-character ID.
 * Returns the stored form `https://www.youtube.com/watch?v=ID`, or null for any other link.
 */
export function normalizeYoutubeUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 500) return null;
  let url: URL;
  try { url = new URL(value.trim()); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase(), parts = url.pathname.split("/").filter(Boolean);
  let id: string | null = null;
  if (host === "youtu.be") id = parts.length === 1 ? parts[0] : null;
  else if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(host)) {
    if (parts.length === 1 && parts[0] === "watch") id = url.searchParams.get("v");
    else if (parts.length === 2 && (parts[0] === "shorts" || parts[0] === "embed")) id = parts[1];
  }
  return id && YOUTUBE_ID.test(id) ? `https://www.youtube.com/watch?v=${id}` : null;
}
