import { cvFiles } from "@/server/cv-routes";
import { db } from "@/server/db";
import { playerPhotoRoute } from "@/server/player-photo";
import { portalForRequest } from "@/server/portal-context";

/** Issue #906: a player's profile photo, for the player, their guardian and staff who may open the player's page. Anyone else gets 401 or 403; an address that is not the current photo's, 404. Never publicly cached. */
export async function GET(request: Request, { params }: { params: Promise<{ account: string; file: string }> }) {
  const { account, file } = await params;
  return playerPhotoRoute(request, { database: await db(), files: await cvFiles() }, await portalForRequest(request), account, file);
}
