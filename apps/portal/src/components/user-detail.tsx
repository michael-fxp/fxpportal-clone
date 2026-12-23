"use client";
import { useEffect, useState } from "react";
import { Alert, Badge, Button, ButtonGroup, ButtonGroupItem, Card, FormField, Input, Select, SelectionDropdown, Switch, useConfirm } from "@fxp/design-system";
import type { ConfirmOptions } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { allHubOptions, HUB_KEYS, hubOptions, MANAGED_ROLES, roleLabels, STAFF_HUBS } from "@/lib/hubs";
import type { HubKey, Role } from "@/lib/hubs";
import { GhlUserSetting } from "./ghl-user-setting";

type AuditEvent = { id: string; action: string; created_at: string; actor_name?: string | null; actor_email?: string | null };
type User = { id: string; name: string; email: string; role: Role; status: string; hubs: HubKey[]; isPlayerApprover: boolean; isFundsReviewer?: boolean; canSetFundsReviewer?: boolean; isFundsApprover?: boolean; canSetFundsApprover?: boolean; isVatReviewer?: boolean; canSetVatReviewer?: boolean; whatsapp?: string; ghlUserId: string | null; audit?: AuditEvent[] };
const JSON_HEADERS = { "content-type": "application/json" };
const said = (...parts: string[]) => parts.filter(Boolean).join(" ");
/** Issue #691: what Disable user asks, from the status list and from the button. `approverNote` is the extra sentence for an account that holds Player Approver. */
const disableAsk = (approverNote: string): ConfirmOptions => ({ title: "Disable this account and revoke its sessions?", body: approverNote || undefined, confirmLabel: "Disable user", tone: "danger" });

/** What shows until the account has loaded: "Loading user…" or the reason it could not be loaded. */
export function UserDetailPending({ message }: { message: string }) {
  return <>
    {message ? <Alert tone="error">{message}</Alert> : <p>Loading user…</p>}
  </>;
}

