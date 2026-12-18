// The signed-out screens of the portal, built from the design-system parts with the portal's own wording, one scene for each screen and state. Stories only: the portal's forms hold the real logic.
// The hero photo is the portal's file (apps/portal/public), imported so Storybook serves it.
import { useState } from "react";
import type { ReactNode } from "react";
import { AuthAction, AuthCard, AuthDivider, AuthForm, AuthFormLinks, AuthLayout, AuthNotice, Button, FormField, Input, OtpInput, PasswordField } from "@fxp/design-system";
import type { AuthNoticeTone } from "@fxp/design-system";
import avif400 from "../../../../portal/public/auth-hero-400.avif";
import avif600 from "../../../../portal/public/auth-hero-600.avif";
import avif798 from "../../../../portal/public/auth-hero-798.avif";
import webp400 from "../../../../portal/public/auth-hero-400.webp";
import webp600 from "../../../../portal/public/auth-hero-600.webp";
import webp798 from "../../../../portal/public/auth-hero-798.webp";

export type Device = "desktop" | "mobile";
export type SceneState = "idle" | "busy" | "fieldError" | "serverError" | "rateLimited" | "linkSent" | "opensSoon" | "linkExpired" | "offline";
export type ScreenKey = "signIn" | "forgot" | "reset" | "invite" | "change" | "launchEmail" | "launchCode" | "launchPassword" | "expired";

export const DEVICE_WIDTH: Record<Device, number> = { desktop: 1280, mobile: 390 };
const set = (type: "image/avif" | "image/webp", files: [string, string, string]) => ({ type, srcSet: `${files[0]} 400w, ${files[1]} 600w, ${files[2]} 798w` });
const media = { sources: [set("image/avif", [avif400, avif600, avif798]), set("image/webp", [webp400, webp600, webp798])], src: webp798, width: 798, height: 813, sizes: "(min-width: 1000px) 58vw, 100vw", alt: "Two football players competing on the pitch" };
const features = [
  { icon: "video-camera", title: "Match Reels", description: "Edited for scouts" },
  { icon: "shield", title: "Verified Trials", description: "Direct club intros" },
  { icon: "chat-dots", title: "Team Support", description: "1-on-1 guidance" },
] as const;

type Notice = { tone: AuthNoticeTone; title?: string; text: string };
const OFFLINE: Notice = { tone: "error", text: "You are offline. Check your connection and try again." };
const RATE: Notice = { tone: "error", title: "Too many attempts", text: "Too many attempts. Try again in 15 minutes." };
const notice = (value: Notice | null) => value && <AuthNotice tone={value.tone} title={value.title}>{value.text}</AuthNotice>;
/** The notice a state shows, or null when the state has none or `server` has no answer for it. */
const pick = (state: SceneState, server: Notice, extra: Partial<Record<SceneState, Notice>> = {}): Notice | null =>
  state === "offline" ? OFFLINE : state === "rateLimited" ? RATE : state === "serverError" ? server : extra[state] ?? null;

const busy = (state: SceneState) => state === "busy";

function SignIn({ state }: { state: SceneState }) {
  const signInNotice = pick(state, { tone: "error", title: "Couldn’t sign you in", text: "Check your email and password and try again." });
  const linkNotice = state === "linkSent" ? { tone: "info", text: "If that login exists, a new link is on its way." } satisfies Notice : null;
  return (
    <AuthCard title="Sign in">
      <AuthForm aria-labelledby="auth-title" onSubmit={event => event.preventDefault()}>
        <FormField label="Email address" error={state === "fieldError" ? "Enter your email first." : undefined}><Input name="email" type="email" autoComplete="username" placeholder="name@futxperform.com" disabled={busy(state)} /></FormField>
        <PasswordField name="password" placeholder="Enter your password" disabled={busy(state)} aside={<a href="#forgot">Forgot password?</a>} />
        <AuthAction variant="primary" loading={busy(state)}>{busy(state) ? "Signing in…" : "Sign in"}</AuthAction>
        {notice(signInNotice)}
        <AuthDivider />
        <AuthAction variant="secondary" icon="mail" disabled={busy(state)}>Send me a new link</AuthAction>
        {notice(linkNotice)}
      </AuthForm>
    </AuthCard>
  );
}

