import { cvFiles } from "@/server/cv-routes";
import { PLAN_HEADER } from "@/server/media-zip-gate";
import { loggedDownload, mediaZip } from "@/server/video-media-zip";
import { withVideoAccess } from "@/server/videos-route";

/**
 * Download all (issue #697): every photo and clip the player uploaded, streamed from R2 into one ZIP with no compression, plus `links.txt` for the clips and photos that are links.
 * Only the video's assigned editor or an admin; another editor's video, a missing one and a held player's are 404, a player or a closer is 403, signed out is 401.
 * `ticket` (issue #759): the page's random id for this download, answered as a cookie so the page knows the browser has it.
 * `missing`: how many files the card's check found gone. Another number now is a 409, so the card can check again and name them all.
 * On the Worker the entry writes the bytes itself: its ticket in `PLAN_HEADER` gets it what the archive holds, in memory and never in a response (issue #820, src/server/media-zip-gate.ts).
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const query = new URL(request.url).searchParams;
  return loggedDownload(request, "file", withVideoAccess(request, "editing", async (actor, database) => mediaZip(database, await cvFiles(), (await params).id, actor, { ticket: query.get("ticket"), missing: query.get("missing"), plan: request.headers.get(PLAN_HEADER) })));
}
