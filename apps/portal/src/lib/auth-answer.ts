import type { AuthNoticeTone } from "@fxp/design-system";

/**
 * What a signed-out form tells the visitor after an action. One value per form: `at` is the key of the action that caused it, and the form renders it directly under the action with that
 * key. A form never holds a boolean beside it ("sent", "failed", "offline"): the tone and the text say it.
 */
export type AuthFeedback<At extends string = string> = { at: At; tone: AuthNoticeTone; title?: string; text: string };

export const OFFLINE_TEXT = "You are offline. Check your connection and try again.";

/** The outcome of a request that did not succeed: no answer at all (`"offline"`), or a response. A fetch `Response` fits; so does `{ status, retryAfter }` for an answer whose JSON body carries the seconds (/launch). */
export type AuthFailure = "offline" | { status: number; retryAfter?: number | null; headers?: { get(name: string): string | null } };

/** True when the browser knows it has no network, so the form can say so before it sends anything. */
export const browserOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

/** Seconds a refusal asks the visitor to wait: the `retryAfter` field, else the `Retry-After` header (seconds); undefined when neither is a positive number. */
export function waitSeconds(failure: Exclude<AuthFailure, "offline">): number | undefined {
  const seconds = failure.retryAfter ?? Number(failure.headers?.get("retry-after"));
  return Number.isFinite(seconds) && seconds! > 0 ? seconds! : undefined;
}

/** "Too many attempts. Try again in 15 minutes." The wait is rounded up to whole minutes; without one the text says "a few minutes". */
export function tooManyText(failure: Exclude<AuthFailure, "offline">): string {
  const seconds = waitSeconds(failure);
  if (seconds === undefined) return "Too many attempts. Try again in a few minutes.";
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return `Too many attempts. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
}

/**
 * The notice for a failed request: offline when there was no answer, "Too many attempts" for a 429, and `server` (the form's own words) for any other refusal.
 * Call it only for a failure; the form words its own success.
 */
export function authFailure<At extends string>(at: At, failure: AuthFailure, server: { title?: string; text: string } = { text: "Something went wrong. Try again." }): AuthFeedback<At> {
  if (failure === "offline") return { at, tone: "error", text: OFFLINE_TEXT };
  if (failure.status === 429) return { at, tone: "error", title: "Too many attempts", text: tooManyText(failure) };
  return { at, tone: "error", ...server };
}
