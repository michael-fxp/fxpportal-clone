import { getAuth } from "@/server/auth";
import { audit, auditEvents, hubStatements, userById } from "@/server/users";
import { db, one } from "@/server/db";
import { requireSameOrigin } from "@/server/security";
import { ROLES, validateHubs } from "@/lib/hubs";
import { z } from "zod";

const patch = z.object({
  name: z.string().min(1).max(120).optional(),
  email: z.string().email().optional(),
  role: z.enum(ROLES).optional(),
  status: z.enum(["invited", "active", "disabled"]).optional(),
  hubs: z.array(z.string()).optional(),
});

async function admin(request: Request) {
  const a = await getAuth(), s = await a.api.getSession({ headers: request.headers });
  if (!s?.user || s.user.role !== "admin" || s.user.status !== "active") throw new Response("Forbidden", { status: 403 });
  return s.user;
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await admin(request);
    const id = (await params).id, user = await userById(id);
    return user ? Response.json({ ...user, audit: await auditEvents(id) }) : new Response("Not found", { status: 404 });
  } catch (e) { return e instanceof Response ? e : new Response("Error", { status: 500 }); }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireSameOrigin(request);
    const actor = await admin(request), id = (await params).id, input = patch.parse(await request.json()), target = await userById(id);
    if (!target) return new Response("Not found", { status: 404 });
    const role = input.role ?? target.role;
    if (target.role === "admin" && target.status === "active" && ((input.role && input.role !== "admin") || input.status === "disabled")) {
      const count = await one<{ n: number }>("SELECT count(*) n FROM account WHERE role='admin' AND status='active'");
      if ((count?.n ?? 0) <= 1) return Response.json({ error: "The final active admin cannot be changed or disabled." }, { status: 409 });
    }
    if (input.email && input.email.toLowerCase() !== target.email.toLowerCase()) {
      if (await one<{ id: string }>("SELECT id FROM account WHERE email=? AND id<>?", input.email.toLowerCase(), id)) return Response.json({ error: "A user with this login email already exists." }, { status: 409 });
    }
    // Staff keep their current hubs unless a new list is sent; a demoted admin starts with every hub.
    const hubs = role === "staff" ? validateHubs("staff", input.hubs ?? (target.role === "staff" && target.hubs.length ? target.hubs : undefined)) : target.hubs;
    const hubsChanged = role === "staff" && (target.role !== "staff" || hubs.join() !== target.hubs.join());
    const roleChanged = !!input.role && input.role !== target.role;
    const fields = Object.entries({ name: input.name, email: input.email?.toLowerCase(), role: input.role, status: input.status }).filter(([, v]) => v !== undefined);
    const database = await db();
    await database.batch([
      ...(fields.length ? [database.prepare(`UPDATE account SET ${fields.map(([k]) => `${k}=?`).join(",")},updatedAt=CURRENT_TIMESTAMP WHERE id=?`).bind(...fields.map(([, v]) => v), id)] : []),
      ...(hubsChanged ? await hubStatements(id, hubs) : []),
      ...(roleChanged || hubsChanged || input.status === "disabled" ? [database.prepare("DELETE FROM session WHERE userId=?").bind(id)] : []),
    ]);
    if (fields.length) await audit(actor.id, "user.updated", id, Object.fromEntries(fields.map(([k, v]) => [k, String(v)])));
    if (hubsChanged) await audit(actor.id, "user.hubs_changed", id, { before: target.role === "staff" ? target.hubs.join(",") : "all", after: hubs.join(",") });
    const user = await userById(id);
    return Response.json({ ...user, audit: await auditEvents(id) });
  } catch (e) {
    if (e instanceof Response) return e;
    return Response.json({ error: e instanceof Error ? e.message : "Unable to update user" }, { status: 400 });
  }
}
