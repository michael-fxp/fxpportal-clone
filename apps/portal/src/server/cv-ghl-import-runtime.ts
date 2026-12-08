import { appEnvironment } from "./environment";
import { envValue } from "./runtime-env";

/**
 * Issue #488, local QA only: `CV_IMPORT_LOCAL_ORIGIN` (for example `http://127.0.0.1:4600`, loopback only) makes a LOCAL run send each CV fetch to a stub instead:
 * `https://drive.google.com/uc?…` becomes `<origin>/drive.google.com/uc?…`. The import's rules (the plan, allowed hosts, redirects, the confirm page) still run on the real
 * Google and GHL addresses; only the transport changes. Undefined in every other environment, so staging and production fetch the real hosts with the real fetch.
 */
export async function cvLocalFetch(): Promise<typeof fetch | undefined> {
  if (await appEnvironment() !== "local") return undefined;
  const raw = await envValue("CV_IMPORT_LOCAL_ORIGIN").catch(() => undefined);
  let origin: string;
  try { const url = new URL(raw ?? ""); if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") return undefined; origin = url.origin; } catch { return undefined; }
  return localRewrite(origin);
}

/** The rewriting fetch: an https address goes to `<origin>/<host><path and query>`. Exported for tests. */
export const localRewrite = (origin: string): typeof fetch => ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  return fetch(url.protocol === "https:" ? `${origin}/${url.hostname}${url.pathname}${url.search}` : url.href, init);
}) as typeof fetch;
