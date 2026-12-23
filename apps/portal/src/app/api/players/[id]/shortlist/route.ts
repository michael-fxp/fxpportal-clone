import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { adminShortlistFormRoute } from "@/server/shortlist-form";

/** Issue #702: an admin edits a player's Shortlist form on their behalf (logged as `admin_edited`). 404 while `shortlist_v1` is off. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const current = await (await getAuth()).api.getSession({ headers: request.headers });
  return adminShortlistFormRoute(request, { database: await db() }, current?.user, (await params).id);
}
