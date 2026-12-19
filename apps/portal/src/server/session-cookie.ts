/**
 * Whether the request carries the auth library's session cookie (`better-auth.session_token`, or `__Secure-better-auth.session_token` on https), signed or not.
 * Without it there is no session, so the caller can skip the library and D1: account-auth's `getSession`, and worker.ts (issue #660, `signed-out-redirect.ts`).
 * Relative imports only (none today): worker.ts bundles this file outside Next.js.
 */
export const hasSessionCookie = (headers: Headers) => !!headers.get("cookie")?.includes(".session_token=");
