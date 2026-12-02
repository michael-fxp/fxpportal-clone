import { exportColumns, exportFileName, playersCsv } from "@/lib/player-export";
import { bulkRequest, businessZone } from "@/server/players-bulk";
import { selectedPlayers } from "@/server/players-store";
import { audit } from "@/server/users";

/**
 * Export the Players list as CSV (issue #153, plan 0115 PR C). Admins only (`can(user, "players.list")`), same-origin POST with `{ query, ids? }`.
 * Without `ids`: the query's whole filtered set, every page, in list order. With `ids`: those rows only, if they are still in the filtered set; the others are left out
 * and counted in the `X-Skipped-Count` header. The columns are the visible ones without Actions; nothing beyond what the table shows. One audit event per export.
 */
export async function POST(request: Request) {
  try {
    const { actorId, database, query, ids } = await bulkRequest(request);
    const { players, skipped } = await selectedPlayers(database, query, ids, { viewerId: actorId, zone: await businessZone() });
    const columns = exportColumns(query);
    await audit(actorId, "players.exported", actorId, { rows: String(players.length), skipped: String(skipped), scope: ids ? "selected" : "filtered", tab: query.tab, columns: columns.join(",") }, database)
      .catch(() => console.error(JSON.stringify({ event: "players_export_audit_failed" })));
    return new Response(playersCsv(players, columns), {
      headers: {
        "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${exportFileName()}"`,
        "x-skipped-count": String(skipped), "x-row-count": String(players.length), "cache-control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof Response) return error;
    console.error(JSON.stringify({ event: "players_export_failed" }));
    return Response.json({ error: "The export could not be made. Try again." }, { status: 500 });
  }
}
