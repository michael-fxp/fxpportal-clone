import { z } from "zod";
import type { SessionUser } from "./account-auth";
import type { GhlContact } from "@/lib/players";
import { hashPassword } from "./password";
import { setPasswordStatement } from "./credentials";
import { requireSameOrigin } from "./security";
import type { AppEnvironment } from "@/lib/version";
import { can } from "@/lib/permissions";

const input = z.strictObject({ contactId: z.string().min(1).max(100), password: z.string().min(8).max(256), mustChangePassword: z.boolean() });
type Deps = { environment: AppEnvironment; database: D1Database; session: (request: Request) => Promise<SessionUser | null>; contact: (id: string) => Promise<GhlContact | undefined> };

/** Staging-only, admin-controlled test credentials. Reads identity from GHL, never sends mail or writes GHL. Existing credentials are never reset here. */
export async function createStagingPlayerCredentials(request: Request, deps: Deps): Promise<Response> {
  try {
    if (deps.environment !== "staging") return new Response("Not found", { status: 404 });
    requireSameOrigin(request);
    const actor = await deps.session(request);
    if (!actor) return Response.json({ error: "Sign in required." }, { status: 401 });
    if (!can(actor, "staging.credentials") || actor.status !== "active" || actor.mustChangePassword) return Response.json({ error: "Not allowed." }, { status: 403 });
    const body = input.parse(await request.json());
    const contact = await deps.contact(body.contactId);
    if (!contact) return Response.json({ error: "GHL player not found." }, { status: 404 });
    const email = z.string().email().parse(contact.email).trim().toLowerCase();
    const name = [contact.firstName, contact.lastName].filter(Boolean).join(" ").trim() || email;
    const database = deps.database;
    if (await database.prepare("SELECT id FROM account WHERE email=? COLLATE NOCASE").bind(email).first()) return Response.json({ error: "An account already exists. No password was changed." }, { status: 409 });
    if (await database.prepare("SELECT account_id FROM player_account_contacts WHERE contact_id=?").bind(contact.id).first()) return Response.json({ error: "This GHL player already has a login. No password was changed." }, { status: 409 });
    const id = crypto.randomUUID();
    const hash = await hashPassword(body.password);
    await database.batch([
      database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,password_reset_required,must_change_password) VALUES (?,?,?,1,'player','active',0,?)").bind(id, name, email, body.mustChangePassword ? 1 : 0),
      setPasswordStatement(database, id, hash),
      // The account's own GHL contact, for resolveOwnContact when no submission links them.
      database.prepare("INSERT INTO player_account_contacts(account_id,contact_id,created_by) VALUES (?,?,?)").bind(id, contact.id, actor.id),
      database.prepare("UPDATE onboarding_submissions SET player_account_id=? WHERE ghl_contact_id=? AND lower(player_email)=? AND player_account_id IS NULL").bind(id, contact.id, email),
      database.prepare("INSERT INTO audit_events(id,actor_user_id,action,affected_user_id,metadata_json) VALUES (?,?,?,?,?)").bind(crypto.randomUUID(), actor.id, "staging.player_credentials_created", id, JSON.stringify({ contactId: contact.id, mustChangePassword: body.mustChangePassword })),
    ]);
    return Response.json({ id, email, name, role: "player", status: "active", mustChangePassword: body.mustChangePassword }, { status: 201, headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof z.ZodError || error instanceof SyntaxError) return Response.json({ error: "Invalid request or GHL email." }, { status: 400 });
    console.error(JSON.stringify({ event: "staging_player_credentials_failed" }));
    return Response.json({ error: "Unable to create player credentials." }, { status: 500 });
  }
}
