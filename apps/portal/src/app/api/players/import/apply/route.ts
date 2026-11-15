import { z } from "zod";
import { PLAYER_STATUSES } from "@/lib/player-import";
import { db } from "@/server/db";
import { playerInviteDeps } from "@/server/player-invite-runtime";
import { ghlConfig } from "@/server/ghl";
import { applyImport, importAdmin, importFailure } from "@/server/player-import";

const contactId = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/);
const body = z.object({
  seed: z.boolean(),
  newRows: z.array(z.object({ contactId, status: z.enum(PLAYER_STATUSES) }).strict()).max(1000),
  refreshIds: z.array(contactId).max(1000),
}).strict().refine(input => {
  const ids = [...input.newRows.map(row => row.contactId), ...input.refreshIds];
  return new Set(ids).size === ids.length;
}, "A contact can be added or refreshed once, not both.");

/** Writes the rows the admin confirmed in the preview (plan 0083), as one transaction. Running it again is safe. Admins only, same origin. */
export async function POST(request: Request) {
  try {
    const admin = await importAdmin(request);
    const input = body.safeParse(await request.json().catch(() => undefined));
    if (!input.success) return Response.json({ error: "Invalid request." }, { status: 400 });
    const database = await db();
    return Response.json(await applyImport(await ghlConfig(), database, admin, input.data, await playerInviteDeps(database, request.url)), { headers: { "cache-control": "no-store" } });
  } catch (error) { return importFailure(error, "player_import_apply_unhandled", "The import could not be written. Try again."); }
}
