"use client";
import { useState } from "react";
import { Alert, Button, Modal, ModalFooter, PasswordField, PasswordForm } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import type { UserRow } from "./user-actions";
import { useGeneratedPassword } from "./use-generated-password";

/**
 * The Reset password modal of an Admin, Staff or Closer row (issue #900). It opens with a password generated for this one account, read only, with Regenerate and Copy. Confirm
 * sends it; the modal then stays open with the same password until Done, and nothing shows it again after that. Cancel, Escape or the close button before Confirm changes nothing.
 */
export function AdminPasswordResetModal({ user, onDone, onCancel }: { user: UserRow; onDone: (message: string) => void; onCancel: () => void }) {
  const [message, setMessage] = useState(""), [busy, setBusy] = useState(false), [reset, setReset] = useState(false);
  const { password, regenerate, field } = useGeneratedPassword();
  const done = () => onDone(`Password reset for ${user.name}. They must choose a new password at next sign-in.`);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setMessage("");
    try {
      const res = await fetch(`/api/users/${user.id}/reset-password`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password }) });
      if (res.ok) setReset(true); else setMessage(await failureMessage(res, "Could not reset the password."));
    } catch { setMessage("Unable to connect. Please try again."); }
    finally { setBusy(false); }
  }

  if (reset) return (
    <Modal open tone="danger" title="Reset password" onClose={done}>
      <div className="fxp-stack">
        <Alert tone="success" title={`Password reset for ${user.name}`}>They are signed out everywhere. They sign in with this password and choose their own.</Alert>
        <PasswordField {...field} />
        <ModalFooter><Button type="button" onClick={done}>Done</Button></ModalFooter>
      </div>
    </Modal>
  );

  return (
    <Modal open tone="danger" title="Reset password" description={`Reset the password for ${user.name} (${user.email})? They will be signed out everywhere and must choose a new password at next sign-in. Account status and access stay unchanged; disabled accounts and expired invitations remain blocked.`} onClose={busy ? () => undefined : onCancel}>
      <PasswordForm className="fxp-stack" onSubmit={submit}>
        <PasswordField {...field} onRegenerate={regenerate} regenerateDisabled={busy} />
        <ModalFooter>
          <Button type="button" variant="secondary" disabled={busy} onClick={onCancel}>Cancel</Button>
          <Button type="submit" variant="destructive" disabled={busy || !password}>{busy ? "Working…" : "Reset password"}</Button>
        </ModalFooter>
        {message && <Alert tone="error">{message}</Alert>}
      </PasswordForm>
    </Modal>
  );
}
