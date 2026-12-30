"use client";
import { useState } from "react";
import { AuthAction, AuthForm, FormField, Input, useBusyAction } from "@fxp/design-system";
import type { AuthFeedback } from "@/lib/auth-answer";
import { NEW_LINK_LABEL } from "@/lib/login-link";
import { EMAIL_FIRST, requestNewLink } from "@/lib/new-link-request";
import { NoticeUnder } from "./auth-feedback";

export { NEW_LINK_LABEL };

/**
 * Plan 0109, Gap 3 (J5): "Send me a new link" on the "Invalid or expired link" screen of /accept-invite and /reset-password. An email field and the action; the answer is the same for every address and shows
 * directly under the action (repo rule: notices below the button). On /login the same action sits in the sign-in form itself (login-form.tsx).
 */
export function NewLinkForm() {
  const [email, setEmail] = useState(""), [error, setError] = useState<string | undefined>();
  const action = useBusyAction(), { busy } = action;
  const [notice, setNotice] = useState<AuthFeedback<"newLink"> | null>(null);
  async function send() {
    setNotice(null);
    if (!email.trim()) { setError(EMAIL_FIRST); return; }
    setError(undefined);
    await action.run(async () => setNotice(await requestNewLink(email)));
  }
  return (
    <AuthForm aria-label={NEW_LINK_LABEL} noValidate onSubmit={event => { event.preventDefault(); void send(); }}>
      <FormField label="Email for a new link" error={error}><Input name="newLinkEmail" type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} disabled={busy} /></FormField>
      <AuthAction variant="primary" loading={busy}>{busy ? "Sending…" : NEW_LINK_LABEL}</AuthAction>
      <NoticeUnder at="newLink" notice={notice} />
    </AuthForm>
  );
}
