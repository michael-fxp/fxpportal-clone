import { getAuth } from "@/server/auth";
import { flowDeps } from "@/server/payment-flow-runtime";
import { approvedCv } from "@/server/cv";
import { hostedCvAvailable } from "@/server/cv-redact";
import { redactEnv } from "@/server/cv-routes";
import { requestPreviewRoute } from "@/server/opportunity-request-queue";
import { requestStatusRoute } from "@/server/opportunity-requests";
import { envValue } from "@/server/runtime-env";
import { sessionUser } from "@/server/session-user";

export const dynamic = "force-dynamic";

/** Issue #862: the preview of one request on the Player requests tab, with the staff-only notes. `opportunities.manage` (admins and Recruitment staff). Read only. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return requestPreviewRoute(async () => {
    const env = await redactEnv();
    return { database: env.DB, zone: (await envValue("BUSINESS_TIME_ZONE").catch(() => undefined)) || undefined,
      hostedCv: async contactId => { const cv = await approvedCv(env.DB, contactId); return cv ? hostedCvAvailable(env, cv) : false; } };
  }, await sessionUser(request), (await params).id);
}

/**
 * Issue #231: an admin sets an opportunity request's status (`{ status }`: sent_to_club, not_a_fit or closed) on the Opportunities log or the player record.
 * Issue #267: `{ status: "club_responded" }` marks the club's response; the player is notified and emailed (the mail guard applies).
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const current = await (await getAuth()).api.getSession({ headers: request.headers });
  return requestStatusRoute(request, await flowDeps(request.url), current?.user, (await params).id);
}
