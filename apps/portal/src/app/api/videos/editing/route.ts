import { listEditingVideos } from "@/server/videos";
import { videoAnswer, withVideoAccess } from "@/server/videos-route";

/** The editor board (plan 0076): an editor gets only the videos assigned to them, an admin every assigned video. No contact, email, phone or payment data. */
export async function GET(request: Request) {
  return withVideoAccess(request, "editing", async (actor, database) => videoAnswer({ videos: await listEditingVideos(database, actor) }));
}
