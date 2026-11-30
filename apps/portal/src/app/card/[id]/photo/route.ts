import { cvPhotoNotFound, serveCvPhoto } from "@/server/cv-answers";
import { cvFiles } from "@/server/cv-routes";
import { db } from "@/server/db";
import { publicCardPhotoKey } from "@/server/player-card";

/** Issue #232: the CV photo on a public club card `/card/<id>`: the submitted CV answers' photo, only while the player has an approved CV (as `/cv/<id>`); else 404. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    return await serveCvPhoto(await cvFiles(), await publicCardPhotoKey(await db(), (await params).id));
  } catch {
    console.error(JSON.stringify({ event: "club_card_photo_failed" }));
    return cvPhotoNotFound();
  }
}
