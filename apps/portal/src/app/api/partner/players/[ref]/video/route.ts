import { redactEnv } from "@/server/cv-routes";
import { partnerVideoRoute } from "@/server/partner-portal";
import { partnerSessionUser } from "@/server/partner-session";

/** Issue #268, slice B: the full final highlight video of one of the partner's players, by assignment ref, with Range (`partner.self`). Another partner's ref answers 404. */
export async function GET(request: Request, { params }: { params: Promise<{ ref: string }> }) {
  return partnerVideoRoute(request, await redactEnv(), await partnerSessionUser(request), (await params).ref);
}
