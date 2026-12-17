import { getCloudflareContext } from "@opennextjs/cloudflare";
import { playerApi } from "@/server/portal-context";
import { deletionRequestRoute } from "@/server/privacy";

/** Issue #279: "Ask to delete my account". One open request per player; the admins are told in-app. Nothing is deleted here. */
export async function POST(request: Request) {
  const { env } = await getCloudflareContext({ async: true });
  return playerApi(request, async user => deletionRequestRoute(request, { database: env.DB as D1Database }, user));
}
