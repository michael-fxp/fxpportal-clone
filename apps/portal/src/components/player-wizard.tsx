"use client";
import { useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Alert, Button, Card, Checkbox, Icon, Item, PrimaryAction, ProgressStepsDisclosure, WizardLayout, WizardPanel, buttonClass } from "@fxp/design-system";
import { CV_PLAYER_LABEL, hostedCvPage, publicCvPage } from "@/lib/cv";
import type { CvStatus } from "@/lib/cv";
import type { PaymentLinkState } from "@/lib/payment-link";
import { approvalStatusLabel } from "@/lib/player-approvals";
import type { PlayerDetail as Detail } from "@/lib/player-detail";
import { failureMessage } from "@/lib/http";
import { playerDateTime } from "@/lib/dates";
import { PLAYER_RULES, RULES_VERSION } from "@/lib/player-tasks";
import type { PlayerTask } from "@/lib/player-tasks";
import { nextOpenStep, stepFromQuery, stepSearch, wizardStepTitle } from "@/lib/player-wizard";
import type { WizardStep, WizardStepId } from "@/lib/player-wizard";
import type { VideoStatus } from "@/lib/video";
import { videoProgress } from "@/lib/video-progress";
import { CvCard } from "./cv-card";
import { useCrumbTitle } from "./crumb-title";
import { PlayerVideoStep } from "./player-video-board";
import { FOCUS_STEP_KEY, SidebarStepsContext, focusHeading, stepsDiffer } from "./player-sidebar-steps";

const stepTitle = wizardStepTitle;

/** Q6: what happens next while the team works. No Continue goes with it. */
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

function CvStep({ detail, step, onChanged }: { detail?: Detail; step: WizardStep; onChanged: () => void }) {
  const status: CvStatus = detail?.cv?.status ?? "not_started", waiting = CV_WAITING[status];
  if (!detail) return null;
  return (
    <>
      {step.phase === "waiting" && waiting && <StatusPanel title={CV_PLAYER_LABEL[status]}>{waiting}</StatusPanel>}
      <CvCard key={status} cv={detail.cv} oldLink={detail.player.cvUrl} publicLink={status === "approved" ? (detail.cv?.portalFlow ? hostedCvPage(detail.player.id) : publicCvPage(detail.cv?.version ?? 1, detail.player.id)) : ""} onChanged={onChanged} />
    </>
  );
}

function VideoStep({ detail, step, onChanged }: { detail?: Detail; step: WizardStep; onChanged: () => void }) {
  const status = detail?.journey?.video ?? null, waiting = status ? VIDEO_WAITING[status] : undefined;
  return (
    <>
      {step.phase === "waiting" && waiting && <StatusPanel title="Your video is with the team">{waiting}</StatusPanel>}
      {/* Owner, 18 Nov, and #171: the CV Upload layout. One card, full width and left aligned: the video progress as its flush head, then the work for the player. */}
      <div className="video-step">
        <Card className="video-step__main">
          <ProgressStepsDisclosure className="video-step__progress" flush="head" orientation="vertical" label="Video progress" {...videoProgress(status, step.phase === "done")} />
          <PlayerVideoStep onChanged={onChanged} />
        </Card>
      </div>
    </>
  );
}

/** Saves one of the new flow's stored tasks (plan 0108, review item 10), then reloads the server's data. */
function useTask(onChanged: () => void) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function save(task: PlayerTask, extra: Record<string, unknown> = {}) {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/player/tasks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ task, ...extra }) });
      if (!response.ok) setError(await failureMessage(response, "This step could not be saved. Try again."));
      else onChanged();
    } catch { setError("This step could not be saved. Try again."); }
    setBusy(false);
  }
  return { busy, error, save };
}
// Issue #171: DD/MM/YYYY on player screens.
const doneText = (iso: string) => playerDateTime(iso);

