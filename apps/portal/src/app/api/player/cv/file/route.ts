import { cvPdfRef, ownCvFile } from "@/server/cv";
import { cvNotFound, serveCvFile } from "@/server/cv-files";
import { cvAnswer, cvFailure, cvFiles, cvUser } from "@/server/cv-routes";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";

/**
 * Opens the signed-in player's own CV PDF (plan 0075), a 404 until there is one to show them. The contact comes from the session: no contact ID is taken.
 * Issue #164: `?ref=<pdfRef>` names the PDF the page showed; a 409 when it has been replaced since.
 */
export async function GET(request: Request) {
  try {
    const user = await cvUser(request, "player.self");
    const row = await ownCvFile(await ghlConfig(), await db(), user), ref = new URL(request.url).searchParams.get("ref");
    if (ref !== null && (!row?.file_key || await cvPdfRef(row.file_key) !== ref)) return cvAnswer({ error: "Your CV has changed since this page loaded. Reload the page." }, 409);
    return row ? await serveCvFile(await cvFiles(), row, { disposition: new URL(request.url).searchParams.get("download") === "1" ? "attachment" : "inline" }) : cvNotFound();
  } catch (error) { return cvFailure(error, "player_cv_file_failed", "Your CV could not be opened. Try again."); }
}
