import { getCloudflareContext } from "@opennextjs/cloudflare";
import { resolveFlagRoute } from "@/server/admin-flags";
import { sessionUser } from "@/server/session-user";

/** Issue #592: staff resolve one admin flag from the Flags list. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { env } = await getCloudflareContext({ async: true });
  return resolveFlagRoute(request, { database: env.DB as D1Database }, await sessionUser(request), (await params).id);
}
