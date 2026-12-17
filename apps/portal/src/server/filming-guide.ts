import { actorIdOf } from "@/lib/portal-context";
import { FILMING_GUIDE_SETTING, filmingGuideSchema, filmingGuideStatus, filmingGuideUrl } from "@/lib/filming-guide";
import type { FilmingGuideGate, FilmingGuideStatus } from "@/lib/filming-guide";
import { can } from "@/lib/permissions";
import { requireSameOrigin } from "./security";

/**
 * Issue #228: the filming guide gate on the server. The guide's link is the `filming_guide_video_url` setting; the time a player watched it to the end and ticked the box is in
 * `player_filming_guide` (migration 0096), one row per player account, the first time only. Logs carry an event name only.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/** The guide video's link, or null while the setting is empty (the gate is off). A failed read is null too, so a player is never blocked by a read error. Never throws. */
export async function readFilmingGuideUrl(database: D1Database): Promise<string | null> {
  try { return filmingGuideUrl((await database.prepare("SELECT value FROM portal_settings WHERE key = ?").bind(FILMING_GUIDE_SETTING).first<{ value: string }>())?.value); }
  catch { log("filming_guide_setting_read_failed"); return null; }
}

/** When this account watched the guide and ticked the box, or null. */
export async function guideWatchedAt(database: D1Database, accountId: string): Promise<string | null> {
  return (await database.prepare("SELECT watched_at FROM player_filming_guide WHERE account_id = ?").bind(accountId).first<{ watched_at: string }>())?.watched_at ?? null;
}

/** The gate for a new footage form: null while the setting is empty, else the guide and this account's watched time. */
export async function filmingGuideGate(database: D1Database, accountId: string): Promise<FilmingGuideGate | null> {
  const videoUrl = await readFilmingGuideUrl(database);
  return videoUrl ? { videoUrl, watchedAt: await guideWatchedAt(database, accountId) } : null;
}

/** Whether a new submission from this account must wait for the guide: the setting has a value and the account has no watched time. */
export async function guideBlocks(database: D1Database, accountId: string): Promise<boolean> {
  const gate = await filmingGuideGate(database, accountId);
  return !!gate && !gate.watchedAt;
}

type GuideUser = { id: string; actorId?: string; role: string; status: string; mustChangePassword?: boolean | null; hubs?: readonly string[] | null };

/**
 * POST /api/player/video/filming-guide `{ watched: true }`: the signed-in player ticked the box after the guide played to the end. Same origin (403), an active player past any
 * forced password change (401/403), and only for the session's own account: the body names no account. 409 while the setting is empty (there is nothing to watch).
 * Idempotent: the first time is stored and logged to `plan_events` (kind `filming_guide_watched`, on the newest registration when there is one); a repeat stores and logs nothing
 * and answers the stored time.
 */
export async function recordFilmingGuide(request: Request, deps: { database: D1Database; now?: () => number }, user: GuideUser | null): Promise<Response> {
  try {
    try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); }
    if (!user || user.status !== "active") return json({ error: "Sign in required." }, 401);
    if (user.mustChangePassword || !can(user, "player.self")) return json({ error: "Not allowed." }, 403);
    const parsed = filmingGuideSchema.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return json({ error: "Invalid request." }, 400);
    const database = deps.database, videoUrl = await readFilmingGuideUrl(database);
    if (!videoUrl) return json({ error: "There is no filming guide to watch yet." }, 409);
    const at = new Date((deps.now ?? Date.now)()).toISOString();
    const submission = await database.prepare("SELECT id FROM onboarding_submissions WHERE player_account_id = ? ORDER BY submitted_at DESC, rowid DESC LIMIT 1").bind(user.id).first<{ id: string }>();
    // The evidence first, only while no time is stored; then the time. A second tick (or two at once) stores and logs nothing more.
    const results = await database.batch([
      ...(submission ? [database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'filming_guide_watched',?,? WHERE NOT EXISTS (SELECT 1 FROM player_filming_guide WHERE account_id = ?)")
        .bind(crypto.randomUUID(), submission.id, at, actorIdOf(user), JSON.stringify({ videoUrl }), user.id)] : []),
      database.prepare("INSERT INTO player_filming_guide(account_id, watched_at, video_url) VALUES (?,?,?) ON CONFLICT(account_id) DO NOTHING").bind(user.id, at, videoUrl),
    ]);
    const stored = results.at(-1)?.meta.changes === 1;
    return json({ ok: true, stored, watchedAt: stored ? at : await guideWatchedAt(database, user.id) });
  } catch { log("filming_guide_record_failed"); return json({ error: "Your tick could not be saved. Try again." }, 500); }
}

/** Staff: the guide line for one player contact, through its player account (the newest registration's, else the account link). Never throws: a failed read shows the gate's state. */
export async function filmingGuideForContact(database: D1Database, contactId: string, accountId?: string | null): Promise<FilmingGuideStatus> {
  const videoUrl = await readFilmingGuideUrl(database);
  try {
    const account = accountId ?? (await database.prepare(`SELECT account_id FROM player_account_contacts WHERE contact_id = ?1
      UNION ALL SELECT player_account_id FROM (SELECT player_account_id FROM onboarding_submissions WHERE ghl_contact_id = ?1 AND player_account_id IS NOT NULL ORDER BY submitted_at DESC, rowid DESC LIMIT 1) LIMIT 1`)
      .bind(contactId).first<{ account_id: string }>())?.account_id;
    return filmingGuideStatus(videoUrl, account ? await guideWatchedAt(database, account) : null);
  } catch { log("filming_guide_status_failed"); return filmingGuideStatus(videoUrl, null); }
}

/** Staff: the guide line for many contacts at once (the admin video board), keyed by contact ID. */
export async function filmingGuideByContact(database: D1Database, contactIds: readonly string[]): Promise<Record<string, FilmingGuideStatus>> {
  const videoUrl = await readFilmingGuideUrl(database), out: Record<string, FilmingGuideStatus> = {};
  for (const id of contactIds) out[id] = filmingGuideStatus(videoUrl, null);
  if (!contactIds.length) return out;
  try {
    const { results } = await database.prepare(`SELECT links.contact_id, MIN(g.watched_at) AS watched_at FROM (
        SELECT contact_id, account_id FROM player_account_contacts WHERE contact_id IN (SELECT value FROM json_each(?1))
        UNION SELECT ghl_contact_id, player_account_id FROM onboarding_submissions WHERE player_account_id IS NOT NULL AND ghl_contact_id IN (SELECT value FROM json_each(?1))
      ) links JOIN player_filming_guide g ON g.account_id = links.account_id GROUP BY links.contact_id`).bind(JSON.stringify(contactIds)).all<{ contact_id: string; watched_at: string }>();
    for (const row of results) out[row.contact_id] = filmingGuideStatus(videoUrl, row.watched_at);
  } catch { log("filming_guide_board_failed"); }
  return out;
}
