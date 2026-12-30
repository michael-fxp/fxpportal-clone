import type { createAccountAuth } from "./account-auth";
import { hashPassword } from "./password";
import { setPasswordStatement } from "./credentials";
import { requireSameOrigin } from "./security";
import { GENERATED_PASSWORD_REFUSED, generatedPasswordSchema } from "@/lib/generated-password";
import { can } from "@/lib/permissions";
import { z } from "zod";

const body = z.object({ password: generatedPasswordSchema });

/**
 * An admin resets an Admin, Staff or Closer password (issue #900). The request carries the password generated for this one account in the Reset password modal; it is checked
 * here, never trusted. Account status and permissions do not change. The password is stored as a hash only and is in no audit row, log or answer.
 */
export async function adminPasswordReset(database: D1Database, auth: ReturnType<typeof createAccountAuth>, request: Request, id: string): Promise<Response> {
  try {
    requireSameOrigin(request);
    const current = await auth.api.getSession({ headers: request.headers });
    if (!current) return Response.json({ error: "Sign in required." }, { status: 401 });
    if (!can(current.user, "users.manage") || current.user.status !== "active" || current.user.mustChangePassword) return Response.json({ error: "Not allowed." }, { status: 403 });
    const input = body.safeParse(await request.json().catch(() => null));
    if (!input.success) return Response.json({ error: GENERATED_PASSWORD_REFUSED }, { status: 400 });
    const target = await database.prepare("SELECT role FROM account WHERE id=?").bind(id).first<{ role: string }>();
    if (!target) return Response.json({ error: "User not found." }, { status: 404 });
    // A player, parent or partner never gets a password from an admin (plan 0059): they set their own from an emailed link, which an admin can resend.
    if (can(target, "player.self") || can(target, "parent.self") || can(target, "partner.self")) return Response.json({ error: "Players, parents and partners set their own password. Resend the invite instead." }, { status: 409 });
    const hash = await hashPassword(input.data.password);
    await database.batch([
      database.prepare("UPDATE account SET must_change_password=1,password_reset_required=0,updatedAt=CURRENT_TIMESTAMP WHERE id=?").bind(id),
      setPasswordStatement(database, id, hash),
      database.prepare("DELETE FROM session WHERE userId=?").bind(id),
      database.prepare("DELETE FROM auth_tokens WHERE account_id=?").bind(id),
      database.prepare("INSERT INTO audit_events(id,actor_user_id,action,affected_user_id,metadata_json) VALUES (?,?, 'user.password_reset',?, '{}')").bind(crypto.randomUUID(), current.user.id, id),
    ]);
    return Response.json({ success: true });
  } catch (error) {
    return error instanceof Response ? error : Response.json({ error: "Unable to reset password. Please try again." }, { status: 500 });
  }
}
