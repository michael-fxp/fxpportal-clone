import { db } from "@/server/db";
import { requestQueueRoute } from "@/server/opportunity-request-queue";
import { envValue } from "@/server/runtime-env";
import { sessionUser } from "@/server/session-user";

export const dynamic = "force-dynamic";

/** Issue #862: one page of the player requests, filtered by the query string. `opportunities.manage` (admins and Recruitment staff). Read only. */
export async function GET(request: Request) {
  return requestQueueRoute(request, async () => ({ database: await db(), zone: (await envValue("BUSINESS_TIME_ZONE").catch(() => undefined)) || undefined }), await sessionUser(request));
}
