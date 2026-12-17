import type { RequestStatus } from "./opportunities";

/**
 * Issue #267: the new-opportunity alert and the response window (process flows Page 12). Pure and client-safe: the server, the pages and the tests share it.
 * - A club responds to a request that was sent to it: staff mark it "Club responded"; the player has the reply window (48 hours, R3.1 spec 6.9; the setting `opportunity_reply_hours`)
 *   to answer Interested or Not interested. A matched opportunity (7.1) opens the same window when staff match it to the player.
 * - One reminder, in-app and by email, at `opportunity_reminder_hours` after the window opened (42 by default: 6 hours left). WhatsApp comes later, behind a switch (not built).
 * - No answer by the deadline: staff see "No response" and can close the request; the outcome is logged.
 */
export const HOUR_MS = 3_600_000;
/** The last day an opportunity's date may be on to alert anyone (the 60-day "recent" rule of #179). */
export const ALERT_MAX_AGE_DAYS = 60;

/** The deadline: `replyHours` (the setting, 48 by default) after the window opened. */
export const responseDeadline = (respondedAtMs: number, replyHours: number) => respondedAtMs + replyHours * HOUR_MS;
/** The hours left when the reminder goes: the reply window less the hour the reminder is set for (6 by default: 48 less 42). */
export const reminderHoursLeft = (settings: { opportunity_reply_hours: number; opportunity_reminder_hours: number }) => settings.opportunity_reply_hours - settings.opportunity_reminder_hours;
/** The reminder is due from `hoursLeft` before the deadline until the deadline. Counted back from the stored deadline, so a window opened before the setting changed keeps its own end. */
export const reminderDue = (deadlineMs: number, nowMs: number, hoursLeft: number) => nowMs >= deadlineMs - hoursLeft * HOUR_MS && nowMs < deadlineMs;
/** The window a stored response was given, in whole hours (a row opened under an older setting keeps its own). */
export const replyHoursOf = (response: { respondedAt: string; deadlineAt: string }) => Math.max(1, Math.round((Date.parse(response.deadlineAt) - Date.parse(response.respondedAt)) / HOUR_MS));
export const hoursText = (hours: number) => `${hours} ${hours === 1 ? "hour" : "hours"}`;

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

/** Issue #593: a matched opportunity waiting for the player's answer is not "Club responded": no club has answered. */
export const MATCHED_WAITING_LABEL = "Waiting for your answer";
export const MATCHED_WAITING_STAFF_LABEL = "Matched, waiting for the player";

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
export const respondLine = (hours: number) => `Tell us within ${hoursText(hours)} if you are interested.`;
/** The in-app reminder: "6 hours left to answer the club". */
export const reminderTitle = (hoursLeft: number) => `${hoursText(hoursLeft)} left to answer the club`;
export const REMINDER_LINE = "Open your request and choose Interested or Not interested.";
export const RESPONSE_MESSAGES = {
  answer: "Choose Interested or Not interested.",
  missing: "This request was not found.",
  notOpen: "This request is not waiting for your answer.",
  late: "The time to answer has ended. Contact the FXP team.",
  answered: "You already answered this request.",
} as const;
