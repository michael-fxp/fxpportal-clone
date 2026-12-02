import { parsePlayerQuery } from "@/lib/player-query";
import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { openPauseReasons } from "@/server/player-workflow";
import { isSeeded, queryPlayers } from "@/server/players-store";
import { can } from "@/lib/permissions";
import { businessZone } from "@/server/players-bulk";

/**
 * One page of the Players list from D1 (plan 0083 PR B; issue #153 plan 0115 PR A), with no GHL call. Admins only (Players is not a hub).
 * The query goes through `parsePlayerQuery`, the page's own parser, so a bad or unknown value falls back to its default instead of an error. Legacy keys still work.
 * Answers `{ seeded, rows, total, page, pageSize, counts, regionCounts, needsAttention }` (issue #356: players with a critical item over the whole list, null when a lookup failed). Until the seed is applied it answers 200 with `seeded: false` and no rows,
 * so the page shows "Not seeded yet" with the link to the import.
 */
export async function GET(request: Request) {
  try {
    const current = await (await getAuth()).api.getSession({ headers: request.headers });
    if (!current?.user || current.user.status !== "active") return Response.json({ error: "Sign in required." }, { status: 401 });
    if (!can(current.user, "players.list")) return Response.json({ error: "Not allowed." }, { status: 403 });
    const query = parsePlayerQuery(new URL(request.url).searchParams);
    const database = await db();
    if (!(await isSeeded(database))) return Response.json({ seeded: false, rows: [], total: 0, page: query.page, pageSize: query.pageSize }, { headers: { "cache-control": "no-store" } });
    // Issue #356: `manager=me` is the signed-in admin; the onboard-by rule runs in the business time zone.
    const result = await queryPlayers(database, query, { viewerId: current.user.id, zone: await businessZone() });
    // Issue #153: the pause reason follows the row's own status, on every tab. Reasons come from the portal's own record; a lookup failure only hides the tooltips.
    const paused = result.rows.filter(row => row.status === "paused").map(row => row.id);
    if (paused.length) {
      const reasons = await openPauseReasons(database, paused).catch(() => ({} as Record<string, string>));
      result.rows = result.rows.map(row => row.status === "paused" ? { ...row, pauseReason: reasons[row.id] ?? "" } : row);
    }
    // Issue #153 PR B: the payment plan and state, video, player number and YouTube link are read for the page in `queryPlayers` (plan 0071's overlay is replaced by the
    // payment state rules: the newest linked submission gives both plan and state).
    return Response.json({ seeded: true, ...result }, { headers: { "cache-control": "no-store" } });
  } catch {
    console.error(JSON.stringify({ event: "players_api_failed" }));
    return Response.json({ error: "Players could not be loaded." }, { status: 500 });
  }
}
