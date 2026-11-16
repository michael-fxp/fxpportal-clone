"use client";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, ButtonGroup, ButtonGroupItem, Card, Checkbox, ConfirmModal, DecisionHistory, DetailColumns, DetailHeader, DetailHeaderContact, DetailHeaderMeta, Figure, FileThumbnail, FileViewerModal, Item, ItemGroup, ReasonModal, ReviewSections, StatusBadge } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { formatBytes } from "@/lib/receipt";
import { formatMinor } from "@/lib/payments";
import type { PaymentsDetail } from "@/lib/payments";
import { PAYMENT_LINK_STATE_LABEL } from "@/lib/payment-link";
import type { PaymentLinkInfo } from "@/lib/payment-link";
import { APPROVAL_TONE, DECISION_LABEL, PAYMENT_CHECK_LABEL, REASON_MAX, applicationGroups, approvalActivity, approvalStatusLabel, isFigureLine, playerContact, programPathway, receiptTypeLabel, showsStatusCard, submittedText } from "@/lib/player-approvals";
import type { ApprovalDecisionRecord, ApprovalFile, ApprovalStatus, Decision, PlayerApprover } from "@/lib/player-approvals";
import { usePageFocus } from "@/hooks/use-page-focus";
import { onboardingProgress } from "@/lib/onboarding-progress";
import { OnboardingSteps } from "./onboarding-steps";
import { PaymentLinkButton } from "./payment-link-button";
import { PaymentsCard } from "./payments-card";
import { PlayerApproverStatus } from "./player-approver-status";

type Detail = {
  id: string; reference: string; status: ApprovalStatus; statusLabel: string; version: number; submittedAt: string; decidedAt: string | null; decisionReason: string | null;
  reviewer: string | null; linked: boolean; submittedBy: { name: string; email: string } | null; applicantName: string;
  groups: { title: string; rows: { label: string; value: string }[] }[];
  receipt: ApprovalFile | null; hasReceipt: boolean;
  repeats: { id: string; reference: string; status: ApprovalStatus; submittedAt: string }[];
  decisions: ApprovalDecisionRecord[];
  canDecide: boolean; canViewReceipt: boolean;
  /** A closer's view of their own submission (plan 0053): read only. No approver list is sent with it. */
  readOnly: boolean; approvers?: PlayerApprover[];
  /** A guardian's parent email that the location has no field for (plan 0027): it is not sent on approval. */
  parentEmailMissing: boolean;
  /** The payment link (plan 0067): whether this viewer may send or resend it (an admin, while a link still makes sense) and the newest link's state. */
  paymentLink: PaymentLinkInfo;
};

const DONE: Record<Decision, string> = { approve: "Approved. The player was added to Players. The activation email goes out in the background; if it does not arrive, use Resend invite in Users.", request_changes: "Changes requested. The applicant can send a corrected form.", reject: "Put on hold. It is anonymised after 180 days; the GHL contact stays." };
const REASON: Record<Exclude<Decision, "approve">, { title: string; label: string; placeholder: string; confirm: string; tone: "brand" | "danger" }> = {
  request_changes: { title: "Request changes", label: "What should the applicant correct?", placeholder: "Say what is missing or unclear, so the applicant knows what to send again.", confirm: "Request changes", tone: "brand" },
  reject: { title: "Put application on hold", label: "Reason for the hold", placeholder: "Why this application is on hold.", confirm: "Put on hold", tone: "danger" },
};

/** What a closer sees where the decision buttons are (plan 0053). */
export const READ_ONLY_NOTE = "Read only. The approver decides; the reason appears here.";

/**
 * The review page's header band (plans 0080 and 0088): initials, the applicant's name as the h1 (the email when there is no name), the pathway line from the submission's program,
 * the reference with when and by whom it was submitted, the email and WhatsApp number, and the status badge. Only what the page already has: no position, age or passport.
 * The page's action ButtonGroup (payment link, Approve, Request changes, Put on hold) sits on its right, with the payment link's state as the note under it.
 */
