"use client";
import { useEffect, useState } from "react";
import { AuthAction, AuthCard, AuthForm, AuthFormLinks, Button, FormField, Input, OtpInput, PasswordField, useBusyAction } from "@fxp/design-system";
import { authFailure, browserOffline, waitSeconds } from "@/lib/auth-answer";
import type { AuthFeedback } from "@/lib/auth-answer";
import { CODE_LENGTH, CODE_TTL_MINUTES, LAUNCH_SUPPORT, OPENS_SOON_ANSWER, PASSWORD_MIN, RESEND_COOLDOWN_SECONDS, SENT_ANSWER, SENT_HINT } from "@/lib/launch";
import { NoticeUnder } from "./auth-feedback";

type Step = "email" | "code" | "password";
/** The action a notice sits under: "Send code", "Verify", "Send me a new code" and "Set password & enter portal". */
type At = "send" | "verify" | "resend" | "password";
type Field = "code" | "password" | "confirmPassword";
type Answer = { error?: string; message?: string; retryAfter?: number; cooldownSeconds?: number; attemptsLeft?: number; locked?: boolean; resend?: boolean; restart?: boolean; closed?: boolean; opensSoon?: boolean; redirectTo?: string };

/** The notice for an answer the server refused: a 429 says how long to wait; anything else is the server's own words (or the closed message). */
const refused = (at: At, status: number, answer: Answer, title: string, fallback: string): AuthFeedback<At> =>
  authFailure(at, { status, retryAfter: answer.retryAfter }, { title, text: answer.closed ? OPENS_SOON_ANSWER : answer.error ?? fallback });

/**
 * The three steps of /launch on one page (issue #478): email → 6-digit code → password. Every email gets the same answer and moves on to the code step. "Send me a new code" waits
 * 60 seconds between sends. What the visitor is told is one `notice`, directly under the action named in its `at`; what is wrong with a field is `fieldErrors`. On success the browser goes to /player/home, already signed in.
 */
