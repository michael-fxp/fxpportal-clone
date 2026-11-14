import type { VideoActor } from "@/lib/video";
import { withinRateLimit } from "./onboarding";
import { videoAnswer } from "./videos-route";

/** Requests per hour per account for the editor's chunked uploads (plan 0094): a 2 GB final is 41 parts, so this leaves room for retries and a few files. */
export const EDIT_UPLOAD_RATE_LIMIT = 400;
export async function editRateLimited(database: D1Database, actor: VideoActor) {
  return (await withinRateLimit(database, actor.id, Date.now(), "video-edit-upload", EDIT_UPLOAD_RATE_LIMIT)) ? undefined : videoAnswer({ error: "Too many uploads. Try again later." }, 429);
}
