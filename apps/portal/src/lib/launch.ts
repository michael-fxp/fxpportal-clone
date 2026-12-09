/**
 * Issue #478: /launch, where an existing player imported from GHL activates their portal login with a 6-digit email code. Pure: the rules and the words (the page loads it).
 * The emails are `lib/launch-mail.ts`, the service `server/launch.ts`, the page `app/(auth)/launch`.
 */

/** Issue #503: the portal_settings key of the launch mode (`off` / `pilot` / `everyone`; off when missing or unknown). It replaced the #478 switch `launch_enabled`. */
export const LAUNCH_SETTING = "launch_mode";
export const LAUNCH_MODES = ["off", "pilot", "everyone"] as const;
export type LaunchMode = (typeof LAUNCH_MODES)[number];
export const launchModeOf = (value: unknown): LaunchMode => (LAUNCH_MODES as readonly unknown[]).includes(value) ? value as LaunchMode : "off";
export const LAUNCH_MODE_LABELS: Record<LaunchMode, string> = { off: "Off", pilot: "Pilot", everyone: "Everyone" };
export const LAUNCH_PATH = "/launch";
/** The 6-digit code rules shared with #271 (28 Nov 2026). */
export const CODE_LENGTH = 6;
/** Issue #503 decision 1: a code lives 15 minutes. */
export const CODE_TTL_MINUTES = 15;
export const CODE_TTL_SECONDS = CODE_TTL_MINUTES * 60;
export const MAX_ATTEMPTS = 5;
export const RESEND_COOLDOWN_SECONDS = 60;
/** Issue #503 decision 2: at most 3 codes per hour and 5 per day per email (the 60 s cooldown and the IP limit stay). */
export const SENDS_PER_EMAIL_PER_HOUR = 3;
export const SENDS_PER_EMAIL_PER_DAY = 5;
export const SENDS_PER_IP_PER_HOUR = 20;
/** Guesses and Set password tries per IP per hour, across emails: slows a guess spread over many codes. */
export const CHECKS_PER_IP_PER_HOUR = 60;
export const HANDOFF_TTL_SECONDS = 15 * 60;
/** The HttpOnly cookie that carries the handoff token from Verify to Set password; scoped to the launch APIs. */
export const HANDOFF_COOKIE = "fxp_launch_handoff";
export const HANDOFF_COOKIE_PATH = "/api/launch";
/** The player statuses whose imported login can launch (decision 1): every status. */
export const LAUNCH_STATUSES = ["active", "onboarding", "completed", "paused"] as const;
export const PASSWORD_MIN = 8, PASSWORD_MAX = 256;

/** The one public answer to Send code, whatever the email (anti-enumeration). */
export const SENT_ANSWER = "If your email is on our list, we sent a 6-digit code.";
/** The support address (the same as the emails' EMAIL_SUPPORT_ADDRESS; kept here so the page does not load the email code). */
export const LAUNCH_SUPPORT = "onboarding@futxperform.com";
export const SENT_HINT = `It can take a minute. Check your spam folder too. Nothing after a few minutes? Email ${LAUNCH_SUPPORT}.`;
export const OPENS_SOON_ANSWER = "Account activation opens soon.";
/** Issue #503 decision 3: over the hourly or the daily cap of codes for one email. */
export const TOO_MANY_CODES_ANSWER = `Too many codes. Try again tomorrow or email ${LAUNCH_SUPPORT}.`;
export const EXPIRED_ANSWER = "This code no longer works. Select Send me a new code.";
export const LOCKED_ANSWER = "Too many wrong tries, so this code no longer works. Select Send me a new code.";
export const HANDOFF_ANSWER = "This step timed out. Enter your email again to get a new code.";
export const wrongAnswer = (left: number) => `That code is not right. ${left} ${left === 1 ? "try" : "tries"} left.`;

/** The digits of a typed or pasted code, or null when it is not exactly 6 digits. */
export const codeOf = (value: unknown): string | null => typeof value === "string" && /^\d{6}$/.test(value.trim()) ? value.trim() : null;

/** A uniform 6-digit code from the platform's CSPRNG (rejection sampling, so no digit string is likelier than another). */
export function newCode(random: (bytes: Uint32Array) => Uint32Array = bytes => crypto.getRandomValues(bytes)): string {
  const limit = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
  for (;;) {
    const [value] = random(new Uint32Array(1));
    if (value < limit) return String(value % 1_000_000).padStart(CODE_LENGTH, "0");
  }
}

/** Two hex digests compared without an early exit. */
export function sameDigest(a: string, b: string): boolean {
  let difference = a.length ^ b.length;
  for (let index = 0; index < Math.max(a.length, b.length); index++) difference |= (a.charCodeAt(index) || 0) ^ (b.charCodeAt(index) || 0);
  return difference === 0;
}

/** The handoff cookie: HttpOnly, Secure, SameSite=Lax, only sent to the launch APIs. `maxAge` 0 clears it. */
export const handoffCookie = (token: string, maxAge = HANDOFF_TTL_SECONDS) =>
  `${HANDOFF_COOKIE}=${token}; Path=${HANDOFF_COOKIE_PATH}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
export const clearedHandoffCookie = () => handoffCookie("", 0);
/** The handoff token in a Cookie header, or null. */
export function handoffFrom(cookie: string | null): string | null {
  for (const part of (cookie ?? "").split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === HANDOFF_COOKIE) { const value = rest.join("="); return /^[a-f0-9]{64}$/.test(value) ? value : null; }
  }
  return null;
}
