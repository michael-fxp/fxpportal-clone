/**
 * Issue #593 (R3.1 spec 7.2): declining a matched opportunity, and the guarantee status. Pure and client-safe; the tables are `opportunity_declines` and `player_guarantee`
 * (migration 0112), and `server/opportunity-declines.ts` does the work.
 * The player taps Not interested on a Matched opportunity and gets the step below. Tell us why gives a reason and a note and waits for the team; the guarantee changes only when
 * the team records Guarantee ended. Decline anyway ends the guarantee at once and tells the team. An Open opportunity has no step: Not interested just passes.
 */
export const DECLINE_STEP = {
  intro: "You're free to say no. This one was matched to you after we discussed it with you, so under the Program Terms (clause 4) declining it ends your guarantee.",
  review: "If something has changed, like an injury, your availability or your plans, tell us why and the team will review it before anything changes.",
  tellUsWhy: "Tell us why",
  declineAnyway: "Decline anyway",
  back: "Back",
  reason: "Reason",
  note: "Add a note for the team",
  send: "Send to the team",
} as const;

export const DECLINE_REASONS = [
  { value: "injury", label: "Injury" },
  { value: "availability_changed", label: "Availability changed" },
  { value: "plans_changed", label: "Plans changed" },
  { value: "other", label: "Other" },
] as const;
export type DeclineReason = typeof DECLINE_REASONS[number]["value"];
export const DECLINE_REASON_LABEL = Object.fromEntries(DECLINE_REASONS.map(reason => [reason.value, reason.label])) as Record<DeclineReason, string>;
export const isDeclineReason = (value: unknown): value is DeclineReason => DECLINE_REASONS.some(reason => reason.value === value);
export const DECLINE_NOTE_MAX = 500;

/** What the player sent: a closed union, so Decline anyway can never carry a reason and Tell us why can never lack one. */
export type DeclineInput = { action: "tell_us_why"; reason: DeclineReason; note: string } | { action: "decline_anyway" };
export type DeclineAction = DeclineInput["action"];
export const DECLINE_ERRORS = {
  action: "Choose Tell us why or Decline anyway.",
  reason: "Choose a reason.",
  note: "Add a note for the team.",
  noteLong: `Keep the note to ${DECLINE_NOTE_MAX} characters.`,
  missing: "This request was not found.",
  notMatched: "This opportunity was not matched to you, so there is nothing to decline. Choose Interested or Not interested.",
  useDeclineStep: "The team matched this opportunity to you. Choose Not interested to see your options before you decline it.",
  answered: "You already answered this request.",
  closed: "This request is not waiting for your answer.",
  late: "The time to answer has ended. Contact the FXP team.",
} as const;

/** The request body, parsed at the boundary. */
export function parseDeclineInput(body: unknown): { ok: true; input: DeclineInput } | { ok: false; error: string } {
  const value = (body && typeof body === "object" ? body : {}) as { action?: unknown; reason?: unknown; note?: unknown };
  if (value.action === "decline_anyway") return { ok: true, input: { action: "decline_anyway" } };
  if (value.action !== "tell_us_why") return { ok: false, error: DECLINE_ERRORS.action };
  if (!isDeclineReason(value.reason)) return { ok: false, error: DECLINE_ERRORS.reason };
  const note = typeof value.note === "string" ? value.note.replace(/\s+/g, " ").trim() : "";
  if (!note) return { ok: false, error: DECLINE_ERRORS.note };
  if (note.length > DECLINE_NOTE_MAX) return { ok: false, error: DECLINE_ERRORS.noteLong };
  return { ok: true, input: { action: "tell_us_why", reason: value.reason, note } };
}

/** The team's decision on a Tell us why. */
export const DECLINE_DECISIONS = ["reason_accepted", "guarantee_ended"] as const;
export type DeclineDecision = typeof DECLINE_DECISIONS[number];
export const DECLINE_DECISION_LABEL: Record<DeclineDecision, string> = { reason_accepted: "Reason accepted", guarantee_ended: "Guarantee ended" };
export const isDeclineDecision = (value: unknown): value is DeclineDecision => (DECLINE_DECISIONS as readonly unknown[]).includes(value);

/** The guarantee status of a player. No stored row is `active`. */
export const GUARANTEE_STATUSES = ["active", "ended_declined_matched", "ended_team_decision"] as const;
export type GuaranteeStatus = typeof GUARANTEE_STATUSES[number];
export const GUARANTEE_LABEL: Record<GuaranteeStatus, string> = {
  active: "Active",
  ended_declined_matched: "Ended: declined matched opportunity",
  ended_team_decision: "Ended: team decision after a declined matched opportunity",
};
export const guaranteeEnded = (status: GuaranteeStatus) => status !== "active";
/** The guarantee as the server reads it: `changedAt`, `changedBy` and `reason` are null while it was never changed. */
export type GuaranteeState = { status: GuaranteeStatus; changedAt: string | null; changedBy: string | null; reason: string | null };
export const ACTIVE_GUARANTEE: GuaranteeState = { status: "active", changedAt: null, changedBy: null, reason: null };

/** The portal message the player gets with the team's decision. `what` is the opportunity in words ("Sweden · Division 2: Striker · Trial"), never a club name. */
export function decisionMessage(decision: DeclineDecision, what: string): string {
  return decision === "reason_accepted"
    ? `We reviewed why you declined the opportunity (${what}). We accepted your reason, so nothing changes with your guarantee.`
    : `We reviewed why you declined the opportunity (${what}). Under the Program Terms (clause 4), declining a matched opportunity ends your guarantee, so your guarantee has ended. Message us here if you have a question.`;
}

/** The staff text on the Flags page and the player's page. */
export const DECLINE_STAFF = {
  title: "Declined matched opportunities",
  empty: "No declined matched opportunities.",
  waiting: "Waiting for your decision",
  decided: "Decided",
  anyway: "Declined anyway: the guarantee ended at once.",
  decideHelp: "Reason accepted keeps the guarantee as it is. Guarantee ended ends it. The player gets a portal message with the outcome.",
} as const;
