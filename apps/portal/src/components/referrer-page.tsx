"use client";
import { useState, useTransition } from "react";
import type { ReactNode } from "react";
import { ActionMenu, ActionStack, Alert, Button, Card, Checkbox, ConfirmModal, DatePicker, EmptyState, FactStrip, FormField, Icon, Item, ItemGroup, MoneyInput, RecordDataTable, StatusBadge, Textarea } from "@fxp/design-system";
import { playerDate, playerDateTime } from "@/lib/dates";
import { euroText } from "@/lib/ghl-balance";
import { failureMessage } from "@/lib/http";
import { minorToDecimal, parseMinor } from "@/lib/payments";
import { KIND_LABEL, RECORDS_ONLY, SHARED_CONTACT_TEXT, windowChanges } from "@/lib/referral-admin";
import type { ReferralAction, ReferralChange, ReferrerBonus, ReferrerReferral, ReferrerView, Removal, ReferrerWindow } from "@/lib/referral-admin";
import { useRouter } from "@/lib/router";
import { NavLink } from "./nav-link";
import { PersonName, friendColumns } from "./referrals-page";

const REASON_MAX = 500;
/** What the open dialog is about. `at` is the row, section or change whose button opened it: the result shows there. */
type Ask = { at: string } & (
  | { kind: "cash"; applicationId: string; bonus: boolean; amountMinor: number; payee: string; paidTo: string[]; about: string }
  | { kind: "credit" }
  | { kind: "window"; window: ReferrerWindow }
  | { kind: "confirm"; row: ReferrerReferral; submissionId: string }
  | { kind: "remove"; row: ReferrerReferral; submissionId: string; removal: Removal }
  | { kind: "upgrade"; row: ReferrerReferral; submissionId: string; priceMinor: number | null }
  | { kind: "undo"; change: ReferralChange });
type Dialog = { title: string; description: string; confirmLabel: string; danger?: boolean; done: string; action: ReferralAction; body: object; /** The form is not ready to send. */ blocked?: boolean; fields?: ReactNode };
type Result = { at: string; tone: "success" | "error" | "warning"; title?: string; text: string };

const RemovalList = ({ title, items, none }: { title: string; items: string[]; none?: string }) => (items.length || none ? <div><strong>{title}</strong>{items.length ? <ul className="referral-removal">{items.map(item => <li key={item}>{item}</li>)}</ul> : <p>{none}</p>}</div> : null);

/**
 * Issue #797: one referrer. What is owed, each friend, the bonus and the free window with their actions, and who changed what. Every number comes from the server; after an action, also a refused one,
 * the page reads the state again. Each action asks first, with the person and the amount, and only records.
 */
export function ReferrerPage({ view, zone, today }: { view: ReferrerView; zone: string; /** The latest day it is anywhere, for the date of an upgrade. */ today: string }) {
  const router = useRouter(), [refreshing, startRefresh] = useTransition();
  return <ReferrerPageView view={view} zone={zone} today={today} refreshing={refreshing} onChanged={() => startRefresh(() => router.refresh())} />;
}

