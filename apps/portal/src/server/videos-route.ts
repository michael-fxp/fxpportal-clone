import { canManageVideos, canUseEditingBoard, videoProblem } from "@/lib/video";
import type { VideoActor } from "@/lib/video";
import type { z } from "zod";
import { getAuth } from "./auth";
import { db } from "./db";
import { requireSameOrigin } from "./security";
import { VideoError } from "./videos";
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
    if (!user || user.status !== "active") return videoAnswer({ error: "Sign in required." }, 401);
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
