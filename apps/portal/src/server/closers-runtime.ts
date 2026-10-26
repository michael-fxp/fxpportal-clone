import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getAuth } from "./auth";
import type { CloserDeps } from "./closers";

/** The Worker's bindings and session for the Closer Dashboard handlers. */
export async function closerDeps(): Promise<CloserDeps> {
  const { env } = await getCloudflareContext({ async: true });
  return {
    database: env.DB as D1Database,
    session: async request => (await (await getAuth()).api.getSession({ headers: request.headers }))?.user ?? null,
  };
}
