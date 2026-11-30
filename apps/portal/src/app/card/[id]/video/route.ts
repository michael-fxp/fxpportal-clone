import { cvFiles } from "@/server/cv-routes";
import { db } from "@/server/db";
import { publicCardVideoKey } from "@/server/player-card";
import { footageNotFound, serveFootage } from "@/server/video-files";

/** Issue #232: the finished highlight video on a public club card `/card/<id>`, when it is a portal upload and the player has an approved CV; else 404. Range requests are served. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    return await serveFootage(await cvFiles(), await publicCardVideoKey(await db(), (await params).id), request);
  } catch {
    console.error(JSON.stringify({ event: "club_card_video_failed" }));
    return footageNotFound();
  }
}
