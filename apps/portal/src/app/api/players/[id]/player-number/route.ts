import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { sheetRowRoute } from "@/server/shortlist";

/** Issue #297: an admin records or changes the player's Onboarding Sheet row (`{ sheetRow }`) next to the permanent player number. 404 while `shortlist_v1` is off. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const current = await (await getAuth()).api.getSession({ headers: request.headers });
  return sheetRowRoute(request, { database: await db() }, current?.user, (await params).id);
}
