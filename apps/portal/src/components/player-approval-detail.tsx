"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink } from "./nav-link";
import { useRouter } from "@/lib/router";
import { ActionMenu, Alert, Button, Card, CardHeader, Checkbox, ConfirmModal, DecisionHistory, EmptyState, FactGrid, Figure, FileThumbnail, FileViewerModal, Item, ItemGroup, ReasonModal, RecordSummary, StatusBadge, useBusyAction } from "@fxp/design-system";
import type { ActionMenuEntry, RecordField } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { formatBytes } from "@/lib/receipt";
import { formatMinor } from "@/lib/payments";
import type { PaymentsDetail } from "@/lib/payments";
import { longDay } from "@/lib/dates";
import { PAYMENT_LINK_STATE_LABEL } from "@/lib/payment-link";
import type { PaymentLinkInfo } from "@/lib/payment-link";
import { APPROVAL_TONE, DECISION_LABEL, PAYMENT_CHECK_LABEL, REASON_MAX, applicationFields, approvalActivity, approvalStatusLabel, playerApproverStatus, playerContact, programPathway, receiptTypeLabel, submittedText } from "@/lib/player-approvals";
import type { ApprovalDecisionRecord, ApprovalFile, ApprovalStatus, Decision, PlayerApprover } from "@/lib/player-approvals";
import { usePageFocus } from "@/hooks/use-page-focus";
import type { CvActor, CvStoredStatus } from "@/lib/cv";
import type { VideoStatus } from "@/lib/video";
import { journeyProgress } from "@/lib/onboarding-progress";
import { usePaymentLink } from "./payment-link-button";
import { PaymentsCard } from "./payments-card";
import { PathwayChip } from "./pathway-chip";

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
  /** The player's CV and newest video statuses (null without a GHL contact), for the player progress stepper. */
  cvStatus: CvStoredStatus | null; /** Issue #654: in For Revision, who asked for the change. */ cvRevisionBy?: CvActor; videoStatus: VideoStatus | null;
};

const DONE: Record<Decision, string> = { approve: "Approved. The player was added to Players. The activation email goes out in the background; if it does not arrive, use Resend invite in Users.", request_changes: "Changes requested. The applicant can send a corrected form.", reject: "Put on hold. It is anonymised after 180 days; the GHL contact stays." };
const REASON: Record<Exclude<Decision, "approve">, { title: string; label: string; placeholder: string; confirm: string; tone: "brand" | "danger" }> = {
  request_changes: { title: "Request changes", label: "What should the applicant correct?", placeholder: "Say what is missing or unclear, so the applicant knows what to send again.", confirm: "Request changes", tone: "brand" },
  reject: { title: "Put application on hold", label: "Reason for the hold", placeholder: "Why this application is on hold.", confirm: "Put on hold", tone: "danger" },
};

/** What a closer sees where the decision buttons are (plan 0053). */
export const READ_ONLY_NOTE = "Read only. The approver decides; the reason appears here.";
/** What an admin who is not the Player Approver sees on a pending submission. */
export const APPROVER_ONLY_NOTE = "Player Approver only. You can still review details and verify payments.";

type SummaryDetail = Pick<Detail, "id" | "applicantName" | "groups" | "reference" | "submittedAt" | "submittedBy" | "linked" | "status" | "statusLabel">;

/**
 * Issue #543: the details row of the summary card: the Registration ID (`FXP-` and 8 hex characters), the pathway from the submission's program, when and by whom it was
 * submitted, and the player's email (`mailto:`) and WhatsApp number (`tel:`). Only what the page already has: no position, age or passport.
 */
