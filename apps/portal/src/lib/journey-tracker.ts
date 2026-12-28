import type { JourneyStepState, JourneySubStepState } from "@fxp/design-system";
import { cvAwaitsPlayer } from "./cv";
import type { CvActor, CvStoredStatus } from "./cv";
import { TOO_FEW_CLIPS_SUB } from "./too-few-clips";
import { FOOTAGE_MIN_SECONDS, minutesSeconds } from "./video";
import { videoProgress } from "./video-progress";
import type { VideoStatus } from "./video";
import { onboardingPhase } from "./player-wizard";
import { READINESS_TOTAL, readinessScore } from "./readiness";
import type { WizardInput, WizardStepId } from "./player-wizard";

/**
 * Issue #368 (R2 §8): the player's one journey tracker, pure. It reads the statuses that already exist (the registration and its payment, the new flow's tasks, `player_cvs`,
 * `player_videos`, `profile_live_at`) and replaces the journey strip and the CV, video, footage parts and payment steppers on player pages.
 * Six steps (assumed Q1): Payment, Welcome, Your details, CV and footage, Highlight video, Live. CV and footage is one step with two sub-steps that run at the same time (assumed Q2).
 * When each step is done:
 * - Payment: at Funds received (an old-flow registration: approved). While the proof is with the team (Proof uploaded) it shows "Verifying", not a tick, and the steps after it go on.
 * - Welcome: the welcome step was seen (issue #179: always, once the payment is sent).
 * - Your details: Confirm your details is done.
 * - CV and footage: the CV is sent (to the team's check, or further) and the footage is sent (and no file is missing).
 * - Highlight video: the video is approved (`done`), or the GHL record already has a highlight video.
 * - Live: `profile_live_at` is set (an old-flow player: every old step done), or the Window ready score is 100 (Home sets `profile_live_at` on that load).
 * The current step is the first that is neither done nor verifying; every step after it is greyed out. Sub-steps show only under the current step.
 */
export type JourneyId = "payment" | "welcome" | "details" | "work" | "video" | "live";
export const JOURNEY_STEPS: readonly { id: JourneyId; title: string }[] = [
  { id: "payment", title: "Payment" },
  { id: "welcome", title: "Welcome" },
  { id: "details", title: "Your details" },
  { id: "work", title: "CV and footage" },
  { id: "video", title: "Highlight video" },
  { id: "live", title: "Live" },
];
/** The note under a verifying Payment step. */
export const VERIFYING_NOTE = "Verifying";

/** The wizard step a tracker step or sub-step opens on Home (`?step=`); none for Live. */
export const JOURNEY_TARGET: Record<JourneyId, WizardStepId | undefined> = { payment: "onboarding", welcome: "welcome", details: "details", work: "cv", video: "video", live: undefined };

/**
 * The payment's own parts (the payment wizard's steps, then the invoice details), shown inside the Payment step while it is the current step.
 * The wizard's keys stay as they were in `?step=`.
 */
export const PAYMENT_WIZARD_STEPS = [{ key: "plan", title: "Your plan" }, { key: "pay", title: "Pay and upload proof" }, { key: "review", title: "Review and send" }] as const;
export type PaymentWizardKey = typeof PAYMENT_WIZARD_STEPS[number]["key"];
export const INVOICE_SUB_TITLE = "Invoice details";

export type TrackerSub = { key: string; title: string; detail?: string; state: JourneySubStepState; /** The wizard step it opens on Home. */ target?: WizardStepId };
export type TrackerStep = { id: JourneyId; title: string; state: JourneyStepState; note?: string; target?: WizardStepId };
export type Tracker = { steps: TrackerStep[]; subSteps: TrackerSub[] };

export type JourneyInput = {
  /** `open`: the player's turn to pay (the payment gate, or an old-flow registration awaiting payment); `verifying`: sent, the team checks it; `done`. */
  payment: "open" | "verifying" | "done";
  /** The payment's parts while it is open: the wizard (at `wizardAt`, 0 by default) or, once the proof is sent, the invoice details. Absent: none (old flow). */
  paymentParts?: { stage: "wizard"; wizardAt?: number } | { stage: "invoice" };
  /** New flow: the welcome step was seen and Confirm your details is done. Old flow (no such steps): `null`, both count as done with the payment. */
  welcome: boolean | null; details: boolean | null;
  cv: CvStoredStatus | null;
  /** Issue #654: in For Revision, who asked for the change; an admin's request is the player's to answer in Messages. */
  cvRevisionBy?: CvActor;
  /** The CV form's required sections ready to send, while the CV is not sent. */
  cvSections?: { done: number; total: number } | null;
  video: VideoStatus | null; ghlVideo?: boolean;
  /** Issue #822: the player said they have too few clips, and the team contacts them. */ tooFewClips?: boolean;
  /** The footage form's part on screen and running total in seconds, while the footage is not sent (the form publishes them as the player works). */
  footage?: { part: string; seconds: number; /** Issue #823: a single-clip link is in the total. */ estimated?: boolean } | null;
  live: boolean;
};

