import { getCloudflareContext } from "@opennextjs/cloudflare";
import { db } from "@/server/db";
import { sessionUser } from "@/server/payment-flow-runtime";
import { packFileRoute } from "@/server/welcome-pack";

/** Issue #307: one stored Welcome Pack version for admins, inline (preview) or as a download (`?download=1`). Anyone else gets 404. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const files = (await getCloudflareContext({ async: true })).env.PORTAL_FILES as R2Bucket | undefined;
  return packFileRoute(request, { database: await db(), files }, await sessionUser(request), (await params).id);
}
