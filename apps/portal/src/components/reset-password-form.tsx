"use client";
import { useState } from "react";
import { AuthAction, AuthForm, AuthFormLinks, AuthNotice, FormField, Input, PasswordField } from "@fxp/design-system";
import { authFailure, browserOffline } from "@/lib/auth-answer";
import type { AuthFeedback } from "@/lib/auth-answer";
import { NoticeUnder } from "./auth-feedback";
import { NewLinkForm } from "./new-link-form";

const EXPIRED_TITLE = "Invalid or expired link";
const EXPIRED_TEXT = "This link is invalid, expired or already used. Send yourself a new one below.";
type Field = "email" | "password" | "confirmPassword";
/** The page has a notice for the submit and nothing else; a used or expired activation link is the one answer that also opens "Send me a new link". */
const expiredLink = (notice: AuthFeedback | null) => notice?.title === EXPIRED_TITLE;

/**
 * Reset password, accept invitation and "send me a reset link" in one form. With a token it asks for the new password twice, each with a show/hide button, and checks they match
 * before anything is sent. `linkToken` is the token the server page read from the address, so the server and the browser render the same form (no hydration mismatch);
 * without it the form reads the address in the browser. What the visitor is told is one `notice` under the button; what is wrong with a field is `fieldErrors`.
 */
export function ResetPasswordForm({ acceptInvite = false, linkToken, invalidLink = false }: { acceptInvite?: boolean; linkToken?: string | null; invalidLink?: boolean }) {
  // idle, sending, or sent and waiting for the browser to leave (issue #577: the link is used up, so the form stays busy until the page changes).
  const [phase, setPhase] = useState<"idle" | "busy" | "leaving">("idle");
  const [notice, setNotice] = useState<AuthFeedback<"submit"> | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, string>>>({});
  // The server already found the link invalid, expired or used up: no password form, only the message and "Send me a new link".
  if (invalidLink) return <><AuthNotice tone="error" title={EXPIRED_TITLE}>{EXPIRED_TEXT}</AuthNotice><NewLinkForm /></>;
  const token = linkToken !== undefined ? linkToken : typeof window !== "undefined" ? new URLSearchParams(location.search).get("token") : null;
  const busy = phase !== "idle";
  const server = token ? { title: "Password not set", text: "We couldn’t complete that request. Use a current link and try again." } : { title: "Link not sent", text: "We couldn’t send the link. Try again." };

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget), email = String(form.get("email") ?? "");
    const password = String(form.get("password") ?? ""), confirm = String(form.get("confirmPassword") ?? "");
    const errors: Partial<Record<Field, string>> = token
      ? { ...(password.length < 8 ? { password: "Use a password of at least 8 characters." } : {}), ...(password.length >= 8 && password !== confirm ? { confirmPassword: "The passwords do not match." } : {}) }
      : email.trim() ? {} : { email: "Enter your email." };
    setNotice(null); setFieldErrors(errors);
    if (Object.keys(errors).length) return;
    if (browserOffline()) { setNotice(authFailure("submit", "offline", server)); return; }
    const endpoint = token ? "/api/auth/reset-password" : "/api/auth/request-password-reset";
    const body = token ? { newPassword: form.get("password"), token } : { email: form.get("email"), redirectTo: `${location.origin}/reset-password` };
    setPhase("busy");
    let leave = false;
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (res.ok && token) {
        const result = await res.clone().json().catch(() => null) as { redirectTo?: string } | null;
        // A player lands on their portal, a parent on their page (plan 0109). The link is now used, so the form stays busy until the browser leaves (issue #577).
        if (result?.redirectTo === "/player/home" || result?.redirectTo === "/parent" || result?.redirectTo === "/partner") { leave = true; setPhase("leaving"); location.assign(result.redirectTo); return; }
      }
      // Plan 0109, Gap 3: an activation link that is used or expired answers "Invalid or expired link" with "Send me a new link".
      if (!res.ok && token && acceptInvite && res.status !== 429) { setNotice({ at: "submit", tone: "error", title: EXPIRED_TITLE, text: EXPIRED_TEXT }); return; }
      setNotice(res.ok ? { at: "submit", tone: token ? "success" : "info", text: token ? "Password updated. You can now sign in." : "If that login exists, a reset link has been sent." } : authFailure("submit", res, server));
    } catch { setNotice(authFailure("submit", "offline", server)); }
    finally { if (!leave) setPhase("idle"); }
  }

  return (
    <>
    <AuthForm aria-labelledby="auth-title" noValidate onSubmit={submit}>
      {token ? <>
        <PasswordField label="New password" name="password" minLength={8} required autoComplete="new-password" error={fieldErrors.password} disabled={busy} />
        <PasswordField label="Confirm password" name="confirmPassword" minLength={8} required autoComplete="new-password" error={fieldErrors.confirmPassword} disabled={busy} />
      </> : <FormField label="Email address" error={fieldErrors.email}><Input name="email" type="email" required autoComplete="email" placeholder="name@futxperform.com" disabled={busy} /></FormField>}
      <AuthAction variant="primary" loading={busy}>{phase === "leaving" ? "Opening your portal…" : phase === "busy" ? (token ? "Saving…" : "Sending…") : token ? (acceptInvite ? "Set password" : "Set new password") : "Send reset link"}</AuthAction>
      <NoticeUnder at="submit" notice={notice} />
      {!acceptInvite && <AuthFormLinks><a href="/login">Back to sign in</a></AuthFormLinks>}
    </AuthForm>
    {expiredLink(notice) && <NewLinkForm />}
    </>
  );
}
