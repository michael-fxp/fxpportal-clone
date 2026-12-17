import { playerApi } from "@/server/portal-context";
import { db } from "@/server/db";
import { envValue } from "@/server/runtime-env";
import { settleDateRoute } from "@/server/shortlist";

/** Issue #297: the signed-in player's settle date for an outstanding balance. GET reads the card; PUT `{ submissionId, settleOn }` saves the date. 404 while `shortlist_v1` is off. */
async function handle(request: Request) {
  const zone = (await envValue("BUSINESS_TIME_ZONE").catch(() => undefined)) || "Asia/Manila";
  return playerApi(request, async user => settleDateRoute(request, { database: await db(), zone }, user));
}
export const GET = handle;
export const PUT = handle;