export function UserDetail({ id }: { id: string }) {
  const [u, setU] = useState<User>(), [message, setMessage] = useState(""), [busy, setBusy] = useState(false), askConfirm = useConfirm();
  async function load() {
    const r = await fetch(`/api/users/${id}`);
    if (r.ok) setU(await r.json()); else setMessage("Could not load this account.");
  }
  useEffect(() => { void load(); }, [id]);
  if (!u) return <UserDetailPending message={message} />;

  async function update(values: object, confirmation?: ConfirmOptions) {
    if (confirmation && !await askConfirm(confirmation)) return;
    setBusy(true);
    const r = await fetch(`/api/users/${id}`, { method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify(values) });
    if (r.ok) { setU(await r.json()); setMessage("Changes saved."); } else setMessage(await failureMessage(r, "Could not save changes."));
    setBusy(false);
  }
  async function setApprover(enabled: boolean) {
    if (!await askConfirm(enabled
      ? { title: "Make this admin a Player Approver?", body: "They can approve, reject and request changes in Approvals straight away.", confirmLabel: "Make Player Approver" }
      : { title: "Remove Player Approver from this admin?", body: "They will no longer be able to record decisions in Approvals.", confirmLabel: "Remove Player Approver", tone: "danger" })) return;
    setBusy(true);
    const r = await fetch(`/api/users/${id}/player-approver`, { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify({ enabled }) });
    if (r.ok) { setU(await r.json()); setMessage(enabled ? "Changes saved. This admin can now record Approvals decisions." : "Changes saved. This admin can no longer record Approvals decisions."); }
    else setMessage(await failureMessage(r, "Could not update the Player Approver setting."));
    setBusy(false);
  }
  async function setFundsReviewer(enabled: boolean) {
    if (!await askConfirm(enabled
      ? { title: "Make this admin a funds reviewer?", body: "They can tick Funds received, check proofs and export evidence.", confirmLabel: "Make funds reviewer" }
      : { title: "Remove the funds reviewer permission from this admin?", confirmLabel: "Remove funds reviewer", tone: "danger" })) return;
    setBusy(true);
    const r = await fetch(`/api/users/${id}/funds-reviewer`, { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify({ enabled }) });
    if (r.ok) { await load(); setMessage("Changes saved."); } else setMessage(await failureMessage(r, "Could not update the funds reviewer setting."));
    setBusy(false);
  }
  // Issue #344: the funds approver (Jaden), granted by the approver to another funds reviewer.
  async function setFundsApprover(enabled: boolean) {
    if (!await askConfirm(enabled
      ? { title: "Make this funds reviewer the funds approver?", body: "They can change the tolerance and auto convert, override short payments, record refund or credit and adjust the amount due.", confirmLabel: "Make funds approver" }
      : { title: "Remove the funds approver permission from this admin?", confirmLabel: "Remove funds approver", tone: "danger" })) return;
    setBusy(true);
    const r = await fetch(`/api/users/${id}/funds-approver`, { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify({ enabled }) });
    if (r.ok) { await load(); setMessage("Changes saved."); } else setMessage(await failureMessage(r, "Could not update the funds approver setting."));
    setBusy(false);
  }
  async function setVatReviewer(enabled: boolean) {
    if (!await askConfirm(enabled
      ? { title: "Make this admin a VAT reviewer?", body: "They tick VAT or No VAT on Potential VAT offers.", confirmLabel: "Make VAT reviewer" }
      : { title: "Remove the VAT reviewer permission from this admin?", confirmLabel: "Remove VAT reviewer", tone: "danger" })) return;
    setBusy(true);
    const r = await fetch(`/api/users/${id}/vat-reviewer`, { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify({ enabled }) });
    if (r.ok) { await load(); setMessage("Changes saved."); } else setMessage(await failureMessage(r, "Could not update the VAT reviewer setting."));
    setBusy(false);
  }
  async function invite(action: "resend" | "revoke") {
    if (action === "revoke" && !await askConfirm({ title: "Revoke this pending invitation and disable the account?", confirmLabel: "Revoke invitation", tone: "danger" })) return;
    setBusy(true);
    const r = await fetch(`/api/users/${id}/invitation`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ action }) });
    setMessage(r.ok ? (action === "resend" ? "Invitation resent." : "Invitation revoked.") : await failureMessage(r, "Could not update invitation."));
    if (r.ok) await load();
    setBusy(false);
  }
  async function revoke() {
    if (!await askConfirm({ title: "Revoke all sessions for this user?", confirmLabel: "Revoke sessions", tone: "danger" })) return;
    setBusy(true);
    const r = await fetch(`/api/users/${id}/sessions`, { method: "DELETE" });
    setMessage(r.ok ? "Sessions revoked." : "Could not revoke sessions.");
    setBusy(false);
  }
  const admin = u.role === "admin", locked = admin || u.role === "closer";
  // A player's, parent's or partner's role is fixed (issue #268 adds partner): those logins are made by their own flows, never picked here.
  const fixedRole = u.role === "player" || u.role === "parent" || u.role === "partner";
  const approverNote = u.isPlayerApprover ? "Its Player Approver setting will also be removed." : "";

  return (
    <>
    <div className="detail-grid">
      <Card>
        <div className="fxp-stack">
          <h1 className="sr-only">{u.name}</h1>
          <FormField label="Display name"><Input defaultValue={u.name} onBlur={e => e.target.value !== u.name && void update({ name: e.target.value })} /></FormField>
          <FormField label="Login email" help="Changing this address does not send an email automatically."><Input type="email" defaultValue={u.email} onBlur={e => e.target.value !== u.email && void update({ email: e.target.value })} /></FormField>
          {(u.role === "closer" || admin) && (
            // Issue #181: the closer's WhatsApp button on their players' contacts card.
            <FormField label="WhatsApp number" markOptional help="International format, such as +44 7700 900123. Shown to this person's players on their contacts card. Empty: their button goes to FXP Support.">
              <Input type="tel" inputMode="tel" autoComplete="off" defaultValue={u.whatsapp ?? ""} onBlur={e => e.target.value.trim() !== (u.whatsapp ?? "") && void update({ whatsapp: e.target.value })} />
            </FormField>
          )}
          <FormField label="Role">
            <Select value={u.role} disabled={busy || fixedRole} onChange={e => void update({ role: e.target.value }, { title: "Change this user’s role?", body: said("Their sessions will be revoked.", approverNote), confirmLabel: "Change role" })}>{(fixedRole ? [u.role] : MANAGED_ROLES).map(x => <option key={x} value={x}>{roleLabels[x]}</option>)}</Select>
          </FormField>
          {admin && (
            <div className="approver-setting">
              <div>
                <strong>Player Approver</strong>
                <p className="muted">Grants Approve, Put on hold and Request Changes in Approvals. Only an active admin can hold it, and it is removed if the account stops being an active admin.</p>
                {u.status !== "active" && <p className="muted">Activate this account before designating a Player Approver.</p>}
              </div>
              <Switch label="Player Approver" checked={u.isPlayerApprover} disabled={busy || u.status !== "active"} onChange={value => void setApprover(value)} />
            </div>
          )}
          {admin && (
            <div className="approver-setting">
              <div>
                <strong>Funds reviewer</strong>
                <p className="muted">Head of Ops and Lore only. Grants Funds received, proof checks, payment records, split approvals, payment settings and evidence exports for the new payment flow.</p>
                {!u.canSetFundsReviewer && <p className="muted">Only another funds reviewer can change this. Nobody can change their own permission.</p>}
              </div>
              <Switch label="Funds reviewer" checked={u.isFundsReviewer === true} disabled={busy || u.status !== "active" || !u.canSetFundsReviewer} onChange={value => void setFundsReviewer(value)} />
            </div>
          )}
          {admin && (
            <div className="approver-setting">
              <div>
                <strong>Funds approver</strong>
                <p className="muted">Jaden only. On top of funds review: changes the tolerance and auto convert, overrides a short payment, records refund or credit for an overpayment and adjusts the amount due.</p>
                {!u.canSetFundsApprover && <p className="muted">Only the funds approver can change this, for a funds reviewer. Nobody can change their own permission.</p>}
              </div>
              <Switch label="Funds approver" checked={u.isFundsApprover === true} disabled={busy || u.status !== "active" || !u.canSetFundsApprover || (u.isFundsReviewer !== true && u.isFundsApprover !== true)} onChange={value => void setFundsApprover(value)} />
            </div>
          )}
          {admin && (
            <div className="approver-setting">
              <div>
                <strong>VAT reviewer</strong>
                <p className="muted">Ticks VAT or No VAT on Potential VAT offers in Approvals. The price never changes; the invoice shows the VAT split or not.</p>
                {!u.canSetVatReviewer && <p className="muted">Only a funds reviewer can change this. Nobody can change their own permission.</p>}
              </div>
              <Switch label="VAT reviewer" checked={u.isVatReviewer === true} disabled={busy || u.status !== "active" || !u.canSetVatReviewer} onChange={value => void setVatReviewer(value)} />
            </div>
          )}
          <SelectionDropdown label="Workspace access" multiple maxSelections={locked ? HUB_KEYS.length : STAFF_HUBS.length} options={locked ? allHubOptions : hubOptions} disabled={locked || busy}
            value={u.hubs} help={admin ? "Admins have every workspace." : u.role === "closer" ? "Closers always have the Closers workspace." : "Changing workspace access signs the user out."}
            onChange={value => void update({ hubs: value as HubKey[] }, { title: "Change this user’s workspace access?", body: "Their sessions will be revoked.", confirmLabel: "Change access" })} />
          <GhlUserSetting user={u} onSaved={setU} />
          <FormField label="Status">
            <Select value={u.status} disabled={busy} onChange={e => void update({ status: e.target.value }, e.target.value === "disabled" ? disableAsk(approverNote) : { title: "Change this account status?", confirmLabel: "Change status" })}>{["invited", "active", "disabled"].map(x => <option key={x}>{x}</option>)}</Select>
          </FormField>
          <div className="actions">
            {/* Plan 0105: the safe account actions share one ButtonGroup; the destructive ones stay separate red buttons. */}
            <ButtonGroup label="Account actions">
              <ButtonGroupItem disabled={busy} onClick={() => void revoke()}>Revoke sessions</ButtonGroupItem>
              {u.status === "invited" && <ButtonGroupItem disabled={busy} onClick={() => void invite("resend")}>Resend invitation</ButtonGroupItem>}
            </ButtonGroup>
            {u.status === "invited" && <Button variant="destructive" disabled={busy} onClick={() => void invite("revoke")}>Revoke invitation</Button>}
            <Button variant="destructive" disabled={busy || u.status === "disabled"} onClick={() => void update({ status: "disabled" }, disableAsk(approverNote))}>Disable account</Button>
          </div>
          {message && <Alert tone={message.includes("saved") || message.includes("revoked") || message.includes("resent") ? "info" : "error"}>{message}</Alert>}
        </div>
      </Card>
      <Card>
        <h2>Account state</h2>
        <p><Badge muted={u.status !== "active"}>{u.status}</Badge></p>
        <h2>Recent audit events</h2>
        {u.audit?.length ? <ol className="audit-list">{u.audit.map(event => <li key={event.id}><strong>{event.action}</strong><br /><span className="muted">{new Date(event.created_at).toLocaleString()} · {event.actor_name || event.actor_email || "System"}</span></li>)}</ol> : <p className="muted">No audit events yet.</p>}
      </Card>
    </div>
    </>
  );
}
