"use client";
import { useEffect, useState, type ReactNode } from "react";
import { NavLink } from "./nav-link";
import { Alert, Button, ButtonGroup, ButtonGroupItem, Card, CardHeader, CardNotices, ConfirmModal, DataTable, DatePicker, Divider, FactGrid, Figure, FormField, Input, Item, ItemGroup, Modal, ModalFooter, ReasonModal, ReceiptSlip, ReviewSections, StatusBadge, TextareaField } from "@fxp/design-system";
import type { ReceiptLine, StatusTone } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { longDay } from "@/lib/dates";
import { MAX_INSTALLMENTS, NOTE_MAX, dayText as day, formatMinor, minorToDecimal, parseMinor } from "@/lib/payments";
import type { PaymentRowView, PaymentState, PaymentStatus, PaymentsDetail } from "@/lib/payments";
import { usePageFocus } from "@/hooks/use-page-focus";

const STATUS_TONE: Record<PaymentStatus, StatusTone> = { Unverified: "neutral", "Partially Paid": "warning", "Fully Paid": "success", Overdue: "danger" };
const STATE: Record<PaymentState, { tone: StatusTone; label: string }> = { provisional: { tone: "warning", label: "Provisional" }, verified: { tone: "success", label: "Verified" }, reversed: { tone: "neutral", label: "Reversed" } };
const KIND = { payment: "Payment", verification: "Verification", reversal: "Reversal", price_change: "Price corrected" } as const;
const HEADERS = ["Date paid", "Entry", "Amount", "Note", "Status", "Entered by", "Actions"];
const dash = <span className="muted">—</span>;
/** The date something was recorded, in the viewer's zone (the Activity history shows the same moment with its time). */
const recordedDay = (iso: string) => longDay(iso);
const UPLOAD_LINE = "Player paid by payment link, receipt uploaded";

/**
 * The lines of the receipt (plan 0079), oldest first: one per payment with its verification as the status, one red line for a reversal however many entries it posted, the price
 * corrections, and the receipt uploads. A correction's reversal of the old price is not a line. An upload that posted money is its payment line, with Verify. Any other upload is a line with no amount: it needs verification until
 * all reported money is verified. With no `onVerify` the receipt is read only: no Verify button and no hint to add an amount.
 */
