import { getCloudflareContext } from "@opennextjs/cloudflare";
import { sessionUser } from "@/server/payment-flow-runtime";
import { anonymiseRoute } from "@/server/privacy";

/** Issue #279: an admin anonymises the player of an open deletion request, by hand, after a confirm dialog. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { env } = await getCloudflareContext({ async: true });
  return anonymiseRoute(request, { database: env.DB as D1Database, files: env.PORTAL_FILES as R2Bucket | undefined }, await sessionUser(request), (await params).id);
}
