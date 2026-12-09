"use client";
import { useEffect, useState } from "react";
import { Alert, AuthCard, AuthForm, AuthFormLinks, Button, FormField, Input, OtpInput, PasswordField } from "@fxp/design-system";
import { CODE_LENGTH, CODE_TTL_MINUTES, LAUNCH_SUPPORT, OPENS_SOON_ANSWER, PASSWORD_MIN, RESEND_COOLDOWN_SECONDS, SENT_ANSWER, SENT_HINT } from "@/lib/launch";

type Step = "email" | "code" | "password";
type Answer = { error?: string; message?: string; retryAfter?: number; cooldownSeconds?: number; attemptsLeft?: number; locked?: boolean; resend?: boolean; restart?: boolean; closed?: boolean; opensSoon?: boolean; redirectTo?: string };
type Notice = { tone: "info" | "error" | "success"; title?: string; text: string };

async function post(path: string, body: unknown): Promise<{ ok: boolean; status: number; answer: Answer }> {
  const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
  return { ok: response.ok, status: response.status, answer: await response.json().catch(() => ({})) as Answer };
}
const OFFLINE: Notice = { tone: "error", title: "No connection", text: "Unable to connect. Check your connection and try again." };

/**
 * The three steps of /launch on one page (issue #478): email → 6-digit code → password. Every email gets the same answer and moves on to the code step. "Send me a new code" waits
 * 60 seconds between sends. Notices sit under the button that caused them. On success the browser goes to /player/home, already signed in.
 */
