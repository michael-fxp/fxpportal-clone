import { activeChildCookie } from "@/lib/portal-context";
import { can } from "@/lib/permissions";
import { isLinkedPlayer } from "./portal-context";
import { requireSameOrigin } from "./security";

/**
 * Issue #605: POST /api/parent/active-child `{ childId }`. A signed-in guardian (an active `parent` account with its password set) picks the child they act for. The child is checked
 * against `parent_links` first; an unlinked or unknown child answers 404 and no cookie is set. The answer sets the HttpOnly `fxp_active_child` cookie, which every later request
 * checks again (`resolvePortalContext`), so the cookie is a remembered choice and never a grant. Same origin only.
 */
export async function activeChildRoute(request: Request, deps: { database: D1Database }, user: { id: string; role: string; status: string; mustChangePassword?: boolean | null } | null | undefined): Promise<Response> {
  const answer = (body: Record<string, unknown>, status = 200, headers: HeadersInit = {}) => Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
  try { requireSameOrigin(request); } catch { return answer({ error: "Forbidden." }, 403); }
  if (!user || user.status !== "active" || user.mustChangePassword) return answer({ error: "Sign in required." }, 401);
  if (!can(user, "parent.self")) return answer({ error: "Forbidden." }, 403);
  const body = await request.json().catch(() => null) as { childId?: unknown } | null;
  const childId = body && typeof body === "object" && typeof body.childId === "string" ? body.childId : "";
  if (!childId || childId.length > 100 || !await isLinkedPlayer(deps.database, user.id, childId)) return answer({ error: "Not found." }, 404);
  return answer({ ok: true, childId }, 200, { "set-cookie": activeChildCookie(childId, new URL(request.url).protocol === "https:") });
}
