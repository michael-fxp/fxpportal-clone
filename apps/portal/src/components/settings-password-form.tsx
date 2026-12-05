"use client";
import { useState } from "react";
import { Alert, Button, FieldGrid, PasswordField, PasswordForm } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";

export function SettingsPasswordForm() {
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [success, setSuccess] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget, fields = new FormData(form);
    const newPassword = String(fields.get("newPassword")), confirmPassword = String(fields.get("confirmPassword"));
    setError(""); setSuccess(false);
    if (newPassword !== confirmPassword) { setError("The new passwords do not match."); return; }
    setBusy(true);
    try {
      const response = await fetch("/api/auth/settings/change-password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ newPassword, confirmPassword }) });
      if (!response.ok) { setError(await failureMessage(response, "Could not change the password.")); return; }
      form.reset(); setSuccess(true);
    } catch { setError("Unable to connect. Please try again."); }
    finally { setBusy(false); }
  }
  return (
    <PasswordForm className="fxp-stack settings-password-form" aria-labelledby="change-password-title" aria-busy={busy} onSubmit={submit} onChange={() => { setError(""); setSuccess(false); }}>
      <FieldGrid>
        <PasswordField label="New password" name="newPassword" placeholder="Enter new password" autoComplete="new-password" required minLength={8} maxLength={256} disabled={busy} />
        <PasswordField label="Confirm password" name="confirmPassword" placeholder="Re-enter new password" autoComplete="new-password" required minLength={8} maxLength={256} disabled={busy} />
      </FieldGrid>
      <div><Button type="submit" variant="secondary" disabled={busy}>{busy ? "Saving…" : "Change password"}</Button></div>
      {error && <Alert tone="error">{error}</Alert>}
      {success && <Alert tone="success" title="Password changed">Your other sessions were signed out.</Alert>}
    </PasswordForm>
  );
}
