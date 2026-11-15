import { z } from "zod";
import { PLAYER_STATUSES } from "@/lib/player-import";
import { db } from "@/server/db";
import { playerInviteDeps } from "@/server/player-invite-runtime";
import { ghlConfig } from "@/server/ghl";
import { importAdmin, importFailure } from "@/server/player-import";
import { applyEmailImport } from "@/server/player-import-email";

const body = z.object({ contactId: z.string().regex(/^[A-Za-z0-9_-]{1,120}$/), status: z.enum(PLAYER_STATUSES).optional() }).strict();

/** Import by email, step 2 (plan 0083, decision 14): adds the picked contact with `status`, or refreshes it when it is a player already. Admins only, same origin. */
export async function POST(request: Request) {
  try {
    const admin = await importAdmin(request);
    const input = body.safeParse(await request.json().catch(() => undefined));
    if (!input.success) return Response.json({ error: "Invalid request." }, { status: 400 });
    const database = await db();
    return Response.json(await applyEmailImport(await ghlConfig(), database, admin, input.data, await playerInviteDeps(database, request.url)), { headers: { "cache-control": "no-store" } });
  } catch (error) { return importFailure(error, "player_import_email_apply_unhandled", "The player could not be written. Try again."); }
}
