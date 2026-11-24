import { lineRoute } from "@/server/line-library";
import { db } from "@/server/db";
import { sessionUser } from "@/server/payment-flow-runtime";

/** One Line library row (issue #199), admins only: PATCH the problem line, fix line, group, sort order and active. There is no delete. */
export async function PATCH(request: Request, { params }: { params: Promise<{ key: string }> }) {
  return lineRoute(request, { database: await db() }, await sessionUser(request), (await params).key);
}
