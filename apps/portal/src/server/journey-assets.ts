import type { CvStoredStatus } from "@/lib/cv";
import type { VideoStatus } from "@/lib/video";

/** The CV and newest video statuses of a GHL contact, for the player progress stepper on staff pages. Both null without a contact. Read only. */
export async function journeyAssets(database: D1Database, contactId: string | null): Promise<{ cvStatus: CvStoredStatus | null; videoStatus: VideoStatus | null }> {
  if (!contactId) return { cvStatus: null, videoStatus: null };
  const [cv, video] = await Promise.all([
    database.prepare("SELECT status FROM player_cvs WHERE contact_id = ?").bind(contactId).first<{ status: CvStoredStatus }>(),
    database.prepare("SELECT status FROM player_videos WHERE ghl_contact_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(contactId).first<{ status: VideoStatus }>(),
  ]);
  return { cvStatus: cv?.status ?? null, videoStatus: video?.status ?? null };
}
