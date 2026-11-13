import { CV_VERSION } from "@/lib/cv";
import { CONTACT_ID } from "@/server/own-contact";
import { publicCv } from "@/server/cv";
import { cvNotFound, serveCvFile } from "@/server/cv-files";
import { cvFiles } from "@/server/cv-routes";
import { db } from "@/server/db";

/**
 * The public link of a player's approved CV (issue #87, owner decision 12 Nov 2026): no sign-in, so clubs and partners can open it. Only an approved CV, and only
 * its current version, is served; anything else is the same 404, so the answer never says whether a player or a draft exists.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ version: string; id: string }> }) {
  try {
    const { version, id } = await params;
    if (!CV_VERSION.test(version) || !CONTACT_ID.test(id)) return cvNotFound();
    return await serveCvFile(await cvFiles(), await publicCv(await db(), id, Number(version)));
  } catch {
    console.error(JSON.stringify({ event: "cv_public_file_failed" }));
    return cvNotFound();
  }
}