export function ApprovalHeader({ detail, actions, actionsNote }: { detail: Pick<Detail, "applicantName" | "groups" | "reference" | "submittedAt" | "submittedBy" | "linked" | "status" | "statusLabel">;
  /** The action ButtonGroup, on the right of the band like Player Detail's (human request); none when there is nothing to do. */ actions?: ReactNode; /** One line under the group: the payment link's state. */ actionsNote?: ReactNode }) {
  const contact = playerContact(detail.groups), pathway = programPathway(detail.groups);
  return (
    <DetailHeader title={detail.applicantName || contact.email || "Player"}
      meta={[
        ...(pathway ? [<DetailHeaderMeta key="pathway">{pathway}</DetailHeaderMeta>] : []),
        <><DetailHeaderMeta><Figure>{detail.reference}</Figure></DetailHeaderMeta><DetailHeaderMeta><span>Submitted <Figure>{submittedText(detail.submittedAt)}</Figure>{detail.submittedBy ? <> by {detail.submittedBy.name}</> : " via the public form"}</span></DetailHeaderMeta>{detail.linked && <DetailHeaderMeta>Linked to a GHL contact</DetailHeaderMeta>}</>,
        ...(contact.email || contact.whatsapp ? [<DetailHeaderContact key="contact" email={contact.email} phone={contact.whatsapp} />] : []),
      ]}
      badges={<StatusBadge tone={APPROVAL_TONE[detail.status]} icon={detail.status === "approved" ? "check-circle" : undefined}>{detail.statusLabel}</StatusBadge>}
      actionsEnd={Boolean(actions)} actions={actions ?? undefined} actionsNote={actions ? actionsNote : undefined} />
  );
}

