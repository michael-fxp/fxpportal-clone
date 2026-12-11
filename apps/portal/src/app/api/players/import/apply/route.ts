import { z } from "zod";
import { larkBody } from "@/lib/lark-body";
import { db } from "@/server/db";
import { playerAccountDeps } from "@/server/player-invite-runtime";
import { ghlConfig } from "@/server/ghl";
import { applyImport, importAdmin, importFailure } from "@/server/player-import";

const contactId = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/);
const body = z.object({ lark: larkBody, contactIds: z.array(contactId).max(5000) }).strict()
  .refine(input => new Set(input.contactIds).size === input.contactIds.length, "A contact can be added once.");

/** Writes the seed the admin confirmed (plan 0083; issue #532), as one transaction. Runs once. Admins only, same origin. */
export async function POST(request: Request) {
  try {
    const admin = await importAdmin(request);
    const input = body.safeParse(await request.json().catch(() => undefined));
    if (!input.success) return Response.json({ error: "Invalid request." }, { status: 400 });
    const database = await db();
    return Response.json(await applyImport(await ghlConfig(), database, admin, input.data, await playerAccountDeps(database)), { headers: { "cache-control": "no-store" } });
  } catch (error) { return importFailure(error, "player_import_apply_unhandled", "The seed could not be written. Try again."); }
}
