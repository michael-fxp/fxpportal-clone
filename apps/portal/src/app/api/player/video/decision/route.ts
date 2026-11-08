import { decisionSchema } from "@/lib/video";
import { SETTING_UP, withOwnVideo } from "@/server/player-video-route";
import { decidePlayerVideo } from "@/server/videos";
import { parsedBody, videoAnswer } from "@/server/videos-route";

/** The player approves their own video or asks for a revision (plan 0076 PR B). The limit of 3 is enforced on the server, and the video is found from the session's contact. No GHL write and no mail. */
export async function POST(request: Request) {
  return withOwnVideo(request, async (own, actor, database) => {
    const input = await parsedBody(request, decisionSchema);
    if (own.status !== "ready") return videoAnswer({ error: SETTING_UP }, 409);
    await decidePlayerVideo(database, own.contactId, actor, input);
    return videoAnswer({ ok: true });
  });
}
