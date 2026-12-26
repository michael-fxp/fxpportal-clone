import { euroText } from "./ghl-balance";
import { PLAYER_TEAM_HREF } from "./messages";
import type { SupportContext } from "./messages";
import { windowLabel } from "./pathway";
import type { StageNumber } from "./player-stage";

/**
 * Issue #794 (epic #787): a completed player asks for another window. Pure and client-safe: the placed rule, the price, the button's words and the message it starts.
 * Prices are EUR in minor units. Nothing here charges or invoices: the button is a link, and the team raises any invoice.
 */

/** Follow the journey stage, or the admin's own answer. */
export const PLACED_SETTINGS = ["stage", "placed", "not_placed"] as const;
export type PlacedSetting = typeof PLACED_SETTINGS[number];
/** Journey stage 5, "Signed": the player is placed unless an admin says otherwise. */
export const SIGNED_STAGE: StageNumber = 5;
export const NEXT_WINDOW_PRICE_MINOR = 120_000;
export const NEXT_WINDOW_PRICE_MAX_MINOR = 5_000_000;
export const NEXT_WINDOW_PRICE_ERROR = `Enter a price above €0 and up to ${euroText(NEXT_WINDOW_PRICE_MAX_MINOR)}, or leave it empty.`;

/** The names of the two settings in the audit log (`player.edited`). The privacy anonymise finds their rows by them. */
export const NEXT_WINDOW_AUDIT_FIELDS = { placed: "Next window: placed", price_minor: "Next window: price" } as const;

/** What an admin set for the player: `priceMinor` null is no price of their own. */
export type NextWindowSettings = { placed: PlacedSetting; priceMinor: number | null };
/** `priceMinor` null: no price is set, so none may be shown or sent to the player's page. */
export type NextWindowOffer = { placed: boolean; priceMinor: number | null };
/** THE rule: the player's own price, else the default when placed, else none. */
export function nextWindowOffer(settings: NextWindowSettings, stage: number): NextWindowOffer {
  const placed = settings.placed === "stage" ? stage === SIGNED_STAGE : settings.placed === "placed";
  return { placed, priceMinor: settings.priceMinor ?? (placed ? NEXT_WINDOW_PRICE_MINOR : null) };
}

export const NEXT_WINDOW_CONTEXT = "next-window" satisfies SupportContext;
export const NEXT_WINDOW_HREF = `${PLAYER_TEAM_HREF}?from=${NEXT_WINDOW_CONTEXT}`;
/** Under the empty composer when the message could not be prepared. */
export const NEXT_WINDOW_DRAFT_FAILED = "We could not load your details. You can still write to the team.";
export const nextWindowLabel = (placed: boolean) => (placed ? "Start my next window" : "Talk to us about your next window");

/** The Home card. `price` is missing, not empty, when there is none. */
export type NextWindowCardData = { label: string; price?: string };
export const nextWindowCard = (offer: NextWindowOffer): NextWindowCardData => ({ label: nextWindowLabel(offer.placed), ...(offer.priceMinor === null ? {} : { price: euroText(offer.priceMinor) }) });

/** Issue #796: the player's price with their referral credit, in words, as the referral card shows it. `before`: the price without the credit, when it is higher. */
export type CreditPrice = { now: string; before?: string };
/** The Home card with that price, so Home shows one price. Without a price, or without the referral card, it stays as it is. */
export const cardWithCredit = (card: NextWindowCardData, credit?: CreditPrice): NextWindowCardData => (card.price && credit ? { ...card, price: credit.now } : card);

/** The windows of the player's newest paid plan. `windows` is the plan's own text, the only record on a plan saved without a pathway. */
export type PlanWindows = { package: string; windows: string; window1: string | null };
/** The message's line about the plan's windows. A Two Window plan does not record which window was the last one played, so its line names the plan's windows instead. */
export function windowsLine(plan: PlanWindows | null): [label: string, value: string] {
  if (plan?.package === "two_window") return ["Windows on my plan", plan.windows.trim()];
  return ["Last window", plan?.window1 ? windowLabel(plan.window1) : plan?.windows.trim() ?? ""];
}

/** The message the button starts, for the player to read, change and send. A line with no data is left out. */
export function nextWindowMessage(offer: NextWindowOffer, player: { name: string; positions: readonly string[]; level: string | null; windows: PlanWindows | null }, credit?: CreditPrice): string {
  const lines: [string, string | null][] = [
    ["Name", player.name.trim()], ["Position", player.positions.join(", ")], ["Level", player.level], windowsLine(player.windows),
    ["Price", offer.priceMinor === null ? null : credit?.before ? `${credit.now} (${credit.before} before referral credit)` : euroText(offer.priceMinor)],
  ];
  const details = lines.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`);
  return [offer.placed ? "I'd like to start my next window." : "I'd like to talk about my next window.", ...(details.length ? ["", ...details] : [])].join("\n");
}
