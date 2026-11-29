import { db } from "@/server/db";
import { appEnvironment } from "@/server/environment";
import { ghlSyncRoute } from "@/server/ghl-sync";
import { sessionUser } from "@/server/payment-flow-runtime";

/** Issue #329: the GHL sync switch on staging, for admins (404 on any other environment). */
async function handle(request: Request) {
  const environment = await appEnvironment();
  if (environment !== "staging") return new Response("Not found", { status: 404 });
  return ghlSyncRoute(request, { environment, database: db }, await sessionUser(request));
}
export const GET = handle;
export const PUT = handle;