/** The page without the router (rendered alone in tests). */
export function ReferrerPageView({ view, zone, today, refreshing = false, onChanged }: { view: ReferrerView; zone: string; today: string; refreshing?: boolean; onChanged: () => void }) {
  const { referrer } = view, day = (iso: string) => playerDate(iso, zone);
  const [ask, setAsk] = useState<Ask | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(""), [result, setResult] = useState<Result | null>(null);
  const [amount, setAmount] = useState(""), [paidOn, setPaidOn] = useState(""), [full, setFull] = useState(false), [reason, setReason] = useState("");
  const open = (next: Ask, start = "") => { setAmount(start); setPaidOn(""); setFull(false); setReason(""); setError(""); setResult(null); setAsk(next); };
  const typed = parseMinor(amount);

  function dialogOf(asked: Ask): Dialog {
    if (asked.kind === "cash") return { title: `Mark ${euroText(asked.amountMinor)} as paid?`, description: `You paid ${euroText(asked.amountMinor)} in cash to ${asked.payee} for ${asked.about}. ${RECORDS_ONLY}`, confirmLabel: "Mark as paid", action: "cash_paid",
      body: { applicationId: asked.applicationId, amountMinor: asked.amountMinor, paidTo: asked.paidTo, ...(asked.bonus ? { bonus: true } : {}) }, done: `${euroText(asked.amountMinor)} to ${asked.payee} is marked as paid.` };
    if (asked.kind === "credit") {
      const tooMuch = typed !== undefined && typed > view.creditMinor;
      return { title: `Mark credit of ${referrer.name} as used?`, description: `You took this credit off an invoice of ${referrer.name}. The rest stays until it expires. ${RECORDS_ONLY}`, confirmLabel: typed && !tooMuch ? `Mark ${euroText(typed)} as used` : "Mark as used", action: "credit_used",
        body: { accountId: referrer.accountId, amountMinor: typed, creditMinor: view.creditMinor }, blocked: !typed || tooMuch, done: `${typed ? euroText(typed) : ""} of credit is marked as used.`,
        fields: <FormField label="Credit used" required error={tooMuch ? `${referrer.name} has ${euroText(view.creditMinor)} of credit.` : ""}><MoneyInput currency="EUR" value={amount} onChange={setAmount} min={0.01} max={view.creditMinor / 100} /></FormField> };
    }
    if (asked.kind === "window") {
      const { priceMinor, friends, applicationId } = asked.window, price = priceMinor ? `${referrer.name} pays ${euroText(priceMinor)} for it, the credit of these friends that they already used.` : `${referrer.name} pays €0 for it.`;
      return { title: `Mark the free window of ${referrer.name} as used?`, description: `${price} It takes the place of the credit of ${friends} ${friends === 1 ? "friend" : "friends"}. ${RECORDS_ONLY}`, confirmLabel: "Mark as used", action: "window_used", body: { applicationId, priceMinor }, done: "The free window is marked as used." };
    }
    if (asked.kind === "undo") return { title: "Undo this record?", description: `${asked.change.text} Undo it if it was recorded by mistake. The record stays in the history. ${RECORDS_ONLY}`, confirmLabel: "Undo", action: asked.change.undo!.action, done: "The record is undone.",
      body: asked.change.undo!.action === "undo" ? { useId: asked.change.undo!.useId } : { paymentId: asked.change.undo!.paymentId } };
    const { row } = asked, { friend, amountMinor } = row, worth = euroText(amountMinor ?? 0), pair = row.pair ? `${row.pair}. ` : "", payer = row.paidBy?.name ?? friend.name;
    if (asked.kind === "confirm") return { title: `Confirm the reward for ${friend.name}?`, description: `${pair}${SHARED_CONTACT_TEXT} Then ${referrer.name} earns ${worth} for this friend, and the friend can count towards the 5. ${RECORDS_ONLY}`, confirmLabel: "Confirm reward", action: "confirm", body: { applicationId: row.applicationId, submissionId: asked.submissionId }, done: `The reward for ${friend.name} is confirmed.` };
    if (asked.kind === "remove") return { title: `Remove the reward for ${friend.name}?`, danger: true, confirmLabel: "Remove reward", action: "remove", body: { applicationId: row.applicationId, submissionId: asked.submissionId, reason: reason.trim(), removal: asked.removal }, blocked: !reason.trim(), done: `The reward for ${friend.name} is removed.`,
      description: `${pair}${worth} for ${referrer.name}. The friend no longer counts towards the 5 and never earns a second reward. You cannot undo a removal. ${RECORDS_ONLY}`,
      fields: <><RemovalList title="This removal takes away" items={asked.removal.goes} none="Nothing: no amount is open for this friend." /><RemovalList title="This comes in its place" items={asked.removal.comes} /><RemovalList title="This changes" items={windowChanges(asked.removal.window, zone)} /><RemovalList title="This stays" items={asked.removal.stays} />
        <FormField label="Reason" required help={`Only admins see it. Up to ${REASON_MAX} characters.`}><Textarea name="reason" rows={3} maxLength={REASON_MAX} value={reason} onChange={event => setReason(event.target.value)} /></FormField></> };
    const { priceMinor } = asked, short = priceMinor !== null && typed !== undefined && typed < priceMinor;
    return { title: `Record the paid upgrade of ${payer}?`, description: `${pair}${payer} paid for the whole upgrade from One Window to Two Window. ${referrer.name} earns €50 more, once${row.actions.confirm ? ", when an admin confirms the reward" : ""}. The plan and its payments do not change. ${RECORDS_ONLY}`, confirmLabel: "Record upgrade", action: "upgrade_paid",
      body: { applicationId: row.applicationId, submissionId: asked.submissionId, amountMinor: typed, paidOn, ...(priceMinor === null ? { isFullAmount: full } : {}) }, blocked: !typed || short || !paidOn || (priceMinor === null && !full), done: `The paid upgrade of ${payer} is recorded.`,
      fields: <>
        <FormField label="Amount paid" required help={priceMinor === null ? undefined : `The upgrade costs ${euroText(priceMinor)}.`} error={short ? `Record it when all of ${euroText(priceMinor!)} is paid.` : ""}><MoneyInput currency="EUR" value={amount} onChange={setAmount} /></FormField>
        <FormField label="Date paid" required><DatePicker name="paidOn" value={paidOn} max={today} onChange={setPaidOn} /></FormField>
        {priceMinor === null && <Checkbox label="This is the full price of the upgrade" description="The portal does not know the upgrade price of this player." checked={full} onChange={event => setFull(event.target.checked)} />}
      </> };
  }
  const dialog = ask && dialogOf(ask);

  async function send() {
    if (!ask || !dialog) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/referrals", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: dialog.action, ...dialog.body }) });
      // Refused because the state is not the one on this page: close the dialog, say so and show the new state.
      if (response.status === 409 || response.status === 404) { setResult({ at: ask.at, tone: "error", title: "Nothing was recorded", text: await failureMessage(response, "These rewards changed. Check the new amounts and try again.") }); setAsk(null); onChanged(); return; }
      if (!response.ok) { setError(await failureMessage(response, "This could not be recorded. Try again.")); return; }
      const { changed } = await response.json() as { changed: boolean };
      setResult(changed ? { at: ask.at, tone: "success", text: dialog.done } : { at: ask.at, tone: "warning", title: "Nothing changed", text: "This was already done, so nothing was recorded again." });
      setAsk(null); onChanged();
    } catch { setError("We could not reach the server. Reload the page to see whether it was recorded."); }
    finally { setBusy(false); }
  }
  const notice = (at: string) => (result?.at === at ? <Alert tone={result.tone} title={result.title}>{result.text}</Alert> : null);
  const off = busy || refreshing;
  const payCash = (row: { applicationId: string }, at: string, amountMinor: number, payee: string, paidTo: string[], about: string, bonus = false) => (
    <Button type="button" size="small" disabled={off} onClick={() => open({ at, kind: "cash", applicationId: row.applicationId, bonus, amountMinor, payee, paidTo, about })}>Mark {euroText(amountMinor)} paid</Button>);

  const bonusItem = (bonus: ReferrerBonus) => {
    const at = `bonus:${bonus.applicationId}`;
    return <div key={at} className="fxp-stack">
      <Item icon="hand-coins" variant="outline" title={<>Bonus for 5 friends: {euroText(bonus.amountMinor)} <StatusBadge tone={bonus.status.tone}>{bonus.status.label}</StatusBadge></>}
        description={`${KIND_LABEL[bonus.kind]} for ${bonus.payee}. Earned on ${day(bonus.earnedAt)}.`} actions={bonus.kind === "cash" && bonus.openMinor > 0 ? payCash(bonus, at, bonus.openMinor, bonus.payee, bonus.cashTo, "the bonus for 5 friends", true) : undefined} />
      {notice(at)}
    </div>;
  };
  const windowItem = (window: ReferrerWindow) => {
    const at = `window:${window.applicationId}`;
    return <div key={at} className="fxp-stack">
      <Item icon="calendar" variant="outline" title={<>Free window for 5 friends <StatusBadge tone={window.status.tone}>{window.status.label}</StatusBadge></>}
        description={`Earned on ${day(window.earnedAt)}. ${window.state === "open" ? `Ends on ${day(window.expiresAt)}. ${window.priceMinor ? `Costs ${euroText(window.priceMinor)}, the credit they already used.` : "Costs €0."}` : window.state === "expired" ? `Ended on ${day(window.expiresAt)}.` : ""}`}
        actions={window.state === "open" ? <Button type="button" size="small" disabled={off} onClick={() => open({ at, kind: "window", window })}>Mark window used</Button> : undefined} />
      {notice(at)}
    </div>;
  };
  return (
    <div className="admin-grid">
      <NavLink href="/referrals" className="link"><Icon name="arrow-left" size={16} /> All referrals</NavLink>
      <h1>Referrals of {referrer.name}</h1>
      <p className="muted">{referrer.contactId ? <>Player page: <PersonName person={referrer} />. </> : null}{view.parent ? `Parent or guardian: ${view.parent}. ` : ""}{view.period ? `${view.period.paid} of 5 friends paid in the 90 days that end on ${day(view.period.endsAt)}.` : "No 90-day period is running."}</p>
      <Card>
        <h2 className="section-title">Now</h2>
        <div className="fxp-stack">
        <FactStrip aria-label="Totals" facts={[
          { label: "Cash to pay", value: euroText(view.cash.reduce((total, line) => total + line.openMinor, 0)), figure: true }, { label: "Credit to use", value: euroText(view.creditMinor), figure: true },
          { label: "Held", value: euroText(view.heldMinor), figure: true }, { label: "Earned in all", value: euroText(view.earnedMinor), figure: true },
        ]} />
        {view.cash.map(line => <p key={line.payee}>{euroText(line.openMinor)} is for {line.name}.</p>)}
        {(view.creditMinor > 0 || result?.at === "credit") && <ActionStack notice={notice("credit")}>
          {view.creditMinor > 0 && <Button type="button" disabled={off} onClick={() => open({ at: "credit", kind: "credit" }, minorToDecimal(view.creditMinor))}>Mark credit used</Button>}
        </ActionStack>}
        {(view.bonuses.length > 0 || view.windows.length > 0) && <ItemGroup aria-label="Bonuses">{view.bonuses.map(bonusItem)}{view.windows.map(windowItem)}</ItemGroup>}
        </div>
      </Card>
      <RecordDataTable<ReferrerReferral> label={`Friends of ${referrer.name}`} rows={view.referrals} rowKey={row => row.applicationId} recordNoun={["friend", "friends"]} stackOnMobile
        page={1} pages={1} total={view.referrals.length} pageSize={view.referrals.length} pageSizeOptions={[]} onPageSizeChange={() => undefined} columns={friendColumns<ReferrerReferral>(zone)}
        renderSubRow={row => { const shown = notice(`row:${row.applicationId}`); return shown || row.note ? <div className="fxp-stack">{row.note && <p className="referral-note">{row.note}</p>}{shown}</div> : null; }}
        rowActions={row => {
          const { actions } = row, at = `row:${row.applicationId}`, { upgrade, confirm, remove } = actions;
          const more = [
            ...(upgrade ? [{ label: "Record paid upgrade", disabled: off, onSelect: () => open({ at, kind: "upgrade", row, ...upgrade }, upgrade.priceMinor === null ? "" : minorToDecimal(upgrade.priceMinor)) }] : []),
            ...(remove ? [{ label: "Remove reward", disabled: off, onSelect: () => open({ at, kind: "remove", row, ...remove }) }] : []),
          ];
          return <div className="referral-actions">
            {actions.cashMinor > 0 && row.payee && payCash(row, at, actions.cashMinor, row.payee, actions.cashTo, row.pair ? `${row.friend.name} (${row.pair})` : row.friend.name)}
            {confirm && <Button type="button" size="small" disabled={off} onClick={() => open({ at, kind: "confirm", row, ...confirm })}>Confirm</Button>}
            {more.length > 0 && <ActionMenu label={`Actions for ${row.friend.name}`} items={more} />}
          </div>;
        }} />
      <Card>
        <h2 className="section-title">History</h2>
        {!view.changes.length ? <EmptyState>Nothing was changed yet.</EmptyState> : <ItemGroup aria-label="History">
          {view.changes.map(change => <div key={change.id} className="fxp-stack">
            <Item title={change.text} description={<>{change.by}, <time dateTime={change.at}>{playerDateTime(change.at, zone)}</time>{change.reason && <><br />Reason: {change.reason}</>}</>}
              actions={change.undo ? <Button type="button" size="small" variant="secondary" disabled={off} aria-label={`Undo: ${change.text}`} onClick={() => open({ at: `change:${change.id}`, kind: "undo", change })}>Undo</Button> : undefined} />
            {notice(`change:${change.id}`)}
          </div>)}
        </ItemGroup>}
      </Card>
      {dialog && <ConfirmModal open title={dialog.title} description={dialog.description} tone={dialog.danger ? "danger" : "brand"} confirmLabel={dialog.confirmLabel} busy={busy} confirmDisabled={dialog.blocked} error={error}
        onConfirm={() => void send()} onClose={() => setAsk(null)}>{dialog.fields}</ConfirmModal>}
    </div>
  );
}
