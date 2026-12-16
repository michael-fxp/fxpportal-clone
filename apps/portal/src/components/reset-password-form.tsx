"use client";
import { useState } from "react";
import { Alert, AuthForm, Button, FormField, Input, PasswordField } from "@fxp/design-system";
import { NewLinkForm } from "./new-link-form";

const EXPIRED_COPY = "Invalid or expired link. Send yourself a new one below.";

/**
 * Reset password, accept invitation and "send me a reset link" in one form. With a token it asks for the new password twice, each with a show/hide button, and checks they match
 * before anything is sent. `linkToken` is the token the server page read from the address, so the server and the browser render the same form (no hydration mismatch);
 * without it the form reads the address in the browser.
 */
export function ResetPasswordForm({ acceptInvite = false, linkToken, invalidLink = false }: { acceptInvite?: boolean; linkToken?: string | null; invalidLink?: boolean }) {
  const [message, setMessage] = useState(""), [busy, setBusy] = useState(false), [expired, setExpired] = useState(false), [leaving, setLeaving] = useState(false);
  // The server already found the link invalid, expired or used up: no password form, only the message and "Send me a new link".
  if (invalidLink) return <><Alert tone="error" title="Invalid or expired link">{EXPIRED_COPY}</Alert><NewLinkForm /></>;
  const token = linkToken !== undefined ? linkToken : typeof window !== "undefined" ? new URLSearchParams(location.search).get("token") : null;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (token) {
      const password = String(form.get("password") ?? ""), confirm = String(form.get("confirmPassword") ?? "");
      if (password.length < 8) { setMessage("Use a password of at least 8 characters."); return; }
      if (password !== confirm) { setMessage("The passwords do not match."); return; }
    }
    const endpoint = token ? "/api/auth/reset-password" : "/api/auth/request-password-reset";
    const body = token ? { newPassword: form.get("password"), token } : { email: form.get("email"), redirectTo: `${location.origin}/reset-password` };
    setBusy(true); setMessage("");
    let leave = false;
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (res.ok && token) {
        const result = await res.clone().json().catch(() => null) as { redirectTo?: string } | null;
        // A player lands on their portal, a parent on their page (plan 0109). The link is now used, so the form stays busy until the browser leaves (issue #577).
        if (result?.redirectTo === "/player/home" || result?.redirectTo === "/parent" || result?.redirectTo === "/partner") { leave = true; setLeaving(true); location.assign(result.redirectTo); return; }
      }
      // Plan 0109, Gap 3: an activation link that is used or expired answers "Invalid or expired link" with "Send me a new link".
      if (!res.ok && token && acceptInvite) { setExpired(true); setMessage(EXPIRED_COPY); return; }
      setMessage(res.ok ? (token ? "Password updated. You can now sign in." : "If that login exists, a reset link has been sent.") : "We couldn’t complete that request. Use a current link and try again.");
    } catch { setMessage("Unable to connect. Please try again."); }
    finally { if (!leave) setBusy(false); }
  }

  const ok = message.startsWith("Password updated") || message.startsWith("If");
  return (
    <>
    <AuthForm aria-labelledby="auth-title" onSubmit={submit}>
      {token ? <>
        <PasswordField label="New password" name="password" minLength={8} required autoComplete="new-password" disabled={busy} />
        <PasswordField label="Confirm password" name="confirmPassword" minLength={8} required autoComplete="new-password" disabled={busy} />
      </> : <FormField label="Email address"><Input name="email" type="email" required autoComplete="email" /></FormField>}
      <Button disabled={busy} aria-busy={busy || undefined}>{leaving ? "Opening your portal…" : token ? (acceptInvite ? "Set password" : "Set new password") : "Send reset link"}</Button>
      {message && <Alert tone={ok ? "info" : "error"} title={expired ? "Invalid or expired link" : undefined}>{message}</Alert>}
    </AuthForm>
    {expired && <NewLinkForm />}
    </>
  );
}
