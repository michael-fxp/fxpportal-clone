import { WINDOW_KEY, windowLabel } from "./pathway";
import { cvPhase, videoPhase } from "./player-wizard";
import type { WizardInput, WizardPhase, WizardStepId } from "./player-wizard";

/**
 * The 0 to 100 "Window ready" score (issue #227, pack screen 04), pure. A view on top of the new flow's five wizard steps (Payment, Welcome video, Confirm your details, CV information, Footage): the steps and their `?step=` links stay.
 * - Agreement and payment, 40: the first funds are received (Funds received). A split plan earns the 40 on its first payment. Issue #366: a separate fact from the work steps,
 *   which open at Proof uploaded with the invoice details, so the CV and video rows can progress while the payment is checked.
 * - Player details, 20: Confirm your details is done. Issue #365: the Rules step is gone (the Terms of Service cover the rules), so a stored rules tick is neither needed nor counted.
 * - Your CV, 20: the CV is approved by the team. Highlights video, 20: the video is approved (`done`), or the GHL record already has a highlight video.
 * Live (100, `profile_live_at`) therefore needs the funds confirmed, the details step, an approved CV and an approved video (issue #366, Q3). The Welcome step earns nothing. Only a new-flow player whose steps are open (`tasks`) has a score: everyone else keeps the current wizard (null).
 */
export type ReadinessRowId = "payment" | "details" | "cv" | "video";
/** `done` (counted), `team` (sent and with the team: "With the team"), `todo` (the player's turn), `locked` (opens after an earlier row). */
export type ReadinessState = "done" | "team" | "todo" | "locked";
export type ReadinessRow = { id: ReadinessRowId; title: string; points: number; state: ReadinessState; /** The wizard step Continue opens for this row. */ step: WizardStepId };
export type Readiness = { score: number; rows: ReadinessRow[]; /** The first row not counted yet, for Continue; undefined at 100. */ next?: ReadinessRow };

export const READINESS_TOTAL = 100;
export const READINESS_ROWS: readonly { id: ReadinessRowId; title: string; points: number }[] = [
  { id: "payment", title: "Agreement and payment", points: 40 },
  { id: "details", title: "Player details", points: 20 },
  { id: "cv", title: "Your CV", points: 20 },
  { id: "video", title: "Highlights video", points: 20 },
];

const stateOf = (phase: WizardPhase): ReadinessState => phase === "done" ? "done" : phase === "waiting" ? "team" : phase === "action" ? "todo" : "locked";

export function readinessScore(input: WizardInput): Readiness | null {
  const tasks = input.tasks;
  if (!tasks) return null;
  const work = tasks.workOpen !== false;
  const states: Record<ReadinessRowId, { state: ReadinessState; step: WizardStepId }> = {
    // Before the funds are confirmed the payment is with the team (Proof uploaded); step 1 shows its receipt.
    payment: { state: tasks.fundsReceived === true ? "done" : "team", step: "onboarding" },
    details: { state: tasks.details ? "done" : "todo", step: "details" },
    cv: { state: work ? stateOf(cvPhase(input.cv, input.cvRevisionBy)) : "locked", step: "cv" },
    video: { state: work ? stateOf(videoPhase(input.video, input.ghlVideo, false, input.tooFewClips)) : "locked", step: "video" },
  };
  const rows = READINESS_ROWS.map(row => ({ ...row, ...states[row.id] }));
  const score = rows.reduce((sum, row) => sum + (row.state === "done" ? row.points : 0), 0);
  // Continue goes to the first row the player can act on; when every open row is with the team, to the first of those (its step says what happens next).
  const next = rows.find(row => row.state === "todo") ?? rows.find(row => row.state === "team");
  return { score, rows, next };
}

/** Home shows the readiness screen in place of a wizard step when the player has a score and the address names no step (`?step=` or an old `?tab=`). */
export const showsReadiness = (query: { step?: string | null; tab?: string | null }, readiness: Readiness | null): readiness is Readiness => !!readiness && !query.step && !query.tab;

/**
 * The window the live screen names ("the Early 2027 (Jan to Mar) window"), never hard-coded: the plan's first pathway window (`YYYY-01` or `YYYY-07`), else (a plan made before
 * the pathway) the first season named in its frozen windows text ("Winter 2027"), else null (the screen says "the next transfer window").
 */
export function liveWindowName(window1: string | null | undefined, windows: string | null | undefined): string | null {
  if (window1 && WINDOW_KEY.test(window1)) return windowLabel(window1);
  return /\b(January|Summer|Winter)\b/i.exec(windows ?? "")?.[1].replace(/^./, letter => letter.toUpperCase()) ?? null;
}
/** The live screen's line: what clubs see and for which window. */
export const liveLine = (window: string | null) => `Your CV and highlights are in front of clubs for ${window ? `the ${window} window` : "the next transfer window"}.`;
/** Decision 4: a split plan not fully paid still goes live at 100; the screen adds this line. */
export const LIVE_UNPAID_LINE = "Clubs see your profile once your plan is fully paid.";
/** Pack screen 07: the three lines under the title. */
export const LIVE_LINES = ["We match you to live opportunities", "Club feedback lands in your Market tab", "Request any opportunity that fits you"] as const;
/** "Fri 27 Nov" from the plan's last day to onboard (YYYY-MM-DD); "" when it cannot be read. */
export function onboardByText(day: string | null | undefined): string {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  const date = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return "";
  const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options }).format(date);
  return `${part({ weekday: "short" })} ${part({ day: "numeric" })} ${part({ month: "short" })}`;
}
