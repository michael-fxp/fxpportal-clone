import { db } from "@/server/db";
import { contactSyncCronRoute } from "@/server/contact-sync-cron";
import { sessionUser } from "@/server/session-user";

/** The scheduled contact sync switch in Settings, for admins, on every environment. */
async function handle(request: Request) {
  return contactSyncCronRoute(request, { database: db }, await sessionUser(request));
}
export const GET = handle;
export const PUT = handle;
