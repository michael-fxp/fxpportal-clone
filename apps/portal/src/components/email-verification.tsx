"use client";
import { useEffect, useState } from "react";
import { Alert, Button, FormField, Icon, Input } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const normalEmail = (email: string) => email.trim().toLowerCase();

/**
 * The player email check on the Onboard Player form (plan 0106): Send code emails a 6-digit code to the player email, the closer types the code the player reads out and clicks Verify.
 * A right code gives a one-time token (`onVerified`) that the save sends with the answers; the server checks it again. Notices sit under the button that caused them.
 * A local run sends no email: the code comes back in the answer and is shown here so the flow can be tried.
 */
export function EmailVerification({ email, verified, onVerified, onChangeEmail }: {
  email: string; verified: boolean;
  onVerified: (verification: { email: string; token: string }) => void;
  /** Clears the verification and unlocks the email field. */ onChangeEmail: () => void;
}) {
  const [sent, setSent] = useState<{ id: string; to: string; localCode?: string } | null>(null);
  const [code, setCode] = useState(""), [sending, setSending] = useState(false), [checking, setChecking] = useState(false);
  const [sendError, setSendError] = useState(""), [codeError, setCodeError] = useState(""), [wait, setWait] = useState(0);
  const normal = normalEmail(email), valid = EMAIL.test(normal);

  // A different email starts again: the code sent to the old one is no use for it.
  useEffect(() => { setSent(null); setCode(""); setSendError(""); setCodeError(""); setWait(0); }, [normal]);
  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait(seconds => seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  async function send() {
    setSending(true); setSendError(""); setCodeError("");
    try {
      const response = await fetch("/api/onboarding/email-code", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: normal }) });
      if (!response.ok) {
        const retry = Number(response.headers.get("retry-after"));
        if (response.status === 429 && retry > 0 && retry <= 60) setWait(retry);
        setSendError(await failureMessage(response, "The code could not be sent. Check the address and try again."));
        return;
      }
      const data = await response.json() as { id: string; email: string; resendAfter?: number; code?: string };
      setSent({ id: data.id, to: data.email, localCode: data.code }); setCode(""); setWait(data.resendAfter ?? 60);
    } catch { setSendError("We could not reach the server. Check your connection and try again."); }
    finally { setSending(false); }
  }

  async function verify() {
    if (!sent) return;
    if (!/^\d{6}$/.test(code.trim())) { setCodeError("Enter the 6-digit code."); return; }
    setChecking(true); setCodeError("");
    try {
      const response = await fetch("/api/onboarding/email-code/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: sent.id, code: code.trim() }) });
      if (!response.ok) { setCodeError(await failureMessage(response, "The code could not be checked. Try again.")); return; }
      const data = await response.json() as { verified?: boolean; token?: string };
      if (data.verified && data.token) { onVerified({ email: normal, token: data.token }); setSent(null); setCode(""); }
    } catch { setCodeError("We could not reach the server. Check your connection and try again."); }
    finally { setChecking(false); }
  }

  if (verified) {
    return (
      <div className="email-verification email-verification--done">
        <p className="email-verification__done" role="status"><Icon name="check-circle" size={18} /> Email verified</p>
        <Button type="button" variant="clear" size="small" onClick={onChangeEmail}>Change email</Button>
      </div>
    );
  }
  return (
    <div className="email-verification">
      <Button type="button" variant="secondary" icon="paper-plane" loading={sending} disabled={!valid || wait > 0} onClick={() => void send()}>
        {wait > 0 ? `Resend code in ${wait}s` : sent ? "Resend code" : "Send code"}
      </Button>
      {sendError && <Alert tone="error">{sendError}</Alert>}
      {sent && (
        <>
          <Alert tone="info">
            Code sent to {sent.to}. It expires in 10 minutes. No code? Check spam, then check the address with the player and use Resend code or change the email.
            {sent.localCode && <> Local run: code {sent.localCode}</>}
          </Alert>
          <FormField label="Verification code" error={codeError}>
            <Input name="emailCode" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="123456" value={code}
              onChange={event => { setCode(event.target.value.replace(/\D/g, "")); setCodeError(""); }}
              onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void verify(); } }} />
          </FormField>
          <Button type="button" icon="check-circle" loading={checking} onClick={() => void verify()}>Verify</Button>
        </>
      )}
    </div>
  );
}
