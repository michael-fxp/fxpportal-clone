import { z } from "zod";
import { anyLevelField, levelField } from "./level-field";
import { currentLevel } from "./levels";
import { COUNTRIES, countryName } from "./payment-plan";
import { STAGES } from "./player-stage";
import type { PlayerStage, StageNumber } from "./player-stage";

/**
 * Issue #230: the live player's Market tab (Premium Directions screen 09), pure.
 * - The status timeline: the 5 stages, each stage reached with the date it was reached ("2 Dec"), the current one "Now", the rest grey. A split plan not fully paid shows stage 1 only.
 * - Markets we are working: a country (ISO-2) and a level tier (`LEVEL_TIERS`), set by an admin.
 * - Club feedback: curated cards (1 to 280 characters, a topic, an optional action from a fixed list), newest first.
 */
export const FEEDBACK_KINDS = ["video", "cv", "profile", "general"] as const;
export type FeedbackKind = typeof FEEDBACK_KINDS[number];
export const FEEDBACK_KIND_LABEL: Record<FeedbackKind, string> = { video: "Video", cv: "CV", profile: "Profile", general: "General" };
export const FEEDBACK_ACTIONS = ["upload_extra_clips"] as const;
export type FeedbackAction = typeof FEEDBACK_ACTIONS[number];
export const FEEDBACK_ACTION_LABEL: Record<FeedbackAction, string> = { upload_extra_clips: "Upload extra clips" };
export const FEEDBACK_MAX = 280;
/** Where an action takes the player: the video step with the "Extra clips" upload for this card. */
export const feedbackActionHref = (action: FeedbackAction, feedbackId: string) => `/player/home?step=video&extra=${encodeURIComponent(feedbackId)}`;
export const EXTRA_CLIPS_MAX = 5;

export const COUNTRY_CODES = new Set(COUNTRIES.map(country => country.value));
const country = z.string().trim().toUpperCase().refine(value => COUNTRY_CODES.has(value), "Choose a country.");
export const MARKET_LEVEL_ERROR = "Choose the level tier.";
const id = z.string().trim().min(1).max(64);
/** The admin's Market changes, one per request. */
export const marketChangeSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("add_market"), country, levelTier: levelField(MARKET_LEVEL_ERROR) }),
  // Issue #815: `changeMarket` refuses College or academy here unless the market already holds it.
  z.strictObject({ op: z.literal("edit_market"), id, country, levelTier: anyLevelField(MARKET_LEVEL_ERROR) }),
  z.strictObject({ op: z.literal("remove_market"), id }),
  z.strictObject({
    op: z.literal("add_feedback"),
    body: z.string().trim().min(1, "Write the feedback.").max(FEEDBACK_MAX, `The feedback can be at most ${FEEDBACK_MAX} characters.`),
    kind: z.enum(FEEDBACK_KINDS, { message: "Choose a topic." }),
    action: z.enum(FEEDBACK_ACTIONS).nullable().prefault(null),
  }),
  z.strictObject({ op: z.literal("resolve_feedback"), id }),
  z.strictObject({ op: z.literal("review_clip"), id }),
]);
export type MarketChange = z.infer<typeof marketChangeSchema>;

export type MarketRow = { id: string; country: string; countryName: string; levelTier: string };
export const marketRow = (row: { id: string; country: string; level_tier: string }): MarketRow => ({ id: row.id, country: row.country, countryName: countryName(row.country), levelTier: currentLevel(row.level_tier) });

export type FeedbackRow = { id: string; body: string; kind: FeedbackKind; action: FeedbackAction | null; createdAt: string; actionDoneAt: string | null; resolvedAt: string | null };
/** The feedback's open action: an action the player has not done, on a card not resolved. */
export const openAction = (row: Pick<FeedbackRow, "action" | "actionDoneAt" | "resolvedAt">) => !!row.action && !row.actionDoneAt && !row.resolvedAt;

/** "2 Dec" in the zone; "" when unknown. */
export function dayMonth(at: string | null, zone: string): string {
  const time = at ? Date.parse(at) : NaN;
  return Number.isNaN(time) ? "" : new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", month: "short" }).format(new Date(time));
}

export type TimelineItem = { stage: StageNumber; name: string; state: "done" | "current" | "future"; date: string };
/**
 * The timeline: every stage up to the current one is reached. A reached stage shows the newest date it was set (stage 1: when the profile went live, else its newest history row);
 * the current stage shows "Now". A stage skipped over (1 straight to 3) has no date. `unpaid` (a split plan live but not fully paid): stage 1 only.
 */
export function marketTimeline(current: PlayerStage, history: readonly { stage: number; set_at: string }[], liveAt: string | null, zone: string, unpaid = false): TimelineItem[] {
  const newest = (stage: number) => history.filter(row => row.stage === stage).map(row => row.set_at).sort().at(-1) ?? null;
  const stages = unpaid ? STAGES.slice(0, 1) : STAGES;
  const now = unpaid ? 1 : current.stage;
  return stages.map(item => {
    const state = item.stage < now ? "done" : item.stage === now ? "current" : "future";
    const at = item.stage === 1 ? liveAt ?? newest(1) : newest(item.stage);
    return { stage: item.stage, name: item.name, state, date: state === "current" ? "Now" : state === "done" ? dayMonth(at, zone) : "" };
  });
}
export const MARKET_EMPTY_LINE = "We add the markets we work for you here.";
export const FEEDBACK_EMPTY_LINE = "Club feedback shows here when clubs respond.";
