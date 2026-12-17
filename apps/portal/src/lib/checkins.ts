import { addDays } from "./payment-plan";

/**
 * Issue #265: the bi-weekly player check-in. Pure: the questions, the schedule, the miss and flag rules, the words. The job, reads and writes are in `server/checkins.ts`.
 * The questions live here only, so their text can change without other code changes (owner, 25 Nov: the default questions).
 */

/**
 * The engaged window and the flag's request window. The days between two check-ins and the days to answer before a miss are settings (issue #597, R3 4.6: `checkin_interval_days`,
 * `checkin_missed_after_days`, `lib/r3-settings.ts`), read by `server/checkins.ts` and passed in.
 */
export const ENGAGED_DAYS = 14;
export const FLAG_REQUEST_DAYS = 30;
export const TEXT_MAX = 1000;
export const NUMBER_MAX = { games: 50, minutes: 5000 } as const;

export type CheckinQuestion =
  | { key: "games" | "minutes"; kind: "number"; label: string; help?: string; required: true; max: number }
  | { key: "news" | "needs"; kind: "text"; label: string; help?: string; required: false; max: number };

export const CHECKIN_QUESTIONS: readonly CheckinQuestion[] = [
  { key: "games", kind: "number", label: "Games played since your last check-in", required: true, max: NUMBER_MAX.games },
  { key: "minutes", kind: "number", label: "Minutes played (approximate)", help: "Add up the minutes of those games. A rough number is fine.", required: true, max: NUMBER_MAX.minutes },
  { key: "news", kind: "text", label: "Any new clips or news?", help: "Links to new clips, a move, an injury or anything else we should know.", required: false, max: TEXT_MAX },
  { key: "needs", kind: "text", label: "Anything you need from FXP?", required: false, max: TEXT_MAX },
];

export type CheckinAnswers = { games: number; minutes: number; news: string; needs: string };
export type AnswerErrors = Partial<Record<keyof CheckinAnswers, string>>;

/** The form's answers, checked: whole numbers from 0 to the question's max (a number or a numeric string), texts trimmed and at most 1,000 characters. */
export function readAnswers(body: unknown): { ok: true; answers: CheckinAnswers } | { ok: false; errors: AnswerErrors } {
  const input = body && typeof body === "object" ? body as Record<string, unknown> : {};
  const errors: AnswerErrors = {}, answers: CheckinAnswers = { games: 0, minutes: 0, news: "", needs: "" };
  for (const question of CHECKIN_QUESTIONS) {
    const raw = input[question.key];
    if (question.kind === "number") {
      const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
      if (!text) { errors[question.key] = "Enter a number."; continue; }
      if (!/^\d+$/.test(text)) { errors[question.key] = "Enter a whole number, 0 or more."; continue; }
      const value = Number(text);
      if (value > question.max) { errors[question.key] = `Enter a number from 0 to ${question.max}.`; continue; }
      answers[question.key] = value;
    } else {
      if (raw !== undefined && raw !== null && typeof raw !== "string") { errors[question.key] = "Enter text."; continue; }
      const text = (raw ?? "").trim();
      if (text.length > question.max) { errors[question.key] = `Keep it to ${question.max.toLocaleString("en-GB")} characters.`; continue; }
      answers[question.key] = text;
    }
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, answers };
}

export const CHECKIN_OUTCOMES = ["open", "answered", "missed", "skipped_engaged", "skipped_hold"] as const;
export type CheckinOutcome = typeof CHECKIN_OUTCOMES[number];
export const OUTCOME_LABEL: Record<CheckinOutcome, string> = {
  open: "Open", answered: "Answered", missed: "Missed", skipped_engaged: "Skipped: engaged", skipped_hold: "Skipped: on hold",
};

/** The business date of the next cycle: `intervalDays` after the profile went live, then `intervalDays` after the previous cycle. */
export function nextCycleOn(liveOn: string, lastCycleOn: string | null, intervalDays: number): string {
  return addDays(lastCycleOn ?? liveOn, intervalDays);
}

