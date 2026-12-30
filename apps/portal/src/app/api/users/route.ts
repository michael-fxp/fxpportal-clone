import { getAuth } from "@/server/auth";
import { audit, hubStatements, listUsers } from "@/server/users";
import { db } from "@/server/db";
import { withGhlUserNames } from "@/server/editor-ghl-user";
import { requireSameOrigin } from "@/server/security";
import { GENERATED_PASSWORD_REFUSED, generatedPasswordSchema } from "@/lib/generated-password";
import { MANAGED_ROLES, validateHubs } from "@/lib/hubs";
import { z } from "zod";
import { can } from "@/lib/permissions";
import { searchText } from "@/lib/search-term";

const body = z.object({ email: z.string().email(), name: z.string().min(1).max(120), role: z.enum(MANAGED_ROLES), hubs: z.array(z.string()).optional(), password: generatedPasswordSchema });

async function admin(request: Request) {
  const auth = await getAuth(), current = await auth.api.getSession({ headers: request.headers });
  if (!current?.user || !can(current.user, "users.manage") || current.user.status !== "active") throw new Response("Forbidden", { status: 403 });
  return current.user;
}

/** Admin only: the Users table, searched, filtered, sorted and paged. */
export async function GET(request: Request) {
  try {
    await admin(request);
    const p = new URL(request.url).searchParams;
    const pageSize = Number(p.get("pageSize") ?? "25");
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) return Response.json({ error: "Invalid page size." }, { status: 400 });
    const list = await listUsers(searchText(p.get("q")), p.get("role") || "", p.get("status") || "", Math.max(1, Number(p.get("page")) || 1), p.get("sort") || "createdAt", p.get("direction") || "desc", pageSize);
    return Response.json({ ...list, rows: await withGhlUserNames(list.rows) });
  } catch (error) { return error instanceof Response ? error : Response.json({ error: "Unable to load users" }, { status: 500 }); }
}

/** Admin only: invite an Admin, Staff or Closer. Body: `email`, `name`, `role`, `hubs` and `password`, write-only, the generated starting password (16 characters); it is never returned. */
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const actor = await admin(request), parsed = body.safeParse(await request.json().catch(() => null));
    // One fixed answer for a missing or refused password: no part of the request is repeated.
    if (!parsed.success) return Response.json({ error: parsed.error.issues.some(issue => issue.path[0] === "password") ? GENERATED_PASSWORD_REFUSED : "Enter a display name, a login email and a role." }, { status: 400 });
    const input = parsed.data;
    const hubs = validateHubs(input.role, input.hubs);
    const database = await db(), email = input.email.toLowerCase();
    if (await database.prepare("SELECT id FROM account WHERE email=?").bind(email).first()) return Response.json({ error: "A user with this login email already exists." }, { status: 409 });
    const auth = await getAuth(), created = await auth.api.createUser({ headers: request.headers, body: { email, name: input.name, role: input.role, password: input.password, data: { status: "invited" } } }), id = created.user.id;
    try {
      await database.batch([
        database.prepare("UPDATE account SET role=?,status='invited',emailVerified=0 WHERE id=?").bind(input.role, id),
        database.prepare("INSERT INTO invitations (id,user_id,expires_at) VALUES (?,?,datetime('now','+7 days'))").bind(crypto.randomUUID(), id),
        ...(input.role === "staff" ? await hubStatements(id, hubs) : []),
      ]);
    } catch (error) {
      // A failed invite leaves no account behind (plan 0002, defect 3, kept by plan 0081).
      await database.prepare("DELETE FROM account WHERE id=?").bind(id).run().catch(() => undefined);
      throw error;
    }
    await audit(actor.id, "user.invited", id, { role: input.role, ...(input.role === "staff" ? { hubs: hubs.join(",") } : {}) });
    return Response.json({ id, status: "invited" }, { status: 201 });
  } catch (error) {
    if (error instanceof Response) return error;
    return Response.json({ error: error instanceof Error ? error.message : "Unable to invite user" }, { status: 400 });
  }
}
