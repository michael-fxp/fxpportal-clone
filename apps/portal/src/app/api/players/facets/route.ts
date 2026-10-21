import { getAuth } from "@/server/auth";
import { GhlError, ghlConfig, playerFacets } from "@/server/ghl";

/** Suggestions for the Advanced filters inputs. Same access as the players list. */
export async function GET(request: Request) {
  try {
    const current = await (await getAuth()).api.getSession({ headers: request.headers });
    if (!current?.user || current.user.status !== "active") return Response.json({ error: "Sign in required." }, { status: 401 });
    if (!current.user.hubs.includes("player_management")) return Response.json({ error: "Not allowed." }, { status: 403 });
    return Response.json(await playerFacets(await ghlConfig()), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof GhlError) return Response.json({ error: error.message }, { status: error.status });
    console.error(JSON.stringify({ event: "players_facets_failed" }));
    return Response.json({ error: "Suggestions could not be loaded." }, { status: 500 });
  }
}
