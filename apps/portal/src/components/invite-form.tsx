"use client";
import { useEffect, useState } from "react";
import { Alert, Button, FormField, Input, ModalFooter, PasswordField, PasswordForm } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { DEFAULT_STAFF_HUB_KEYS } from "@/lib/hubs";
import type { HubKey, Role } from "@/lib/hubs";
import { RoleHubFields } from "./role-hub-fields";
import { useGeneratedPassword } from "./use-generated-password";

/**
 * Invite form. It holds the password generated for this one account (read only, masked until shown, with Regenerate and Copy) and keeps it after the account is created, so the admin can
 * pass it on (issue #900). Nothing shows it again after that. Pass `onInvited` / `onCancel` when it is shown in a modal: `onInvited` runs when the admin closes the result with Done.
 */
export function InviteForm({ onInvited, onCancel, onBusyChange }: { onInvited?: (name: string) => void; onCancel?: () => void; onBusyChange?: (busy: boolean) => void }) {
  const [role, setRole] = useState<Role>("staff"), [hubs, setHubs] = useState<HubKey[]>([...DEFAULT_STAFF_HUB_KEYS]);
  const [message, setMessage] = useState(""), [busy, setBusy] = useState(false), [created, setCreated] = useState<string | null>(null);
  const { password, regenerate, field } = useGeneratedPassword();
  // While the invite is sent the modal must not close: the account would be made with a password nobody saw.
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (role === "staff" && !hubs.length) { setMessage("Select at least one workspace for staff."); return; }
    const f = new FormData(event.currentTarget);
    setBusy(true); setMessage("");
    try {
      const res = await fetch("/api/users", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: f.get("name"), email: f.get("email"), role, hubs: role === "staff" ? hubs : undefined, password }) });
      if (!res.ok) { setMessage(await failureMessage(res, "Could not invite account.")); return; }
      setCreated(String(f.get("name")));
    } catch { setMessage("Could not invite account."); }
    finally { setBusy(false); }
  }

  if (created) return (
    <div className="fxp-stack">
      <Alert tone="success" title={`Account created for ${created}`}>They sign in with this password and choose their own at first sign-in.</Alert>
      <PasswordField {...field} />
      <ModalFooter>
        {onInvited ? <Button type="button" onClick={() => onInvited(created)}>Done</Button> : <Button type="button" onClick={() => { setCreated(null); setRole("staff"); setHubs([...DEFAULT_STAFF_HUB_KEYS]); regenerate(); }}>Invite another</Button>}
      </ModalFooter>
    </div>
  );

  return (
    <PasswordForm className="fxp-stack" onSubmit={submit}>
      <FormField label="Display name"><Input name="name" required /></FormField>
      <FormField label="Account login email"><Input name="email" type="email" required /></FormField>
      <RoleHubFields role={role} onRoleChange={setRole} hubs={hubs} onHubsChange={setHubs} />
      <PasswordField {...field} onRegenerate={regenerate} regenerateDisabled={busy} />
      <ModalFooter>
        {onCancel && <Button type="button" variant="secondary" disabled={busy} onClick={onCancel}>Cancel</Button>}
        <Button type="submit" disabled={busy || !password}>{busy ? "Inviting…" : "Invite account"}</Button>
      </ModalFooter>
      {message && <Alert tone="error">{message}</Alert>}
    </PasswordForm>
  );
}
