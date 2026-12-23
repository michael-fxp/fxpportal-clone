import { z } from "zod";
import type { createAccountAuth } from "./account-auth";
import { FINAL_APPROVER_MESSAGE, approverIneligibility } from "@/lib/player-approvals";
import { MANAGED_ROLES, validateHubs } from "@/lib/hubs";
import { GHL_USERS_FAILED, ghlUserHolder, readGhlUsers } from "./editor-ghl-user";
import type { GhlUserDeps } from "./editor-ghl-user";
import { audit, auditEvents, hubStatements, otherActiveApprovers, userById } from "./users";
import { requireSameOrigin } from "./security";
import { stagingEmailAllowed, STAGING_EMAIL_MESSAGE } from "@/lib/mail-guard";
import type { AppEnvironment } from "@/lib/version";
import { whatsappDigits } from "@/lib/whatsapp";
import { can, isHighlightEditor } from "@/lib/permissions";
import { requeueOwnerWrites } from "./video-ghl-writes";

/**
 * Account changes by an admin: the user PATCH and the Player Approver switch. Each handler takes its database and auth so tests can run it
 * against a local D1. The acting admin must be active and have finished their password change (401 without a session, 403 otherwise).
 * The Player Approver flag is only ever changed here, never by the user PATCH: a flag sent to PATCH is ignored.
 */
export type UserAdminDeps = { database: D1Database; auth: ReturnType<typeof createAccountAuth> };
/** The user PATCH can change an email, so it needs the environment for the staging guard. Required, so a caller that leaves it out fails the type check (plan 0081, retro round 1). */
export type UserPatchDeps = UserAdminDeps & GhlUserDeps & { environment: AppEnvironment };

const patch = z.object({
  name: z.string().min(1).max(120).optional(),
  email: z.string().email().optional(),
  role: z.enum(MANAGED_ROLES).optional(),
  status: z.enum(["invited", "active", "disabled"]).optional(),
  hubs: z.array(z.string()).optional(),
  // Issue #181: the closer's WhatsApp number on their players' contacts card. Empty clears it; anything else must be an E.164 number.
  whatsapp: z.string().max(32).optional(),
  // Issue #724: the GHL user of a Highlight Editor; null clears it.
  ghlUserId: z.string().min(1).max(64).nullable().optional(),
});
const approverBody = z.strictObject({ enabled: z.boolean() });
const STALE = "This account changed since you opened it. Reload and try again.";
const ghlUserTaken = (holder: string) => Response.json({ error: `This GHL user is already linked to ${holder}.` }, { status: 409 });

async function actingAdmin(deps: UserAdminDeps, request: Request) {
  const current = await deps.auth.api.getSession({ headers: request.headers });
  if (!current) throw Response.json({ error: "Sign in required." }, { status: 401 });
  if (!can(current.user, "users.manage") || current.user.status !== "active" || current.user.mustChangePassword) throw Response.json({ error: "Not allowed." }, { status: 403 });
  return current.user;
}