/** The CV is with the team or further: sent to the check, prepared, back for the player's review, sent back for a change (a note the team works on, issue #654), or approved. */
export function cvSent(status: CvStoredStatus | null): boolean {
  return status === "own_check" || status === "for_review" || status === "ready_for_player" || status === "revision_requested" || status === "approved";
}
/** The footage is sent and nothing is missing (or the GHL record already has a highlight video). */
export const footageSent = (status: VideoStatus | null, ghlVideo = false) => status ? status !== "files_missing" : ghlVideo;
export const videoDone = (status: VideoStatus | null, ghlVideo = false) => status === "done" || (!status && ghlVideo);

function cvSub(input: JourneyInput): TrackerSub {
  const status = input.cv;
  if (cvSent(status)) return { key: "cv", title: "CV", detail: "Sent", state: "done", target: "cv" };
  if (status === "own_failed") return { key: "cv", title: "CV", detail: "Needs a change", state: "error", target: "cv" };
  const sections = input.cvSections;
  return { key: "cv", title: "CV", detail: sections ? `${sections.done} of ${sections.total} sections` : "Fill in your CV", state: "current", target: "cv" };
}
function footageSub(input: JourneyInput): TrackerSub {
  if (footageSent(input.video, input.ghlVideo)) return { key: "footage", title: "Footage", detail: "Sent", state: "done", target: "video" };
  if (input.video === "files_missing") return { key: "footage", title: "Footage", detail: "Some files are missing", state: "error", target: "video" };
  if (input.tooFewClips) return { key: "footage", title: "Footage", detail: TOO_FEW_CLIPS_SUB, state: "team", target: "video" };
  const form = input.footage;
  // Issue #367: the running total against the 2:00 minimum, as the footage form shows it, after the part on screen (the form's old parts stepper).
  return { key: "footage", title: "Footage", detail: form ? `${form.part} · ${form.estimated ? "about " : ""}${minutesSeconds(form.seconds)} of ${minutesSeconds(FOOTAGE_MIN_SECONDS)}` : "Send your photos and clips", state: "current", target: "video" };
}
/** The video after the footage is sent, from the old video progress (Team check, Editing, Your review): with the team, or the player's review. A change in progress names itself. */
function videoSub(status: VideoStatus | null): TrackerSub {
  const progress = videoProgress(status), at = Math.min(progress.current, progress.steps.length - 1), stop = progress.steps[at];
  const detail = status === "revision" ? "Making your changes" : stop.title;
  return { key: "video", title: "Video", detail, state: status === "player_review" ? "current" : "team", target: "video" };
}
/** A sent CV until it is approved: with the team, back for the player's review, or waiting on the player's reply to a change the team asked for (issue #654). Approved: none (Live waits on it). */
function cvReviewSub(input: JourneyInput): TrackerSub | null {
  const status = input.cv;
  if (status === "approved") return null;
  if (status === "ready_for_player") return { key: "cv-review", title: "CV", detail: "Your review", state: "current", target: "cv" };
  if (cvAwaitsPlayer(status, input.cvRevisionBy)) return { key: "cv-review", title: "CV", detail: "Reply to the team", state: "current", target: "cv" };
  return { key: "cv-review", title: "CV", detail: status === "own_check" ? "Quick check" : "Team check", state: "team", target: "cv" };
}
function paymentSubs(parts: JourneyInput["paymentParts"]): TrackerSub[] {
  if (!parts) return [];
  if (parts.stage === "invoice") return [{ key: "proof", title: "Payment sent", state: "done" }, { key: "invoice", title: INVOICE_SUB_TITLE, state: "current" }];
  const at = Math.max(0, Math.min(parts.wizardAt ?? 0, PAYMENT_WIZARD_STEPS.length - 1));
  return PAYMENT_WIZARD_STEPS.map((step, index) => ({ key: step.key, title: step.title, state: index < at ? "done" : index === at ? "current" : "upcoming" }));
}

