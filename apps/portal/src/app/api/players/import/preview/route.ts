import { z } from "zod";
import { larkBody } from "@/lib/lark-body";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";
import { importAdmin, importFailure, previewImport } from "@/server/player-import";

const body = z.object({ lark: larkBody }).strict();

/** The seed preview (plan 0083; issue #532): reads the workbook and D1's players only, and writes nothing. Refused after the seed. Admins only, same origin. */
export async function POST(request: Request) {
  try {
    await importAdmin(request);
    const input = body.safeParse(await request.json().catch(() => undefined));
    if (!input.success) return Response.json({ error: "Invalid request." }, { status: 400 });
    return Response.json(await previewImport(await ghlConfig(), await db(), input.data.lark), { headers: { "cache-control": "no-store" } });
  } catch (error) { return importFailure(error, "player_import_preview_failed", "The preview could not be built. Try again."); }
}
