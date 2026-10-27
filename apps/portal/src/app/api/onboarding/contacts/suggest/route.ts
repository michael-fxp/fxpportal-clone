import { handleContactSuggest } from "@/server/search-engine";
import { searchEngineDeps } from "@/server/search-engine-runtime";

/** Contact suggestions for the onboarding form (plan 0034): GET ?q=, up to five matches (id, email, names) from the search engine. Read-only. See src/server/search-engine.ts for the checks. */
export async function GET(request: Request) {
  try { return await handleContactSuggest(request, await searchEngineDeps()); }
  catch {
    console.error(JSON.stringify({ event: "contact_suggest_unhandled" }));
    return Response.json({ error: "The contacts could not be searched. Try again." }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
