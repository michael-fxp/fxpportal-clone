import { handleSearchStatus } from "@/server/search-engine";
import { searchEngineDeps } from "@/server/search-engine-runtime";

/** The search engine's latest run, last good run and contact count (plan 0034). Admins only. See src/server/search-engine.ts. */
export async function GET(request: Request) {
  try { return await handleSearchStatus(request, await searchEngineDeps()); }
  catch {
    console.error(JSON.stringify({ event: "search_status_unhandled" }));
    return Response.json({ error: "The search index could not be reached. Try again." }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
