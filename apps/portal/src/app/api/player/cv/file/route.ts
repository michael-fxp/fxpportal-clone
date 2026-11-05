import { ownCvFile } from "@/server/cv";
import { cvNotFound, serveCvFile } from "@/server/cv-files";
import { cvFailure, cvFiles, cvUser } from "@/server/cv-routes";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";

/** Opens the signed-in player's own CV PDF (plan 0075), a 404 until there is one to show them. The contact comes from the session: no contact ID is taken. */
export async function GET(request: Request) {
  try {
    const user = await cvUser(request, "player");
    const row = await ownCvFile(await ghlConfig(), await db(), user);
    return row ? await serveCvFile(await cvFiles(), row) : cvNotFound();
  } catch (error) { return cvFailure(error, "player_cv_file_failed", "Your CV could not be opened. Try again."); }
}