/** What the cron does for a player whose cycle is due: skip it (hold first, then engaged) or send the check-in. */
export function cycleDecision(input: { onHold: boolean; engaged: boolean }): Exclude<CheckinOutcome, "answered" | "missed"> {
  if (input.onHold) return "skipped_hold";
  return input.engaged ? "skipped_engaged" : "open";
}

/** Engaged: a player message or an opportunity request in the last 14 days (ISO times, compared with now). */
export function isEngaged(input: { lastMessageAt: string | null; lastRequestAt: string | null }, nowMs: number): boolean {
  const since = nowMs - ENGAGED_DAYS * 86_400_000;
  return [input.lastMessageAt, input.lastRequestAt].some(at => !!at && Date.parse(at) >= since);
}

/**
 * The current run of misses, newest cycle first (the cycles are newest first). A hold skip and a cycle still open do not count either way; an answer or an engaged skip ends the run.
 * Its length is the misses in a row; its oldest cycle names the streak (issue #597: the admin flag is raised once per streak).
 */
export function missedRun<T extends { outcome: CheckinOutcome }>(cycles: readonly T[]): T[] {
  const run: T[] = [];
  for (const cycle of cycles) {
    if (cycle.outcome === "missed") run.push(cycle);
    else if (cycle.outcome === "answered" || cycle.outcome === "skipped_engaged") break;
  }
  return run;
}
/** Misses in a row, newest cycle first (`missedRun`). */
export const missesInRow = (outcomes: readonly CheckinOutcome[]): number => missedRun(outcomes.map(outcome => ({ outcome }))).length;

/**
 * The flag on the staff list (final notice due): the last two counting cycles were missed and no opportunity request in the last 30 days. The admin flag "two check-ins missed" (R3 4.6)
 * does not use the request window: it is raised on two misses in a row.
 */
export function isFlagged(outcomes: readonly CheckinOutcome[], lastRequestAt: string | null, nowMs: number): boolean {
  if (missesInRow(outcomes) < 2) return false;
  return !lastRequestAt || Date.parse(lastRequestAt) < nowMs - FLAG_REQUEST_DAYS * 86_400_000;
}

/** The state on the staff list, first match: Completed and Paused (no check-ins), Final notice sent and due, On hold, then the newest cycle's outcome. */
export const CHECKIN_STATES = ["completed", "paused", "final_notice_sent", "final_notice_due", "on_hold", "open", "missed", "answered", "none"] as const;
export type CheckinState = typeof CHECKIN_STATES[number];
export const STATE_LABEL: Record<CheckinState, string> = {
  completed: "Completed", paused: "Paused", final_notice_sent: "Final notice sent", final_notice_due: "Final notice due", on_hold: "On hold", open: "Open", missed: "Missed",
  answered: "Answered", none: "No check-in yet",
};
export const STATE_TONE: Record<CheckinState, "neutral" | "success" | "warning" | "danger" | "info"> = {
  completed: "neutral", paused: "neutral", final_notice_sent: "warning", final_notice_due: "danger", on_hold: "info", open: "info", missed: "warning", answered: "success", none: "neutral",
};

export function checkinState(input: {
  contactStatus: string | null; paused: boolean; flagged: boolean; finalNoticeAt: string | null; lastMissAt: string | null; onHold: boolean; newest: CheckinOutcome | null;
}): CheckinState {
  if (input.contactStatus === "completed") return "completed";
  if (input.paused || input.contactStatus === "paused") return "paused";
  if (input.flagged) return input.finalNoticeAt && input.lastMissAt && input.finalNoticeAt >= input.lastMissAt ? "final_notice_sent" : "final_notice_due";
  if (input.onHold) return "on_hold";
  if (!input.newest) return "none";
  return input.newest === "open" ? "open" : input.newest === "missed" ? "missed" : "answered";
}

/* ---------- Player words ---------- */

