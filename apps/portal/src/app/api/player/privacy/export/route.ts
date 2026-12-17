import { getCloudflareContext } from "@opennextjs/cloudflare";
import { playerApi } from "@/server/portal-context";
import { exportRoute } from "@/server/privacy";

/** Issue #279: "Download my data". The signed-in player's own data as JSON; the account is the session's, never the URL's. */
export async function GET(request: Request) {
  const { env } = await getCloudflareContext({ async: true });
  return playerApi(request, async user => exportRoute(request, { database: env.DB as D1Database }, user));
}
