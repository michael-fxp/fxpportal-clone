import { actorIdOf } from "@/lib/portal-context";
import { WELCOME_VIDEO_SETTING } from "@/lib/player-tasks";
import type { HomeWelcomeVideo } from "@/lib/player-tasks";
import { can } from "@/lib/permissions";
import { playerEmbedUrl } from "@/lib/video-link";
import { requireSameOrigin } from "./security";

/**
 * Issue #761: the welcome video on every player's Home. "Closed" belongs to the account that acted (`actorIdOf`), so a parent and their child each close it for themselves, on
 * all their devices; a new link does not open it again.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/** What a Home shows this person, or null (no link, or one that cannot be embedded): then the Home shows nothing. Never throws. */
export async function readWelcomeVideo(database: D1Database, actorId: string): Promise<HomeWelcomeVideo | null> {
  try {
    const row = await database.prepare("SELECT value, (SELECT closed_at FROM welcome_video_closures WHERE account_id = ?) AS closed_at FROM portal_settings WHERE key = ?")
      .bind(actorId, WELCOME_VIDEO_SETTING).first<{ value: string; closed_at: string | null }>();
    const url = playerEmbedUrl(row?.value);
    return url ? { url, closed: !!row?.closed_at } : null;
  } catch { log("welcome_video_read_failed"); return null; }
}

/** POST /api/player/welcome-video/close. Closing again keeps the first time. */
export async function closeWelcomeVideo(request: Request, database: D1Database, user: { id: string; actorId?: string; role: string; status: string } | null, now = Date.now()): Promise<Response> {
  try {
    try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); }
    if (!user || user.status !== "active" || !can(user, "player.self")) return json({ error: "Sign in required." }, 401);
    await database.prepare("INSERT INTO welcome_video_closures(account_id, closed_at) VALUES (?, ?) ON CONFLICT(account_id) DO NOTHING").bind(actorIdOf(user), new Date(now).toISOString()).run();
    return json({ ok: true });
  } catch { log("welcome_video_close_failed"); return json({ error: "The video could not be closed. Try again." }, 500); }
}
