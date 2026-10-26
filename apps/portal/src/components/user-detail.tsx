"use client";
import { useEffect, useState } from "react";
import { Alert, Badge, Button, Card, FormField, Input, Select, SelectionDropdown, Switch } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { closerDashboardAccess, hubOptions, roleLabels, ROLES, STAFF_HUB_KEYS, STAFF_HUBS } from "@/lib/hubs";
import type { HubKey, Role } from "@/lib/hubs";

type AuditEvent = { id: string; action: string; created_at: string; actor_name?: string | null; actor_email?: string | null };
type User = { id: string; name: string; email: string; role: Role; status: string; hubs: HubKey[]; isPlayerApprover: boolean; audit?: AuditEvent[] };
const JSON_HEADERS = { "content-type": "application/json" };

export function UserDetail({ id }: { id: string }) {
  const [u, setU] = useState<User>(), [message, setMessage] = useState(""), [busy, setBusy] = useState(false);
  async function load() {
    const r = await fetch(`/api/users/${id}`);
    if (r.ok) setU(await r.json()); else setMessage("Could not load this account.");
  }
  useEffect(() => { void load(); }, [id]);
  if (!u) return <p>Loading user…</p>;

  async function update(values: object, confirmation?: string) {
    if (confirmation && !window.confirm(confirmation)) return;
    setBusy(true);
    const r = await fetch(`/api/users/${id}`, { method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify(values) });
    if (r.ok) { setU(await r.json()); setMessage("Changes saved."); } else setMessage(await failureMessage(r, "Could not save changes."));
    setBusy(false);
  }
  async function setApprover(enabled: boolean) {
    const question = enabled
      ? "Make this admin a Player Approver? They can approve, reject and request changes in Player Approvals straight away."
      : "Remove Player Approver from this admin? They will no longer be able to record decisions in Player Approvals.";
    if (!window.confirm(question)) return;
    setBusy(true);
    const r = await fetch(`/api/users/${id}/player-approver`, { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify({ enabled }) });
    if (r.ok) { setU(await r.json()); setMessage(enabled ? "Changes saved. This admin can now record Player Approvals decisions." : "Changes saved. This admin can no longer record Player Approvals decisions."); }
    else setMessage(await failureMessage(r, "Could not update the Player Approver setting."));
    setBusy(false);
  }
  async function invite(action: "resend" | "revoke") {
    if (action === "revoke" && !window.confirm("Revoke this pending invitation and disable the account?")) return;
    setBusy(true);
    const r = await fetch(`/api/users/${id}/invitation`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ action }) });
    setMessage(r.ok ? (action === "resend" ? "Invitation resent." : "Invitation revoked.") : await failureMessage(r, "Could not update invitation."));
    if (r.ok) await load();
    setBusy(false);
  }
  async function revoke() {
    if (!window.confirm("Revoke all sessions for this user?")) return;
    setBusy(true);
    const r = await fetch(`/api/users/${id}/sessions`, { method: "DELETE" });
    setMessage(r.ok ? "Sessions revoked." : "Could not revoke sessions.");
    setBusy(false);
  }
  const admin = u.role === "admin";
  const approverNote = u.isPlayerApprover ? " Its Player Approver setting will also be removed." : "";

  return (
    <div className="detail-grid">
      <Card>
        <div className="fxp-stack">
          <h1>{u.name}</h1>
          <FormField label="Display name"><Input defaultValue={u.name} onBlur={e => e.target.value !== u.name && void update({ name: e.target.value })} /></FormField>
          <FormField label="Login email" help="Changing this address does not send an email automatically."><Input type="email" defaultValue={u.email} onBlur={e => e.target.value !== u.email && void update({ email: e.target.value })} /></FormField>
          <FormField label="Role">
            <Select value={u.role} disabled={busy} onChange={e => void update({ role: e.target.value }, `Change this user’s role? Their sessions will be revoked.${approverNote}`)}>{ROLES.map(x => <option key={x} value={x}>{roleLabels[x]}</option>)}</Select>
          </FormField>
          {admin && (
            <div className="approver-setting">
              <div>
                <strong>Player Approver</strong>
                <p className="muted">Grants Approve, Reject and Request Changes in Player Approvals. Only an active admin can hold it, and it is removed if the account stops being an active admin.</p>
                {u.status !== "active" && <p className="muted">Activate this account before designating a Player Approver.</p>}
              </div>
              <Switch label="Player Approver" checked={u.isPlayerApprover} disabled={busy || u.status !== "active"} onChange={value => void setApprover(value)} />
            </div>
          )}
          {u.role === "closer" ? <p className="muted">Closers do not use hubs.</p> : <SelectionDropdown label="Hub access" multiple maxSelections={STAFF_HUBS.length} options={hubOptions} disabled={admin || busy}
            value={admin ? [...STAFF_HUB_KEYS] : u.hubs} help={admin ? "Admins have every hub." : "Changing hub access signs the user out."}
            onChange={value => void update({ hubs: value as HubKey[] }, "Change this user’s hub access? Their sessions will be revoked.")} />}
          <p className="muted" data-closer-dashboard>Closer Dashboard: {closerDashboardAccess(u.role)}.</p>
          <FormField label="Status">
            <Select value={u.status} disabled={busy} onChange={e => void update({ status: e.target.value }, e.target.value === "disabled" ? `Disable this account and revoke its sessions?${approverNote}` : "Change this account status?")}>{["invited", "active", "disabled"].map(x => <option key={x}>{x}</option>)}</Select>
          </FormField>
          <div className="actions">
            <Button variant="secondary" disabled={busy} onClick={() => void revoke()}>Revoke sessions</Button>
            {u.status === "invited" && <>
              <Button variant="secondary" disabled={busy} onClick={() => void invite("resend")}>Resend invitation</Button>
              <Button variant="danger" disabled={busy} onClick={() => void invite("revoke")}>Revoke invitation</Button>
            </>}
            <Button variant="danger" disabled={busy || u.status === "disabled"} onClick={() => void update({ status: "disabled" }, `Disable this account and revoke its sessions?${approverNote}`)}>Disable account</Button>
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
  );
}