/** One submission: the profile band (plan 0080), review sections, the receipt, the Payments section with Verify, the decision buttons (approver only) and the activity history. */
export function PlayerApprovalDetail({ id }: { id: string }) {
  const focusRevision = usePageFocus();
  const [detail, setDetail] = useState<Detail | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState(""), [reload, setReload] = useState(0), [linkNotice, setLinkNotice] = useState<{ text: string; link?: string } | null>(null);
  const router = useRouter();
  const [dialog, setDialog] = useState<Decision | null>(null), [receiptOpen, setReceiptOpen] = useState(false), [busy, setBusy] = useState(false), [actionError, setActionError] = useState(""), [notice, setNotice] = useState("");
  // The Payments section reports every load here, so the approve dialog shows the figures the approver can see (and has just verified).
  const [payments, setPayments] = useState<PaymentsDetail | null>(null);
  // A stale view is kept apart from load errors: reloading the submission must not wipe the message.
  const [stale, setStale] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      setLoading(true); setError("");
      try {
        const response = await fetch(`/api/approvals/${encodeURIComponent(id)}`, { signal: controller.signal });
        if (!response.ok) throw new Error(await failureMessage(response, "This submission could not be loaded."));
        const result = await response.json() as Detail;
        if (!controller.signal.aborted) setDetail(result);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "This submission could not be loaded.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [id, reload, focusRevision]);

  function closeDialog() { setDialog(null); setActionError(""); }
  async function decide(decision: Decision, reason?: string) {
    if (!detail || busy) return;
    setBusy(true); setActionError(""); setNotice(""); setStale("");
    try {
      const response = await fetch(`/api/approvals/${encodeURIComponent(id)}/decision`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ decision, reason, version: detail.version, ...(decision === "approve" ? { paymentCheck: true } : {}) }),
      });
      if (!response.ok) {
        const message = await failureMessage(response, "The decision could not be recorded.");
        // A stale view or a decision made elsewhere: close the dialog and show the current state.
        if (response.status === 409) { closeDialog(); setLinkNotice(null); setStale(message); setReload(value => value + 1); }
        else setActionError(message);
        return;
      }
      setDialog(null); setLinkNotice(null); setNotice(DONE[decision]); setReload(value => value + 1);
      router.refresh(); // The sidebar count of pending submissions comes from the layout.
    } catch {
      setActionError("The decision could not be recorded. Try again.");
    } finally { setBusy(false); }
  }

  if (loading && !detail) return <p className="muted" role="status">Loading submission…</p>;
  if (!detail) return <div className="admin-grid"><Alert tone="error" title="Submission not loaded">{error || "Try again in a moment."}</Alert></div>;

  const pending = detail.status === "pending_review", awaiting = detail.status === "awaiting_payment", receiptUrl = `/api/approvals/${encodeURIComponent(id)}/receipt`;
  const activity = approvalActivity({ decisions: detail.decisions, payments, readOnly: detail.readOnly });
  const hasLink = detail.paymentLink.latest !== null && !detail.readOnly;
  const actions = <DecisionControls pending={pending} canDecide={detail.canDecide} readOnly={detail.readOnly} onDecide={setDialog}
    before={detail.paymentLink.canSend ? (
      <PaymentLinkButton id={detail.id} endpoint="/api/approvals" playerName={detail.applicantName} resend={detail.paymentLink.latest !== null} initialUrl={detail.paymentLink.latest?.paymentUrl ?? ""}
        segment onSent={() => setReload(value => value + 1)} onNotice={next => { setLinkNotice(next); setNotice(""); setStale(""); }} />
    ) : undefined} />;
  const linkState = detail.paymentLink.latest && hasLink ? <>Payment link: {PAYMENT_LINK_STATE_LABEL[detail.paymentLink.latest.state]}{detail.paymentLink.latest.sentAt ? <> · sent <Figure>{submittedText(detail.paymentLink.latest.sentAt)}</Figure></> : ""}{detail.paymentLink.latest.state === "sent" ? <> · expires <Figure>{submittedText(detail.paymentLink.latest.expiresAt)}</Figure></> : ""}{detail.paymentLink.latest.paymentUrl ? " · includes a Pay now link" : ""}</> : null;
  const locked = detail.readOnly || (pending && !detail.canDecide);
  const hasActions = !detail.readOnly && (detail.paymentLink.canSend || (pending && detail.canDecide));
  return (
    <div className="admin-grid">
      <ApprovalHeader detail={detail} actions={hasActions ? actions : undefined} actionsNote={linkState} />
      {/* Alerts go below the buttons that caused them: the lock note and every action's result sit right under the header band, on the right like Player Detail's. */}
      {(!hasActions && linkState) || locked || linkNotice || stale || notice ? <div className="approval-detail__notice">
        {!hasActions && linkState && <p className="muted">{linkState}</p>}
        {locked && <DecisionNote pending={pending} canDecide={detail.canDecide} readOnly={detail.readOnly} />}
        {linkNotice && <Alert tone="success">{linkNotice.text}{linkNotice.link && <> Local link: <a className="link" href={linkNotice.link}>{linkNotice.link}</a></>}</Alert>}
        {stale && <Alert tone="error">{stale}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}
      </div> : null}
      {/* A closer's read-only view has no payment-link state, so the steps would stall on Payment link; closers see them on their own player page. */}
      {!detail.readOnly && <OnboardingSteps progress={onboardingProgress(detail.status, detail.paymentLink.latest?.state ?? null)} />}
      {!loading && !error && !detail.readOnly && detail.approvers && <PlayerApproverStatus approvers={detail.approvers} />}
      {error && <Alert tone="error">{error}</Alert>}
      {showsStatusCard({ status: detail.status, repeats: detail.repeats.length, parentEmailMissing: detail.parentEmailMissing }) && <Card className="approval-status-card">
        {detail.repeats.length > 0 && (
          <Alert tone="info" title="Repeat submissions">This email has sent {detail.repeats.length === 1 ? "another submission" : `${detail.repeats.length} other submissions`}: {detail.repeats.map((item, index) => <span key={item.id}>{index > 0 && ", "}<Figure>{item.reference}</Figure> ({approvalStatusLabel(item.status)})</span>)}. Each one is kept separately.</Alert>
        )}
        {pending && detail.parentEmailMissing && <Alert tone="warning" title="No Parent Email field in GHL">The parent's email stays in the portal only.</Alert>}
        {awaiting && !detail.readOnly && <Alert tone="info" title="Waiting for payment receipt">Send the payment link. Decisions open once the receipt is in.</Alert>}
        {awaiting && detail.readOnly && <Alert tone="info" title="Waiting for payment receipt">To send the payment link, open the player in <Link className="link" href={`/closers/${encodeURIComponent(detail.id)}`}>My Players</Link>.</Alert>}
      </Card>}
      <DetailColumns aside={<PaymentsCard id={detail.id} variant="review" onLoaded={setPayments} />}>
        <Card>
          <h2 className="section-title">Application</h2>
          <ReviewSections variant="flat" sections={applicationGroups(detail.groups).map(group => ({ title: group.title, rows: group.rows.map(row => ({ ...row, figure: isFigureLine(row.label) })) }))}>
            <section className="review-section" aria-label="Payment receipt">
              <h3>Payment receipt</h3>
              {!detail.hasReceipt && <p className="muted">{awaiting ? "No receipt yet. The player uploads it from the payment link." : "No receipt on file."}</p>}
              {detail.hasReceipt && !detail.canViewReceipt && <p className="muted">A receipt is on file. Admins can open it.</p>}
              {detail.receipt && detail.canViewReceipt && (
                <FileThumbnail key={receiptUrl} src={receiptUrl} type={detail.receipt.type}
                  label={`Payment receipt for ${detail.applicantName}`} title={`${receiptTypeLabel(detail.receipt.type)} receipt`}
                  description={formatBytes(detail.receipt.size)} actionLabel="Open receipt" onOpen={() => setReceiptOpen(true)} />
              )}
            </section>
          </ReviewSections>
        </Card>
      </DetailColumns>
      <Card>
        <h2 className="section-title">Activity history</h2>
        {!payments && <p className="muted">Payment activity appears once the Payments section has loaded.</p>}
        {(payments || activity.length > 0) && <DecisionHistory variant="flat" items={activity} emptyText="No activity yet." />}
      </Card>
      {receiptOpen && detail.receipt && <FileViewerModal src={receiptUrl} type={detail.receipt.type} label={`Payment receipt for ${detail.applicantName}`} title="Payment receipt"
        description={`${receiptTypeLabel(detail.receipt.type)} receipt, ${formatBytes(detail.receipt.size)}`} onClose={() => setReceiptOpen(false)} />}
      {dialog === "approve" && <ApproveDialog name={detail.applicantName} parentEmailMissing={detail.parentEmailMissing} payments={payments} busy={busy} error={actionError} onApprove={() => void decide("approve")} onClose={closeDialog} />}
      {(dialog === "request_changes" || dialog === "reject") && <ReasonModal open title={REASON[dialog].title} tone={REASON[dialog].tone} label={REASON[dialog].label}
        placeholder={REASON[dialog].placeholder} maxLength={REASON_MAX} confirmLabel={REASON[dialog].confirm} busy={busy} error={actionError}
        description={`${DECISION_LABEL[dialog]} for ${detail.applicantName}. The reason is kept in the activity history.`}
        onSubmit={reason => void decide(dialog, reason)} onClose={closeDialog} />}
    </div>
  );
}

