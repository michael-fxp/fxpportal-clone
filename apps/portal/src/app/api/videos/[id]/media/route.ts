import { cvFiles } from "@/server/cv-routes";
import { loggedDownload, mediaCheck } from "@/server/video-media-zip";
import { videoAnswer, withVideoAccess } from "@/server/videos-route";

/** Issue #759: what Download all will leave out, `{ missing: [file names] }`, asked by the card before it starts the ZIP. The access rule is media.zip's. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return loggedDownload(request, "check", withVideoAccess(request, "editing", async (actor, database) => videoAnswer(await mediaCheck(database, await cvFiles(), (await params).id, actor))));
}
