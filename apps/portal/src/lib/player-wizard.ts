import type { SidebarGroupData, StepListState } from "@fxp/design-system";
import { cvAwaitsPlayer } from "./cv";
import type { CvActor, CvStoredStatus } from "./cv";
import type { RegistrationStatus } from "./player-approvals";
import type { PlayerTasksView } from "./player-tasks";
import { SHORTLIST_FORM_NAME } from "./shortlist-copy";
import type { VideoStatus } from "./video";

/**
 * The player wizard's steps (issue #143), pure. Every state comes from D1 status columns that already exist: `onboarding_submissions.status`,
 * `player_cvs.status` and `player_videos.status`. No table, no GHL write.
 * Linear, except that CV and video both open once onboarding is done (Q3). Shortlist and Opportunities are locked, "Coming soon" (Q4).
 * Issue #824: the Shortlist step is the Shortlist form. While `shortlist_v1` is on, Home gives its content; its phase stays `soon`, because it never counts for the live check.
 */
export const WIZARD_STEPS = [
  { id: "onboarding", title: "Payment & approval" },
  { id: "cv", title: "CV upload" },
  { id: "video", title: "Video highlights" },
  { id: "shortlist", title: SHORTLIST_FORM_NAME },
  { id: "opportunities", title: "Opportunities" },
] as const;
/**
 * The new payment flow's work steps (plan 0108, review item 10), shown instead of the steps above once a new-flow registration reaches Proof uploaded or Funds received.
 * CV information and footage are the existing CV and video steps. Issue #365 (R2 §6.3): no Rules step; the Terms of Service cover the rules. Rules ticked before stay stored.
 */
/** Step 1 of the new payment flow inside the portal (UI refresh): the terms and the payment, then its receipt. */
export const PAYMENT_STEP_TITLE = "Payment";
export const NEW_FLOW_STEPS = [
  { id: "welcome", title: "Welcome video" },
  { id: "details", title: "Confirm your details" },
  { id: "cv", title: "CV information" },
  { id: "video", title: "Footage" },
] as const;
export type WizardStepId = typeof WIZARD_STEPS[number]["id"] | typeof NEW_FLOW_STEPS[number]["id"];
export const wizardStepTitle = (id: WizardStepId) => [...WIZARD_STEPS, ...NEW_FLOW_STEPS].find(step => step.id === id)!.title;
/** The new-flow statuses in which Steps 1 to 5 are open. */
export const NEW_FLOW_OPEN: readonly string[] = ["proof_uploaded", "funds_received"];

/** What a step's content shows: work for the player (`action`), work for the team (`waiting`, a status panel with no Continue, Q6), `done` (read only), `locked`, or `soon`. */
export type WizardPhase = "action" | "waiting" | "done" | "locked" | "soon";

export type WizardInput = {
  /** The newest registration's status; null for a player onboarded before the portal (no registration in D1), who has nothing left to do in step 1. */
  onboarding: RegistrationStatus | null;
  /** null: no CV record yet (not started). */
  cv: CvStoredStatus | null;
  /** Issue #654: in For Revision, who asked for the change. An admin's request is the player's to answer; the player's own is the team's work. */
  cvRevisionBy?: CvActor;
  /** null: no portal video yet. */
  video: VideoStatus | null;
  /** The player's GHL record already has a highlight video link (a video made before the portal): the video step is done, as the board shows it complete. */
  ghlVideo?: boolean;
  /**
   * Issue #490: the player already had a finished highlight video before the newest one: an older video reached `done`, or the newest video is new footage sent by a live player
   * (`player_videos.is_update`, sent only once a video was done or a GHL link was on file). The video step then stays done while the new footage goes through the board.
   */
  videoDoneBefore?: boolean;
  /** Issue #822: the player said they have too few clips. With no video the step then waits on the team, who contact them; it is not done. */
  tooFewClips?: boolean;
  /** A new-flow registration at Proof uploaded or Funds received: Confirm your details (done or not) and whether the work steps are open. Absent or null: the old steps. The welcome video is always done (issue #179). Issue #365: no step reads the stored rules. */
  tasks?: Pick<PlayerTasksView, "details" | "workOpen" | "fundsReceived"> | null;
};

export type WizardStep = { id: WizardStepId; title: string; state: StepListState; phase: WizardPhase };

