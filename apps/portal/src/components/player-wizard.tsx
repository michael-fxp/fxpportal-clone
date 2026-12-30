"use client";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { WORK_LOCKED_MESSAGE } from "@/lib/invoice";
import type { ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useRouter } from "@/lib/router";
import { Alert, Button, Card, Icon, Item, PrimaryAction, StepEyebrow, WizardLayout, WizardPanel, buttonClass } from "@fxp/design-system";
import { CV_PLAYER_LABEL, hostedCvPage, publicCvPage } from "@/lib/cv";
import type { CvStatus } from "@/lib/cv";
import type { PaymentLinkState } from "@/lib/payment-link";
import { approvalStatusLabel } from "@/lib/player-approvals";
import type { PlayerDetail as Detail } from "@/lib/player-detail";
import { failureMessage } from "@/lib/http";
import { playerDateTime } from "@/lib/dates";
import { nextOpenStep, stepFromQuery, stepSearch, wizardStepTitle } from "@/lib/player-wizard";
import type { WizardStep, WizardStepId } from "@/lib/player-wizard";
import { SHORTLIST_FORM_NAME, SHORTLIST_WHY } from "@/lib/shortlist-copy";
import type { VideoStatus } from "@/lib/video";
import { CvCard, cvFormOpen } from "./cv-card";
import { EarlyCvAnswers, requestCvAnswers } from "./cv-answers-form";
import type { EarlyCvAnswersRef } from "./cv-answers-form";
import { useCrumbTitle } from "./crumb-title";
import { WelcomeVideo, WelcomeVideoCard } from "./welcome-video";
import type { HomeWelcomeVideo } from "@/lib/player-tasks";
import { ExtraClipsForm, PlayerVideoStep } from "./player-video-board";
import { FOCUS_STEP_KEY, STEPS_PENDING, SidebarStepsContext, focusHeading, stepsDiffer } from "./player-sidebar-steps";

const stepTitle = wizardStepTitle;

/** Q6: what happens next while the team works. */
function StatusPanel({ title, children }: { title: string; children: ReactNode }) {
  return <div role="status" className="player-wizard__status"><Item tone="info" icon="clock" title={title} description={children} /></div>;
}

const ONBOARDING_WAITING: Record<string, { title: string; text: string }> = {
  pending_review: { title: "The team is checking your receipt", text: "We will email you when your registration is approved. Then your CV and video steps open." },
  changes_requested: { title: "Your registration needs a change", text: "The team asked for a change to your registration. The person who registered you will contact you." },
  rejected: { title: "Your registration is on hold", text: "Contact the FUTXPERFORM team using the details in your Welcome guide." },
};
const CV_WAITING: Partial<Record<CvStatus, string>> = {
  own_check: "We are doing a quick check of the CV you uploaded. We will let you know if it needs a change.",
  for_review: "The team is preparing your CV. We will email you when it is ready to review.",
  revision_requested: "The team is working on the change you asked for. We will email you when it is ready to review.",
};
const VIDEO_WAITING: Partial<Record<VideoStatus, string>> = {
  uploaded: "An admin is checking your footage.", admin_review: "An admin is checking your footage. If a file is missing, we will tell you here.",
  ready_for_editing: "Your footage was accepted. An editor makes your video next. We will tell you when it is ready for your review.",
  editing: "An editor is making your video. We will tell you when it is ready for your review.",
  final_review: "The team is doing a final check of your video. We will tell you when it is ready for your review.",
  revision: "The editor is working on your changes. We will tell you when the new version is ready.",
};

/** Issue #819: the team sees the footage only once the first funds are confirmed. */
const VIDEO_HELD = "We have your footage. The team starts on it once your payment is confirmed.";

/** One message per payment link state: sent, not sent yet, no longer valid, or expired. */
function payMessage(state: PaymentLinkState | null, payNow = false): string {
  if (state === "sent") return "Open the payment link in the email we sent you to upload your receipt.";
  if (state === "revoked" || state === "used") return "Your payment link is no longer valid. The team will send you a new one.";
  if (state === "expired") return "Your payment link has expired. Contact the FUTXPERFORM team for a new one.";
  return payNow ? "Pay with the button below. The team will email you a link to upload your receipt." : "The team will email you a payment link.";
}

