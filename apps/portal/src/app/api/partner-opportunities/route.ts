import { db } from "@/server/db";
import { staffPartnerOpportunitiesRoute } from "@/server/partner-opportunities";
import { sessionUser } from "@/server/payment-flow-runtime";

/** Issue #268, slice C: every partner submission for the Opportunities log's "From partners" list (`opportunities.manage`). */
export async function GET(request: Request) {
  return staffPartnerOpportunitiesRoute(request, { database: await db() }, await sessionUser(request));
}
