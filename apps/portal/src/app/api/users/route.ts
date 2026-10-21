import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getAuth } from "@/server/auth";
import { audit, hubStatements, listUsers } from "@/server/users";
import { db } from "@/server/db";
import { requireSameOrigin } from "@/server/security";
import { ROLES, validateHubs } from "@/lib/hubs";
import { z } from "zod";

const body = z.object({ email: z.string().email(), name: z.string().min(1).max(120), role: z.enum(ROLES), hubs: z.array(z.string()).optional() });

async function admin(request: Request) {
  const auth = await getAuth(), current = await auth.api.getSession({ headers: request.headers });
  if (!current?.user || current.user.role !== "admin" || current.user.status !== "active") throw new Response("Forbidden", { status: 403 });
  return current.user;
}

export async function GET(request: Request) {
  try {
    await admin(request);
    const p = new URL(request.url).searchParams;
    return Response.json(await listUsers(p.get("q") || "", p.get("role") || "", p.get("status") || "", Math.max(1, Number(p.get("page")) || 1), p.get("sort") || "createdAt", p.get("direction") || "desc"));
  } catch (error) { return error instanceof Response ? error : Response.json({ error: "Unable to load users" }, { status: 500 }); }
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const actor = await admin(request), input = body.parse(await request.json());
    const hubs = validateHubs(input.role, input.hubs);
    const runtime = (await getCloudflareContext({ async: true })).env as unknown as Record<string, unknown>;
    const database = await db(), email = input.email.toLowerCase();
    if (await database.prepare("SELECT id FROM account WHERE email=?").bind(email).first()) return Response.json({ error: "A user with this login email already exists." }, { status: 409 });
    const auth = await getAuth(), created = await auth.api.createUser({ headers: request.headers, body: { email, name: input.name, role: input.role, data: { status: "invited" } } }), id = created.user.id;
    await database.batch([
      database.prepare("UPDATE account SET role=?,status='invited',emailVerified=0 WHERE id=?").bind(input.role, id),
      database.prepare("INSERT INTO invitations (id,user_id,expires_at) VALUES (?,?,datetime('now','+7 days'))").bind(crypto.randomUUID(), id),
      ...(input.role === "staff" ? await hubStatements(id, hubs) : []),
    ]);
    await auth.api.requestPasswordReset({ body: { email, redirectTo: `${typeof runtime.APP_URL === "string" ? runtime.APP_URL : new URL(request.url).origin}/accept-invite` } });
    await audit(actor.id, "user.invited", id, { role: input.role, ...(input.role === "staff" ? { hubs: hubs.join(",") } : {}) });
    return Response.json({ id, status: "invited" }, { status: 201 });
  } catch (error) {
    if (error instanceof Response) return error;
    return Response.json({ error: error instanceof Error ? error.message : "Unable to invite user" }, { status: 400 });
  }
}