export const CHECKIN_HREF = "/player/check-in";
export const CHECKIN_ACTION = "Send check-in";
export const DUE_TITLE = "Your check-in is due";
export const DUE_LINE = "Tell us how your games are going. It takes a minute.";
export const MISSED_TITLE = "Your check-in is overdue";
/** Issue #597 (R3 6.7): the missed email's body; the portal's red line says the same. "Two missed check-ins in a row may affect your program status" is gone. */
export const MISSED_LINE = "We haven't had your check-in yet. Send it now so your profile stays up to date for clubs.";
export const FINAL_TITLE = "Final notice: your check-ins";
/** Issue #597 (R3 6.8): the final notice's body. */
export const FINAL_LINE = "Your next check-in is due now. Send it, or message us in your portal if something has changed.";
/** Issue #597 (R3 4.6, 6.8): shown only while the `checkin_guarantee_line` setting is on (off until the Program Terms clause 4 is updated). */
export const GUARANTEE_LINE = "Under the Program Terms (clause 4), missing two check-ins in a row ends your program guarantee.";
/** The final notice's text with or without the guarantee line. */
export const finalBody = (guaranteeLine: boolean) => guaranteeLine ? `${FINAL_LINE} ${GUARANTEE_LINE}` : FINAL_LINE;
/** Issue #597 (R3 6.6 to 6.8): the three check-in emails, word for word. `headline` follows "{first_name}, "; the email's button is the same in all three. */
export const CHECKIN_EMAIL_BUTTON = "Send your check-in";
export const CHECKIN_EMAIL = {
  due: { label: "Check-in", subject: DUE_TITLE, headline: "your check-in is due", body: "Every 2 weeks we ask how things are going: games and training, fitness, availability and whether you can travel. It takes about a minute and keeps your profile accurate for clubs." },
  missed: { label: "Check-in", subject: MISSED_TITLE, headline: "your check-in is overdue", body: MISSED_LINE },
  final: { label: "Final notice", subject: FINAL_TITLE, headline: "you missed your last check-in", body: FINAL_LINE },
} as const;
export const ANSWER_SAVED = "Thanks. Your check-in is sent.";
export const NO_CHECKIN = "No check-in is open right now. We will let you know when the next one is due.";
export const ANSWER_ERRORS = { missing: NO_CHECKIN, answered: "You have already sent this check-in.", invalid: "Check the answers marked below." } as const;

/* ---------- Staff ---------- */

export const HOLD_REASON_MAX = 500;
export type HoldInput = { startsOn: string; endsOn: string; reason: string };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const realDate = (value: string) => DATE.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

/** A hold: real dates, the end on or after the start and not before today, a reason of at most 500 characters. */
export function readHold(body: unknown, today: string): { ok: true; hold: HoldInput } | { ok: false; error: string } {
  const input = body && typeof body === "object" ? body as Record<string, unknown> : {};
  const startsOn = typeof input.startsOn === "string" ? input.startsOn.trim() : "", endsOn = typeof input.endsOn === "string" ? input.endsOn.trim() : "";
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (!realDate(startsOn) || !realDate(endsOn)) return { ok: false, error: "Choose a start and an end date." };
  if (endsOn < startsOn) return { ok: false, error: "The end date must be on or after the start date." };
  if (endsOn < today) return { ok: false, error: "The end date cannot be in the past." };
  if (!reason) return { ok: false, error: "Add a reason for the hold." };
  if (reason.length > HOLD_REASON_MAX) return { ok: false, error: `Keep the reason to ${HOLD_REASON_MAX} characters.` };
  return { ok: true, hold: { startsOn, endsOn, reason } };
}

/** The hold covers this business date and has not been ended. */
export const holdActive = (hold: { startsOn: string; endsOn: string; endedAt: string | null }, today: string) => !hold.endedAt && hold.startsOn <= today && today <= hold.endsOn;

/** While the WhatsApp switch is off (owner, 25 Nov: later), a flagged row tells staff to send it by hand. */
export const WHATSAPP_MANUAL = "Send WhatsApp manually";

/* ---------- Activity log ---------- */

export const CHECKIN_EVENT_TITLE: Record<string, string> = {
  sent: "Check-in sent", answered: "Check-in answered", missed: "Check-in missed", reminded: "Check-in reminder sent", skipped_engaged: "Check-in skipped: engaged",
  skipped_hold: "Check-in skipped: on hold", hold_added: "Check-in hold added", hold_ended: "Check-in hold ended", final_notice_sent: "Check-in final notice sent",
  completed: "Marked complete from Check-ins",
};