const CV_WAITING: readonly CvStoredStatus[] = ["own_check", "for_review", "revision_requested"];
const VIDEO_WAITING: readonly VideoStatus[] = ["uploaded", "admin_review", "ready_for_editing", "editing", "final_review", "revision"];

export function onboardingPhase(status: RegistrationStatus | null): WizardPhase {
  // A new-flow registration past the payment check is never "waiting" here (review item 10): the work steps are open.
  if (status === null || status === "approved" || NEW_FLOW_OPEN.includes(status)) return "done";
  return status === "awaiting_payment" ? "action" : "waiting";
}
/** Issue #654: For Revision is the team's work (`waiting`) unless an admin asked for the change: then the player replies in Messages (`action`). */
export function cvPhase(status: CvStoredStatus | null, revisionBy?: CvActor): WizardPhase {
  if (status === "approved") return "done";
  return status && CV_WAITING.includes(status) && !cvAwaitsPlayer(status, revisionBy) ? "waiting" : "action";
}
/** Issue #490: `doneBefore` (an older finished video, or new footage after one) keeps the step done, so new footage never takes a live player off the live Home. Issue #822: `tooFewClips` waits on the team. */
export function videoPhase(status: VideoStatus | null, ghlVideo = false, doneBefore = false, tooFewClips = false): WizardPhase {
  if (status === "done" || doneBefore || (!status && ghlVideo)) return "done";
  if (!status && tooFewClips) return "waiting";
  return status && VIDEO_WAITING.includes(status) ? "waiting" : "action";
}

/** Issue #819: the first step the player can act on, else the first that waits on the team: a CV with the team does not hold back the footage. */
const currentIndex = (phases: readonly WizardPhase[]) => phases.includes("action") ? phases.indexOf("action") : phases.indexOf("waiting");

/** The steps with their list state and content phase. `current` is the step to work on (`currentIndex`). */
export function wizardSteps(input: WizardInput): WizardStep[] {
  if (input.tasks) {
    const tasks = input.tasks, task = (done: string | null): WizardPhase => done ? "done" : "action";
    // UI refresh: Payment stays step 1 (done) after the proof, so the receipt, "You're in" and the second payment upload stay reachable inside the portal.
    const all = [{ id: "onboarding" as const, title: PAYMENT_STEP_TITLE }, ...NEW_FLOW_STEPS];
    // Issue #366 (replacing #176): CV information and Footage open at Proof uploaded once the invoice details are in, while the payment is checked.
    const work = tasks.workOpen !== false;
    const phases: WizardPhase[] = ["done", "done", task(tasks.details), work ? cvPhase(input.cv, input.cvRevisionBy) : "locked", work ? videoPhase(input.video, input.ghlVideo, input.videoDoneBefore, input.tooFewClips) : "locked"];
    const current = currentIndex(phases);
    return all.map((step, index) => ({ id: step.id, title: step.title, phase: phases[index], state: phases[index] === "done" ? "done" : phases[index] === "locked" ? "locked" : index === current ? "current" : "pending" }));
  }
  const first = onboardingPhase(input.onboarding), open = first === "done";
  const phases: WizardPhase[] = [first, open ? cvPhase(input.cv, input.cvRevisionBy) : "locked", open ? videoPhase(input.video, input.ghlVideo, input.videoDoneBefore, input.tooFewClips) : "locked", "soon", "soon"];
  const current = currentIndex(phases);
  return WIZARD_STEPS.map((step, index) => {
    const phase = phases[index];
    const state: StepListState = phase === "done" ? "done" : phase === "locked" || phase === "soon" ? "locked" : index === current ? "current" : "pending";
    return { id: step.id, title: step.title, state, phase };
  });
}

/** The steps of the signed-in player's own record (the wizard and the sidebar). Without a record, step 1 says the profile is being set up and the other steps stay locked. */
type OwnRecord = { journey?: { onboarding: RegistrationStatus | null; video: VideoStatus | null; videoDoneBefore?: boolean; tooFewClips?: boolean; tasks?: WizardInput["tasks"] } | null; cv?: { status: CvStoredStatus; portalFlow?: boolean; revisionBy?: CvActor } | null; player: { videoUrl?: string | null } };
/** The wizard's input from the player's own record (the steps here, the readiness score of issue #227). */
export function playerWizardInput(detail?: OwnRecord): WizardInput {
  return detail
    ? { onboarding: detail.journey?.onboarding ?? null, cv: detail.cv?.status ?? null, ...(detail.cv?.revisionBy ? { cvRevisionBy: detail.cv.revisionBy } : {}), video: detail.journey?.video ?? null, ...(detail.journey?.videoDoneBefore ? { videoDoneBefore: true } : {}), ...(detail.journey?.tooFewClips ? { tooFewClips: true } : {}), ghlVideo: !!detail.player.videoUrl, tasks: detail.journey?.tasks ?? null }
    : { onboarding: "pending_review", cv: null, video: null };
}
export function playerWizardSteps(detail?: OwnRecord): WizardStep[] {
  return wizardSteps(playerWizardInput(detail));
}

