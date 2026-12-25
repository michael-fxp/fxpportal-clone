import { laterWindow, openWindows, windowLabel } from "./pathway";

/**
 * Issue #141: the Double Window alert. Pure: the dates, the day count, the options, the alert state, the pre-fill and who is eligible. The server (`server/player-windows.ts`)
 * reads and writes `player_windows` (migration 0074) and re-checks the same rules in SQL on every write.
 *
 * An admin sets "First window ends on" and "Program ends on" (YYYY-MM-DD) on /players/[id]. Once today (UTC) is after the first date, a Double Window player sees how many
 * days remain to the program end and picks the window they prefer next: one of the next two windows that have not ended (lib/pathway.ts keys), or "Not sure yet".
 */

export const NOT_SURE = "not_sure";
export const NOT_SURE_LABEL = "Not sure yet";
export const NO_ANSWER = "No answer yet";
export const WINDOW_QUESTION = "Which window do you prefer next?";
export const FIRST_WINDOW_DONE = "Your first window is done.";
export const WINDOW_SENT = "Thanks. Your preferred next window is saved.";
export const WINDOW_SEND_FAILED = "Your answer could not be sent. Try again.";
export const WINDOW_REFUSED = "This answer can no longer be sent. Reload the page and try again.";
export const WINDOW_OPTION_ERROR = "Choose one of the windows shown.";
export const DATES_SAVED = "Window dates saved.";
export const DATES_SAVE_FAILED = "The window dates could not be saved. Try again.";
export const DATE_FORMAT_ERROR = "Enter each date as a real calendar date (YYYY-MM-DD), or leave it empty.";
export const DATE_ORDER_ERROR = "The program end must be on or after the first window end.";
export const NOT_ELIGIBLE_ERROR = "This registration is not a Double Window program.";
/** The letter promises the program "within 18 months" of activation. */
export const PROGRAM_MONTHS = 18;

const DAY = 86_400_000;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Today as a UTC date, YYYY-MM-DD. */
export const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** A real calendar date in YYYY-MM-DD (2027-02-30 is not). */
export function validDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = DATE.exec(value);
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toISOString().slice(0, 10) === value;
}

