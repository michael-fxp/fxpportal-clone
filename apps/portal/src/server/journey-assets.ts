import type { CvActor, CvStoredStatus } from "@/lib/cv";
import type { VideoStatus } from "@/lib/video";
import { revisionAskedBy } from "./cv";
import { footageOpenSql } from "./held-players";

/** The CV and newest video statuses of a GHL contact, for the player progress stepper on staff pages. Both null without a contact. Issue #819: no video status before the first funds are confirmed. In For Revision it also says who asked for the change (issue #654). Read only. */
export async function journeyAssets(database: D1Database, contactId: string | null): Promise<{ cvStatus: CvStoredStatus | null; cvRevisionBy?: CvActor; videoStatus: VideoStatus | null }> {
  if (!contactId) return { cvStatus: null, videoStatus: null };
  const [cv, video] = await Promise.all([
    database.prepare("SELECT status FROM player_cvs WHERE contact_id = ?").bind(contactId).first<{ status: CvStoredStatus }>(),
    database.prepare(`SELECT status FROM player_videos WHERE ghl_contact_id = ? AND ${footageOpenSql("player_videos.ghl_contact_id")} ORDER BY created_at DESC, rowid DESC LIMIT 1`).bind(contactId).first<{ status: VideoStatus }>(),
  ]);
  const revisionBy = cv?.status === "revision_requested" ? await revisionAskedBy(database, contactId) : undefined;
  return { cvStatus: cv?.status ?? null, ...(revisionBy ? { cvRevisionBy: revisionBy } : {}), videoStatus: video?.status ?? null };
}