export function LaunchFlow() {
  const [step, setStep] = useState<Step>("email"), [email, setEmail] = useState(""), [code, setCode] = useState("");
  // Issue #898: the three steps share one action. "Send me a new code" sits beside Verify, so it has its own and each waits for the other.
  const action = useBusyAction(), resend = useBusyAction(), busy = action.busy || resend.busy;
  const [wait, setWait] = useState(0);
  const [notice, setNotice] = useState<AuthFeedback<At> | null>(null), [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, string>>>({});
  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(value => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  /** One request: offline before it is sent, offline when no answer comes, else the status and the JSON answer. */
  async function post(at: At, path: string, body: unknown): Promise<{ ok: boolean; status: number; answer: Answer } | null> {
    if (browserOffline()) { setNotice(authFailure(at, "offline")); return null; }
    try {
      const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
      return { ok: response.ok, status: response.status, answer: await response.json().catch(() => ({})) as Answer };
    } catch { setNotice(authFailure(at, "offline")); return null; }
  }

  /** Send code (step 1) and Send me a new code (step 2): the same call and the same answer for every email. */
  const sendCode = (again: boolean) => (again ? resend : action).run(async () => {
    const at: At = again ? "resend" : "send";
    setNotice(null); setFieldErrors({});
    const result = await post(at, "/api/launch/send-code", { email });
    if (!result) return;
    const { ok, status, answer } = result;
    // Issue #503, Pilot mode: an email that is not a ticked player stays on this step with "Account activation opens soon."
    if (ok && answer.opensSoon) { setNotice({ at, tone: "info", title: "Opens soon", text: answer.message ?? OPENS_SOON_ANSWER }); return; }
    if (ok) {
      setWait(answer.cooldownSeconds ?? RESEND_COOLDOWN_SECONDS); setCode(""); setStep("code");
      // The first code's notice sits under Verify (the step it opens); a new code's under "Send me a new code".
      setNotice({ at: again ? "resend" : "verify", tone: "info", title: again ? "New code sent" : "Check your email", text: `${answer.message ?? SENT_ANSWER} ${again ? "Older codes no longer work." : ""}`.trim() });
      return;
    }
    const seconds = status === 429 ? waitSeconds({ status, retryAfter: answer.retryAfter }) : undefined;
    if (seconds && seconds <= RESEND_COOLDOWN_SECONDS) setWait(seconds);
    setNotice(refused(at, status, answer, "Code not sent", "We could not send a code. Try again."));
  });

  async function verify(value = code) {
    setNotice(null);
    if (value.length !== CODE_LENGTH) { setFieldErrors({ code: `Enter all ${CODE_LENGTH} digits of the code.` }); return; }
    setFieldErrors({});
    // The 6th digit and a press on Verify both come here: `run` sends one request.
    await action.run(async () => {
      const result = await post("verify", "/api/launch/verify-code", { email, code: value });
      if (!result) return;
      const { ok, status, answer } = result;
      if (ok) { setStep("password"); return; }
      // The boxes empty after every refusal, so the next try starts at the first box.
      setCode(""); requestAnimationFrame(() => document.getElementById("launch-code-1")?.focus());
      setNotice(refused("verify", status, answer, answer.locked ? "Code locked" : answer.resend ? "Code no longer works" : "Wrong code", "That code did not work."));
    });
  }

  async function setPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget), newPassword = String(form.get("password") ?? ""), confirmPassword = String(form.get("confirmPassword") ?? "");
    const errors: Partial<Record<Field, string>> = newPassword.length < PASSWORD_MIN ? { password: `Use a password of at least ${PASSWORD_MIN} characters.` } : newPassword !== confirmPassword ? { confirmPassword: "The passwords do not match." } : {};
    setNotice(null); setFieldErrors(errors);
    if (Object.keys(errors).length) return;
    await action.run(async () => {
      const result = await post("password", "/api/launch/set-password", { newPassword, confirmPassword });
      if (!result) return;
      const { ok, status, answer } = result;
      if (ok) { setNotice({ at: "password", tone: "success", title: "Password set", text: "Opening your portal…" }); location.assign(answer.redirectTo === "/player/home" ? "/player/home" : "/"); return "leaving"; }
      if (answer.restart) { setStep("email"); setCode(""); setWait(0); }
      setNotice(refused(answer.restart ? "send" : "password", status, answer, answer.restart ? "Start again" : "Password not set", "We could not set your password. Try again."));
    });
  }

  if (step === "email") return (
    <AuthCard title="Activate your account" description="Enter the email you use with FUTXPERFORM. We will email you a 6-digit code.">
      <AuthForm aria-labelledby="auth-title" onSubmit={event => { event.preventDefault(); void sendCode(false); }}>
        <FormField label="Email address"><Input name="email" type="email" required autoComplete="email" inputMode="email" maxLength={254} placeholder="name@futxperform.com" value={email} onChange={event => setEmail(event.currentTarget.value)} disabled={busy} /></FormField>
        <AuthAction variant="primary" icon="paper-plane" loading={action.busy} disabled={resend.busy || !email.trim()}>{action.busy ? "Sending…" : "Send code"}</AuthAction>
        <NoticeUnder at="send" notice={notice} />
        <AuthFormLinks><a href="/login">Already set a password? Sign in</a></AuthFormLinks>
      </AuthForm>
    </AuthCard>
  );
  if (step === "code") return (
    <AuthCard title="Enter your code" description={`${SENT_ANSWER} ${SENT_HINT}`}>
      <AuthForm aria-labelledby="auth-title" onSubmit={event => { event.preventDefault(); void verify(); }}>
        <p className="muted">Email: <strong>{email}</strong>. The code works for {CODE_TTL_MINUTES} minutes.</p>
        <OtpInput label="6-digit code" idPrefix="launch-code" value={code} onChange={setCode} onComplete={value => void verify(value)} disabled={busy} invalid={!!fieldErrors.code || (notice?.at === "verify" && notice.tone === "error")}
          describedBy={fieldErrors.code ? "launch-code-error" : undefined} autoFocus />
        {fieldErrors.code && <p id="launch-code-error" className="field-error" role="alert">{fieldErrors.code}</p>}
        <AuthAction variant="primary" icon="check" loading={action.busy} disabled={resend.busy || code.length !== CODE_LENGTH}>{action.busy ? "Checking…" : "Verify"}</AuthAction>
        <NoticeUnder at="verify" notice={notice} />
        <AuthAction variant="secondary" icon="refresh" loading={resend.busy} disabled={action.busy || wait > 0} onClick={() => void sendCode(true)}>{wait > 0 ? `Send me a new code (${wait}s)` : "Send me a new code"}</AuthAction>
        <NoticeUnder at="resend" notice={notice} />
        <AuthFormLinks><Button type="button" variant="clear" onClick={() => { setStep("email"); setCode(""); setNotice(null); setFieldErrors({}); }}>Use another email</Button><a href={`mailto:${LAUNCH_SUPPORT}`}>Need help?</a></AuthFormLinks>
      </AuthForm>
    </AuthCard>
  );
  return (
    <AuthCard title="Set your password" description="Code accepted. Choose a password for your portal. You will use it with your email to sign in.">
      <AuthForm aria-labelledby="auth-title" noValidate onSubmit={setPassword}>
        <PasswordField label="New password" name="password" minLength={PASSWORD_MIN} maxLength={256} required autoComplete="new-password" error={fieldErrors.password} disabled={busy} />
        <PasswordField label="Confirm password" name="confirmPassword" minLength={PASSWORD_MIN} maxLength={256} required autoComplete="new-password" error={fieldErrors.confirmPassword} disabled={busy} />
        <p className="muted">At least {PASSWORD_MIN} characters. This step times out after 15 minutes.</p>
        <AuthAction variant="primary" loading={action.busy}>{action.busy ? "Saving…" : "Set password & enter portal"}</AuthAction>
        <NoticeUnder at="password" notice={notice} />
      </AuthForm>
    </AuthCard>
  );
}
