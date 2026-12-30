"use client";
import { useEffect, useState } from "react";
import { AuthAction, AuthDivider, AuthForm, FormField, Input, PasswordField, useBusyAction } from "@fxp/design-system";
import { authFailure, browserOffline } from "@/lib/auth-answer";
import type { AuthFeedback } from "@/lib/auth-answer";
import { clearFootageDraft } from "@/lib/footage-draft";
import { NEW_LINK_LABEL } from "@/lib/login-link";
import { EMAIL_FIRST, requestNewLink } from "@/lib/new-link-request";
import { NoticeUnder } from "./auth-feedback";

type Action = "signIn" | "newLink";
type Field = "email" | "password";
const SIGN_IN_FAILED = { title: "Couldn’t sign you in", text: "Check your email and password and try again." };

/**
 * Sign in, and "Send me a new link" (plan 0109, Gap 3) for the address typed in the same Email field. What the visitor is told is one value, `notice`, shown directly under the action named in its `at`;
 * what is wrong with a field is `fieldErrors`. Each action has its own `useBusyAction()`, and the other one waits (issue #898).
 */
export function LoginForm() {
  // The tab may change hands here: a footage draft from the last account never reaches the next (lib/footage-draft).
  useEffect(() => clearFootageDraft(), []);
  const signIn = useBusyAction(), link = useBusyAction(), busy = signIn.busy || link.busy;
  const [notice, setNotice] = useState<AuthFeedback<Action> | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, string>>>({});
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget), email = String(form.get("email") ?? ""), password = String(form.get("password") ?? "");
    const errors: Partial<Record<Field, string>> = { ...(email.trim() ? {} : { email: "Enter your email." }), ...(password ? {} : { password: "Enter your password." }) };
    setNotice(null); setFieldErrors(errors);
    if (errors.email || errors.password) return;
    if (browserOffline()) { setNotice(authFailure("signIn", "offline", SIGN_IN_FAILED)); return; }
    await signIn.run(async () => {
      try {
        const response = await fetch("/api/auth/sign-in/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
        if (!response.ok) { setNotice(authFailure("signIn", response, SIGN_IN_FAILED)); return; }
        location.assign("/");
        return "leaving";
      } catch { setNotice(authFailure("signIn", "offline", SIGN_IN_FAILED)); }
    });
  }
  async function newLink(event: React.MouseEvent<HTMLButtonElement>) {
    const email = String(new FormData(event.currentTarget.form!).get("email") ?? "");
    setNotice(null);
    if (!email.trim()) { setFieldErrors({ email: EMAIL_FIRST }); return; }
    setFieldErrors({});
    await link.run(async () => setNotice(await requestNewLink(email)));
  }
  return (
    <AuthForm aria-labelledby="auth-title" noValidate onSubmit={submit}>
      <FormField label="Email address" error={fieldErrors.email}><Input name="email" type="email" required autoComplete="username" placeholder="name@futxperform.com" disabled={busy} /></FormField>
      <PasswordField name="password" required placeholder="Enter your password" error={fieldErrors.password} disabled={busy} aside={<a href="/reset-password">Forgot password?</a>} />
      <AuthAction variant="primary" loading={signIn.busy} disabled={link.busy}>{signIn.busy ? "Signing in…" : "Sign in"}</AuthAction>
      <NoticeUnder at="signIn" notice={notice} />
      <AuthDivider />
      <AuthAction variant="secondary" icon="mail" loading={link.busy} disabled={signIn.busy} onClick={newLink}>{link.busy ? "Sending…" : NEW_LINK_LABEL}</AuthAction>
      <NoticeUnder at="newLink" notice={notice} />
    </AuthForm>
  );
}