/**
 * The header band's action ButtonGroup (human request: on the right of the band, like Player Detail's): the payment link segment when this viewer may send it,
 * then Approve, Request changes and Put on hold for the approver while the submission is pending. A read-only view (plan 0053) never gets a button. Null when there is nothing to do.
 */
export function DecisionControls({ pending, canDecide, readOnly, onDecide, before }: { pending: boolean; canDecide: boolean; readOnly: boolean; onDecide: (decision: Decision) => void; /** A segment that goes first in the same ButtonGroup (the payment link). */ before?: ReactNode }) {
  if (readOnly) return null;
  const decide = pending && canDecide;
  if (!decide && !before) return null;
  // One ButtonGroup (plan 0105, human request): the segments share one look, so each action's meaning is carried by its label and icon.
  return (
    <ButtonGroup label="Actions" stack>
      {before}
      {decide && <ButtonGroupItem onClick={() => onDecide("approve")} icon="check-circle">Approve</ButtonGroupItem>}
      {decide && <ButtonGroupItem onClick={() => onDecide("request_changes")} icon="arrow-u-turn-left">Request changes</ButtonGroupItem>}
      {decide && <ButtonGroupItem onClick={() => onDecide("reject")} icon="pause">Put on hold</ButtonGroupItem>}
    </ButtonGroup>
  );
}