export function journeyTracker(input: JourneyInput): Tracker {
  const paid = input.payment === "done", sent = input.payment !== "open";
  // Old flow (no welcome or details step): both count as done once the payment is approved.
  const welcome = input.welcome ?? paid, details = input.details ?? paid;
  const work = cvSent(input.cv) && footageSent(input.video, input.ghlVideo);
  const done: Record<JourneyId, boolean> = { payment: paid, welcome: sent && welcome, details: sent && details, work: sent && work, video: sent && videoDone(input.video, input.ghlVideo), live: input.live };
  const verifying = input.payment === "verifying";
  // The current step: the first neither done nor verifying (Live at the latest). Every step after it is greyed out, even one already done in the data, so the row reads left to right.
  const current = input.live ? JOURNEY_STEPS.length : JOURNEY_STEPS.findIndex(step => !done[step.id] && !(step.id === "payment" && verifying));
  const steps: TrackerStep[] = JOURNEY_STEPS.map((step, index) => {
    const state: JourneyStepState = index < current ? (step.id === "payment" && verifying ? "verifying" : "done") : index === current ? "current" : "upcoming";
    const target = JOURNEY_TARGET[step.id];
    return { id: step.id, title: step.title, state, ...(state === "verifying" ? { note: VERIFYING_NOTE } : {}), ...(target ? { target } : {}) };
  });
  const at = JOURNEY_STEPS[current]?.id ?? null;
  let subSteps: TrackerSub[] = [];
  if (at === "payment") subSteps = paymentSubs(input.paymentParts);
  else if (at === "work") subSteps = [cvSub(input), footageSub(input)];
  else if (at === "video") subSteps = [videoSub(input.video), cvReviewSub(input)].filter((sub): sub is TrackerSub => !!sub);
  else if (at === "live") subSteps = [cvReviewSub(input)].filter((sub): sub is TrackerSub => !!sub);
  return { steps, subSteps };
}

/**
 * What a page publishes into the tracker while it is on screen (the shell merges it in): the payment wizard's step, the CV form's ready sections, the footage form's running total.
 * Each only changes a sub-step's detail or state; the statuses still decide the steps.
 */
export type TrackerLive = { paymentAt?: number; cvSections?: { done: number; total: number }; footage?: NonNullable<JourneyInput["footage"]> };
export function withLive(input: JourneyInput, live: TrackerLive): JourneyInput {
  return {
    ...input,
    ...(live.paymentAt !== undefined && input.paymentParts?.stage === "wizard" ? { paymentParts: { stage: "wizard", wizardAt: live.paymentAt } } : {}),
    ...(live.cvSections ? { cvSections: live.cvSections } : {}),
    ...(live.footage ? { footage: live.footage } : {}),
  };
}

/**
 * The tracker's input in the player frame (the layout): the payment gate (`gate`: the payment wizard, or the invoice details after the proof), else the player's own statuses.
 * No statuses (not a player, or a read failure): null, and no tracker shows.
 */
export function frameJourney(gate: "wizard" | "invoice" | null, own: { input: WizardInput; cvSections: { done: number; total: number } | null } | undefined, live: boolean): JourneyInput | null {
  if (gate) return { payment: "open", paymentParts: { stage: gate }, welcome: false, details: false, cv: null, video: null, live: false };
  if (!own) return null;
  const { input } = own, tasks = input.tasks;
  // New flow: the payment is sent (the gate is past), so it is verifying until the first funds are received, while the work steps are open (#366).
  // Old flow: nothing opens before the registration is approved, so Payment stays the current step until then.
  const payment: JourneyInput["payment"] = tasks ? (tasks.fundsReceived ? "done" : "verifying") : onboardingPhase(input.onboarding) === "done" ? "done" : "open";
  return {
    payment, welcome: tasks ? true : null, details: tasks ? !!tasks.details : null,
    cv: input.cv, ...(input.cvRevisionBy ? { cvRevisionBy: input.cvRevisionBy } : {}), cvSections: own.cvSections, video: input.video, ghlVideo: !!input.ghlVideo, ...(input.tooFewClips ? { tooFewClips: true } : {}),
    // Issue #227: Home sets `profile_live_at` when the score reaches 100, in the same request whose layout is already drawn. At 100 the tracker shows Live done,
    // so the "You are live" screen never sits under a tracker that still says Live is next.
    live: live || readinessScore(input)?.score === READINESS_TOTAL,
  };
}
