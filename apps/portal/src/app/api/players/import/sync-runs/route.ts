import { z } from "zod";
import { db } from "@/server/db";
import { importAdmin, importFailure } from "@/server/player-import";
import { syncRunPage } from "@/server/player-sync-runs";

const query = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
}).strict();

/**
 * The import page's "Sync history" (plan 0083): `{ rows, total, page, pageSize }`, newest first. Admins only, read only. It answers on staging too: the rows
 * hold run counts and error codes, no personal data, so plan 0081's staging data rules do not apply (the import writes still 403 there).
 */
export async function GET(request: Request) {
  try {
    await importAdmin(request, false);
    const input = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!input.success) return Response.json({ error: "Invalid request." }, { status: 400 });
    return Response.json(await syncRunPage(await db(), input.data.page, input.data.pageSize), { headers: { "cache-control": "no-store" } });
  } catch (error) { return importFailure(error, "player_sync_runs_failed", "The sync history could not be loaded. Try again."); }
}