/** Whole days from `today` to `programEndsOn` (both UTC dates), never below 0. */
export function windowDays(programEndsOn: string, today: string): number {
  if (!validDate(programEndsOn) || !validDate(today)) return 0;
  return Math.max(0, Math.round((Date.parse(`${programEndsOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY));
}
export const daysText = (days: number) => `${days} ${days === 1 ? "day remains" : "days remain"}`;

/** The pre-filled program end: `activated_at` plus 18 months (UTC), on the last day of the month when that day does not exist (31 August + 18 months = 28 or 29 February). */
export function prefillProgramEnd(activatedAt: string | null | undefined): string | null {
  if (!activatedAt) return null;
  const at = new Date(activatedAt);
  if (Number.isNaN(at.getTime())) return null;
  const index = at.getUTCFullYear() * 12 + at.getUTCMonth() + PROGRAM_MONTHS, year = Math.floor(index / 12), month = index % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(at.getUTCDate(), last))).toISOString().slice(0, 10);
}

/**
 * The choices today: the next two windows that have not ended, then "Not sure yet". Issue #788: a window stays open to 31 March or 30 September, but a player's first window can be
 * done sooner; `after` (YYYY-MM) is that first window, so it is never offered as the next one.
 */
export function windowOptions(today: string, after = ""): { value: string; label: string }[] {
  return [...openWindows(today, 2, after), { value: NOT_SURE, label: NOT_SURE_LABEL }];
}
/** "Mid 2027 (Jun to Sep)", "Not sure yet", or "No answer yet" without an answer. */
export const preferredLabel = (value: string | null | undefined) => (!value ? NO_ANSWER : value === NOT_SURE ? NOT_SURE_LABEL : windowLabel(value));

/**
 * Eligibility (issue decision 5): a registration that is not purged and is a Double Window program: its payment plan's package is `two_window`, or, with no plan row,
 * its onboarding answer `program` is "Double Window". The same rule runs in SQL (`ELIGIBLE_SQL` in the server module).
 */
export type EligibilityInput = { purgedAt: string | null; planPackage: string | null; program: string | null };
export const isDoubleWindow = (input: EligibilityInput) => !input.purgedAt && (input.planPackage !== null ? input.planPackage === "two_window" : input.program === "Double Window");
/** The `program` answer of a registration's `answers_json`, or null when it cannot be read (a purged row has blank answers). */
export function programOf(answersJson: string | null | undefined): string | null {
  try { const value = (JSON.parse(answersJson ?? "") as { program?: unknown }).program; return typeof value === "string" ? value : null; }
  catch { return null; }
}

/** The saved dates and answer of one registration (a `player_windows` row), or null without one. */
export type WindowRow = { firstWindowEndsOn: string | null; programEndsOn: string | null; preferredWindow: string | null; answeredAt: string | null };

/**
 * What the player's alert shows: `hidden` (no dates, or the first window has not ended), `ask` (days remain and no answer yet), `answered` (days remain, an answer, with Change),
 * `closed` (0 days: the answer or "No answer yet", read only).
 */
export type AlertState = "hidden" | "ask" | "answered" | "closed";
export function alertState(row: WindowRow | null, today: string): AlertState {
  if (!row?.firstWindowEndsOn || !row.programEndsOn || !(today > row.firstWindowEndsOn)) return "hidden";
  if (windowDays(row.programEndsOn, today) <= 0) return "closed";
  return row.preferredWindow ? "answered" : "ask";
}

/** The closer's planned window 2 (`plan_pathway`): window 1 plus 6 or 12 months, or null without a pathway. */
export function plannedWindow2(pathway: { window1: string; window2Months: number } | null | undefined): string | null {
  if (!pathway || (pathway.window2Months !== 6 && pathway.window2Months !== 12)) return null;
  return laterWindow(pathway.window1, pathway.window2Months) || null;
}

/** The player's alert, as the Home renders it. The options start after the finished first window: the plan's window 1, or without a pathway the month it ended. `selected` starts on the saved answer, else the planned window 2 when it is an option, else nothing. */
export type WindowAlert = {
  submissionId: string; state: Exclude<AlertState, "hidden">; days: number; daysText: string;
  preferred: string | null; preferredLabel: string; planned: string | null; plannedLabel: string | null;
  options: { value: string; label: string }[]; selected: string;
};
export function windowAlert(submissionId: string, row: WindowRow | null, planned: string | null, today: string, window1: string | null = null): WindowAlert | null {
  const state = alertState(row, today);
  if (state === "hidden" || !row?.programEndsOn || !row.firstWindowEndsOn) return null;
  const days = windowDays(row.programEndsOn, today), options = state === "closed" ? [] : windowOptions(today, window1 ?? row.firstWindowEndsOn.slice(0, 7));
  const has = (value: string | null) => !!value && options.some(option => option.value === value);
  return {
    submissionId, state, days, daysText: daysText(days), preferred: row.preferredWindow, preferredLabel: preferredLabel(row.preferredWindow),
    planned, plannedLabel: planned ? windowLabel(planned) : null, options,
    selected: has(row.preferredWindow) ? row.preferredWindow! : has(planned) ? planned! : "",
  };
}

/** One registration's block on the admin "Windows" card. The program end is pre-filled (activation + 18 months) only while no row is saved. */
export type AdminWindowBlock = {
  submissionId: string; name: string; firstWindowEndsOn: string; programEndsOn: string; prefilled: boolean;
  preferredLabel: string; answeredAt: string | null; plannedLabel: string | null;
};
export function adminWindowBlock(input: { submissionId: string; name: string; row: WindowRow | null; activatedAt: string | null; planned: string | null }): AdminWindowBlock {
  const prefill = input.row ? null : prefillProgramEnd(input.activatedAt);
  return {
    submissionId: input.submissionId, name: input.name, firstWindowEndsOn: input.row?.firstWindowEndsOn ?? "", programEndsOn: input.row ? input.row.programEndsOn ?? "" : prefill ?? "",
    prefilled: !!prefill, preferredLabel: preferredLabel(input.row?.preferredWindow), answeredAt: input.row?.answeredAt ?? null, plannedLabel: input.planned ? windowLabel(input.planned) : null,
  };
}

/** The admin PUT body: both dates are required, each a real date or an explicit null. */
export function datesInput(body: unknown): { ok: true; submissionId: string; firstWindowEndsOn: string | null; programEndsOn: string | null } | { ok: false; error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: DATE_FORMAT_ERROR };
  const { submissionId, firstWindowEndsOn, programEndsOn } = body as Record<string, unknown>;
  if (typeof submissionId !== "string" || !submissionId) return { ok: false, error: "Invalid request." };
  if (!("firstWindowEndsOn" in body) || !("programEndsOn" in body)) return { ok: false, error: DATE_FORMAT_ERROR };
  if ((firstWindowEndsOn !== null && !validDate(firstWindowEndsOn)) || (programEndsOn !== null && !validDate(programEndsOn))) return { ok: false, error: DATE_FORMAT_ERROR };
  if (firstWindowEndsOn && programEndsOn && programEndsOn < firstWindowEndsOn) return { ok: false, error: DATE_ORDER_ERROR };
  return { ok: true, submissionId, firstWindowEndsOn, programEndsOn };
}
