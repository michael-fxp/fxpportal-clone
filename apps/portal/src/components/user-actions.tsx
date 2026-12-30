"use client";
import { useState } from "react";
import { Alert, Button, FormField, Input, ModalFooter } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import type { HubKey, Role } from "@/lib/hubs";
import { RoleHubFields } from "./role-hub-fields";

export type UserRow = { id: string; name: string; email: string; role: Role; status: string; createdAt: string; hubs: HubKey[]; ghlUserId: string | null; ghlUserName?: string | null };
export type UserAction = "disable" | "revoke" | "reset-password" | "resend-invite";

async function request(url: string, init: RequestInit) {
  const res = await fetch(url, { ...init, headers: { "content-type": "application/json" } });
  return res.ok ? "" : failureMessage(res);
}

/** Edit name, email and role. Guardian details and the audit trail stay on the full profile page. */
export function EditUserForm({ user, onSaved, onCancel }: { user: UserRow; onSaved: (name: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(user.name), [email, setEmail] = useState(user.email), [role, setRole] = useState<Role>(user.role), [hubs, setHubs] = useState<HubKey[]>(user.hubs);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const body: Record<string, unknown> = {};
    if (name !== user.name) body.name = name;
    if (email !== user.email) body.email = email;
    if (role !== user.role) body.role = role;
    if (role === "staff" && (user.role !== "staff" || hubs.join() !== user.hubs.join())) {
      if (!hubs.length) { setError("Select at least one workspace for staff."); return; }
      body.hubs = hubs;
    }
    if (!Object.keys(body).length) { onCancel(); return; }
    setBusy(true); setError("");
    const failure = await request(`/api/users/${user.id}`, { method: "PATCH", body: JSON.stringify(body) });
    setBusy(false);
    if (failure) setError(failure); else onSaved(name);
  }
  return (
    <form className="fxp-stack" onSubmit={submit}>
      <FormField label="Display name"><Input value={name} onChange={e => setName(e.target.value)} required /></FormField>
      <FormField label="Login email" help="Changing this address does not send an email automatically."><Input type="email" value={email} onChange={e => setEmail(e.target.value)} required /></FormField>
      <RoleHubFields role={role} onRoleChange={setRole} hubs={hubs} onHubsChange={setHubs} />
      {(role !== user.role || (role === "staff" && hubs.join() !== user.hubs.join())) && <p className="muted">Changing the role or workspace access signs the user out of all sessions.</p>}
      {error && <Alert tone="error">{error}</Alert>}
      <ModalFooter>
        <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save changes"}</Button>
      </ModalFooter>
    </form>
  );
}

/** What each row action asks and calls. Invited accounts revoke the invitation; others revoke sessions. */
export function actionCopy(user: UserRow, action: UserAction) {
  if (action === "reset-password") return { title: "Reset to default password", body: `Reset the password for ${user.name} (${user.email})? They will be signed out everywhere and must choose a new password at next sign-in. Account status and access stay unchanged; disabled accounts and expired invitations remain blocked.`, confirm: "Reset password" };
  if (action === "resend-invite") return { title: "Resend invite", body: `Send ${user.name} a new activation link? Any earlier link stops working. The new one works until the place held date, or 30 days when no date is held.`, confirm: "Resend invite" };
  if (action === "disable") return { title: "Disable account", body: `${user.name} will be signed out and unable to sign in until the account is re-enabled.`, confirm: "Disable account" };
  if (user.status === "invited") return { title: "Revoke invitation", body: `The pending invitation for ${user.name} will be cancelled and the account disabled.`, confirm: "Revoke invitation" };
  return { title: "Revoke sessions", body: `${user.name} will be signed out everywhere and must sign in again.`, confirm: "Revoke sessions" };
}

export function ConfirmUserAction({ user, action, onDone, onCancel }: { user: UserRow; action: UserAction; onDone: (message: string) => void; onCancel: () => void }) {
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const copy = actionCopy(user, action);
  async function run() {
    setBusy(true); setError("");
    try {
      const failure = action === "resend-invite" ? await request(`/api/users/${user.id}/invitation`, { method: "POST", body: JSON.stringify({ action: "resend" }) })
        : action === "reset-password" ? await request(`/api/users/${user.id}/reset-password`, { method: "POST" })
        : action === "disable" ? await request(`/api/users/${user.id}`, { method: "PATCH", body: JSON.stringify({ status: "disabled" }) })
        : user.status === "invited" ? await request(`/api/users/${user.id}/invitation`, { method: "POST", body: JSON.stringify({ action: "revoke" }) })
        : await request(`/api/users/${user.id}/sessions`, { method: "DELETE" });
      if (failure) setError(failure); else onDone(`${copy.title} done for ${user.name}.`);
    } catch { setError("Unable to connect. Please try again."); }
    finally { setBusy(false); }
  }
  return (
    <div className="fxp-stack">
      {error && <Alert tone="error">{error}</Alert>}
      <ModalFooter>
        <Button type="button" variant="secondary" disabled={busy} onClick={onCancel}>Cancel</Button>
        <Button type="button" variant={action === "resend-invite" ? "primary" : "destructive"} disabled={busy} onClick={() => void run()}>{busy ? "Working…" : copy.confirm}</Button>
      </ModalFooter>
    </div>
  );
}
