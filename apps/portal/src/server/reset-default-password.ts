import type { createAccountAuth } from "./account-auth";
import { DEFAULT_PASSWORD } from "./default-password";
import { hashPassword } from "./password";
import { setPasswordStatement } from "./credentials";
import { requireSameOrigin } from "./security";
import { can } from "@/lib/permissions";

/** Reset credentials without changing account status or permissions. */
export async function resetDefaultPassword(database: D1Database, auth: ReturnType<typeof createAccountAuth>, request: Request, id: string): Promise<Response> {
  try {
    requireSameOrigin(request);
    const current = await auth.api.getSession({ headers: request.headers });
    if (!current) return Response.json({ error: "Sign in required." }, { status: 401 });
    if (!can(current.user, "users.manage") || current.user.status !== "active" || current.user.mustChangePassword) return Response.json({ error: "Not allowed." }, { status: 403 });
    const target = await database.prepare("SELECT role FROM account WHERE id=?").bind(id).first<{ role: string }>();
    if (!target) return Response.json({ error: "User not found." }, { status: 404 });
    // A player never gets a shared password (plan 0059): they set their own from an activation link, which an admin can resend.
    if (can(target, "player.self")) return Response.json({ error: "Players do not use the default password. Resend the invite instead." }, { status: 409 });
    const hash = await hashPassword(DEFAULT_PASSWORD);
    await database.batch([
      database.prepare("UPDATE account SET must_change_password=1,password_reset_required=0,updatedAt=CURRENT_TIMESTAMP WHERE id=?").bind(id),
      setPasswordStatement(database, id, hash),
      database.prepare("DELETE FROM session WHERE userId=?").bind(id),
      database.prepare("DELETE FROM auth_tokens WHERE account_id=?").bind(id),
      database.prepare("INSERT INTO audit_events(id,actor_user_id,action,affected_user_id,metadata_json) VALUES (?,?, 'user.password_reset_to_default',?, '{}')").bind(crypto.randomUUID(), current.user.id, id),
    ]);
    return Response.json({ success: true });
  } catch (error) {
    return error instanceof Response ? error : Response.json({ error: "Unable to reset password. Please try again." }, { status: 500 });
  }
}
