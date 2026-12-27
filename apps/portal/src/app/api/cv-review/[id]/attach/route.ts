import { attachApprovedCv } from "@/server/cv-ghl-import";
import { afterApproveHook, cvAnswer, cvFailure, cvFiles, readAttachUpload } from "@/server/cv-routes";
import { db } from "@/server/db";
import { CONTACT_ID } from "@/server/own-contact";
import { importAdmin } from "@/server/player-import";

/**
 * Attach approved CV (issue #488): an admin uploads one PDF and it becomes the approved CV of a player contact that has no CV row. 409 when a CV row exists, 403 for anyone
 * but an admin (Creatives staff included), same origin. No email and no notice to the player. Issue #742: `partner` is the CV's blacked-out copy, optional.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await importAdmin(request);
    const { id } = await params;
    if (!CONTACT_ID.test(id)) return cvAnswer({ error: "Player not found." }, 404);
    const { file, partner } = await readAttachUpload(request);
    return cvAnswer(await attachApprovedCv(await db(), await cvFiles(), admin, id, file, await afterApproveHook(admin.id, true).catch(() => undefined), partner));
  } catch (error) { return cvFailure(error, "cv_attach_failed", "The CV could not be attached. Try again."); }
}
