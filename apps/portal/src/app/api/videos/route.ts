import { listAdminVideos, listEditors } from "@/server/videos";
import { videoAnswer, withVideoAccess } from "@/server/videos-route";

/** The admin board: every video and who can be assigned (plan 0076). Admins only. D1 only. */
export async function GET(request: Request) {
  return withVideoAccess(request, "admin", async (_actor, database) => {
    const [videos, editors] = await Promise.all([listAdminVideos(database), listEditors(database)]);
    return videoAnswer({ videos, editors });
  });
}
