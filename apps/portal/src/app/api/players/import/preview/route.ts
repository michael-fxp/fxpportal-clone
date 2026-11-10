import { z } from "zod";
import { LARK_TABS, PLAYER_STATUSES } from "@/lib/player-import";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";
import { importAdmin, importFailure, previewImport } from "@/server/player-import";

const text = z.string().trim().max(200);
/** Only the columns the seed needs (decision 11): Sheet1's contact id and names, each status row's name, status and the details shown in the preview only. */
const body = z.object({
  lark: z.object({
    sheet1: z.array(z.object({ contactId: z.string().trim().min(1).max(120), firstName: text, lastName: text }).strict()).max(2000),
    rows: z.array(z.object({ tab: z.enum(LARK_TABS), name: text.min(1), status: z.enum(PLAYER_STATUSES), details: z.string().max(300).optional() }).strict()).max(2000),
  }).strict().optional(),
}).strict();

/** The import preview (plan 0083): reads every player-type contact in GHL and D1's players, and writes nothing. With `lark`, the seed. Admins only, same origin. */
export async function POST(request: Request) {
  try {
    await importAdmin(request);
    const input = body.safeParse(await request.json().catch(() => undefined));
    if (!input.success) return Response.json({ error: "Invalid request." }, { status: 400 });
    return Response.json(await previewImport(await ghlConfig(), await db(), input.data.lark), { headers: { "cache-control": "no-store" } });
  } catch (error) { return importFailure(error, "player_import_preview_failed", "The preview could not be built. Try again."); }
}
