import type { RequestStatus } from "./opportunities";

/**
 * Issue #267: the new-opportunity alert and the response window (process flows Page 12). Pure and client-safe: the server, the pages and the tests share it.
 * - A club responds to a request that was sent to it: staff mark it "Club responded"; the player has 24 hours to answer Interested or Not interested.
 * - Owner decision (25 Nov 2026): one reminder 6 hours before the deadline, in-app and by email. WhatsApp comes later, behind a switch (not built).
 * - No answer by the deadline: staff see "No response" and can close the request; the outcome is logged.
 */
export const RESPONSE_WINDOW_MS = 24 * 3_600_000;
export const REMINDER_BEFORE_MS = 6 * 3_600_000;
/** The last day an opportunity's date may be on to alert anyone (the 60-day "recent" rule of #179). */
export const ALERT_MAX_AGE_DAYS = 60;

export const responseDeadline = (respondedAtMs: number) => respondedAtMs + RESPONSE_WINDOW_MS;
/** The reminder is due from 6 hours before the deadline until the deadline. */
export const reminderDue = (deadlineMs: number, nowMs: number) => nowMs >= deadlineMs - REMINDER_BEFORE_MS && nowMs < deadlineMs;

export const RESPONSE_ANSWERS = ["interested", "not_interested"] as const;
export type ResponseAnswer = typeof RESPONSE_ANSWERS[number];
export const isResponseAnswer = (value: unknown): value is ResponseAnswer => (RESPONSE_ANSWERS as readonly unknown[]).includes(value);
export const ANSWER_LABEL: Record<ResponseAnswer, string> = { interested: "Interested", not_interested: "Not interested" };

/** The stored response of one request (migration 0072), or null when the club has not responded. */
export type ResponseState = { respondedAt: string; deadlineAt: string; answer: ResponseAnswer | null; answeredAt: string | null; outcome: ResponseOutcome | null };
export type ResponseOutcome = ResponseAnswer | "no_response";

/** The combined status the player and staff see: the request's own status, refined by the club's response while it is Sent to club. */
export type RequestStage = RequestStatus | "club_responded" | ResponseAnswer | "no_response";
export const STAGE_LABEL: Record<RequestStage, string> = {
  requested: "Requested", sent_to_club: "Sent to club", not_a_fit: "Not a fit", closed: "Closed",
  club_responded: "Club responded", interested: "Interested", not_interested: "Not interested", no_response: "No response",
};
export function requestStage(status: RequestStatus, response: Pick<ResponseState, "deadlineAt" | "answer"> | null, nowMs: number): RequestStage {
  if (status !== "sent_to_club" || !response) return status;
  if (response.answer) return response.answer;
  return nowMs >= Date.parse(response.deadlineAt) ? "no_response" : "club_responded";
}
/** "Closed · No response": a closed request with a logged outcome. */
export function stageLabel(stage: RequestStage, outcome: ResponseOutcome | null = null): string {
  return stage === "closed" && outcome ? `${STAGE_LABEL.closed} · ${STAGE_LABEL[outcome]}` : STAGE_LABEL[stage];
}

/** "23 h 10 min left", "45 min left", "Time is up". Whole minutes, rounded down. */
export function timeLeft(deadlineMs: number, nowMs: number): string {
  const minutes = Math.floor((deadlineMs - nowMs) / 60_000);
  if (minutes <= 0) return "Time is up";
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return hours ? `${hours} h${rest ? ` ${rest} min` : ""} left` : `${rest} min left`;
}

/* The player's words: notices, the Respond card and the emails. */
export const OPPORTUNITIES_HREF = "/player/opportunities";
export const REQUESTED_HREF = "/player/opportunities?tab=requested";
export const ALERT_NOTICE_TITLE = "A new opportunity fits your profile";
export const CLUB_RESPONDED_TITLE = "A club responded to your request";
export const RESPOND_LINE = "Tell us within 24 hours if you are interested.";
export const REMINDER_TITLE = "6 hours left to answer the club";
export const REMINDER_LINE = "Open your request and choose Interested or Not interested.";
export const RESPONSE_MESSAGES = {
  answer: "Choose Interested or Not interested.",
  missing: "This request was not found.",
  notOpen: "This request is not waiting for your answer.",
  late: "The 24 hours to answer have ended. Contact the FXP team.",
  answered: "You already answered this request.",
} as const;
