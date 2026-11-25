import { getCloudflareContext } from "@opennextjs/cloudflare";
import { sessionUser } from "@/server/payment-flow-runtime";
import { deletionRequestRoute } from "@/server/privacy";

/** Issue #279: "Ask to delete my account". One open request per player; the admins are told in-app. Nothing is deleted here. */
export async function POST(request: Request) {
  const { env } = await getCloudflareContext({ async: true });
  return deletionRequestRoute(request, { database: env.DB as D1Database }, await sessionUser(request));
}