/** The step the wizard opens on: the first the player can act on (issue #819), else the first that is not done (Q: "On open"). */
export const openingStep = (steps: readonly WizardStep[]): WizardStepId => (steps.find(step => step.phase === "action") ?? steps.find(step => step.phase !== "done") ?? steps[steps.length - 1]).id;

const OLD_TABS: Record<string, WizardStepId> = { cv: "cv", assets: "cv", video: "video" };
const ALL_STEP_IDS: readonly string[] = [...WIZARD_STEPS, ...NEW_FLOW_STEPS].map(step => step.id);
/** The step named in the address: `?step=<id>`, or the old `?tab=cv|assets|video` of links and notifications sent before the wizard; else the opening step. */
export function stepFromQuery(query: { step?: string | null; tab?: string | null }, steps: readonly WizardStep[]): WizardStepId {
  const asked = query.step ?? (query.tab ? OLD_TABS[query.tab] : undefined);
  return steps.find(step => step.id === asked)?.id ?? openingStep(steps);
}

/**
 * Where Continue goes from step `id`; undefined: no Continue. A done step leads to the next open one. Issue #819: a step that waits on the team leads to a later step the player can
 * work on now (a sent CV to the footage).
 */
export function nextOpenStep(steps: readonly WizardStep[], id: WizardStepId): WizardStepId | undefined {
  const at = steps.findIndex(step => step.id === id), later = steps.slice(at + 1), phase = steps[at]?.phase;
  if (phase === "waiting") return later.find(step => step.phase === "action")?.id;
  return phase === "done" ? later.find(step => step.phase === "action" || step.phase === "waiting" || step.phase === "done")?.id : undefined;
}

/** Old `?tab=` values of the player's Home that now live on My profile. */
export const PROFILE_TABS = ["overview", "intake", "activity"] as const;

/** The search string with `step` set and `tab` dropped (the step supersedes the old tab); other params stay. */
export function stepSearch(search: string, step: WizardStepId): string {
  const params = new URLSearchParams(search);
  params.delete("tab"); params.delete("step"); params.set("step", step);
  return `?${params.toString()}`;
}

/**
 * Where Home sends an old profile link: `?tab=overview|intake|activity` goes to My profile, but only without a valid `?step=` (a valid step wins). Null: stay on Home.
 */
export function homeRedirect(query: { step?: string | null; tab?: string | null }): string | null {
  if (ALL_STEP_IDS.includes(query.step ?? "")) return null;
  return (PROFILE_TABS as readonly string[]).includes(query.tab ?? "") ? `/player/profile?tab=${query.tab}` : null;
}

/**
 * A new-flow player who has not paid (terms or payment still open; UI refresh): step 1 is the payment, inside the portal, and the five work steps after it are locked.
 * The step keeps the "onboarding" id, so the sidebar, the breadcrumbs and `?step=` treat it as the first step.
 */
export function paymentGateSteps(): WizardStep[] {
  return [
    { id: "onboarding", title: PAYMENT_STEP_TITLE, state: "current", phase: "action" },
    ...NEW_FLOW_STEPS.map(step => ({ id: step.id, title: step.title, state: "locked" as StepListState, phase: "locked" as WizardPhase })),
  ];
}
/** The navigation of a player who has not paid: every page but Home is shown and locked. */
export function lockNav(groups: readonly SidebarGroupData[]): SidebarGroupData[] {
  return groups.map(group => ({ ...group, items: group.items.map(item => item.href === "/player/home" ? item : { ...item, disabled: true, hint: "Locked" }) }));
}
/** Issue #171: the roles that get the player's own frame in place of the staff shell. A parent has its own read-only page and never reaches this layout. */
export const PLAYER_SHELL_ROLES: readonly string[] = ["player", "parent"];
export const usesPlayerShell = (role: string) => PLAYER_SHELL_ROLES.includes(role);
