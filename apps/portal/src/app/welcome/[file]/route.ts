import { getCloudflareContext } from "@opennextjs/cloudflare";
import { serveWelcome } from "@/server/welcome-files";

/**
 * The player's Welcome PDF (plan 0067): public, no sign-in, GET only. Reads the private PORTAL_FILES bucket but serves only `welcome/<32 hex>.pdf`; see src/server/welcome-files.ts.
 * It sits outside the (app) and (auth) groups and outside /api, and the portal has no middleware or proxy, so nothing asks for a session. Anything it cannot serve is a bare 404.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  try {
    const { env } = await getCloudflareContext({ async: true });
    return await serveWelcome(env.PORTAL_FILES as R2Bucket | undefined, (await params).file);
  } catch {
    return new Response("Not found", { status: 404, headers: { "cache-control": "private, no-store" } });
  }
}
