import type { Player } from "@/lib/players";
import { parsePlayerQuery } from "@/lib/player-query";
import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { openPauseReasons, paymentPlans } from "@/server/player-workflow";
import { isSeeded, queryPlayers } from "@/server/players-store";
import { can } from "@/lib/permissions";

/**
 * One page of the Players list from D1 (plan 0083 PR B; issue #153 plan 0115 PR A), with no GHL call. Admins only (Players is not a hub).
 * The query goes through `parsePlayerQuery`, the page's own parser, so a bad or unknown value falls back to its default instead of an error. Legacy keys still work.
 * Answers `{ seeded, rows, total, page, pageSize, counts, regionCounts }`. Until the seed is applied it answers 200 with `seeded: false` and no rows,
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
    const result = await queryPlayers(database, query);
    // Issue #153: the pause reason follows the row's own status, on every tab. Reasons come from the portal's own record; a lookup failure only hides the tooltips.
    const paused = result.rows.filter(row => row.status === "paused").map(row => row.id);
    if (paused.length) {
      const reasons = await openPauseReasons(database, paused).catch(() => ({} as Record<string, string>));
      result.rows = result.rows.map(row => row.status === "paused" ? { ...row, pauseReason: reasons[row.id] ?? "" } : row);
    }
    const contactIds = result.rows.filter(row => !row.registration).map(row => row.id);
    if (contactIds.length) {
      // The portal's plan wins, `custom` included; only a player with no portal plan keeps the value GHL had at the last import. A lookup failure leaves those in place.
      const plans = await paymentPlans(database, contactIds).catch(() => {
        console.error(JSON.stringify({ event: "players_plan_lookup_failed" }));
        return {} as Record<string, Player["paymentPlan"]>;
      });
      result.rows = result.rows.map(row => row.registration ? row : ({ ...row, paymentPlan: plans[row.id] ?? row.paymentPlan }));
    }
    return Response.json({ seeded: true, ...result }, { headers: { "cache-control": "no-store" } });
  } catch {
    console.error(JSON.stringify({ event: "players_api_failed" }));
    return Response.json({ error: "Players could not be loaded." }, { status: 500 });
  }
}