/** Step 1 (Q2): a read-only summary of the registration, payment and receipt; the way to pay while it is not complete. */
function OnboardingStep({ detail, step }: { detail?: Detail; step: WizardStep }) {
  const journey = detail?.journey, status = journey?.onboarding ?? null;
  if (!detail) return <StatusPanel title="Your profile is being set up">If you need anything in the meantime, contact the FUTXPERFORM team using the details in your Welcome guide.</StatusPanel>;
  // The receipt from D1 (files_json): a fully paid registration can reach review without one, so "Uploaded" is shown only when a file is stored. "None on file" matches the approvals page's "No receipt on file".
  const hasReceipt = !!journey?.receipt;
  const receipt = status === null ? "Not recorded in the portal" : hasReceipt ? "Uploaded" : status === "awaiting_payment" ? "Not uploaded" : "None on file";
  const rows: [string, ReactNode][] = [
    ["Registration", status === null ? "Completed before the portal" : approvalStatusLabel(status)],
    ["Payment", detail.payment?.label ?? "No payment record"],
    ["Receipt", receipt],
  ];
  const waiting = status === "pending_review" && !hasReceipt ? { ...ONBOARDING_WAITING.pending_review, title: "The team is checking your registration" } : status ? ONBOARDING_WAITING[status] : undefined;
  return (
    <>
      <dl className="player-info">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {step.phase === "action" && (
        <div className="player-wizard__pay">
          <Item tone="warning" icon="receipt" title="Pay and upload your receipt" description={payMessage(journey?.linkState ?? null, !!journey?.payNowUrl)} />
          {journey?.payNowUrl && <a className={buttonClass({ variant: "secondary" })} href={journey.payNowUrl} target="_blank" rel="noopener noreferrer">Pay now <Icon name="external-link" size={16} /></a>}
        </div>
      )}
      {step.phase === "waiting" && waiting && <StatusPanel title={waiting.title}>{waiting.text}</StatusPanel>}
    </>
  );
}

function CvStep({ detail, step, onChanged }: { detail?: Detail; step: WizardStep; onChanged: () => unknown }) {
  const status: CvStatus = detail?.cv?.status ?? "not_started", waiting = CV_WAITING[status];
  if (!detail) return null;
  return (
    <>
      {step.phase === "waiting" && waiting && <StatusPanel title={CV_PLAYER_LABEL[status]}>{waiting}</StatusPanel>}
      <CvCard key={status} cv={detail.cv} oldLink={detail.player.cvUrl} publicLink={status === "approved" ? (detail.cv?.portalFlow ? hostedCvPage(detail.player.id) : publicCvPage(detail.cv?.version ?? 1, detail.player.id)) : ""} onChanged={onChanged} />
    </>
  );
}

function VideoStep({ detail, step, onChanged, extraClips }: { detail?: Detail; step: WizardStep; onChanged: () => unknown; extraClips?: string | null }) {
  const status = detail?.journey?.video ?? null, held = detail?.journey?.tasks?.fundsReceived === false, waiting = status ? held ? VIDEO_HELD : VIDEO_WAITING[status] : undefined;
  return (
    <>
      {step.phase === "waiting" && waiting && <StatusPanel title="Your video is with the team">{waiting}</StatusPanel>}
      {/* Owner, 18 Nov, and #171: the CV Upload layout. One card, full width and left aligned, the work for the player. Issue #368: no video progress here; the journey tracker shows it. */}
      <div className="video-step">
        <Card className="video-step__main">
          <PlayerVideoStep onChanged={onChanged} />
        </Card>
        {/* Issue #230: opened from a club feedback card's "Upload extra clips". */}
        {extraClips && <Card className="video-step__extra"><ExtraClipsForm feedbackId={extraClips} onChanged={onChanged} /></Card>}
      </div>
    </>
  );
}

type DetailsSave = { status: "idle" } | { status: "saving" | "saved"; at: string } | { status: "failed"; message: string };
const SAVE_FAILED = "This step could not be saved. Try again.";

/**
 * "My details are correct" (issue #757): confirmed on screen at the press, saved behind it. The server stays the authority: its time wins once the page has it, and a failed
 * save takes the mark back. The state lives above the steps, so it survives Continue and Back.
 */
function useConfirmDetails(serverAt: string | null, step: WizardStepId) {
  const router = useRouter(), running = useRef(false);
  const [save, setSave] = useState<DetailsSave>({ status: "idle" });
  async function send() {
    if (running.current) return;
    running.current = true;
    const at = new Date().toISOString();
    setSave({ status: "saving", at });
    try {
      // keepalive: the save still arrives when the player closes the page right after the press.
      const response = await fetch("/api/player/tasks", { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ task: "confirm_details" }) });
      setSave(response.ok ? { status: "saved", at } : { status: "failed", message: await failureMessage(response, SAVE_FAILED) });
    } catch { setSave({ status: "failed", message: SAVE_FAILED }); }
    running.current = false;
  }
  // Reloads the server's data after the save. Continue and Back drop a reload that is still running (Next.js), so ask again at each step until the page has it.
  const stale = save.status === "saved" && !serverAt;
  useEffect(() => { if (stale) router.refresh(); }, [stale, step, router]);
  return {
    at: serverAt ?? (save.status === "saving" || save.status === "saved" ? save.at : null),
    error: !serverAt && save.status === "failed" ? save.message : "",
    run: () => void send(),
  };
}
type DetailsConfirm = Pick<ReturnType<typeof useConfirmDetails>, "error" | "run">;
const NO_CONFIRM: DetailsConfirm = { error: "", run: () => undefined };

