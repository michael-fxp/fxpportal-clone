import { cvFiles } from "@/server/cv-routes";
import { db } from "@/server/db";
import { changePlayerPhotoRoute } from "@/server/player-photo";
import { playerApi } from "@/server/portal-context";

/** Issue #906: adds or changes the player's profile photo: the raw image as the body, JPG, PNG or WebP up to 10 MB. The old file is deleted. Answers `{ photo }`, its address. A guardian changes the child they act for. */
export async function POST(request: Request) {
  return playerApi(request, async user => changePlayerPhotoRoute(request, { database: await db(), files: await cvFiles() }, user));
}

/** Issue #906: removes the player's profile photo and deletes its file. Answers `{ photo: null }`. */
export async function DELETE(request: Request) {
  return playerApi(request, async user => changePlayerPhotoRoute(request, { database: await db(), files: await cvFiles() }, user));
}
