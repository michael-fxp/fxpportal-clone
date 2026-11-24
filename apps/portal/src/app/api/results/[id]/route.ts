import { resultRoute } from "@/server/journey-admin";
import { db } from "@/server/db";
import { sessionUser } from "@/server/payment-flow-runtime";

/** One Results row (issue #184), admins only: PATCH the fields, or `{ archived }`. There is no delete. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return resultRoute(request, { database: await db() }, await sessionUser(request), (await params).id);
}
