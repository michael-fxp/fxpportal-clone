import type { StepListState } from "@fxp/design-system";
import type { CvStoredStatus } from "./cv";
import type { ApprovalStatus } from "./player-approvals";
import type { VideoStatus } from "./video";

/**
 * The player wizard's steps (issue #143), pure. Every state comes from D1 status columns that already exist: `onboarding_submissions.status`,
 * `player_cvs.status` and `player_videos.status`. No table, no GHL write.
 * Linear, except that CV and video both open once onboarding is done (Q3). Shortlist and Opportunities are locked, "Coming soon" (Q4).
 */
export const WIZARD_STEPS = [
  { id: "onboarding", title: "Payment & approval" },
  { id: "cv", title: "CV upload" },
  { id: "video", title: "Video highlights" },
  { id: "shortlist", title: "Shortlist" },
  { id: "opportunities", title: "Opportunities" },
] as const;
export type WizardStepId = typeof WIZARD_STEPS[number]["id"];

/** What a step's content shows: work for the player (`action`), work for the team (`waiting`, a status panel with no Continue, Q6), `done` (read only), `locked`, or `soon`. */
export type WizardPhase = "action" | "waiting" | "done" | "locked" | "soon";

export type WizardInput = {
  /** The newest registration's status; null for a player onboarded before the portal (no registration in D1), who has nothing left to do in step 1. */
  onboarding: ApprovalStatus | null;
  /** null: no CV record yet (not started). */
  cv: CvStoredStatus | null;
  /** null: no portal video yet. */
  video: VideoStatus | null;
  /** The player's GHL record already has a highlight video link (a video made before the portal): the video step is done, as the board shows it complete. */
  ghlVideo?: boolean;
};

export type WizardStep = { id: WizardStepId; title: string; state: StepListState; phase: WizardPhase };

const CV_WAITING: readonly CvStoredStatus[] = ["own_check", "for_review", "revision_requested"];
const VIDEO_WAITING: readonly VideoStatus[] = ["uploaded", "admin_review", "ready_for_editing", "editing", "final_review", "revision"];

export function onboardingPhase(status: ApprovalStatus | null): WizardPhase {
  if (status === null || status === "approved") return "done";
  return status === "awaiting_payment" ? "action" : "waiting";
}
export function cvPhase(status: CvStoredStatus | null): WizardPhase {
  if (status === "approved") return "done";
  return status && CV_WAITING.includes(status) ? "waiting" : "action";
}
export function videoPhase(status: VideoStatus | null, ghlVideo = false): WizardPhase {
  if (status === "done" || (!status && ghlVideo)) return "done";
  return status && VIDEO_WAITING.includes(status) ? "waiting" : "action";
}

/** The five steps with their list state and content phase. `current` is the first open step that is not done. */
export function wizardSteps(input: WizardInput): WizardStep[] {
  const first = onboardingPhase(input.onboarding), open = first === "done";
  const phases: WizardPhase[] = [first, open ? cvPhase(input.cv) : "locked", open ? videoPhase(input.video, input.ghlVideo) : "locked", "soon", "soon"];
  const current = phases.findIndex(phase => phase === "action" || phase === "waiting");
  return WIZARD_STEPS.map((step, index) => {
    const phase = phases[index];
    const state: StepListState = phase === "done" ? "done" : phase === "locked" || phase === "soon" ? "locked" : index === current ? "current" : "pending";
    return { id: step.id, title: step.title, state, phase };
  });
}

/** The steps of the signed-in player's own record (the wizard and the sidebar). Without a record, step 1 says the profile is being set up and the other steps stay locked. */
export function playerWizardSteps(detail?: { journey?: { onboarding: ApprovalStatus | null; video: VideoStatus | null } | null; cv?: { status: CvStoredStatus } | null; player: { videoUrl?: string | null } }): WizardStep[] {
  return wizardSteps(detail
    ? { onboarding: detail.journey?.onboarding ?? null, cv: detail.cv?.status ?? null, video: detail.journey?.video ?? null, ghlVideo: !!detail.player.videoUrl }
    : { onboarding: "pending_review", cv: null, video: null });
}

/** The step the wizard opens on: the first that is not done (Q: "On open"). */
export const openingStep = (steps: readonly WizardStep[]): WizardStepId => (steps.find(step => step.phase !== "done") ?? steps[steps.length - 1]).id;

const OLD_TABS: Record<string, WizardStepId> = { cv: "cv", assets: "cv", video: "video" };
/** The step named in the address: `?step=<id>`, or the old `?tab=cv|assets|video` of links and notifications sent before the wizard; else the opening step. */
export function stepFromQuery(query: { step?: string | null; tab?: string | null }, steps: readonly WizardStep[]): WizardStepId {
  const asked = query.step ?? (query.tab ? OLD_TABS[query.tab] : undefined);
  return steps.find(step => step.id === asked)?.id ?? openingStep(steps);
}

/** The step after `id` that the player can work on, for Continue; undefined when there is none. */
export function nextOpenStep(steps: readonly WizardStep[], id: WizardStepId): WizardStepId | undefined {
  const at = steps.findIndex(step => step.id === id);
  return steps.slice(at + 1).find(step => step.phase === "action" || step.phase === "waiting" || step.phase === "done")?.id;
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
  if (WIZARD_STEPS.some(step => step.id === query.step)) return null;
  return (PROFILE_TABS as readonly string[]).includes(query.tab ?? "") ? `/player/profile?tab=${query.tab}` : null;
}
