"use client";
import { useState } from "react";
import { AuthAction, AuthForm, PasswordField } from "@fxp/design-system";
import { authFailure, browserOffline } from "@/lib/auth-answer";
import type { AuthFeedback } from "@/lib/auth-answer";
import { failureMessage } from "@/lib/http";
import { NoticeUnder } from "./auth-feedback";

type Field = "newPassword" | "confirmPassword";
const SERVER = { title: "Password not saved", text: "Could not change the password." };

/** First sign-in with the starting password (generated for the account, or the shared default of an older invite): choose a new one. What the visitor is told is one `notice` under the button; what is wrong with a field is `fieldErrors`. */
export function ChangePasswordForm() {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<AuthFeedback<"save"> | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, string>>>({});
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget), next = String(f.get("newPassword")), confirm = String(f.get("confirmPassword"));
    const errors: Partial<Record<Field, string>> = next.length < 8 ? { newPassword: "Use a new password of at least 8 characters." } : next !== confirm ? { confirmPassword: "The new passwords do not match." } : {};
    setNotice(null); setFieldErrors(errors);
    if (Object.keys(errors).length) return;
    if (browserOffline()) { setNotice(authFailure("save", "offline", SERVER)); return; }
    setBusy(true);
    try {
      const response = await fetch("/api/auth/change-password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ newPassword: next }) });
      if (!response.ok) { setNotice(authFailure("save", response, { title: SERVER.title, text: await failureMessage(response, SERVER.text) })); setBusy(false); return; }
      location.assign("/");
    } catch { setNotice(authFailure("save", "offline", SERVER)); setBusy(false); }
  }
  return (
    <AuthForm aria-labelledby="auth-title" noValidate onSubmit={submit}>
      <PasswordField label="New password" name="newPassword" autoComplete="new-password" required minLength={8} error={fieldErrors.newPassword} disabled={busy} />
      <PasswordField label="Confirm new password" name="confirmPassword" autoComplete="new-password" required minLength={8} error={fieldErrors.confirmPassword} disabled={busy} />
      <AuthAction variant="primary" loading={busy}>{busy ? "Saving…" : "Save password"}</AuthAction>
      <NoticeUnder at="save" notice={notice} />
    </AuthForm>
  );
}
