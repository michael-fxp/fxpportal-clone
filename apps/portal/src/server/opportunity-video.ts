import { Effect } from "effect";
import { z } from "zod";
import { OPPORTUNITY_VIDEO_MISSING_ERROR, OPPORTUNITY_VIDEO_SETTING, OPPORTUNITY_VIDEO_URL_ERROR, opportunityVideoUrl, portalPath } from "@/lib/opportunity-guide";
import { can } from "@/lib/permissions";
import type { PermissionUser } from "@/lib/permissions";
import { ForbiddenError, UnauthorizedError, ValidationError, parseWithZod, runEffectRoute } from "./effect-http";
import { requireSameOrigin } from "./security";

/** Issue #825: the video on the Opportunities page, one `portal_settings` row. No row, an empty value, a link the page cannot play or a failed read is no video. */
export type OpportunityVideoState = { url: string | null; since: string | null; byName: string | null };
type SettingsUser = PermissionUser & { id: string; status: string; mustChangePassword?: boolean | null };

/** The link as stored, with who changed it last and when (for the Settings card). */
export async function readOpportunityVideo(database: D1Database): Promise<OpportunityVideoState> {
  try {
    const row = await database.prepare("SELECT s.value, s.updated_at, a.name, a.email FROM portal_settings s LEFT JOIN account a ON a.id = s.updated_by WHERE s.key = ?")
      .bind(OPPORTUNITY_VIDEO_SETTING).first<{ value: string; updated_at: string; name: string | null; email: string | null }>();
    return row ? { url: opportunityVideoUrl(row.value), since: row.updated_at, byName: row.name?.trim() || row.email || null } : { url: null, since: null, byName: null };
  } catch {
    console.error(JSON.stringify({ event: "opportunity_video_read_failed" }));
    return { url: null, since: null, byName: null };
  }
}

/** Whether this user sees and may change the link: an active admin past the default password. */
export const managesOpportunityVideo = (user: (PermissionUser & { status?: string; mustChangePassword?: boolean | null }) | null | undefined) =>
  !!user && user.status === "active" && !user.mustChangePassword && can(user, "opportunityVideo.manage");

const bodySchema = z.strictObject({ url: z.string() });
const sameOrigin = (request: Request) => { try { requireSameOrigin(request); return true; } catch { return false; } };

export type OpportunityVideoDeps = { database: () => Promise<D1Database>; /** Whether this path is a static video file on the portal. */ staticVideo: (path: string, origin: string) => Promise<boolean>; portalAddress?: () => string | undefined; now?: () => number };
/**
 * PUT /api/settings/opportunity-video `{ url }`, admins only, same origin. An empty link removes the video. A link on the portal, as a path or with one of its addresses, must be a static video
 * file, so it can never be a route that redirects elsewhere; it is stored as a path. An outside link is not fetched here: Settings saves it only once its preview has loaded.
 * Stores the link and one audit row together, and answers `{ video }`.
 */
export function opportunityVideoRoute(request: Request, deps: OpportunityVideoDeps, user: SettingsUser | null): Promise<Response> {
  return runEffectRoute(Effect.gen(function* () {
    if (!sameOrigin(request)) return yield* Effect.fail(new ForbiddenError({ message: "Not allowed." }));
    if (!user || user.status !== "active") return yield* Effect.fail(new UnauthorizedError());
    if (!managesOpportunityVideo(user)) return yield* Effect.fail(new ForbiddenError({ message: "Only an admin can change the opportunity video." }));
    const body = yield* parseWithZod(bodySchema, yield* Effect.promise(() => request.json().catch(() => undefined))).pipe(Effect.mapError(() => new ValidationError({ message: "Invalid request." })));
    const typed = body.url.trim(), playable = opportunityVideoUrl(typed);
    if (typed && !playable) return yield* Effect.fail(new ValidationError({ message: `${OPPORTUNITY_VIDEO_URL_ERROR} The saved link is unchanged.` }));
    // `sameOrigin` has passed, so the Origin header is an address of the portal.
    const path = playable && portalPath(playable, [request.url, request.headers.get("origin"), deps.portalAddress?.()]);
    if (path && !(yield* Effect.promise(() => deps.staticVideo(path, new URL(request.url).origin)))) return yield* Effect.fail(new ValidationError({ message: `${OPPORTUNITY_VIDEO_MISSING_ERROR} The saved link is unchanged.` }));
    const url = path || playable;
    const video = yield* Effect.promise(async () => {
      const database = await deps.database(), at = new Date((deps.now ?? Date.now)()).toISOString();
      await database.batch([
        database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by")
          .bind(OPPORTUNITY_VIDEO_SETTING, url ?? "", at, user.id),
        database.prepare("INSERT INTO audit_events(id, actor_user_id, action, affected_user_id, metadata_json, created_at) VALUES (?,?,?,?,?,?)")
          .bind(crypto.randomUUID(), user.id, url ? "opportunity_video.set" : "opportunity_video.removed", user.id, "{}", at),
      ]);
      return readOpportunityVideo(database);
    });
    return Response.json({ video }, { headers: { "cache-control": "no-store" } });
  }), { event: "opportunity_video_change_failed" });
}
