/**
 * Issue #593 (R3.1 spec 7.1): every opportunity put in front of a player is on record, permanently: which one, matched or open, when, and how the player was told.
 * Pure and client-safe. The table is `opportunity_presentations` (migration 0112); `server/opportunity-record.ts` writes and reads it, and merges a second write in SQL: matched
 * wins over open, and a second way of telling the player makes the channel `both`.
 * - matched: the team judged it a fit and discussed it with the player, and set it when posting it to them ("Match to player"). The decline step of 7.2 applies to it.
 * - open: a board post the player can request if interested. Passing on it never ends the guarantee.
 * Both count as an opportunity presented under the Program Terms.
 */
export const PRESENTATION_KINDS = ["matched", "open"] as const;
export type PresentationKind = typeof PRESENTATION_KINDS[number];
export const PRESENTATION_KIND_LABEL: Record<PresentationKind, string> = { matched: "Matched for you", open: "Open" };

/** How a player was told about it: one way per event (`NotifiedVia`); the stored channel is `both` once both ways have happened. */
export const NOTIFIED_VIA = ["email", "portal"] as const;
export type NotifiedVia = typeof NOTIFIED_VIA[number];
export type PresentationChannel = NotifiedVia | "both";
export const PRESENTATION_CHANNEL_LABEL: Record<PresentationChannel, string> = { email: "Email", portal: "Portal", both: "Email and portal" };

/** The tag on a card and on the Requested list (spec 7.1). */
export const MATCHED_TAG = "Matched for you";

/** One row of the log as staff read it on the player's page. `shown` is the opportunity in words as it was shown (country, league, positions, type; never a club name), kept even when staff edit the opportunity later. */
export type PresentationRow = {
  opportunityId: string; shown: string; kind: PresentationKind; channel: PresentationChannel;
  /** The first time it was put in front of the player. */
  firstPresentedAt: string;
  /** The staff member's name, or "System" (the board alert and the portal). */
  by: string;
  /** When the team matched it and who did (null while it is open). It can be later than `firstPresentedAt`: the player may have opened it first. */
  matchedAt: string | null; matchedBy: string | null;
};