/** Edits name, email, role, status, hubs and the GHL user. Changing the role or disabling the account signs the user out. */
export async function patchUser(deps: UserPatchDeps, request: Request, id: string): Promise<Response> {
  try {
    requireSameOrigin(request);
    const actor = await actingAdmin(deps, request), input = patch.parse(await request.json()), target = await userById(id, deps.database);
    if (!target) return new Response("Not found", { status: 404 });
    // Issue #268: a partner login keeps its role (it is linked to a partner on /partners); disable it here or archive the partner instead.
    if (input.role && input.role !== target.role && can(target, "partner.self")) return Response.json({ error: "A partner login keeps the Partner role." }, { status: 409 });
    const role = input.role ?? target.role;
    const status = input.status ?? target.status;
    if (target.role === "admin" && target.status === "active" && ((input.role && input.role !== "admin") || input.status === "disabled")) {
      const count = await deps.database.prepare("SELECT count(*) n FROM account WHERE role='admin' AND status='active'").first<{ n: number }>();
      if ((count?.n ?? 0) <= 1) return Response.json({ error: "The final active admin cannot be changed or disabled." }, { status: 409 });
    }
    // Leaving the approver state (demoted, or no longer an active admin) clears the flag. The last active approver cannot leave without a replacement.
    const losesApprover = target.isPlayerApprover && (role !== "admin" || status !== "active");
    if (losesApprover && await otherActiveApprovers(id, deps.database) === 0) return Response.json({ error: FINAL_APPROVER_MESSAGE }, { status: 409 });
    if (input.email && input.email.toLowerCase() !== target.email.toLowerCase()) {
      if (!stagingEmailAllowed(deps.environment, input.email)) return Response.json({ error: STAGING_EMAIL_MESSAGE }, { status: 400 });
      if (await deps.database.prepare("SELECT id FROM account WHERE email=? AND id<>?").bind(input.email.toLowerCase(), id).first()) return Response.json({ error: "A user with this login email already exists." }, { status: 409 });
    }
    // Staff keep their current hubs unless a new list is sent; a demoted admin starts with every hub.
    const hubs = role === "staff" ? validateHubs("staff", input.hubs ?? (target.role === "staff" && target.hubs.length ? target.hubs : undefined)) : target.hubs;
    const hubsChanged = role === "staff" && (target.role !== "staff" || hubs.join() !== target.hubs.join());
    const roleChanged = !!input.role && input.role !== target.role;
    let whatsapp: string | null | undefined;
    if (input.whatsapp !== undefined) {
      const digits = whatsappDigits(input.whatsapp);
      if (input.whatsapp.trim() && !digits) return Response.json({ error: "Enter the WhatsApp number in international format, such as +44 7700 900123." }, { status: 400 });
      whatsapp = digits ? `+${digits}` : null;
    }
    // Issue #724: undefined leaves the GHL user as it is. It belongs to Highlight Editors only, so it goes when the account stops being one.
    const editor = isHighlightEditor({ role, hubs }), database = deps.database;
    let ghlUserId = input.ghlUserId === target.ghlUserId ? undefined : input.ghlUserId;
    if (ghlUserId && !editor) return Response.json({ error: "Only a Highlight Editor can have a GHL user." }, { status: 400 });
    if (!editor && target.ghlUserId) ghlUserId = null;
    if (ghlUserId) {
      const listed = await readGhlUsers(deps.ghl).catch(() => null);
      if (!listed) return Response.json({ error: GHL_USERS_FAILED }, { status: 502 });
      if (!listed.some(entry => entry.id === ghlUserId)) return Response.json({ error: "Choose a user from the GHL list." }, { status: 400 });
      const holder = await ghlUserHolder(database, ghlUserId, id);
      if (holder) return ghlUserTaken(holder);
    }
    const fields = Object.entries({ name: input.name, email: input.email?.toLowerCase(), role: input.role, status: input.status, whatsapp, ghl_user_id: ghlUserId }).filter(([, v]) => v !== undefined);
    const statements = [
      ...(fields.length ? [database.prepare(`UPDATE account SET ${fields.map(([k]) => `${k}=?`).join(",")},updatedAt=CURRENT_TIMESTAMP WHERE id=?`).bind(...fields.map(([, v]) => v), id)] : []),
      ...(hubsChanged ? await hubStatements(id, hubs, database) : []),
      ...(losesApprover ? [database.prepare("UPDATE account SET is_player_approver=0,updatedAt=CURRENT_TIMESTAMP WHERE id=?").bind(id)] : []),
      ...(roleChanged || hubsChanged || input.status === "disabled" ? [database.prepare("DELETE FROM session WHERE userId=?").bind(id)] : []),
      ...(ghlUserId ? [requeueOwnerWrites(database, id, new Date().toISOString())] : []),
    ];
    // D1 refuses an empty batch (a save of the value already stored).
    try { if (statements.length) await database.batch(statements); }
    catch (error) {
      // Two admins picked one GHL user at once: the unique index refused this save.
      const holder = ghlUserId && await ghlUserHolder(database, ghlUserId, id);
      if (holder) return ghlUserTaken(holder);
      throw error;
    }
    if (fields.length) await audit(actor.id, "user.updated", id, Object.fromEntries(fields.map(([k, v]) => [k, String(v ?? "")])), database);
    if (hubsChanged) await audit(actor.id, "user.hubs_changed", id, { before: target.role === "staff" ? target.hubs.join(",") : "all", after: hubs.join(",") }, database);
    if (losesApprover) await audit(actor.id, "user.player_approver_changed", id, { before: "true", after: "false", reason: role !== "admin" ? "role_changed" : "status_changed" }, database);
    const user = await userById(id, database);
    return Response.json({ ...user, audit: await auditEvents(id, database) });
  } catch (e) {
    if (e instanceof Response) return e;
    return Response.json({ error: e instanceof Error ? e.message : "Unable to update user" }, { status: 400 });
  }
}

/**
 * Sets or clears the Player Approver flag. Only an active admin can be designated; clearing it is refused when it is the last active approver.
 * The write repeats the rule in its WHERE clause, so a change made after the read is not applied. The change takes effect on the next request,
 * because approval decisions read the flag from the database each time.
 */
export async function setPlayerApprover(deps: UserAdminDeps, request: Request, id: string): Promise<Response> {
  try {
    requireSameOrigin(request);
    const actor = await actingAdmin(deps, request);
    const parsed = approverBody.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return Response.json({ error: "Invalid request." }, { status: 400 });
    const database = deps.database;
    const target = await userById(id, database);
    if (!target) return Response.json({ error: "User not found." }, { status: 404 });
    const enabled = parsed.data.enabled;
    // Saving the current value changes nothing and writes no audit event.
    if (enabled === target.isPlayerApprover) return Response.json({ ...target, audit: await auditEvents(id, database) });
    if (enabled) {
      const blocked = approverIneligibility(target);
      if (blocked) return Response.json({ error: blocked }, { status: 409 });
      const result = await database.prepare("UPDATE account SET is_player_approver=1,updatedAt=CURRENT_TIMESTAMP WHERE id=? AND role='admin' AND status='active' AND is_player_approver=0").bind(id).run();
      if (result.meta.changes !== 1) return Response.json({ error: STALE }, { status: 409 });
    } else {
      const result = await database.prepare(`UPDATE account SET is_player_approver=0,updatedAt=CURRENT_TIMESTAMP WHERE id=? AND is_player_approver=1
        AND EXISTS (SELECT 1 FROM account o WHERE o.role='admin' AND o.status='active' AND o.is_player_approver=1 AND o.id<>?)`).bind(id, id).run();
      if (result.meta.changes !== 1) return Response.json({ error: await otherActiveApprovers(id, database) === 0 ? FINAL_APPROVER_MESSAGE : STALE }, { status: 409 });
    }
    await audit(actor.id, "user.player_approver_changed", id, { before: String(target.isPlayerApprover), after: String(enabled) }, database);
    const user = await userById(id, database);
    return Response.json({ ...user, audit: await auditEvents(id, database) });
  } catch (error) {
    if (error instanceof Response) return error;
    return Response.json({ error: "Unable to update the Player Approver setting." }, { status: 500 });
  }
}
