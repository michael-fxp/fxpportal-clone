import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { envValue } from "@/server/runtime-env";
import { settleDateRoute } from "@/server/shortlist";

/** Issue #297: the signed-in player's settle date for an outstanding balance. GET reads the card; PUT `{ submissionId, settleOn }` saves the date. 404 while `shortlist_v1` is off. */
async function handle(request: Request) {
  const current = await (await getAuth()).api.getSession({ headers: request.headers });
  const zone = (await envValue("BUSINESS_TIME_ZONE").catch(() => undefined)) || "Asia/Manila";
  return settleDateRoute(request, { database: await db(), zone }, current?.user);
}
export const GET = handle;
export const PUT = handle;