function receiptLines(detail: PaymentsDetail, id: string, onVerify?: (row: PaymentRowView) => void): ReceiptLine[] {
  const { summary, can } = detail, money = (minor: number) => formatMinor(minor, detail.currency);
  const lines: (ReceiptLine & { at: string })[] = detail.entries.flatMap(row => {
    const common = { id: row.entryId, at: row.createdAt, note: row.note || undefined };
    if (row.kind === "price_change") return [{ ...common, date: recordedDay(row.createdAt), entry: "Price correction", amount: `${money(row.previousMinor ?? 0)} to ${money(row.amountMinor)}` }];
    if (row.kind === "reversal") return row.reverses === "payment" ? [{ ...common, date: recordedDay(row.createdAt), entry: "Reversal", amount: money(row.amountMinor), amountTone: "debit" as const }] : [];
    if (row.kind !== "payment") return [];
    return [{
      ...common, date: row.paidOn ? day(row.paidOn) : recordedDay(row.createdAt), entry: row.source === "form" ? "Amount paid on the form" : row.source === "link" ? UPLOAD_LINE : "Payment", amount: money(row.amountMinor), amountTone: row.state === "reversed" ? "void" as const : "credit" as const,
      status: <StatusBadge tone={STATE[row.state].tone}>{STATE[row.state].label}</StatusBadge>,
      action: onVerify && row.canVerify ? <Button size="small" variant="secondary" onClick={() => onVerify(row)} icon="check-circle">Verify</Button> : undefined,
    }];
  });
  const allVerified = summary.verifiedMinor > 0 && summary.provisionalMinor === 0;
  const uploads = detail.uploads.filter(upload => !upload.entered);
  uploads.forEach((upload, index) => lines.push({
    id: `upload-${index}`, at: upload.at, date: recordedDay(upload.at), entry: UPLOAD_LINE,
    status: <StatusBadge tone={allVerified ? "success" : "warning"}>{allVerified ? "Verified" : "Needs verification"}</StatusBadge>,
    hint: onVerify && can.admin && can.add === "yes" && summary.reportedMinor === 0 && index === uploads.length - 1 ? <>No amount reported. <NavLink className="link" href={`/closers/${encodeURIComponent(id)}`}>Add it on the player's page</NavLink></> : undefined,
  }));
  return lines.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

type Dialog = { type: "add" } | { type: "propose" } | { type: "approve" } | { type: "price" } | { type: "verify" | "reverse"; row: PaymentRowView };

/** A POST to the payments API: an empty string on success, else a message to show. */
async function send(path: string, payload: unknown, fallback: string): Promise<string> {
  try {
    const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    return response.ok ? "" : await failureMessage(response, fallback);
  } catch { return fallback; }
}

/**
 * The Payments card of Closer > Player Detail (plan 0037): the figures from the ledger, the payment history, the installment schedule and the actions each viewer may take.
 * Everything shown comes from the API, which decides what the viewer may do; the buttons only reflect that. Amounts typed here are unverified until an admin verifies them.
 * The `review` variant is the Payments section of an Approvals review page (plan 0039): the same figures and the Verify action, but nothing that changes what the
 * closer reported (no Add payment, Reverse or schedule changes). `onLoaded` hands the page every freshly loaded detail, so the approve dialog shows the same figures.
 * A closer opening their own submission in Approvals (plan 0053) sees the figures and the history only: Verify and Edit price are admin-only in the API too. An admin also gets Edit price (both variants) while the application is pending or has changes requested (plan 0049). `initial` is a detail to show before the first
 * load finishes (the markup tests render with it; the page does not pass it). Issue #543 (Approval Details redesign): the `review` variant has the payment status badge in its header,
 * Total price, Verified and Remaining as three figures, the receipt, then one line with the provisional amount and the next due payment; `footer` (the payment-link line) follows it. Since plan 0079 the `review` and `view` variants show Payment history as a receipt (`ReceiptSlip`) with monospace figures, and `full` keeps the table. The `view` variant (Player Detail > Payments, plan 0068) is read only: the figures, the history and the schedule, no button at all.
 */
export function PaymentsCard({ id, variant = "full", onLoaded, initial, footer }: { id: string; variant?: "full" | "review" | "view"; onLoaded?: (detail: PaymentsDetail) => void; initial?: PaymentsDetail; /** Under the figures of the `review` variant: the payment-link line (issue #543). */ footer?: ReactNode }) {
  const focusRevision = usePageFocus();
  const [detail, setDetail] = useState<PaymentsDetail | null>(initial ?? null), [loading, setLoading] = useState(!initial), [error, setError] = useState(""), [reload, setReload] = useState(0);
  const [dialog, setDialog] = useState<Dialog | null>(null), [busy, setBusy] = useState(false), [actionError, setActionError] = useState(""), [notice, setNotice] = useState("");
  const base = `/api/closers/players/${encodeURIComponent(id)}`, review = variant === "review", view = variant === "view", receipt = review || view;

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      setLoading(true); setError("");
      try {
        const response = await fetch(`${base}/payments`, { signal: controller.signal });
        if (!response.ok) throw new Error(await failureMessage(response, "Payments could not be loaded."));
        const result = await response.json() as PaymentsDetail;
        if (!controller.signal.aborted) { setDetail(result); onLoaded?.(result); }
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Payments could not be loaded.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [base, reload, focusRevision]);

  const close = () => { if (!busy) { setDialog(null); setActionError(""); } };
  /** Runs a write, then reloads the figures. On failure the dialog stays open with the message. */
  async function act(path: string, payload: unknown, fallback: string, done: string) {
    setBusy(true); setActionError("");
    const message = await send(`${base}${path}`, payload, fallback);
    setBusy(false);
    if (message) { setActionError(message); return; }
    setDialog(null); setNotice(done); setReload(value => value + 1);
  }

  if (loading && !detail) return <Card><h2 className="section-title">Payments</h2><p className="muted" role="status">Loading payments…</p></Card>;
  if (!detail) return <Card><h2 className="section-title">Payments</h2><Alert tone="error" title="Payments not loaded">{error || "Try again in a moment."}</Alert><p><Button variant="secondary" size="small" onClick={() => setReload(value => value + 1)}>Try again</Button></p></Card>;

  const { summary, can } = detail, money = (minor: number) => formatMinor(minor, detail.currency);
  const nextDue = detail.nextDue, next = nextDue ? (receipt ? <><Figure>{money(nextDue.amountMinor)}</Figure> on <Figure>{day(nextDue.dueDate)}</Figure></> : `${money(nextDue.amountMinor)} on ${day(nextDue.dueDate)}`) : detail.schedule.pending ? "Schedule awaiting approval" : "None scheduled";
  const showSchedule = detail.plan === "split" || detail.plan === "custom" || detail.schedule.items.length > 0 || detail.schedule.pending !== null;
  const reverseLabel = detail.can.admin ? "Reverse" : "Remove";
  // The pages with the receipt show figures in the monospace style; `full` keeps its markup.
  const figure = (content: ReactNode) => (receipt ? <Figure>{content}</Figure> : content);
  return (
    <Card>
      <CardHeader title="Payments" badge={review ? <StatusBadge tone={STATUS_TONE[detail.status]} icon={detail.status === "Fully Paid" ? "check-circle" : detail.status === "Overdue" ? "warning" : undefined}>{detail.status}</StatusBadge> : undefined}>
        {!review && !view && can.add !== "no" && <Button onClick={() => { setNotice(""); setDialog({ type: "add" }); }} disabled={can.add === "covered"} icon="plus">Add payment</Button>}
        {!review && !view && can.propose && <Button variant="secondary" onClick={() => { setNotice(""); setDialog({ type: "propose" }); }} icon="calendar">Propose schedule</Button>}
        {!view && can.editPrice && <Button variant="secondary" onClick={() => { setNotice(""); setDialog({ type: "price" }); }} icon="edit">Edit price</Button>}
      </CardHeader>
      {(review || (!view && can.add === "covered") || notice || error || summary.priceMinor === 0) && <CardNotices>
        {review && <p className="muted">{can.admin ? "Verify each Provisional payment against the actual payment, not only the receipt. The amount paid on a new registration's form already counts as verified." : "A Provisional payment stays provisional until an admin verifies it against the actual payment. The amount paid on a new registration's form already counts as verified."}</p>}
        {!review && !view && can.add === "covered" && <p className="muted">Reported payments cover the price and wait for verification</p>}
        {notice && <Alert tone="success">{notice}</Alert>}
        {error && <Alert tone="error">{error}</Alert>}
        {summary.priceMinor === 0 && <Alert tone="warning" title="No price set">Payments can't be recorded without a price and currency.</Alert>}
      </CardNotices>}
      {review && <FactGrid variant="stats" aria-label="Payment summary" fields={[
        { label: "Total price", value: summary.priceMinor ? money(summary.priceMinor) : "", figure: true },
        { label: "Verified", value: money(summary.verifiedMinor), figure: true },
        { label: "Remaining", value: money(summary.remainingMinor), figure: true },
      ]} />}
      {receipt && <ReceiptSlip title="Payment history" emptyText="No payments recorded yet."
        lines={receiptLines(detail, id, view ? undefined : row => { setNotice(""); setDialog({ type: "verify", row }); })}
        total={{ label: "Remaining balance", value: money(summary.remainingMinor), note: summary.provisionalMinor > 0 && summary.remainingMinor > 0 ? <><Figure>{money(summary.unreportedMinor)}</Figure> once reported payments are verified</> : undefined }} />}
      {/* Plan 0088: the Summary has no box of its own. On the player page a dashed line, like the receipt total's, separates it from the receipt; the closer page is flat with no line (PR #98). Issue #543: the review page has the three figures above the receipt and one line under it instead. */}
      {review && <p className="payments-card__due muted">Provisional {figure(money(summary.provisionalMinor))}{summary.provisionalMinor > 0 && <> <StatusBadge tone="warning">Provisional</StatusBadge></>} · Next due: {next}</p>}
      {review && footer}
      {view && <Divider />}
      {!review && <ReviewSections variant="flat" sections={[{ title: "Summary", rows: [
        { label: "Total price", value: summary.priceMinor ? money(summary.priceMinor) : "", figure: receipt },
        { label: "Verified", value: money(summary.verifiedMinor), figure: receipt },
        { label: "Provisional", value: <>{figure(money(summary.provisionalMinor))}{summary.provisionalMinor > 0 && <> <StatusBadge tone="warning">Provisional</StatusBadge></>}</> },
        { label: "Remaining balance", value: <>{figure(money(summary.remainingMinor))}{summary.provisionalMinor > 0 && summary.remainingMinor > 0 && <span className="muted"><br />{figure(money(summary.unreportedMinor))} once reported payments are verified</span>}</> },
        { label: "Payment status", value: <StatusBadge tone={STATUS_TONE[detail.status]} icon={detail.status === "Fully Paid" ? "check-circle" : detail.status === "Overdue" ? "warning" : undefined}>{detail.status}</StatusBadge> },
        { label: "Next payment due", value: next },
      ] }]} />}
      {!receipt && <>
      <h3>Payment history</h3>
      <DataTable>
        <thead><tr>{HEADERS.map(header => <th key={header} scope="col">{header}</th>)}</tr></thead>
        <tbody>
          {detail.entries.length === 0 && <tr><td colSpan={HEADERS.length} className="muted">No payments recorded yet.</td></tr>}
          {detail.entries.map(row => (
            <tr key={row.entryId}>
              <td>{row.paidOn ? day(row.paidOn) : <span className="muted">{day(row.createdAt)}</span>}</td>
              <td>{KIND[row.kind]}</td>
              <td>{row.kind === "price_change" && row.previousMinor !== undefined ? <>{money(row.previousMinor)} to {money(row.amountMinor)}</> : money(row.amountMinor)}</td>
              <td>{row.note || dash}</td>
              <td>{row.kind === "price_change" ? dash : <StatusBadge tone={STATE[row.state].tone}>{STATE[row.state].label}</StatusBadge>}</td>
              <td>{row.enteredBy}</td>
              <td>{(row.canVerify || row.canReverse) && <ButtonGroup label="Payment actions" size="sm">
                {row.canVerify && <ButtonGroupItem onClick={() => { setNotice(""); setDialog({ type: "verify", row }); }} icon="check-circle">Verify</ButtonGroupItem>}
                {row.canReverse && <ButtonGroupItem onClick={() => { setNotice(""); setDialog({ type: "reverse", row }); }} icon={detail.can.admin ? "renew" : "x-circle"}>{reverseLabel}</ButtonGroupItem>}
              </ButtonGroup>}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          {([["Reported", summary.reportedMinor], ["Verified", summary.verifiedMinor], ["Remaining", summary.remainingMinor]] as const).map(([label, minor]) => (
            <tr key={label}><th scope="row" colSpan={2}>{label}</th><td colSpan={HEADERS.length - 2}><strong>{money(minor)}</strong></td></tr>
          ))}
        </tfoot>
      </DataTable>
      </>}
      {showSchedule && <>
        <h3>Installment schedule</h3>
        <p className="muted">{detail.schedule.items.length ? <>Up-front payment {figure(money(detail.schedule.upfrontMinor))}. The rest follows the schedule.</> : detail.schedule.pending ? "No approved schedule yet." : detail.plan === "split" ? "The second payment is scheduled 28 days after the first payment is recorded." : "No schedule yet."}</p>
        {detail.schedule.items.length > 0 && <DataTable>
          <thead><tr>{["Due date", "Amount", "Status"].map(header => <th key={header} scope="col">{header}</th>)}</tr></thead>
          <tbody>{detail.schedule.items.map(item => (
            <tr key={item.seq}><td>{figure(day(item.dueDate))}</td><td>{figure(money(item.amountMinor))}</td>
              <td><StatusBadge tone={item.covered ? "success" : item.overdue ? "danger" : "neutral"}>{item.covered ? "Covered" : item.overdue ? "Overdue" : "Not yet due"}</StatusBadge></td></tr>
          ))}</tbody>
        </DataTable>}
        {detail.schedule.pending && <>
          <Item variant="outline" tone="info" icon="info" title="Proposed schedule awaiting approval" description="It changes nothing until an admin approves it."
            actions={!review && !view && can.approve ? <Button size="small" onClick={() => { setNotice(""); setDialog({ type: "approve" }); }}>Approve schedule</Button> : undefined} />
          <DataTable>
            <thead><tr>{["Due date", "Amount", "Status"].map(header => <th key={header} scope="col">{header}</th>)}</tr></thead>
            <tbody>{detail.schedule.pending.installments.map(item => <tr key={item.seq}><td>{figure(day(item.dueDate))}</td><td>{figure(money(item.amountMinor))}</td><td><StatusBadge tone="info">Awaiting approval</StatusBadge></td></tr>)}</tbody>
          </DataTable>
        </>}
      </>}

      {dialog?.type === "add" && <AddPaymentDialog detail={detail} busy={busy} error={actionError} onClose={close}
        onSave={payload => act("/payments", payload, "The payment could not be saved. Try again.", "Payment saved. It is unverified until an admin verifies it.")} />}
      {dialog?.type === "verify" && <ConfirmModal open title="Verify payment" tone="success" confirmLabel="Verify" busy={busy} error={actionError} onClose={close}
        description="Confirm that this money has arrived. Verified payments reduce the remaining balance."
        onConfirm={() => act(`/payments/${encodeURIComponent(dialog.row.entryId)}/verify`, {}, "The payment could not be verified. Try again.", "Payment verified.")}>
        <ItemGroup aria-label="What verifying does">
          <Item size="sm" variant="outline" icon="receipt" title={figure(money(dialog.row.amountMinor))} description={<>{dialog.row.paidOn ? figure(day(dialog.row.paidOn)) : "No date"} · entered by {dialog.row.enteredBy}</>} />
          <Item size="sm" variant="muted" icon="info" title="Only an admin can undo it" description="A verified payment can be reversed by an admin, with a reason. It cannot be edited." />
        </ItemGroup>
      </ConfirmModal>}
      {dialog?.type === "reverse" && <ReasonModal open title={`${reverseLabel} payment`} tone="danger" label="Reason" placeholder="Why is this payment being removed?" maxLength={NOTE_MAX} confirmLabel={reverseLabel}
        busy={busy} error={actionError} onClose={close}
        description={`${money(dialog.row.amountMinor)}${dialog.row.state === "verified" ? " is verified. Its verification is reversed with it." : " has not been verified."} The history keeps both lines.`}
        onSubmit={reason => act(`/payments/${encodeURIComponent(dialog.row.entryId)}/reverse`, { reason }, "The payment could not be removed. Try again.", "Payment reversed.")} />}
      {dialog?.type === "approve" && detail.schedule.pending && <ConfirmModal open title="Approve schedule" tone="success" confirmLabel="Approve" busy={busy} error={actionError} onClose={close}
        description="Once approved, this schedule decides the due dates and whether the payment is overdue."
        onConfirm={() => act("/schedule/approve", { revision: detail.schedule.pending!.revision }, "The schedule could not be approved. Try again.", "Schedule approved.")}>
        <ItemGroup aria-label="Proposed installments">
          {detail.schedule.pending.installments.map(item => <Item key={item.seq} size="sm" variant="outline" icon="calendar" title={money(item.amountMinor)} description={`Due ${day(item.dueDate)}`} />)}
        </ItemGroup>
      </ConfirmModal>}
      {dialog?.type === "price" && <EditPriceDialog detail={detail} figure={figure} busy={busy} error={actionError} onClose={close}
        onSave={payload => act("/payments/price", payload, "The price could not be saved. Try again.", `Price changed to ${formatMinor(parseMinor(payload.amount) ?? 0, detail.currency)}. The old price stays in the payment history.`)} />}
      {dialog?.type === "propose" && <ProposeDialog detail={detail} busy={busy} error={actionError} onClose={close}
        onSave={payload => act("/schedule", payload, "The schedule could not be saved. Try again.", "Schedule proposed. It counts once an admin approves it.")} />}
    </Card>
  );
}

/** Amount, date and note of a new payment. The amount is capped at the price minus what is already reported. */
function AddPaymentDialog({ detail, busy, error, onClose, onSave }: { detail: PaymentsDetail; busy: boolean; error: string; onClose: () => void; onSave: (payload: Record<string, string>) => void }) {
  const [amount, setAmount] = useState(""), [paidOn, setPaidOn] = useState(detail.today), [note, setNote] = useState(""), [problem, setProblem] = useState("");
  const max = detail.can.maxMinor, limit = formatMinor(max, detail.currency);
  function submit() {
    const minor = parseMinor(amount);
    if (minor === undefined) return setProblem("Enter the amount as a number above zero with up to two decimals.");
    if (minor > max) return setProblem(`Enter at most ${limit}: the price minus the payments already reported.`);
    if (!paidOn || paidOn > detail.today) return setProblem("Enter the date the player paid. It cannot be in the future.");
    setProblem("");
    onSave({ amount: minorToDecimal(minor), paidOn, note: note.trim(), currency: detail.currency });
  }
  return (
    <Modal open onClose={() => { if (!busy) onClose(); }} title="Add payment" description="This entry is unverified until an admin verifies it. It does not reduce the remaining balance yet.">
      <form className="fxp-stack" noValidate onSubmit={event => { event.preventDefault(); if (!busy) submit(); }}>
        <FormField label="Amount" help={`In ${detail.currency}, up to ${limit}.`}><Input inputMode="decimal" autoComplete="off" value={amount} disabled={busy} onChange={event => setAmount(event.target.value)} /></FormField>
        {/* Issue #365: DD/MM/YYYY in every locale (the design-system date picker); the value stays YYYY-MM-DD. */}
        <FormField label="Date paid"><DatePicker name="paidOn" max={detail.today} value={paidOn} disabled={busy} placeholder="Pick the date" onChange={setPaidOn} /></FormField>
        <FormField label="Receipt or reference note"><TextareaField bare rows={3} maxLength={NOTE_MAX} value={note} disabled={busy} onChange={event => setNote(event.target.value)} /></FormField>
        {(problem || error) && <Alert tone="error">{problem || error}</Alert>}
        <ModalFooter>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>Save payment</Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

/** The new total program price and the reason for it (plan 0049). It cannot go below the payments already reported; the old price stays in the history. */
export function EditPriceDialog({ detail, figure = content => content, busy, error, onClose, onSave }: { detail: PaymentsDetail; figure?: (content: ReactNode) => ReactNode; busy: boolean; error: string; onClose: () => void; onSave: (payload: { amount: string; reason: string }) => void }) {
  const [amount, setAmount] = useState(""), [reason, setReason] = useState(""), [problem, setProblem] = useState("");
  const { priceMinor, reportedMinor } = detail.summary, money = (minor: number) => formatMinor(minor, detail.currency);
  function submit() {
    const minor = parseMinor(amount);
    if (minor === undefined) return setProblem("Enter the price as a number above zero with up to two decimals.");
    if (minor === priceMinor) return setProblem(`The price is already ${money(priceMinor)}.`);
    if (minor < reportedMinor) return setProblem(`The price cannot be below the payments already reported (${money(reportedMinor)}).`);
    if (!reason.trim()) return setProblem("Give a reason.");
    setProblem("");
    onSave({ amount: minorToDecimal(minor), reason: reason.trim() });
  }
  return (
    <Modal open onClose={() => { if (!busy) onClose(); }} title="Edit price" description="The old price stays in the payment history with your reason. What the closer entered is not changed.">
      <form className="fxp-stack" noValidate onSubmit={event => { event.preventDefault(); if (!busy) submit(); }}>
        <ItemGroup aria-label="Current price">
          <Item size="sm" variant="outline" icon="tag" title={figure(money(priceMinor))} description={reportedMinor > 0 ? <>Current total program price. {figure(money(reportedMinor))} is reported as paid.</> : "Current total program price"} />
        </ItemGroup>
        <FormField label="New price" required help={reportedMinor > 0 ? `In ${detail.currency}, at least ${money(reportedMinor)}.` : `In ${detail.currency}.`}><Input inputMode="decimal" autoComplete="off" value={amount} disabled={busy} onChange={event => setAmount(event.target.value)} /></FormField>
        <FormField label="Reason" required><TextareaField bare rows={3} maxLength={NOTE_MAX} placeholder="Why is the price being changed?" value={reason} disabled={busy} onChange={event => setReason(event.target.value)} /></FormField>
        {(problem || error) && <Alert tone="error">{problem || error}</Alert>}
        <ModalFooter>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>Save price</Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

type Row = { dueDate: string; amount: string };
/** A Custom schedule as 1 to 12 rows of amount and due date. Saving proposes a new revision; an admin approves it. */
function ProposeDialog({ detail, busy, error, onClose, onSave }: { detail: PaymentsDetail; busy: boolean; error: string; onClose: () => void; onSave: (payload: { installments: Row[] }) => void }) {
  const current = detail.schedule.pending?.installments ?? detail.schedule.items;
  const [rows, setRows] = useState<Row[]>(current.length ? current.map(item => ({ dueDate: item.dueDate, amount: minorToDecimal(item.amountMinor) })) : [{ dueDate: "", amount: "" }]);
  const [problem, setProblem] = useState("");
  const change = (index: number, patch: Partial<Row>) => setRows(list => list.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  function submit() {
    const minors = rows.map(row => parseMinor(row.amount));
    if (minors.some(minor => minor === undefined) || rows.some(row => !row.dueDate)) return setProblem("Enter an amount and a due date for every installment.");
    if (minors.reduce<number>((sum, minor) => sum + (minor ?? 0), 0) > detail.summary.priceMinor) return setProblem(`The installments add up to more than the price (${formatMinor(detail.summary.priceMinor, detail.currency)}).`);
    setProblem("");
    onSave({ installments: rows.map((row, index) => ({ dueDate: row.dueDate, amount: minorToDecimal(minors[index]!) })) });
  }
  return (
    <Modal open size="lg" onClose={() => { if (!busy) onClose(); }} title="Propose schedule" description={`The payments after the up-front one, in ${detail.currency}. An admin has to approve the schedule before it counts.`}>
      <form className="fxp-stack" noValidate onSubmit={event => { event.preventDefault(); if (!busy) submit(); }}>
        {rows.map((row, index) => (
          <div className="fxp-row" key={index}>
            <FormField label={`Installment ${index + 1} amount`}><Input inputMode="decimal" autoComplete="off" value={row.amount} disabled={busy} onChange={event => change(index, { amount: event.target.value })} /></FormField>
            <FormField label={`Installment ${index + 1} due date`}><DatePicker name={`installment-${index + 1}-due`} value={row.dueDate} disabled={busy} placeholder="Pick the date" onChange={dueDate => change(index, { dueDate })} /></FormField>
            {rows.length > 1 && <Button type="button" variant="clear" size="small" disabled={busy} onClick={() => setRows(list => list.filter((_, at) => at !== index))}>Remove</Button>}
          </div>
        ))}
        <div><Button type="button" variant="secondary" size="small" disabled={busy || rows.length >= MAX_INSTALLMENTS} onClick={() => setRows(list => [...list, { dueDate: "", amount: "" }])} icon="plus">Add installment</Button></div>
        {(problem || error) && <Alert tone="error">{problem || error}</Alert>}
        <ModalFooter>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>Propose schedule</Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
