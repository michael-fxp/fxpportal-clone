/**
 * Issue #545: the signed-in account of a route handler, in a module with no other import. It lived in payment-flow-runtime.ts, so each of the 80 routes that only needed the
 * session also pulled in the whole payment flow (the Acceptance Letter PDF, Zoho, Airwallex, GHL writes, the mailer) and the Worker's memory went over 128 MB.
 * Keep this file free of static imports: the auth module is loaded on first use.
 */
export async function sessionUser(request: Request) {
  const { getAuth } = await import("./auth");
  return (await (await getAuth()).api.getSession({ headers: request.headers }))?.user ?? null;
}
/** Issue #270: the signed-in parent of a parent-only route (/api/parent/...). Every other route uses `sessionUser`, which sees no session for a parent. */
export async function parentSessionUser(request: Request) {
  const { getAuth } = await import("./auth");
  return (await (await getAuth()).api.getSession({ headers: request.headers, allowParent: true }))?.user ?? null;
}
