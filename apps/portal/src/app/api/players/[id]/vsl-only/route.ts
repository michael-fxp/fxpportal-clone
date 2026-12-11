import { db } from "@/server/db";
import { importAdmin } from "@/server/player-import";
import { removeVslOnly, VslError } from "@/server/player-vsl";

const NO_STORE = { "cache-control": "no-store" };

/**
 * Issue #532: removes the player's "VSL only" mark when they upgrade. Admins only (staff 403, no session 401), same origin; 404 for no such player. Answers
 * `{ vslOnly: false, changed }`; a removal writes one `player.vsl_only_removed` audit row. Used by Player Detail.
 */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await importAdmin(request);
    const { changed } = await removeVslOnly(await db(), (await params).id, admin.id);
    return Response.json({ vslOnly: false, changed }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof VslError) return Response.json({ error: error.message }, { status: error.status, headers: NO_STORE });
    console.error(JSON.stringify({ event: "player_vsl_only_remove_failed" }));
    return Response.json({ error: "The VSL only mark could not be removed. Try again." }, { status: 500, headers: NO_STORE });
  }
}
