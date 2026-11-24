import { opportunityRoute } from "@/server/journey-admin";
import { db } from "@/server/db";
import { sessionUser } from "@/server/payment-flow-runtime";

/** One Opportunities log row (issue #179), admins only: PATCH the fields, or `{ archived }`. There is no delete. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return opportunityRoute(request, { database: await db() }, await sessionUser(request), (await params).id);
}
