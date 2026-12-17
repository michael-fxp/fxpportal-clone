import { activeChildRoute } from "@/server/active-child";
import { db } from "@/server/db";
import { parentSessionUser } from "@/server/session-user";

/** Issue #605: a guardian picks the child they act for. The child is checked against `parent_links`; the answer sets the HttpOnly active-child cookie. */
export async function POST(request: Request) {
  return activeChildRoute(request, { database: await db() }, await parentSessionUser(request));
}