function ConfirmFailed({ confirm }: { confirm: DetailsConfirm }) {
  return <Alert tone="error" title="Your details were not saved">{confirm.error} <Button type="button" variant="secondary" size="small" onClick={confirm.run}>Try again</Button></Alert>;
}
// Issue #171: DD/MM/YYYY on player screens.
const doneText = (iso: string) => playerDateTime(iso);

/** Step 1 of the new flow: the welcome video (issue #179: the same video as the unpaid Home, no "I watched" button; the step is always done). */
export function WelcomeStep({ detail }: { detail?: Detail }) {
  const tasks = detail?.journey?.tasks;
  if (!tasks) return null;
  return <Card className="fxp-stack"><WelcomeVideo url={tasks.videoUrl} /></Card>;
}

/** Step 2 of the new flow: the player confirms the details the closer entered. A wrong detail goes to the team (contact line), not into this form. */
export function DetailsStep({ detail, confirm = NO_CONFIRM }: { detail?: Detail; confirm?: DetailsConfirm }) {
  const tasks = detail?.journey?.tasks;
  if (!tasks) return null;
  return (
    <Card className="fxp-stack">
      <dl className="player-info">{tasks.confirm.map(row => <div key={row.label}><dt>{row.label}</dt><dd>{row.value || "Not given"}</dd></div>)}</dl>
      {tasks.details ? <Alert tone="success" title="Details confirmed">Confirmed on {doneText(tasks.details)}.</Alert> : <>
        <p className="muted">Something wrong? Contact the FUTXPERFORM team using the details in your Welcome guide before you confirm.</p>
        <PrimaryAction><Button type="button" onClick={confirm.run}>My details are correct</Button></PrimaryAction>
      </>}
      {confirm.error && <ConfirmFailed confirm={confirm} />}
    </Card>
  );
}

const DESCRIPTIONS: Record<WizardStepId, string> = {
  welcome: "A short welcome from the FUTXPERFORM team.",
  details: "Check the details we have for you.",
  onboarding: "Your registration, payment and approval. The next steps open once the team approves your registration.",
  cv: "Fill in the FUTXPERFORM CV form. Your FXP-branded CV is generated from your answers and reviewed by the team.",
  video: "Send your photos and clips. An editor makes your highlight video, and you approve it.",
  shortlist: SHORTLIST_WHY,
  opportunities: "Trials and offers that match your profile.",
};

/**
 * Screens 05 and 06 (proposal screens): each step screen leads with its own header in the lean frame (no journey tracker): the step bar and "Step 4 of 5 · CV information"
 * (the player's real steps, `steps`), this display title and the step's line (`DESCRIPTIONS`).
 */
export const HEADLINES: Record<WizardStepId, string> = {
  onboarding: "Your payment", welcome: "Welcome to FXP", details: "Check your details", cv: "Build your CV", video: "Your highlights",
  shortlist: SHORTLIST_FORM_NAME, opportunities: "Your opportunities",
};

/**
 * The player wizard's markup (issue #143), without router hooks so the markup tests render it. `selected` is the step on screen; `onSelect` changes it.
 * A locked step says what opens it; Opportunities, and the Shortlist form while it is off, say "Coming soon" (Q4). `nextOpenStep` says when Continue shows (Q6).
 */
