import { listVideoActivity } from "@/server/videos";
import { videoAnswer, withVideoAccess } from "@/server/videos-route";

/**
 * A video's activity history for its card modal (plan 0089), newest first. Read only, no GHL call. Admins get the whole log with names.
 * An editor gets it only for a video assigned to them (404 otherwise), from their assignment on, with no missing-files note and other people as "Admin" or "Player":
 * that filter is `listVideoActivity`, on the server.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withVideoAccess(request, "editing", async (actor, database) => videoAnswer({ activity: await listVideoActivity(database, (await params).id, actor) }));
}
