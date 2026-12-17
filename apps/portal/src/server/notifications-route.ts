import { guardianOf } from "@/lib/portal-context";
import { playerApiGate, portalForRequest } from "./portal-context";
import { db } from "./db";
import { canUseNotifications } from "./notifications";
import { requireSameOrigin } from "./security";

export const noticeAnswer = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/** The gate of the notification routes (issue #89): same origin on writes (403), a session (401), a role with `notifications.view` (403: admins, players, closers since issue #466, staff with the editor or recruitment hub). The account always comes from the session. */
export async function withOwnNotifications(request: Request, run: (accountId: string, database: D1Database, guardian: string | null) => Promise<Response>): Promise<Response> {
  try {
    if (request.method !== "GET") requireSameOrigin(request);
    // Issue #605: for a guardian the account is the child they act for (`guardian` is the guardian's own account id, else null: the route decides what a guardian may change; issue #604: a guardian's read state is their own); a guardian with no usable child is the 403 of `playerApiGate`.
    const user = playerApiGate(await portalForRequest(request), new URL(request.url).pathname);
    if (user instanceof Response) return user;
    if (!user || user.status !== "active") return noticeAnswer({ error: "Sign in required." }, 401);
    if (!canUseNotifications(user)) return noticeAnswer({ error: "Not allowed." }, 403);
    return await run(user.id, await db(), guardianOf(user) ?? null);
  } catch (error) {
    if (error instanceof Response) return error;
    console.error(JSON.stringify({ event: "notifications_route_failed" }));
    return noticeAnswer({ error: "Notifications could not be loaded. Try again." }, 500);
  }
}
