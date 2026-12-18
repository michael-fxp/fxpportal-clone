"use client";
import { useState } from "react";
import { Alert, AuthForm, Button, PasswordField } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";

export function ChangePasswordForm() {
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget), next = String(f.get("newPassword")), confirm = String(f.get("confirmPassword"));
    if (next.length < 8) { setError("Use a new password of at least 8 characters."); return; }
    if (next !== confirm) { setError("The new passwords do not match."); return; }
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/auth/change-password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ newPassword: next }) });
      if (!response.ok) { setError(await failureMessage(response, "Could not change the password.")); setBusy(false); return; }
      location.assign("/");
    } catch { setError("Unable to connect. Please try again."); setBusy(false); }
  }
  return (
    <AuthForm aria-labelledby="auth-title" onSubmit={submit}>
      <PasswordField label="New password" name="newPassword" autoComplete="new-password" required minLength={8} disabled={busy} />
      <PasswordField label="Confirm new password" name="confirmPassword" autoComplete="new-password" required minLength={8} disabled={busy} />
      {error && <Alert tone="error">{error}</Alert>}
      <Button disabled={busy}>{busy ? "Saving…" : "Save password"}</Button>
    </AuthForm>
  );
}
