"use client";
import { useState } from "react";
import { Alert, Button, FormField, Input, ModalFooter, PasswordField, PasswordForm } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { DEFAULT_STAFF_HUB_KEYS } from "@/lib/hubs";
import type { HubKey, Role } from "@/lib/hubs";
import { RoleHubFields } from "./role-hub-fields";

/**
 * Invite form. It shows the default password the new account starts with (read only, with copy) and keeps showing it after the account is created,
 * so the admin can pass it on. Pass `onInvited` / `onCancel` when it is shown in a modal: `onInvited` runs when the admin closes the result with Done.
 */
export function InviteForm({ defaultPassword, onInvited, onCancel }: { defaultPassword: string; onInvited?: (name: string) => void; onCancel?: () => void }) {
  const [role, setRole] = useState<Role>("staff"), [hubs, setHubs] = useState<HubKey[]>([...DEFAULT_STAFF_HUB_KEYS]);
  const [message, setMessage] = useState(""), [busy, setBusy] = useState(false), [created, setCreated] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (role === "staff" && !hubs.length) { setMessage("Select at least one workspace for staff."); return; }
    const f = new FormData(event.currentTarget);
    setBusy(true); setMessage("");
    try {
      const res = await fetch("/api/users", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: f.get("name"), email: f.get("email"), role, hubs: role === "staff" ? hubs : undefined }) });
      if (!res.ok) { setMessage(await failureMessage(res, "Could not invite account.")); return; }
      setCreated(String(f.get("name")));
    } catch { setMessage("Could not invite account."); }
    finally { setBusy(false); }
  }

  const passwordField = <PasswordField label="Default password" value={defaultPassword} readOnly defaultVisible copyable autoComplete="off" />;
  if (created) return (
    <div className="fxp-stack">
      <Alert tone="info">Account created for {created}. They sign in with their email and this default password, and must choose their own at first sign-in.</Alert>
      {passwordField}
      <ModalFooter>
        {onInvited ? <Button type="button" onClick={() => onInvited(created)}>Done</Button> : <Button type="button" onClick={() => { setCreated(null); setRole("staff"); setHubs([...DEFAULT_STAFF_HUB_KEYS]); }}>Invite another</Button>}
      </ModalFooter>
    </div>
  );

  return (
    <PasswordForm className="fxp-stack" onSubmit={submit}>
      <FormField label="Display name"><Input name="name" required /></FormField>
      <FormField label="Account login email"><Input name="email" type="email" required /></FormField>
      <RoleHubFields role={role} onRoleChange={setRole} hubs={hubs} onHubsChange={setHubs} />
      {passwordField}
      {message && <Alert tone="error">{message}</Alert>}
      <ModalFooter>
        {onCancel && <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>}
        <Button type="submit" disabled={busy}>{busy ? "Inviting…" : "Invite account"}</Button>
      </ModalFooter>
    </PasswordForm>
  );
}
