import { getAuth } from "@/server/auth";
import { userById, auditEvents } from "@/server/users";
import { db } from "@/server/db";
import { patchUser } from "@/server/user-admin";
import { appEnvironment } from "@/server/environment";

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
  return patchUser({ database: await db(), auth: await getAuth(), environment: await appEnvironment() }, request, (await params).id);
}
