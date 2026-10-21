import type { createAccountAuth } from "./account-auth";
import { DEFAULT_PASSWORD } from "./default-password";
import { hashPassword } from "./password";
import { requireSameOrigin } from "./security";

/** Reset credentials without changing account status or permissions. */
export async function resetDefaultPassword(database: D1Database, auth: ReturnType<typeof createAccountAuth>, request: Request, id: string): Promise<Response> {
  try {
    requireSameOrigin(request);
    const current = await auth.api.getSession({ headers: request.headers });
    if (!current) return Response.json({ error: "Sign in required." }, { status: 401 });
    if (current.user.role !== "admin" || current.user.status !== "active" || current.user.mustChangePassword) return Response.json({ error: "Not allowed." }, { status: 403 });
    if (!await database.prepare("SELECT id FROM account WHERE id=?").bind(id).first()) return Response.json({ error: "User not found." }, { status: 404 });
    const hash = await hashPassword(DEFAULT_PASSWORD);
    await database.batch([
      database.prepare("UPDATE account SET password_hash=?,must_change_password=1,password_reset_required=0,updatedAt=CURRENT_TIMESTAMP WHERE id=?").bind(hash, id),
      database.prepare("DELETE FROM session WHERE userId=?").bind(id),
      database.prepare("DELETE FROM auth_tokens WHERE account_id=?").bind(id),
      database.prepare("INSERT INTO audit_events(id,actor_user_id,action,affected_user_id,metadata_json) VALUES (?,?, 'user.password_reset_to_default',?, '{}')").bind(crypto.randomUUID(), current.user.id, id),
    ]);
    return Response.json({ success: true });
  } catch (error) {
    return error instanceof Response ? error : Response.json({ error: "Unable to reset password. Please try again." }, { status: 500 });
  }
}