function Forgot({ state }: { state: SceneState }) {
  const shown = pick(state, { tone: "error", title: "Link not sent", text: "We couldn’t complete that request. Try again." }, { linkSent: { tone: "info", text: "If that login exists, a reset link has been sent." } });
  return (
    <AuthCard title="Forgot password?">
      <AuthForm aria-labelledby="auth-title" onSubmit={event => event.preventDefault()}>
        <FormField label="Email address" error={state === "fieldError" ? "Enter a valid email address." : undefined}><Input name="email" type="email" autoComplete="email" placeholder="name@futxperform.com" disabled={busy(state)} /></FormField>
        <AuthAction variant="primary" loading={busy(state)}>{busy(state) ? "Sending…" : "Send reset link"}</AuthAction>
        {notice(shown)}
        <AuthFormLinks><a href="#login">Back to sign in</a></AuthFormLinks>
      </AuthForm>
    </AuthCard>
  );
}

/** Set a new password (reset link), set your password (invitation) and change password (first sign-in): two password fields and one action. */
function Passwords({ title, description, action, busyLabel, state, server, links }: { title: string; description?: string; action: string; busyLabel: string; state: SceneState; server: Notice; links?: boolean }) {
  const mismatch = state === "fieldError";
  return (
    <AuthCard title={title} description={description}>
      <AuthForm aria-labelledby="auth-title" onSubmit={event => event.preventDefault()}>
        <PasswordField label="New password" name="password" autoComplete="new-password" disabled={busy(state)} />
        <PasswordField label="Confirm password" name="confirmPassword" autoComplete="new-password" disabled={busy(state)} error={mismatch ? "The passwords do not match." : undefined} />
        <AuthAction variant="primary" loading={busy(state)}>{busy(state) ? busyLabel : action}</AuthAction>
        {notice(pick(state, server))}
        {links && <AuthFormLinks><a href="#login">Back to sign in</a></AuthFormLinks>}
      </AuthForm>
    </AuthCard>
  );
}

function LaunchEmail({ state }: { state: SceneState }) {
  const shown = pick(state, { tone: "error", title: "Code not sent", text: "We could not send a code. Try again." }, { opensSoon: { tone: "info", title: "Opens soon", text: "Account activation opens soon." } });
  return (
    <AuthCard title="Activate your account" description="Enter the email you use with FUTXPERFORM. We will email you a 6-digit code.">
      <AuthForm aria-labelledby="auth-title" onSubmit={event => event.preventDefault()}>
        <FormField label="Email address"><Input name="email" type="email" autoComplete="email" placeholder="name@futxperform.com" disabled={busy(state)} /></FormField>
        <AuthAction variant="primary" icon="paper-plane" loading={busy(state)}>{busy(state) ? "Sending…" : "Send code"}</AuthAction>
        {notice(shown)}
        <AuthFormLinks><a href="#login">Already set a password? Sign in</a></AuthFormLinks>
      </AuthForm>
    </AuthCard>
  );
}

function LaunchCode({ state }: { state: SceneState }) {
  const [code, setCode] = useState("");
  const verify = pick(state, { tone: "error", title: "Wrong code", text: "That code did not work. 4 tries left." });
  const resend = state === "linkSent" ? { tone: "info", title: "New code sent", text: "If your email is on our list, we sent a 6-digit code. Older codes no longer work." } satisfies Notice : null;
  // The boxes empty after every refusal; a busy step shows the full code that was sent.
  const shown = state === "idle" ? code : state === "busy" ? "123456" : "";
  return (
    <AuthCard title="Enter your code" description="If your email is on our list, we sent a 6-digit code. Check your spam folder too.">
      <AuthForm aria-labelledby="auth-title" onSubmit={event => event.preventDefault()}>
        <p className="muted">Email: <strong>player@example.test</strong>. The code works for 10 minutes.</p>
        <OtpInput label="6-digit code" idPrefix="launch-code" value={shown} onChange={setCode} disabled={busy(state)} invalid={verify?.tone === "error"} />
        <AuthAction variant="primary" icon="check" loading={busy(state)} disabled={shown.length < 6}>{busy(state) ? "Checking…" : "Verify"}</AuthAction>
        {notice(verify)}
        <AuthAction variant="secondary" icon="refresh" disabled={busy(state)}>Send me a new code</AuthAction>
        {notice(resend)}
        <AuthFormLinks><Button type="button" variant="clear">Use another email</Button><a href="#help">Need help?</a></AuthFormLinks>
      </AuthForm>
    </AuthCard>
  );
}