export function PlayerWizardView({ detail, failure = "", steps, selected, onSelect, onChanged = () => undefined, confirm = NO_CONFIRM, payment, extraClips, welcomeVideo = null, shortlist, shortlistStep }: {
  detail?: Detail; failure?: string; steps: readonly WizardStep[]; selected: WizardStepId; onSelect: (id: WizardStepId) => void; onChanged?: () => unknown; confirm?: DetailsConfirm;
  /** The new flow's step 1 (UI refresh): the payment receipt, "You're in" or the second payment, rendered by the page. */ payment?: ReactNode;
  /** Issue #230: the club feedback card (`?extra=`) whose "Upload extra clips" opened the video step. */ extraClips?: string | null;
  /** Issue #761: set only where the step list is the player's Home; the card then shows above the step. */ welcomeVideo?: HomeWelcomeVideo | null;
  /** Issue #769: Home's Shortlist cards, above the step. The video step has its own. */ shortlist?: ReactNode;
  /** Issue #824: the Shortlist step's content while the form is on, with its name and reason; absent: the step says "Coming soon". */ shortlistStep?: ReactNode;
}) {
  const step = steps.find(item => item.id === selected) ?? steps[0];
  // Issue #822: the footage is the last step, so a player who skipped it goes on to any step that is still theirs.
  const skipped = step.id === "video" && step.phase === "waiting" && detail?.journey?.tooFewClips && !detail.journey.video;
  const next = nextOpenStep(steps, step.id) ?? (skipped ? steps.find(item => item.phase === "action")?.id : undefined);
  // Screens 05 and 06: the step bar, the eyebrow, the display title and the line are visible again (the journey tracker is gone from Home); the heading takes focus after a step change.
  // Numbered as in the sidebar (owner, 18 Nov): Home / 1. Payment & approval.
  useCrumbTitle(`${steps.indexOf(step) + 1}. ${step.title}`);
  // Every step's content takes the full width in cards (owner, 18 Nov), a locked or coming-soon step's notice too.
  const wide = !failure, formStep = step.id === "shortlist" && !failure && shortlistStep;
  let body: ReactNode;
  if (failure) body = <Alert tone="error">{failure}</Alert>;
  else if (formStep) body = formStep;
  else if (step.phase === "soon") body = <Card className="player-wizard__notice"><Icon name="clock" size={22} /><p><strong>{step.title}</strong> is coming soon.</p></Card>;
  // Issue #176: in the new flow CV information and Footage wait for the confirmed funds (the invoice details are already in when these steps show).
  else if (step.phase === "locked" && steps.some(item => item.id === "welcome")) body = <Card className="player-wizard__notice"><Icon name="lock" size={22} /><p>{WORK_LOCKED_MESSAGE}</p></Card>;
  else if (step.phase === "locked") body = <Card className="player-wizard__notice"><Icon name="lock" size={22} /><p>This step opens when <strong>{stepTitle("onboarding")}</strong> is done.</p></Card>;
  else if (step.id === "onboarding" && payment) body = payment;
  else if (step.id === "onboarding") body = <Card className="onboarding-step__main"><OnboardingStep detail={detail} step={step} /></Card>;
  else if (step.id === "welcome") body = <WelcomeStep detail={detail} />;
  else if (step.id === "details") body = <DetailsStep detail={detail} confirm={confirm} />;
  else if (step.id === "cv") body = <CvStep detail={detail} step={step} onChanged={onChanged} />;
  else body = <VideoStep detail={detail} step={step} onChanged={onChanged} extraClips={extraClips} />;
  return (
    // The player's Home (issue #143): the wizard sits inside the portal shell; its step list is at the top of the sidebar (PlayerSidebarSteps), so the main area shows only the step's content.
    <WizardLayout embedded className="player-wizard">
      <WizardPanel key={step.id} title={HEADLINES[step.id]} description={formStep ? undefined : DESCRIPTIONS[step.id]} wide={wide}
        eyebrow={<StepEyebrow current={steps.indexOf(step) + 1} total={steps.length} step={step.title} />}
        action={next && <Button type="button" icon="arrow-circle-right" motion="nudge" onClick={() => onSelect(next)}>Continue</Button>}>
        {/* The save can fail after the player moved on: it says so on the step they are on. On its own step the notice is under the button. */}
        {confirm.error && step.id !== "details" && <ConfirmFailed confirm={confirm} />}
        <WelcomeVideoCard video={welcomeVideo} />
        {step.id !== "video" && !formStep && shortlist}
        {body}
      </WizardPanel>
    </WizardLayout>
  );
}

/**
 * The address the wizard draws (issue #757). Next holds a history change back from `useSearchParams` until a running reload (`router.refresh`) has answered, so Continue
 * and Back also read the browser's address here: the step shows at once. `read` is for after our own pushState.
 */
function useStepAddress() {
  const committed = useSearchParams().toString();
  const [drawn, setDrawn] = useState({ committed, search: committed });
  // Next's own change wins as soon as it arrives.
  if (drawn.committed !== committed) setDrawn({ committed, search: committed });
  const read = useCallback(() => setDrawn(current => ({ ...current, search: window.location.search })), []);
  useEffect(() => { window.addEventListener("popstate", read); return () => window.removeEventListener("popstate", read); }, [read]);
  return { search: drawn.committed === committed ? drawn.search : committed, read };
}

