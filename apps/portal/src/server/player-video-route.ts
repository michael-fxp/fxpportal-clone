import type { VideoActor } from "@/lib/video";
import { playerApiGate, portalForRequest } from "./portal-context";
import { db } from "./db";
import { GhlError, ghlConfig } from "./ghl";
import { resolveOwnContact } from "./own-contact";
import { workOpenFor } from "./invoice-details";
import { WORK_LOCKED_MESSAGE } from "@/lib/invoice";
import type { OwnContact } from "./own-contact";
import { requireSameOrigin } from "./security";
import { readOnlyRefusal } from "./migrated-access";
import { VideoError } from "./videos";
import { videoAnswer, videoMailDeps } from "./videos-route";
import { can } from "@/lib/permissions";
import { actsAsGuardian } from "@/lib/portal-context";

type Run = (own: OwnContact, actor: VideoActor, database: D1Database, account: { id: string; email: string; name: string }) => Promise<Response>;

/** Issue #337 (PR C): the player's email 21 settings for a submission (`videoMailDeps`). A settings problem costs the email, never the submission. */
export const playerVideoMail = (request: Request) => videoMailDeps(request).catch(() => undefined);

/**
 * The gate of the player's video routes (plan 0076 PR B). Same origin on writes (403), a session (401), then an active player past any forced password change (403).
 * The contact comes from the session's account through `resolveOwnContact`, never from the URL or the body, so these routes cannot reach another player's video. GHL is only read here.
 * `before` runs ahead of the GHL read, for the rate limit. Issue #502: every write passes the read-only guard first (`readOnlyRefusal`).
 */
export async function withOwnVideo(request: Request, run: Run, before?: (actor: VideoActor, database: D1Database) => Promise<Response | undefined>): Promise<Response> {
  try {
    if (request.method !== "GET") requireSameOrigin(request);
    // Issue #605: the player this request serves (the child, for a guardian: a refused guardian is the 403 of `playerApiGate`). `actor.id` stays the player's account (the footage, the
    // rate limits and the mails are the player's); `by` is the guardian's own account, which the events record as the actor.
    const user = playerApiGate(await portalForRequest(request), new URL(request.url).pathname);
    if (user instanceof Response) return user;
    if (!user || user.status !== "active") return videoAnswer({ error: "Sign in required." }, 401);
    if (user.mustChangePassword || !can(user, "player.self")) return videoAnswer({ error: "Not allowed." }, 403);
    const actor: VideoActor = { kind: "player", id: user.id, ...(actsAsGuardian(user) ? { by: user.actorId } : {}) }, database = await db();
    // Issue #502: a write by a Paused or Completed migrated player is refused (409) before anything else is read.
    const stop = (request.method !== "GET" ? await readOnlyRefusal(database, user.id) : null) ?? await before?.(actor, database);
    if (stop) return stop;
    // Issue #176: footage opens only when the first funds are confirmed and the invoice details are in.
    if (!(await workOpenFor(database, user.id))) return videoAnswer({ error: WORK_LOCKED_MESSAGE }, 403);
    return await run(await resolveOwnContact(await ghlConfig(), database, user), actor, database, user);
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof VideoError || error instanceof GhlError) return videoAnswer({ error: error.message }, error.status);
    console.error(JSON.stringify({ event: "player_video_route_failed" }));
    return videoAnswer({ error: "Your video could not be updated. Try again." }, 500);
  }
}

/** A write needs a usable contact; the existing "being set up" wording, as on Home. */
export const SETTING_UP = "Your profile is being set up. Try again later.";
