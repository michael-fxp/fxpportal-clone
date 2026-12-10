import { isReadinessCount } from "@/lib/launch-readiness";
import { db } from "@/server/db";
import { importAdmin, importFailure } from "@/server/player-import";
import { readinessList, readinessSummary } from "@/server/launch-readiness";

const noStore = { headers: { "cache-control": "no-store" } };

/**
 * Issue #505: the launch-readiness panel. `GET` answers `{ total, counts }`; `GET ?count=<name>` answers that count's players `{ count, players }` for the drill-down list.
 * Both come from the same read as the CSV export. Admins only (403 for staff).
 */
export async function GET(request: Request) {
  try {
    await importAdmin(request, false);
    const count = new URL(request.url).searchParams.get("count");
    const database = await db();
    if (count === null) return Response.json(await readinessSummary(database), noStore);
    if (!isReadinessCount(count)) return Response.json({ error: "Unknown count." }, { status: 400, ...noStore });
    return Response.json({ count, players: await readinessList(database, count) }, noStore);
  } catch (error) { return importFailure(error, "readiness_read_unhandled", "The readiness counts could not be loaded. Try again."); }
}
