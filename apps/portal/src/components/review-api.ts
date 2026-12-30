import type { ReactNode } from "react";
import type { ReviewMessage, Spot } from "@/lib/approval-review";
import type { PlanReview } from "@/server/payment-flow";

/** What a successful action sends back: the updated review, and the short-of-quote facts of a recording. */
export type ActAnswer = { review: PlanReview; shortOfQuote?: string; quote?: string };
/** `quiet`: no success notice (a second request follows and says the result). `failText`: the words for a failure, in place of the server's. */
export type ActOptions = { quiet?: boolean; failText?: string; row?: string };
/**
 * What the page hands the cards it draws, so a card can send an action and show its result under its own buttons without owning the page's state: the review as it is now, whether a
 * request is in flight, `run` and `working` (the one way a button sends), `act` (send an action, answer the updated review or null when it failed), `notice` (the result that belongs under a button group), `say` (set a result by hand)
 * and `land` (move focus to an element once the page has drawn it).
 */
export type ReviewApi = {
  review: PlanReview; busy: boolean;
  /** Issue #898: runs the work of a pressed button. Until it ends every button of the page is off, the top bar shows, and `working(key)` is true for the pressed one. */
  run: (key: string, work: () => unknown) => Promise<void>;
  working: (key: string) => boolean;
  act: (body: Record<string, unknown>, done: string, at: Spot, options?: ActOptions) => Promise<ActAnswer | null>;
  notice: (at: Spot, row?: string) => ReactNode;
  say: (message: ReviewMessage) => void;
  land: (id: string) => void;
};
