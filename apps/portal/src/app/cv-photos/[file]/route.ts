import { cvFiles } from "@/server/cv-routes";
import { servePublicPhoto } from "@/server/cv-public-photo";

/**
 * Issue #695: the public copy of a player's CV form photo, `/cv-photos/<uuid>.<ext>`. No session: the CV Generator page (another site) loads it as an image, and the random UUID is the only credential.
 * The copy is made when the player sends the CV to the team and deleted when they replace the photo, on Anonymise and when their CV is deleted.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  return servePublicPhoto(await cvFiles(), (await params).file);
}