/** Why there is no decision button, under the header band: a closer gets the read-only note (plan 0053); an admin who is not the Player Approver gets the explanation while pending. */
export function DecisionNote({ pending, canDecide, readOnly }: { pending: boolean; canDecide: boolean; readOnly: boolean }) {
  if (readOnly) return <Alert tone="neutral" title="Read only">{READ_ONLY_NOTE}</Alert>;
  if (pending && !canDecide) return <Alert tone="neutral" title="Player Approver only">You can still review details and verify payments.</Alert>;
  return null;
}

/**
 * The approve dialog (plan 0039), kept short: one line with what is reported against what is verified, a warning only when a payment is not verified, the two things approval
 * does (the activation email, the GHL contact), what it leaves alone, and the tick "I verified the actual payment (not only the receipt)" that enables Approve.
 * Mounted only while open, so the tick starts empty every time. `payments` is the figures of the Payments section (null until it has loaded, or when it could not).
 */
export function ApproveDialog({ name, parentEmailMissing, payments, busy, error, onApprove, onClose }: {
  name: string; parentEmailMissing: boolean; payments: PaymentsDetail | null; busy: boolean; error: string; onApprove: () => void; onClose: () => void;
}) {
  const [ticked, setTicked] = useState(false);
  const money = (minor: number) => formatMinor(minor, payments?.currency ?? ""), summary = payments?.summary;
  return (
    <ConfirmModal open title="Approve player" tone="success" confirmLabel="Approve" size="lg" busy={busy} error={error} confirmDisabled={!ticked}
      description={`Approve ${name}? Approving confirms that you reviewed the sale and the payment information.`} onConfirm={onApprove} onClose={onClose}>
      <ItemGroup aria-label="What approval does">
        {summary
          ? <Item size="sm" variant="outline" icon="receipt" title={<>Reported <Figure>{money(summary.reportedMinor)}</Figure>, verified <Figure>{money(summary.verifiedMinor)}</Figure></>} />
          : <Item size="sm" variant="outline" tone="warning" icon="warning" title="Payment figures are not available" description="Reload the page to see what is reported and verified." />}
        {summary && summary.verifiedMinor === 0 && <Item size="sm" variant="outline" tone="warning" icon="warning" title="No reported payment is verified yet"
          description="Verify it in the Payments section first, or tick the box below to approve without a verified payment." />}
        {summary && summary.verifiedMinor > 0 && summary.provisionalMinor > 0 && <Item size="sm" variant="outline" tone="warning" icon="warning" title={<><Figure>{money(summary.provisionalMinor)}</Figure> reported is not verified yet</>}
          description="Verify it in the Payments section first, or tick the box below to approve anyway." />}
        <Item size="sm" icon="paper-plane" title="Emails the player" description="A one-time activation link (24 hours) and the Welcome PDF." />
        <Item size="sm" icon="user-check" title="Updates GHL" description="Creates or updates their contact with the name, WhatsApp number and parent email, and tags it pro_pathway." />
        {parentEmailMissing && <Item size="sm" variant="outline" tone="warning" icon="warning" title="Parent email not sent" description="The location has no Parent Email field." />}
      </ItemGroup>
      <p className="muted">Program status, profile and opportunity access stay as they are.</p>
      <Checkbox label={PAYMENT_CHECK_LABEL} checked={ticked} disabled={busy} onChange={event => setTicked(event.target.checked)} />
    </ConfirmModal>
  );
}
