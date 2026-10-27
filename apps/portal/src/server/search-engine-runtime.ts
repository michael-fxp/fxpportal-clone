import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getAuth } from "./auth";
import { envValue } from "./runtime-env";
import type { SearchDeps } from "./search-engine";

/** The search engine Worker's address as the service binding sees it: only the path and query matter, the host is a placeholder. */
const ENGINE_ORIGIN = "https://portal-search-engine.internal";

/** The Worker's bindings and session for the search handlers. The engine is called through the service binding SEARCH_ENGINE with the bearer token SEARCH_ENGINE_TOKEN. */
export async function searchEngineDeps(): Promise<SearchDeps> {
  const { env } = await getCloudflareContext({ async: true });
  return {
    database: env.DB as D1Database,
    session: async request => {
      const current = await (await getAuth()).api.getSession({ headers: request.headers });
      return current?.user ?? null;
    },
    engine: async (path, init = {}) => {
      const [token, binding] = [await envValue("SEARCH_ENGINE_TOKEN"), env.SEARCH_ENGINE];
      if (!token || !binding) throw new Error("The search engine is not configured.");
      const headers = new Headers(init.headers);
      headers.set("authorization", `Bearer ${token}`);
      return binding.fetch(new Request(`${ENGINE_ORIGIN}${path}`, { ...init, headers }));
    },
  };
}
