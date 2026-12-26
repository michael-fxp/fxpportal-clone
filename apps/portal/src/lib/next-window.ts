import { euroText } from "./ghl-balance";
import { PLAYER_TEAM_HREF } from "./messages";
import type { SupportContext } from "./messages";
import { WINDOW_KEY, laterWindow, windowLabel, windowStartsOn } from "./pathway";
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
export const nextWindowLabel = (placed: boolean) => (placed ? "Start my next window" : "Talk to us about your next window");

/** The Home card. `price` is missing, not empty, when there is none. */
export type NextWindowCardData = { label: string; price?: string };
export const nextWindowCard = (offer: NextWindowOffer): NextWindowCardData => ({ label: nextWindowLabel(offer.placed), ...(offer.priceMinor === null ? {} : { price: euroText(offer.priceMinor) }) });

/** The windows of the player's newest paid plan. `windows` is the plan's own text, the only record on a plan saved without a pathway. */
export type PlanWindows = { package: string; windows: string; window1: string | null; window2Months: number | null; preferredWindow: string | null };
/**
 * The last window the player had: on a Two Window plan the second one (the player's own choice, else the planned one) once it has started, else window 1. `today` is YYYY-MM-DD.
 */
export function lastWindow(plan: PlanWindows | null, today: string): string | null {
  if (!plan) return null;
  if (!plan.window1) return plan.windows.trim() || null;
  const chosen = plan.preferredWindow && WINDOW_KEY.test(plan.preferredWindow) ? plan.preferredWindow : plan.window2Months ? laterWindow(plan.window1, plan.window2Months) : "";
  const second = plan.package === "two_window" && chosen && windowStartsOn(chosen) <= today ? chosen : null;
  return windowLabel(second ?? plan.window1);
}

/** The message the button starts, for the player to read, change and send. A line with no data is left out. */
export function nextWindowMessage(offer: NextWindowOffer, player: { name: string; positions: readonly string[]; level: string | null; lastWindow: string | null }): string {
  const lines: [string, string | null][] = [
    ["Name", player.name.trim()], ["Position", player.positions.join(", ")], ["Level", player.level], ["Last window", player.lastWindow],
    ["Price", offer.priceMinor === null ? null : euroText(offer.priceMinor)],
  ];
  const details = lines.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`);
  return [offer.placed ? "I'd like to start my next window." : "I'd like to talk about my next window.", ...(details.length ? ["", ...details] : [])].join("\n");
}
