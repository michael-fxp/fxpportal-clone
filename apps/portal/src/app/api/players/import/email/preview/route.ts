import { z } from "zod";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";
import { importAdmin, importFailure } from "@/server/player-import";
import { previewEmailImport } from "@/server/player-import-email";

const body = z.object({ email: z.string().trim().toLowerCase().pipe(z.email()).pipe(z.string().max(254)) }).strict();

/** Import by email, step 1 (plan 0083, decision 14): the player-type contacts with exactly this email. Writes nothing. Admins only, same origin. */
export async function POST(request: Request) {
  try {
    await importAdmin(request);
    const input = body.safeParse(await request.json().catch(() => undefined));
    if (!input.success) return Response.json({ error: "Enter a valid email address." }, { status: 400 });
    return Response.json(await previewEmailImport(await ghlConfig(), await db(), input.data.email), { headers: { "cache-control": "no-store" } });
  } catch (error) { return importFailure(error, "player_import_email_preview_failed", "The email could not be looked up. Try again."); }
}
