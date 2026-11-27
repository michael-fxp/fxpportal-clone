import { getCloudflareContext } from "@opennextjs/cloudflare";
import { db } from "@/server/db";
import { sessionUser } from "@/server/payment-flow-runtime";
import { packListRoute, packUploadRoute } from "@/server/welcome-pack";

/** Issue #307: the Welcome Pack versions (GET) and a new version (POST, multipart `file` and `label`), admins only (`welcomePack.manage`). */
const deps = async () => ({ database: await db(), files: (await getCloudflareContext({ async: true })).env.PORTAL_FILES as R2Bucket | undefined });
export async function GET(request: Request) {
  return packListRoute(request, await deps(), await sessionUser(request));
}
export async function POST(request: Request) {
  return packUploadRoute(request, await deps(), await sessionUser(request));
}
