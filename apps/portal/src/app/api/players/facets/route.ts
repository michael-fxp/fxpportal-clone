import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { playerFacets } from "@/server/players-store";

/** Suggestions for the Advanced filters inputs, from the players in D1 (plan 0083; empty before the seed). Same access as the players list. */
export async function GET(request: Request) {
  try {
    const current = await (await getAuth()).api.getSession({ headers: request.headers });
    if (!current?.user || current.user.status !== "active") return Response.json({ error: "Sign in required." }, { status: 401 });
    if (current.user.role !== "admin") return Response.json({ error: "Not allowed." }, { status: 403 });
    return Response.json(await playerFacets(await db()), { headers: { "cache-control": "no-store" } });
  } catch {
    console.error(JSON.stringify({ event: "players_facets_failed" }));
    return Response.json({ error: "Suggestions could not be loaded." }, { status: 500 });
  }
}