/** The page's client part: keeps the step in `?step=` (the browser's back button returns to the previous step) and reloads the server's data after a CV or video action. */
export function PlayerWizard({ detail, failure, steps, payment, welcomeVideo, shortlist, shortlistStep }: { detail?: Detail; failure?: string; steps: readonly WizardStep[]; payment?: ReactNode; welcomeVideo?: HomeWelcomeVideo | null; shortlist?: ReactNode; shortlistStep?: ReactNode }) {
  const address = useStepAddress(), params = new URLSearchParams(address.search), router = useRouter();
  const selected = stepFromQuery({ step: params.get("step"), tab: params.get("tab") }, steps), inAddress = params.get("step");
  // No valid ?step= (none, an old ?tab= or an unknown value): write the step shown into the URL, so router.refresh() after a CV or video action keeps it on screen.
  useEffect(() => {
    if (inAddress !== selected) window.history.replaceState(null, "", stepSearch(window.location.search, selected));
  }, [inAddress, selected]);
  // After a step change (Continue, the sidebar's step list, Back or Forward), focus goes to the new step's heading; not on first load or a refresh.
  // Opened from a step in the sidebar on another page: focus the heading once on mount. The flag is removed inside the frame, so React's second dev run schedules it again.
  const shown = useRef<WizardStepId | null>(null);
  useEffect(() => {
    let opened = false;
    if (shown.current === null || shown.current === selected) {
      try {
        const flag = sessionStorage.getItem(FOCUS_STEP_KEY);
        opened = flag === selected;
        // A flag for another step was left by a navigation that never showed Home: drop it, so it cannot move focus later.
        if (flag && !opened) sessionStorage.removeItem(FOCUS_STEP_KEY);
      } catch { /* storage blocked */ }
    }
    const changed = shown.current !== null && shown.current !== selected;
    shown.current = selected;
    if (!changed && !opened) return;
    const frame = requestAnimationFrame(() => {
      try { sessionStorage.removeItem(FOCUS_STEP_KEY); } catch { /* storage blocked */ }
      focusHeading();
    });
    return () => cancelAnimationFrame(frame);
  }, [selected]);
  // The sidebar's steps come from the shared layout, which in-app navigation does not re-render: when they differ from this page's, refresh once so both agree (at most once per Home visit, also when the sidebar could not read its steps).
  const sidebarSteps = useContext(SidebarStepsContext), refreshed = useRef(false);
  useEffect(() => {
    // Not when this page's record failed to load: its steps are then only a placeholder.
    // Issue #537: not while the layout's steps are still streaming.
    if (refreshed.current || failure || sidebarSteps === STEPS_PENDING || !stepsDiffer(sidebarSteps, steps)) return;
    refreshed.current = true;
    router.refresh();
  }, [sidebarSteps, steps, failure, router]);
  function select(id: WizardStepId) {
    if (id === selected) return;
    window.history.pushState(null, "", stepSearch(window.location.search, id));
    address.read();
  }
  const tasks = detail?.journey?.tasks, confirm = useConfirmDetails(tasks?.details ?? null, selected);
  // Only what the view draws takes the confirm before the server does; the address and the sidebar stay on the server's steps.
  const shownDetail = tasks ? { ...detail, journey: { ...detail.journey!, tasks: { ...tasks, details: confirm.at } } } : detail;
  const shownSteps = confirm.at ? steps.map(step => step.id === "details" && step.phase === "action" ? { ...step, phase: "done" as const, state: "done" as const } : step) : steps;
  // The CV step's answers are asked for while the player is still on Check your details, so the form is there when they press Continue. Not after the CV step
  // has been open: its autosave can still be running, and answers read before it lands are old. Then the form asks for them itself when it opens.
  const cvAnswers = useRef<EarlyCvAnswersRef["current"]>(null), cvOpened = useRef(false);
  const cvNext = selected === "details" && steps.some(step => step.id === "cv" && step.phase === "action") && cvFormOpen(detail?.cv ?? null);
  useEffect(() => {
    if (selected === "cv") cvOpened.current = true;
    else if (cvNext && !cvOpened.current) cvAnswers.current = requestCvAnswers();
  }, [cvNext, selected]);
  return (
    <EarlyCvAnswers.Provider value={cvAnswers}>
      <PlayerWizardView detail={shownDetail} failure={failure} steps={shownSteps} selected={selected} onSelect={select} onChanged={() => router.refreshed()} confirm={confirm} payment={payment} extraClips={params.get("extra")} welcomeVideo={welcomeVideo} shortlist={shortlist} shortlistStep={shortlistStep} />
    </EarlyCvAnswers.Provider>
  );
}
