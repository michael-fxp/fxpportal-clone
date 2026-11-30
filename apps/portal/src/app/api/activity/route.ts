import { activityRoute } from "@/server/activity-log";
import { db } from "@/server/db";
import { sessionUser } from "@/server/payment-flow-runtime";
import { envValue } from "@/server/runtime-env";

export const dynamic = "force-dynamic";

/** The activity log of all players (issue #275), admins only: GET one page, filtered by the query string. Read only. */
export async function GET(request: Request) {
  const zone = (await envValue("BUSINESS_TIME_ZONE").catch(() => undefined)) || "Asia/Manila";
  return activityRoute(request, { database: await db(), zone }, await sessionUser(request));
}
