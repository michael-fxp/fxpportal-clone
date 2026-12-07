import { bankRowRoute } from "@/server/opportunity-bank";
import { db } from "@/server/db";
import { sessionUser } from "@/server/payment-flow-runtime";

/** Issue #462: one Opportunity Bank row (`opportunities.manage`): PATCH the fields, or `{ archived }` to archive or restore. There is no delete. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return bankRowRoute(request, { database: await db() }, await sessionUser(request), (await params).id);
}
