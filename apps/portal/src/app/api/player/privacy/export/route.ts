import { getCloudflareContext } from "@opennextjs/cloudflare";
import { sessionUser } from "@/server/payment-flow-runtime";
import { exportRoute } from "@/server/privacy";

/** Issue #279: "Download my data". The signed-in player's own data as JSON; the account is the session's, never the URL's. */
export async function GET(request: Request) {
  const { env } = await getCloudflareContext({ async: true });
  return exportRoute(request, { database: env.DB as D1Database }, await sessionUser(request));
}
