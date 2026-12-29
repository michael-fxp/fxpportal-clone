import spec from "@/data/openapi.json";
import { APP_VERSION } from "@/lib/version";
import { workflowDenied } from "@/server/player-workflow";
import { sessionUser } from "@/server/session-user";

export const dynamic = "force-dynamic";

/** GET /docs: the portal API's OpenAPI 3.1 spec (src/data/openapi.json, built by `pnpm openapi`). Admins only: 401 signed out, 403 any other role. */
export async function GET(request: Request) {
  const denial = workflowDenied(await sessionUser(request), "apiDocs.view");
  if (denial) return denial;
  return Response.json({ ...spec, info: { ...spec.info, version: APP_VERSION } }, { headers: { "cache-control": "no-store" } });
}