/** Step 1 of the new flow: the welcome video (the embed link is the `welcome_video_url` setting; a placeholder until it is set), then "I watched it". */
export function WelcomeStep({ detail, onChanged }: { detail?: Detail; onChanged: () => void }) {
  const tasks = detail?.journey?.tasks, { busy, error, save } = useTask(onChanged);
  if (!tasks) return null;
  return (
    <Card className="fxp-stack">
      {tasks.videoUrl
        ? <div className="welcome-video"><iframe src={tasks.videoUrl} title="Welcome to FUTXPERFORM" allow="fullscreen; picture-in-picture" allowFullScreen loading="lazy" referrerPolicy="strict-origin-when-cross-origin" style={{ width: "100%", aspectRatio: "16 / 9", border: 0 }} /></div>
        : <Item tone="info" icon="play" title="Welcome video" description="Your welcome video will appear here soon. You can carry on with the other steps now." />}
      {tasks.welcome ? <Alert tone="success" title="Watched">Marked watched on {doneText(tasks.welcome)}.</Alert>
        : <PrimaryAction><Button type="button" disabled={busy} onClick={() => void save("welcome_video")}>I watched the welcome video</Button></PrimaryAction>}
      {error && <Alert tone="error">{error}</Alert>}
    </Card>
  );
}

/** Step 2 of the new flow: the player confirms the details the closer entered. A wrong detail goes to the team (contact line), not into this form. */
export function DetailsStep({ detail, onChanged }: { detail?: Detail; onChanged: () => void }) {
  const tasks = detail?.journey?.tasks, { busy, error, save } = useTask(onChanged);
  if (!tasks) return null;
  return (
    <Card className="fxp-stack">
      <dl className="player-info">{tasks.confirm.map(row => <div key={row.label}><dt>{row.label}</dt><dd>{row.value || "Not given"}</dd></div>)}</dl>
      {tasks.details ? <Alert tone="success" title="Details confirmed">Confirmed on {doneText(tasks.details)}.</Alert> : <>
        <p className="muted">Something wrong? Contact the FUTXPERFORM team using the details in your Welcome guide before you confirm.</p>
        <PrimaryAction><Button type="button" disabled={busy} onClick={() => void save("confirm_details")}>My details are correct</Button></PrimaryAction>
      </>}
      {error && <Alert tone="error">{error}</Alert>}
    </Card>
  );
}

/** Step 3 of the new flow: every rule ticked, stored with the time and the rules version. */
export function RulesStep({ detail, onChanged }: { detail?: Detail; onChanged: () => void }) {
  const tasks = detail?.journey?.tasks, { busy, error, save } = useTask(onChanged), [ticked, setTicked] = useState<string[]>([]);
  if (!tasks) return null;
  const all = PLAYER_RULES.every(rule => ticked.includes(rule.id));
  return (
    <Card className="fxp-stack">
      {tasks.rules ? <>
        <ul>{PLAYER_RULES.map(rule => <li key={rule.id}>{rule.text}</li>)}</ul>
        <Alert tone="success" title="Rules accepted">Ticked on {doneText(tasks.rules)}.</Alert>
      </> : <>
        {PLAYER_RULES.map(rule => <Checkbox key={rule.id} name={`rule-${rule.id}`} label={rule.text} checked={ticked.includes(rule.id)}
          onChange={event => setTicked(event.target.checked ? [...ticked, rule.id] : ticked.filter(id => id !== rule.id))} />)}
        <PrimaryAction><Button type="button" disabled={busy || !all} onClick={() => void save("rules", { version: RULES_VERSION, ticked })}>I accept the rules</Button></PrimaryAction>
      </>}
      {error && <Alert tone="error">{error}</Alert>}
    </Card>
  );
}

const DESCRIPTIONS: Record<WizardStepId, string> = {
  welcome: "A short welcome from the FUTXPERFORM team.",
  details: "Check the details we have for you.",
  rules: "The rules of the program.",
  onboarding: "Your registration, payment and approval. The next steps open once the team approves your registration.",
  cv: "Fill in the FUTXPERFORM CV form. Your FXP-branded CV is generated from your answers and reviewed by the team.",
  video: "Send your photos and clips. An editor makes your highlight video, and you approve it.",
  shortlist: "The clubs and agents interested in you.",
  opportunities: "Trials and offers that match your profile.",
};

/**
 * The player wizard's markup (issue #143), without router hooks so the markup tests render it. `selected` is the step on screen; `onSelect` changes it.
 * A locked step says what opens it; Shortlist and Opportunities say "Coming soon" (Q4). Continue shows only on a done step with an open step after it (Q6).
 */
