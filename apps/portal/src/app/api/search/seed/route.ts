import { handleSearchSeed } from "@/server/search-engine";
import { searchEngineDeps } from "@/server/search-engine-runtime";

/** Starts a full load of the search engine's contact copy from GHL (plan 0034). Admins only; 3 an hour. Use it once after the first deploy. See src/server/search-engine.ts. */
export async function POST(request: Request) {
  try { return await handleSearchSeed(request, await searchEngineDeps()); }
  catch {
    console.error(JSON.stringify({ event: "search_seed_unhandled" }));
    return Response.json({ error: "The search index could not be reached. Try again." }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
