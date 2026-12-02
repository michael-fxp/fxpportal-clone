import { copyText } from "@/lib/player-export";
import { bulkRequest, businessZone } from "@/server/players-bulk";
import { selectedPlayers } from "@/server/players-store";

/**
 * The text of the bulk Copy action (issue #153, plan 0115 PR C): one profile block per player (name, CV, video and TM links). Admins only, same-origin POST with
 * `{ query, ids? }` and the same rows as Export. Answers `{ text, count, skipped }`; the page writes `text` to the clipboard.
 */
export async function POST(request: Request) {
  try {
    const { actorId, database, query, ids } = await bulkRequest(request);
    const { players, skipped } = await selectedPlayers(database, query, ids, { extras: false, viewerId: actorId, zone: await businessZone() });
    return Response.json({ ...copyText(players), skipped }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof Response) return error;
    console.error(JSON.stringify({ event: "players_copy_failed" }));
    return Response.json({ error: "The players could not be copied. Try again." }, { status: 500 });
  }
}
