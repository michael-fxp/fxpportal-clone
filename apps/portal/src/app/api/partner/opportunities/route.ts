import { db } from "@/server/db";
import { partnerOpportunitiesRoute } from "@/server/partner-opportunities";
import { partnerSessionUser } from "@/server/partner-session";

/** Issue #268, slice C: the signed-in partner's own opportunity submissions (GET) and a new one (POST), `partner.self` only. */
export async function GET(request: Request) {
  return partnerOpportunitiesRoute(request, { database: await db() }, await partnerSessionUser(request));
}
export async function POST(request: Request) {
  return partnerOpportunitiesRoute(request, { database: await db() }, await partnerSessionUser(request));
}
