import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { isSeeded, playerFacets } from "@/server/players-store";
import { can } from "@/lib/permissions";

/** Suggestions for the Advanced filters inputs, from the players in D1 (plan 0083; empty before the seed). Same access as the players list. */
export async function GET(request: Request) {
  try {
    const current = await (await getAuth()).api.getSession({ headers: request.headers });
    if (!current?.user || current.user.status !== "active") return Response.json({ error: "Sign in required." }, { status: 401 });
    if (!can(current.user, "players.list")) return Response.json({ error: "Not allowed." }, { status: 403 });
    const database = await db();
    // Before the seed every tab is empty (plan 0083 decision 2), so the suggestions are too, whatever rows `player_contacts` holds.
    const facets = (await isSeeded(database)) ? await playerFacets(database) : { countries: [], partners: [], preferred: [] };
    return Response.json(facets, { headers: { "cache-control": "no-store" } });
  } catch {
    console.error(JSON.stringify({ event: "players_facets_failed" }));
    return Response.json({ error: "Suggestions could not be loaded." }, { status: 500 });
  }
}