export function summaryDetails(detail: SummaryDetail): RecordField[] {
  const contact = playerContact(detail.groups), pathway = programPathway(detail.groups);
  return [
    { label: "Registration ID", value: detail.reference, icon: "tag", figure: true },
    { label: "Pathway", value: pathway, icon: "map-pin" },
    { label: "Submitted", icon: "calendar", value: <span><Figure>{submittedText(detail.submittedAt)}</Figure>{detail.submittedBy ? <> by {detail.submittedBy.name}</> : " via the public form"}{detail.linked && <><br /><span className="muted">Linked to a GHL contact</span></>}</span> },
    { label: "Email", icon: "mail", value: contact.email ? <a href={`mailto:${contact.email}`}>{contact.email}</a> : "" },
    { label: "WhatsApp", icon: "whatsapp", value: contact.whatsapp ? <a href={`tel:${contact.whatsapp.replace(/[^\d+]/g, "")}`}><Figure>{contact.whatsapp}</Figure></a> : "" },
  ];
}

/**
 * Issue #543 (decision 1): the one muted line under the summary instead of decision buttons. A closer: "Read only" (plan 0053). Another admin on a pending submission: "Player
 * Approver only", with the approvers' names. A decided submission: the day it was decided. The approver on a pending one: nothing, the buttons say it.
 */
export function decisionNote({ status, readOnly, canDecide, decidedAt, approvers }: { status: ApprovalStatus; readOnly: boolean; canDecide: boolean; decidedAt: string | null; approvers?: readonly PlayerApprover[] }): string {
  if (readOnly) return READ_ONLY_NOTE;
  const ready = (approvers ?? []).filter(user => user.ready).map(user => user.name), named = ready.length ? ` Approver: ${ready.join(", ")}.` : "";
  if (status === "pending_review") return canDecide ? "" : `${APPROVER_ONLY_NOTE}${named}`;
  return decidedAt && status !== "awaiting_payment" ? `Decided on ${longDay(decidedAt)}.` : "";
}

/**
 * Issue #543 (decision 6): the ⋯ menu, only actions that exist today. Put on hold for the approver on a pending submission, Send payment link when the summary already shows the
 * decision buttons (otherwise it is a button of its own), then Open player detail and Copy registration ID for everyone.
 */
export function summaryMenu({ decide, link, onHold, onLink, onOpen, onCopy }: { decide: boolean; link: { label: string } | null; onHold: () => void; onLink: () => void; onOpen: () => void; onCopy: () => void }): ActionMenuEntry[] {
  const first: ActionMenuEntry[] = [
    ...(decide ? [{ label: "Put on hold", icon: "pause" as const, tone: "danger" as const, onSelect: onHold }] : []),
    ...(decide && link ? [{ label: link.label, icon: "paper-plane" as const, onSelect: onLink }] : []),
  ];
  return [...first, ...(first.length ? [{ divider: true as const }] : []), { label: "Open player detail", icon: "user" as const, onSelect: onOpen }, { label: "Copy registration ID", icon: "copy" as const, onSelect: onCopy }];
}

/**
 * The approver's buttons on a pending submission (plan 0105, issue #543): Request changes, then Approve. A closer (plan 0053), another admin or a decided submission gets none.
 * Put on hold is in the ⋯ menu (`summaryMenu`).
 */
export function DecisionControls({ pending, canDecide, readOnly, onDecide }: { pending: boolean; canDecide: boolean; readOnly: boolean; onDecide: (decision: Decision) => void }) {
  if (readOnly || !pending || !canDecide) return null;
  return <>
    <Button type="button" variant="secondary" icon="arrow-u-turn-left" onClick={() => onDecide("request_changes")}>Request changes</Button>
    <Button type="button" icon="check-circle" onClick={() => onDecide("approve")}>Approve</Button>
  </>;
}

/**
 * Issue #543: the summary card of the review page (`RecordSummary`): initials, the applicant's name as the h1 (the email when there is no name), the status badge, the pathway
 * chip, the actions, the note and the details row. `progress` is the pathway chip, left out for a closer (their view has no payment-link state, so it would stall).
 */