export function LaunchFlow() {
  const [step, setStep] = useState<Step>("email"), [email, setEmail] = useState(""), [code, setCode] = useState("");
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState<Notice | null>(null), [resendNotice, setResendNotice] = useState<Notice | null>(null), [wait, setWait] = useState(0);
  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(value => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  /** Send code (step 1) and Send me a new code (step 2): the same call and the same answer for every email. */
  async function sendCode(again: boolean) {
    const show = again ? setResendNotice : setNotice;
    setBusy(true); setNotice(null); setResendNotice(null);
    try {
      const { ok, status, answer } = await post("/api/launch/send-code", { email });
      // Issue #503, Pilot mode: an email that is not a ticked player stays on this step with "Account activation opens soon."
      if (ok && answer.opensSoon) { show({ tone: "info", title: "Opens soon", text: answer.message ?? OPENS_SOON_ANSWER }); return; }
      if (ok) {
        setWait(answer.cooldownSeconds ?? RESEND_COOLDOWN_SECONDS); setCode(""); setStep("code");
        show({ tone: "info", title: again ? "New code sent" : "Check your email", text: `${answer.message ?? SENT_ANSWER} ${again ? "Older codes no longer work." : ""}`.trim() });
        return;
      }
      if (status === 429 && answer.retryAfter && answer.retryAfter <= RESEND_COOLDOWN_SECONDS) setWait(answer.retryAfter);
      show({ tone: "error", title: status === 429 ? (answer.retryAfter && answer.retryAfter > RESEND_COOLDOWN_SECONDS ? "Too many codes" : "Please wait") : "Code not sent", text: answer.closed ? OPENS_SOON_ANSWER : answer.error ?? "We could not send a code. Try again." });
    } catch { show(OFFLINE); } finally { setBusy(false); }
  }

  async function verify(value = code) {
    if (value.length !== CODE_LENGTH) { setNotice({ tone: "error", title: "Code incomplete", text: "Enter all 6 digits of the code." }); return; }
    setBusy(true); setNotice(null); setResendNotice(null);
    try {
      const { ok, answer } = await post("/api/launch/verify-code", { email, code: value });
      if (ok) { setStep("password"); setNotice(null); return; }
      // The boxes empty after every refusal, so the next try starts at the first box.
      setCode(""); requestAnimationFrame(() => document.getElementById("launch-code-1")?.focus());
      setNotice({ tone: "error", title: answer.locked ? "Code locked" : answer.resend ? "Code no longer works" : "Wrong code", text: answer.closed ? OPENS_SOON_ANSWER : answer.error ?? "That code did not work." });
    } catch { setNotice(OFFLINE); } finally { setBusy(false); }
  }

  async function setPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget), newPassword = String(form.get("password") ?? ""), confirmPassword = String(form.get("confirmPassword") ?? "");
    if (newPassword.length < PASSWORD_MIN) { setNotice({ tone: "error", title: "Password too short", text: `Use a password of at least ${PASSWORD_MIN} characters.` }); return; }
    if (newPassword !== confirmPassword) { setNotice({ tone: "error", title: "Passwords differ", text: "The passwords do not match." }); return; }
    setBusy(true); setNotice(null);
    try {
      const { ok, answer } = await post("/api/launch/set-password", { newPassword, confirmPassword });
      if (ok) { setNotice({ tone: "success", title: "Password set", text: "Opening your portal…" }); location.assign(answer.redirectTo === "/player/home" ? "/player/home" : "/"); return; }
      if (answer.restart) { setStep("email"); setCode(""); setWait(0); }
      setNotice({ tone: "error", title: answer.restart ? "Start again" : "Password not set", text: answer.closed ? OPENS_SOON_ANSWER : answer.error ?? "We could not set your password. Try again." });
      setBusy(false);
    } catch { setNotice(OFFLINE); setBusy(false); }
  }

  const alert = (shown: Notice | null) => shown && <Alert tone={shown.tone} title={shown.title}>{shown.text}</Alert>;
  if (step === "email") return (
    <AuthCard title="Activate your account" description="Enter the email you use with FUTXPERFORM. We will email you a 6-digit code.">
      <AuthForm aria-labelledby="auth-title" onSubmit={event => { event.preventDefault(); void sendCode(false); }}>
        <FormField label="Email address"><Input name="email" type="email" required autoComplete="email" inputMode="email" maxLength={254} value={email} onChange={event => setEmail(event.currentTarget.value)} disabled={busy} /></FormField>
        <Button icon="paper-plane" loading={busy} disabled={busy || !email.trim()}>Send code</Button>
        {alert(notice)}
        <AuthFormLinks><a href="/login">Already set a password? Sign in</a></AuthFormLinks>
      </AuthForm>
    </AuthCard>
  );
  if (step === "code") return (
    <AuthCard title="Enter your code" description={`${SENT_ANSWER} ${SENT_HINT}`}>
      <AuthForm aria-labelledby="auth-title" onSubmit={event => { event.preventDefault(); void verify(); }}>
        <p className="muted">Email: <strong>{email}</strong>. The code works for {CODE_TTL_MINUTES} minutes.</p>
        <OtpInput label="6-digit code" idPrefix="launch-code" value={code} onChange={setCode} onComplete={value => void verify(value)} disabled={busy} invalid={notice?.tone === "error"} autoFocus />
        <Button icon="check" loading={busy} disabled={busy || code.length !== CODE_LENGTH}>Verify</Button>
        {alert(notice)}
        <Button type="button" variant="secondary" icon="refresh" disabled={busy || wait > 0} onClick={() => void sendCode(true)}>{wait > 0 ? `Send me a new code (${wait}s)` : "Send me a new code"}</Button>
        {alert(resendNotice)}
        <AuthFormLinks><Button type="button" variant="clear" onClick={() => { setStep("email"); setCode(""); setNotice(null); setResendNotice(null); }}>Use another email</Button><a href={`mailto:${LAUNCH_SUPPORT}`}>Need help?</a></AuthFormLinks>
      </AuthForm>
    </AuthCard>
  );
  return (
    <AuthCard title="Set your password" description="Code accepted. Choose a password for your portal. You will use it with your email to sign in.">
      <AuthForm aria-labelledby="auth-title" onSubmit={setPassword}>
        <PasswordField label="New password" name="password" minLength={PASSWORD_MIN} maxLength={256} required autoComplete="new-password" disabled={busy} />
        <PasswordField label="Confirm password" name="confirmPassword" minLength={PASSWORD_MIN} maxLength={256} required autoComplete="new-password" disabled={busy} />
        <p className="muted">At least {PASSWORD_MIN} characters. This step times out after 15 minutes.</p>
        <Button loading={busy} disabled={busy}>Set password &amp; enter portal</Button>
        {alert(notice)}
      </AuthForm>
    </AuthCard>
  );
}
