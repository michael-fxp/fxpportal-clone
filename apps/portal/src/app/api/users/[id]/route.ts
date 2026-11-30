import { getAuth } from "@/server/auth";
import { userById, auditEvents } from "@/server/users";
import { db } from "@/server/db";
import { patchUser } from "@/server/user-admin";
import { appEnvironment } from "@/server/environment";
import { canSetFundsApprover, canSetFundsReviewer } from "@/server/payment-flow";
import { canSetVatReviewer } from "@/server/invoices";
import { can } from "@/lib/permissions";

async function admin(request: Request) {
  const a = await getAuth(), s = await a.api.getSession({ headers: request.headers });
  if (!s?.user || !can(s.user, "users.manage") || s.user.status !== "active") throw new Response("Forbidden", { status: 403 });
  return s.user;
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const viewer = await admin(request);
    const id = (await params).id, user = await userById(id);
    // Review item 1: only another funds reviewer may change the flag, never on their own account.
    return user ? Response.json({ ...user, canSetFundsReviewer: await canSetFundsReviewer(await db(), viewer.id, id).catch(() => false), canSetVatReviewer: await canSetVatReviewer(await db(), viewer.id, id).catch(() => false), canSetFundsApprover: await canSetFundsApprover(await db(), viewer.id, id).catch(() => false), audit: await auditEvents(id) }) : new Response("Not found", { status: 404 });
  } catch (e) { return e instanceof Response ? e : new Response("Error", { status: 500 }); }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return patchUser({ database: await db(), auth: await getAuth(), environment: await appEnvironment() }, request, (await params).id);
}
