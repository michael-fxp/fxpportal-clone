import { db } from "@/server/db";
import { partnerRoute } from "@/server/partners";
import { sessionUser } from "@/server/payment-flow-runtime";

/** One partner (issue #140), admins only: PATCH renames, archives or restores it. There is no delete. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return partnerRoute(request, { database: await db() }, await sessionUser(request), (await params).id);
}
