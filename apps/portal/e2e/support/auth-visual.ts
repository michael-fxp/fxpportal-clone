/** Fixed, made-up values for the signed-out visual spec (e2e/05-auth-visual.spec.ts) and the script that seeds them into the local D1 only (scripts/verify/auth-visual-seed.ts). */
export const AUTH_VISUAL = {
  /** An open set-your-password link for "Marcus Visual" (64 hex characters, as the page requires). */
  inviteToken: "ab".repeat(32),
  inviteName: "Marcus Visual",
  /** An account that still has to change its password, so /change-password shows the form after sign-in. */
  changeEmail: "auth-visual-change@example.test",
  /** A local, made-up password for that account in the local D1; not a secret. */
  password: "auth-visual-Password-1",
} as const;
