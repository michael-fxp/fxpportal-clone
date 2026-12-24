import { getCloudflareContext } from "@opennextjs/cloudflare";
import { SIGN_IN_REQUIRED } from "@/lib/media-download";
import { canManageVideos, canUseEditingBoard, videoProblem } from "@/lib/video";
import type { VideoActor } from "@/lib/video";
import type { z } from "zod";
import { appBaseUrl, approvalMailer, mailContext } from "./approval-notice-runtime";
import { getAuth } from "./auth";
import type { PlayerMailDeps } from "./player-event-mail";
import { envValue } from "./runtime-env";
import { db } from "./db";
import { appEnvironment } from "./environment";
import { ghlConfig } from "./ghl";
import { requireSameOrigin } from "./security";
import { VideoError } from "./videos";
import { runVideoGhlWrite } from "./video-ghl-writes";
import { can } from "@/lib/permissions";

export const videoAnswer = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/**
 * The gate of every staff video route (plan 0076), on the server because hubs only filter the sidebar. Same origin on writes (403), a session (401), then the role: `admin` for the admin
 * board, `editing` for admins and staff with the Highlight Editors hub. A closer or a player is refused by both, and a pending password change too. Assignment is checked further in, by each query and write.
 */
export async function withVideoAccess(request: Request, gate: "admin" | "editing", run: (actor: VideoActor, database: D1Database) => Promise<Response>): Promise<Response> {
  try {
    if (request.method !== "GET") requireSameOrigin(request);
    const user = (await (await getAuth()).api.getSession({ headers: request.headers }))?.user;
    if (!user || user.status !== "active") return videoAnswer({ error: SIGN_IN_REQUIRED }, 401);
    if (!(gate === "admin" ? canManageVideos(user) : canUseEditingBoard(user))) return videoAnswer({ error: "Not allowed." }, 403);
    return await run({ kind: can(user, "videos.manage") ? "admin" : "editor", id: user.id }, await db());
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof VideoError) return videoAnswer({ error: error.message }, error.status);
    console.error(JSON.stringify({ event: "video_route_failed" }));
    return videoAnswer({ error: "The video could not be updated. Try again." }, 500);
  }
}

/** The JSON body through a schema; a bad one throws a 400 with the first problem in words. */
export async function parsedBody<T extends z.ZodType>(request: Request, schema: T): Promise<z.output<T>> {
  const input = schema.safeParse(await request.json().catch(() => undefined));
  if (!input.success) throw new VideoError(videoProblem(input.error), 400);
  return input.data;
}

/**
 * Issue #337 (PR C): the mail settings of the video emails 21 to 23, read only when a move may send one. The mailer is the one every email goes through (the mail guard applies);
 * links use APP_URL, else this request's origin; the day of email 21 is counted in BUSINESS_TIME_ZONE, as the payment jobs count it. A settings problem costs an email, never a move.
 */
export async function videoMailDeps(request: Request): Promise<PlayerMailDeps> {
  const [mailer, context, base, zone] = await Promise.all([approvalMailer().catch(() => undefined), mailContext(), appBaseUrl().catch(() => undefined), envValue("BUSINESS_TIME_ZONE").catch(() => undefined)]);
  return { mailer, ...context, baseUrl: base || new URL(request.url).origin, zone: zone || "Asia/Manila" };
}

/**
 * Issue #696: after an Assign has been saved, the GHL job of that video (tags, contact type and Owner; `video-ghl-writes.ts`) runs once in the background (the Worker's `waitUntil`), so the
 * answer never waits for GHL and a GHL problem never changes it. The job is already queued by the assignment; if this run cannot start or fails, the 15-minute cron retries it.
 */
export async function runAssignGhl(database: D1Database, videoId: string): Promise<void> {
  try {
    const { ctx } = await getCloudflareContext({ async: true });
    ctx.waitUntil(runVideoGhlWrite({ database, ghl: ghlConfig, environment: await appEnvironment() }, videoId));
  } catch {
    console.error(JSON.stringify({ event: "video_ghl_defer_failed" }));
  }
}
