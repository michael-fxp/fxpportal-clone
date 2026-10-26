"use client";
import { useState } from "react";
import { Alert, Button, FormField, Input, ModalFooter } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { STAFF_HUB_KEYS } from "@/lib/hubs";
import type { HubKey, Role } from "@/lib/hubs";
import { RoleHubFields } from "./role-hub-fields";

/** Invite form. Pass `onInvited` / `onCancel` when it is shown in a modal. */
export function InviteForm({ onInvited, onCancel }: { onInvited?: (name: string) => void; onCancel?: () => void }) {
  const [role, setRole] = useState<Role>("staff"), [hubs, setHubs] = useState<HubKey[]>([...STAFF_HUB_KEYS]);
  const [message, setMessage] = useState(""), [busy, setBusy] = useState(false), [sent, setSent] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (role === "staff" && !hubs.length) { setMessage("Select at least one hub for staff."); return; }
    const form = event.currentTarget, f = new FormData(form);
    setBusy(true); setMessage("");
    try {
      const res = await fetch("/api/users", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: f.get("name"), email: f.get("email"), role, hubs: role === "staff" ? hubs : undefined }) });
      if (!res.ok) { setMessage(await failureMessage(res, "Could not invite account.")); return; }
      if (onInvited) onInvited(String(f.get("name")));
      else { form.reset(); setSent(true); setMessage("Account created. They can sign in with their email and the default password, and must choose their own at first sign-in."); }
    } catch { setMessage("Could not invite account."); }
    finally { setBusy(false); }
  }

  return (
    <form className="fxp-stack" onSubmit={submit}>
      <FormField label="Display name"><Input name="name" required /></FormField>
      <FormField label="Account login email"><Input name="email" type="email" required /></FormField>
      <RoleHubFields role={role} onRoleChange={setRole} hubs={hubs} onHubsChange={setHubs} />
      {message && <Alert tone={sent ? "info" : "error"}>{message}</Alert>}
      <ModalFooter>
        {onCancel && <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>}
        <Button type="submit" disabled={busy}>{busy ? "Inviting…" : "Invite account"}</Button>
      </ModalFooter>
    </form>
  );
}
