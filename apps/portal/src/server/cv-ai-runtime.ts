import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { CvAi } from "./cv-ai";
import { appEnvironment } from "./environment";
import { envValue } from "./runtime-env";

/**
 * Issue #817: the Workers AI binding, or undefined. wrangler.jsonc binds it for staging and production only: Workers AI has no local version, so a binding in the default environment would
 * make every local run sign in to Cloudflare. A LOCAL run may name a stub instead (`CV_AI_LOCAL_ORIGIN`, loopback only, `.agent/skills/verify/walks/cv-ai.mjs`); no other environment reads it.
 */
export async function cvAi(): Promise<CvAi | undefined> {
  const { env } = await getCloudflareContext({ async: true });
  if (env.AI) return env.AI as unknown as CvAi;
  if (await appEnvironment() !== "local") return undefined;
  const raw = await envValue("CV_AI_LOCAL_ORIGIN").catch(() => undefined);
  try { const { hostname, origin } = new URL(raw ?? ""); return hostname === "127.0.0.1" || hostname === "localhost" ? localStub(origin) : undefined; } catch { return undefined; }
}

const localStub = (origin: string): CvAi => ({
  async run(model, input, { signal }) {
    const response = await fetch(`${origin}/run`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model, input }), signal });
    if (!response.ok) throw new Error("stub_error");
    return response.json();
  },
});
