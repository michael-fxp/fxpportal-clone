import { redactEnv } from "@/server/cv-routes";
import { partnerPlayersRoute } from "@/server/partner-portal";
import { partnerSessionUser } from "@/server/partner-session";

/** Issue #268, slice B: the signed-in partner's assigned players, allow-listed fields only (`partner.self`). */
export async function GET(request: Request) {
  return partnerPlayersRoute(request, await redactEnv(), await partnerSessionUser(request));
}
