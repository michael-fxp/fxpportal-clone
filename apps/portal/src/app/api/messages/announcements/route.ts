import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { announcementsRoute } from "@/server/messages";

const user = async (request: Request) => (await (await getAuth()).api.getSession({ headers: request.headers }))?.user;

/** Issue #266: the announcements sent (admins and staff). */
export async function GET(request: Request) {
  return announcementsRoute(request, { database: await db() }, await user(request));
}
/** Posts `{ body, audience }` to a group of players. Admins only. */
export async function POST(request: Request) {
  return announcementsRoute(request, { database: await db() }, await user(request));
}