function Expired({ state }: { state: SceneState }) {
  const shown = pick(state, { tone: "error", text: "We couldn’t send a new link. Try again." }, { linkSent: { tone: "info", text: "If that login exists, a new link is on its way." } });
  return (
    <AuthCard title="Link expired" description="This link is invalid, expired or already used. Send yourself a new one.">
      <AuthForm aria-labelledby="auth-title" onSubmit={event => event.preventDefault()}>
        <FormField label="Email for a new link" error={state === "fieldError" ? "Enter your email first." : undefined}><Input name="newLinkEmail" type="email" autoComplete="email" placeholder="name@futxperform.com" disabled={busy(state)} /></FormField>
        <AuthAction variant="primary" icon="mail" loading={busy(state)}>{busy(state) ? "Sending…" : "Send me a new link"}</AuthAction>
        {notice(shown)}
        <AuthFormLinks><a href="#login">Back to sign in</a></AuthFormLinks>
      </AuthForm>
    </AuthCard>
  );
}

const SCENES: Record<ScreenKey, { label: string; page: string; render: (state: SceneState) => ReactNode }> = {
  signIn: { label: "Sign in", page: "Sign in", render: state => <SignIn state={state} /> },
  forgot: { label: "Forgot password", page: "Forgot password", render: state => <Forgot state={state} /> },
  reset: { label: "Set new password", page: "Set new password", render: state => <Passwords state={state} title="Set a new password" action="Set new password" busyLabel="Saving…" server={{ tone: "error", title: "Password not set", text: "We couldn’t complete that request. Use a current link and try again." }} links /> },
  invite: { label: "Set your password (invite)", page: "Set your password", render: state => <Passwords state={state} title="Marcus, welcome to FUTXPERFORM" description="Choose a password to open your portal." action="Set password" busyLabel="Saving…" server={{ tone: "error", title: "Password not set", text: "We couldn’t complete that request. Try again." }} /> },
  change: { label: "Change password", page: "Set password", render: state => <Passwords state={state} title="Set your password" action="Save password" busyLabel="Saving…" server={{ tone: "error", title: "Password not saved", text: "Could not change the password." }} /> },
  launchEmail: { label: "Launch, email", page: "Activate your account", render: state => <LaunchEmail state={state} /> },
  launchCode: { label: "Launch, code", page: "Activate your account", render: state => <LaunchCode state={state} /> },
  launchPassword: { label: "Launch, password", page: "Activate your account", render: state => <Passwords state={state} title="Set your password" description="Code accepted. Choose a password for your portal. You will use it with your email to sign in." action="Set password & enter portal" busyLabel="Saving…" server={{ tone: "error", title: "Password not set", text: "We could not set your password. Try again." }} /> },
  expired: { label: "Link expired", page: "Link expired", render: state => <Expired state={state} /> },
};

export const SCREEN_LABEL = (screen: ScreenKey) => SCENES[screen].label;

/** One signed-out screen in one state, in a frame as wide as the device: the shell answers the frame's width, not the window's. */
export function AuthScene({ screen, state = "idle", device = "desktop" }: { screen: ScreenKey; state?: SceneState; device?: Device }) {
  const scene = SCENES[screen];
  return (
    <div style={{ width: DEVICE_WIDTH[device], maxWidth: "100%", margin: "0 auto" }}>
      <AuthLayout brand="FUTXPERFORM" brandHref="#login" media={media} statement={{ title: "Your pathway starts here.", description: "Onboarding, match video, and verified club trials in one place." }} features={features}
        footer={<><a href="#privacy">Privacy Policy</a><span>© {new Date().getFullYear()} FUTXPERFORM. All rights reserved.</span></>} label={scene.page}>
        {scene.render(state)}
      </AuthLayout>
    </div>
  );
}
