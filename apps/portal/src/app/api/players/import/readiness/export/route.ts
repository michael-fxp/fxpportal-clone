import { z } from "zod";
import { READINESS_COUNTS, readinessCsv, readinessFileName } from "@/lib/launch-readiness";
import { db } from "@/server/db";
import { importAdmin, importFailure } from "@/server/player-import";
import { auditReadinessExport, readinessList } from "@/server/launch-readiness";

const body = z.object({ count: z.enum(READINESS_COUNTS) }).strict();

/**
 * Issue #505: one readiness count's players as CSV `{ count }` (build-note decisions 4 and 5), from the same read as the panel and its list. Writes one
 * `players.readiness_export` audit row naming the count. Admins only (403 for staff), same origin.
 */
export async function POST(request: Request) {
  try {
    const admin = await importAdmin(request);
    const parsed = body.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return Response.json({ error: "Invalid request." }, { status: 400 });
    const { count } = parsed.data, database = await db();
    const rows = await readinessList(database, count);
    await auditReadinessExport(database, admin.id, count);
    console.error(JSON.stringify({ event: "readiness_export", count, rows: rows.length }));
    return new Response(readinessCsv(rows, count), { headers: {
      "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${readinessFileName(count, new Date().toISOString().slice(0, 10))}"`, "cache-control": "no-store",
    } });
  } catch (error) { return importFailure(error, "readiness_export_unhandled", "The CSV could not be made. Try again."); }
}