export function PlayerWizardView({ detail, failure = "", steps, selected, onSelect, onChanged = () => undefined, payment }: {
  detail?: Detail; failure?: string; steps: readonly WizardStep[]; selected: WizardStepId; onSelect: (id: WizardStepId) => void; onChanged?: () => void;
  /** The new flow's step 1 (UI refresh): the payment receipt, "You're in" or the second payment, rendered by the page. */ payment?: ReactNode;
}) {
  const step = steps.find(item => item.id === selected) ?? steps[0], next = step.phase === "done" ? nextOpenStep(steps, step.id) : undefined;
  // Owner, 18 Nov: no visible eyebrow, title or description on any step; the breadcrumbs name the step (Home / Payment & approval). The heading stays for assistive technology and focus.
  // Numbered as in the sidebar (owner, 18 Nov): Home / 1. Payment & approval.
  useCrumbTitle(`${steps.indexOf(step) + 1}. ${step.title}`);
  // Every step's content takes the full width in cards (owner, 18 Nov), a locked or coming-soon step's notice too.
  const wide = !failure;
  let body: ReactNode;
  if (failure) body = <Alert tone="error">{failure}</Alert>;
  else if (step.phase === "soon") body = <Card className="player-wizard__notice"><Icon name="clock" size={22} /><p><strong>{step.title}</strong> is coming soon.</p></Card>;
  // Issue #176: in the new flow CV information and Footage wait for the confirmed funds (the invoice details are already in when these steps show).
  else if (step.phase === "locked" && steps.some(item => item.id === "welcome")) body = <Card className="player-wizard__notice"><Icon name="lock" size={22} /><p>This step opens once we confirm your payment.</p></Card>;
  else if (step.phase === "locked") body = <Card className="player-wizard__notice"><Icon name="lock" size={22} /><p>This step opens when <strong>{stepTitle("onboarding")}</strong> is done.</p></Card>;
  else if (step.id === "onboarding" && payment) body = payment;
  else if (step.id === "onboarding") body = <Card className="onboarding-step__main"><OnboardingStep detail={detail} step={step} /></Card>;
  else if (step.id === "welcome") body = <WelcomeStep detail={detail} onChanged={onChanged} />;
  else if (step.id === "details") body = <DetailsStep detail={detail} onChanged={onChanged} />;
  else if (step.id === "rules") body = <RulesStep detail={detail} onChanged={onChanged} />;
  else if (step.id === "cv") body = <CvStep detail={detail} step={step} onChanged={onChanged} />;
  else body = <VideoStep detail={detail} step={step} onChanged={onChanged} />;
  return (
    // The player's Home (issue #143): the wizard sits inside the portal shell; its step list is at the top of the sidebar (PlayerSidebarSteps), so the main area shows only the step's content.
    <WizardLayout embedded className="player-wizard">
      <WizardPanel key={step.id} title={step.title} description={DESCRIPTIONS[step.id]} headerHidden wide={wide}
        action={next && <Button type="button" onClick={() => onSelect(next)}>Continue</Button>}>
        {body}
      </WizardPanel>
    </WizardLayout>
  );
}

/** The page's client part: keeps the step in `?step=` (the browser's back button returns to the previous step) and reloads the server's data after a CV or video action. */
export function PlayerWizard({ detail, failure, steps, payment }: { detail?: Detail; failure?: string; steps: readonly WizardStep[]; payment?: ReactNode }) {
  const params = useSearchParams(), router = useRouter();
  const selected = stepFromQuery({ step: params.get("step"), tab: params.get("tab") }, steps);
  // No valid ?step= (none, an old ?tab= or an unknown value): write the step shown into the URL, so router.refresh() after a CV or video action keeps it on screen.
  useEffect(() => {
    if (params.get("step") !== selected) window.history.replaceState(null, "", stepSearch(window.location.search, selected));
  }, [params, selected]);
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
    if (refreshed.current || failure || !stepsDiffer(sidebarSteps, steps)) return;
    refreshed.current = true;
    router.refresh();
  }, [sidebarSteps, steps, failure, router]);
  function select(id: WizardStepId) {
    if (id !== selected) window.history.pushState(null, "", stepSearch(window.location.search, id));
  }
  return <PlayerWizardView detail={detail} failure={failure} steps={steps} selected={selected} onSelect={select} onChanged={() => router.refresh()} payment={payment} />;
}
