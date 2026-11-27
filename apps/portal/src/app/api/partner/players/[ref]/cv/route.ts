import { redactEnv } from "@/server/cv-routes";
import { partnerCvRoute } from "@/server/partner-portal";
import { partnerSessionUser } from "@/server/partner-session";

/** Issue #268, slice B: the contact-free CV of one of the partner's players, by assignment ref (`partner.self`). Another partner's ref answers 404. */
export async function GET(request: Request, { params }: { params: Promise<{ ref: string }> }) {
  return partnerCvRoute(request, await redactEnv(), await partnerSessionUser(request), (await params).ref);
}
