"use client";
import { useState } from "react";
import { Alert, Button, FormField, Input } from "@fxp/design-system";

import { NEW_LINK_ANSWER, NEW_LINK_LABEL } from "@/lib/login-link";

export { NEW_LINK_LABEL };

/**
 * Plan 0109, Gap 3 (J5): "Send me a new link", on /login and on the /accept-invite "Invalid or expired link" answer. Opens an email field and posts to /api/auth/new-link. The answer is
 * the same for every address; it shows below the button (repo rule: alerts below the button).
 */
export function NewLinkForm() {
  const [email, setEmail] = useState(""), [busy, setBusy] = useState(false), [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  async function send() {
    setBusy(true); setMessage(null);
    try {
      const response = await fetch("/api/auth/new-link", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) });
      setMessage(response.status === 429 ? { tone: "error", text: "Too many requests. Try again in 15 minutes." } : { tone: "info", text: NEW_LINK_ANSWER });
    } catch { setMessage({ tone: "error", text: "Unable to connect. Please try again." }); }
    finally { setBusy(false); }
  }
  return (
    <form className="fxp-stack" aria-label={NEW_LINK_LABEL} onSubmit={event => { event.preventDefault(); void send(); }}>
      <FormField label="Email for a new link"><Input name="newLinkEmail" type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} disabled={busy} /></FormField>
      <Button variant="secondary" disabled={busy || !email.trim()}>{busy ? "Sending…" : NEW_LINK_LABEL}</Button>
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
    </form>
  );
}