export function ApprovalSummary({ detail, progress, actions, sticky, actionsNotice, note, children }: { detail: SummaryDetail; progress?: ReactNode; actions?: ReactNode; sticky?: boolean; actionsNotice?: ReactNode; note?: string; children?: ReactNode }) {
  const contact = playerContact(detail.groups);
  return (
    <RecordSummary title={detail.applicantName || contact.email || "Player"} stickyActions={sticky}
      badge={<StatusBadge tone={APPROVAL_TONE[detail.status]} icon={detail.status === "approved" ? "check-circle" : undefined}>{detail.statusLabel}</StatusBadge>}
      aside={progress} actions={actions} actionsNotice={actionsNotice} note={note} details={summaryDetails(detail)}>
      {children}
    </RecordSummary>
  );
}

/**
 * One submission (issue #543, one column): the summary card with the decisions and its notices, the Application card, the Payments card with Verify and the payment-link line,
 * and the Activity history. Approve, Request changes and Put on hold keep their dialogs; a result shows under the summary's actions.
 */
export function PlayerApprovalDetail({ id }: { id: string }) {
  const focusRevision = usePageFocus();
  const [detail, setDetail] = useState<Detail | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState(""), [reload, setReload] = useState(0), [linkNotice, setLinkNotice] = useState<{ text: string; link?: string } | null>(null);
  const router = useRouter(), [copied, setCopied] = useState<"done" | "failed" | null>(null);
  const [dialog, setDialog] = useState<Decision | null>(null), [receiptOpen, setReceiptOpen] = useState(false), [actionError, setActionError] = useState(""), [notice, setNotice] = useState("");
  // The Payments section reports every load here, so the approve dialog shows the figures the approver can see (and has just verified).
  const [payments, setPayments] = useState<PaymentsDetail | null>(null);
  // A stale view is kept apart from load errors: reloading the submission must not wipe the message.
  const [stale, setStale] = useState("");
  const action = useBusyAction();
  // Issue #898: `reloaded()` loads the submission again and resolves once the answer is in, so a button stays off until the new state is drawn. Leaving the page resolves it too.
  const waiting = useRef<(() => void)[]>([]);
  const loaded = useCallback(() => { for (const resolve of waiting.current.splice(0)) resolve(); }, []);
  const reloaded = () => new Promise<void>(resolve => { waiting.current.push(resolve); setReload(value => value + 1); });
  useEffect(() => loaded, [loaded]);
  const paymentLink = usePaymentLink({ id, endpoint: "/api/approvals", playerName: detail?.applicantName ?? "", resend: !!detail?.paymentLink.latest, initialUrl: detail?.paymentLink.latest?.paymentUrl ?? "",
    onSent: reloaded, onNotice: next => { setLinkNotice(next); setNotice(""); setStale(""); } });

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
      } finally { if (!controller.signal.aborted) { setLoading(false); loaded(); } }
    })();
    return () => controller.abort();
  }, [id, reload, focusRevision, loaded]);

  function closeDialog() { setDialog(null); setActionError(""); }
  const decide = (decision: Decision, reason?: string) => action.run(async () => {
    if (!detail) return;
    setActionError(""); setNotice(""); setStale(""); setCopied(null);
    try {
      const response = await fetch(`/api/approvals/${encodeURIComponent(id)}/decision`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ decision, reason, version: detail.version, ...(decision === "approve" ? { paymentCheck: true } : {}) }),
      });
      if (!response.ok) {
        const message = await failureMessage(response, "The decision could not be recorded.");
        // A stale view or a decision made elsewhere: close the dialog and show the current state.
        if (response.status === 409) { await reloaded(); closeDialog(); setLinkNotice(null); setStale(message); }
        else setActionError(message);
        return;
      }
      // The dialog stays busy until the new state is drawn. The sidebar count of pending submissions comes from the layout.
      await Promise.all([reloaded(), router.refreshed()]);
      setDialog(null); setLinkNotice(null); setNotice(DONE[decision]);
    } catch {
      setActionError("The decision could not be recorded. Try again.");
    }
  });
  async function copyReference(reference: string) {
    try { await navigator.clipboard.writeText(reference); setCopied("done"); } catch { setCopied("failed"); }
  }

  if (loading && !detail) return <p className="muted" role="status">Loading submission…</p>;
  if (!detail) return <div className="admin-grid"><Alert tone="error" title="Submission not loaded">{error || "Try again in a moment."}</Alert></div>;

  const pending = detail.status === "pending_review", awaiting = detail.status === "awaiting_payment", receiptUrl = `/api/approvals/${encodeURIComponent(id)}/receipt`;
  const activity = approvalActivity({ decisions: detail.decisions, payments, readOnly: detail.readOnly });
  const hasLink = detail.paymentLink.latest !== null && !detail.readOnly;
  const decides = pending && detail.canDecide && !detail.readOnly, canSend = detail.paymentLink.canSend && !detail.readOnly;
  const menu = summaryMenu({ decide: decides, link: canSend ? paymentLink : null, onHold: () => setDialog("reject"), onLink: paymentLink.start,
    onOpen: () => router.push(`/closers/${encodeURIComponent(detail.id)}`), onCopy: () => void copyReference(detail.reference) });
  const approverStatus = !detail.readOnly && detail.approvers ? playerApproverStatus(detail.approvers) : null;
  const latest = detail.paymentLink.latest;
  return (
    <div className="admin-grid approval-detail">
      <ApprovalSummary detail={detail} sticky={decides || canSend}
        // A closer's read-only view has no payment-link state, so the steps would stall on Payment link; closers see them on their own player page.
        progress={detail.readOnly ? undefined : <PathwayChip progress={journeyProgress({ status: detail.status, link: latest?.state ?? null, cv: detail.cvStatus, ...(detail.cvRevisionBy ? { cvRevisionBy: detail.cvRevisionBy } : {}), video: detail.videoStatus })} />}
        actions={<>
          <DecisionControls pending={pending} canDecide={detail.canDecide} readOnly={detail.readOnly} onDecide={setDialog} />
          {canSend && !decides && <Button type="button" variant={awaiting ? "primary" : "secondary"} icon={paymentLink.icon} onClick={paymentLink.start}>{paymentLink.label}</Button>}
          <ActionMenu label="More actions" items={menu} />
        </>}
        actionsNotice={(linkNotice || stale || notice || copied) ? <>
          {copied && <Alert tone={copied === "done" ? "success" : "error"}>{copied === "done" ? `Registration ID ${detail.reference} copied.` : "Could not copy the registration ID."}</Alert>}
          {linkNotice && <Alert tone="success">{linkNotice.text}{linkNotice.link && <> Local link: <a className="link" href={linkNotice.link}>{linkNotice.link}</a></>}</Alert>}
          {stale && <Alert tone="error">{stale}</Alert>}
          {notice && <Alert tone="success">{notice}</Alert>}
        </> : undefined}
        note={decisionNote({ status: detail.status, readOnly: detail.readOnly, canDecide: detail.canDecide, decidedAt: detail.decidedAt, approvers: detail.approvers })}>
        {detail.repeats.length > 0 && (
          <Alert tone="info" title="Repeat submissions">This email has sent {detail.repeats.length === 1 ? "another submission" : `${detail.repeats.length} other submissions`}: {detail.repeats.map((item, index) => <span key={item.id}>{index > 0 && ", "}<Figure>{item.reference}</Figure> ({approvalStatusLabel(item.status)})</span>)}. Each one is kept separately.</Alert>
        )}
        {pending && detail.parentEmailMissing && <Alert tone="warning" title="No Parent Email field in GHL">The parent's email stays in the portal only.</Alert>}
        {awaiting && !detail.readOnly && <Alert tone="info" title="Waiting for payment receipt">Send the payment link. Decisions open once the receipt is in.</Alert>}
        {awaiting && detail.readOnly && <Alert tone="info" title="Waiting for payment receipt">To send the payment link, open the player in <NavLink className="link" href={`/closers/${encodeURIComponent(detail.id)}`}>My Players</NavLink>.</Alert>}
        {/* A missing or not-ready approver is worth a notice; a working one is named in the note. */}
        {approverStatus && approverStatus.tone !== "success" && <Alert tone={approverStatus.tone}>{approverStatus.message}</Alert>}
        {error && <Alert tone="error">{error}</Alert>}
      </ApprovalSummary>
      <Card className="approval-application">
        <CardHeader title="Application" badge={<StatusBadge tone="neutral" icon="user">Player submission</StatusBadge>} />
        <FactGrid columns={3} aria-label="Application" fields={applicationFields(detail.groups)} />
        <section className="approval-receipt" aria-label="Payment receipt">
          <h3>Payment receipt</h3>
          {!detail.hasReceipt && <EmptyState>{awaiting ? "No receipt yet. The player uploads it from the payment link." : "No receipt uploaded."}</EmptyState>}
          {detail.hasReceipt && !detail.canViewReceipt && <p className="muted">A receipt is on file. Admins can open it.</p>}
          {detail.receipt && detail.canViewReceipt && (
            <FileThumbnail key={receiptUrl} src={receiptUrl} type={detail.receipt.type}
              label={`Payment receipt for ${detail.applicantName}`} title={`${receiptTypeLabel(detail.receipt.type)} receipt`}
              description={formatBytes(detail.receipt.size)} actionLabel="Open receipt" onOpen={() => setReceiptOpen(true)} />
          )}
        </section>
      </Card>
      <PaymentsCard id={detail.id} variant="review" onLoaded={setPayments}
        footer={latest && hasLink ? <p className="muted payments-card__link">Payment link: {PAYMENT_LINK_STATE_LABEL[latest.state]}{latest.sentAt ? <> · sent <Figure>{submittedText(latest.sentAt)}</Figure></> : ""}{latest.state === "sent" ? <> · expires <Figure>{submittedText(latest.expiresAt)}</Figure></> : ""}{latest.paymentUrl ? " · includes a Pay now link" : ""}</p> : undefined} />
      <Card className="approval-activity">
        {/* The count waits for the Payments section: its events join the decisions once it has loaded. */}
        <CardHeader title="Activity history" count={payments ? activity.length : "…"} />
        {!payments && <p className="muted">Payment activity appears once the Payments section has loaded.</p>}
        {(payments || activity.length > 0) && <DecisionHistory variant="flat" items={activity} emptyText="No activity yet." />}
      </Card>
      {paymentLink.dialog}
      {receiptOpen && detail.receipt && <FileViewerModal src={receiptUrl} type={detail.receipt.type} label={`Payment receipt for ${detail.applicantName}`} title="Payment receipt"
        description={`${receiptTypeLabel(detail.receipt.type)} receipt, ${formatBytes(detail.receipt.size)}`} onClose={() => setReceiptOpen(false)} />}
      {dialog === "approve" && <ApproveDialog name={detail.applicantName} parentEmailMissing={detail.parentEmailMissing} payments={payments} busy={action.busy} error={actionError} onApprove={() => void decide("approve")} onClose={closeDialog} />}
      {(dialog === "request_changes" || dialog === "reject") && <ReasonModal open title={REASON[dialog].title} tone={REASON[dialog].tone} label={REASON[dialog].label}
        placeholder={REASON[dialog].placeholder} maxLength={REASON_MAX} confirmLabel={REASON[dialog].confirm} busy={action.busy} error={actionError}
        description={`${DECISION_LABEL[dialog]} for ${detail.applicantName}. The reason is kept in the activity history.`}
        onSubmit={reason => void decide(dialog, reason)} onClose={closeDialog} />}
    </div>
  );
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
          ? <Item size="sm" variant="outline" icon="receipt" title="Amount" description={<Figure>{money(summary.reportedMinor)}</Figure>} />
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
