import { ACTIVE_CHILD_COOKIE, ACTIVE_CHILD_HEADER, PORTAL_REFUSALS, cookieValue, isWriteMethod, playerOnlySurface, portalRefusalStatus } from "@/lib/portal-context";
import type { GuardianChild, PortalRefusal } from "@/lib/portal-context";
import { can } from "@/lib/permissions";
import type { SessionUser } from "./account-auth";

/**
 * Issue #605 (epic #606): the one server boundary of the Player Portal. Every `/player/*` page and `/api/player/*` route asks `resolvePortalContext` who is acting and for whom:
 * - a player's own session: the actor and the player are the same account;
 * - a guardian (`parent` role) session: the player is the child the guardian is acting for. The child comes from the HttpOnly `fxp_active_child` cookie, and is checked against
 *   `parent_links` on EVERY request (a link staff removed stops working at the next request). Exactly one linked child needs no cookie. Two or more need the cookie (`/parent` picks);
 *   a cookie that names a child who is not linked (or does not exist) is refused, never replaced by another child.
 * Code that reads or writes the player's data uses `player.id`; code that records who did it uses the actor (`actorIdOf(player)`, which is the guardian's own account for a guardian).
 *
 * `PortalUser` is the player's account in the shape of a session user (`SessionUser`), so every function that took the player's session user takes it unchanged. Two fields come
 * from the session that is actually signed in, not from the child's row: `status` and `mustChangePassword` (the child's account may still be `invited`, and its password state is not
 * the guardian's), because the checks that read them ask whether this session may act. Keep this file free of heavy static imports (issue #545): `./auth` and `./db` load on first use.
 */
export type PortalUser = SessionUser & { actorId: string; actorName: string };
export type PortalContext = { actor: SessionUser; player: PortalUser; guardian: boolean };
export type PortalResolution =
  | { kind: "context"; context: PortalContext; children: readonly GuardianChild[] }
  /** A guardian session with no usable active child: `choose` (two or more linked, none picked) sends the page to /parent; every other reason is a refusal. */
  | { kind: "refused"; reason: PortalRefusal; actor: SessionUser; children: readonly GuardianChild[] }
  /** Signed in as a role the Player Portal does not serve as a player or guardian (staff, a closer, an admin, a partner). */
  | { kind: "other"; user: SessionUser }
  | { kind: "signed_out" };

type ChildRow = { id: string; name: string; email: string; status: string; emailVerified: number };

/** Every active player account linked to this parent, by name. Read on every request: the link is the only authority. */
export async function linkedChildren(database: D1Database, parentId: string): Promise<(ChildRow & { role: "player" })[]> {
  const { results } = await database.prepare(`SELECT a.id, a.name, a.email, a.status, a.emailVerified FROM parent_links l JOIN account a ON a.id = l.player_account_id
    WHERE l.parent_account_id = ? AND a.role = 'player' AND a.status <> 'disabled' ORDER BY a.name COLLATE NOCASE, a.id`).bind(parentId).all<ChildRow>();
  return results.map(row => ({ ...row, role: "player" as const }));
}

const asPlayer = (child: ChildRow, actor: SessionUser): PortalUser => ({
  id: child.id, email: child.email, name: child.name, role: "player", status: actor.status, emailVerified: child.emailVerified,
  hubs: [], mustChangePassword: actor.mustChangePassword, isPlayerApprover: false, actorId: actor.id, actorName: actor.name,
});

/**
 * Who is acting, and for whom. `cookie` is the value of the active-child cookie (an id the guardian once picked: never trusted). Reads D1 only for a guardian.
 * `write` is given for a request that changes data: `claimedChild` is the child its page showed (`ACTIVE_CHILD_HEADER`, undefined when the request sent none). A player's session ignores it.
 */
export async function resolvePortalContext(getDatabase: () => Promise<D1Database>, user: SessionUser | null | undefined, cookie: string | undefined, write?: { claimedChild: string | undefined }): Promise<PortalResolution> {
  if (!user || user.status === "disabled") return { kind: "signed_out" };
  if (can(user, "player.self")) return { kind: "context", context: { actor: user, player: { ...user, actorId: user.id, actorName: user.name }, guardian: false }, children: [] };
  if (!can(user, "parent.self")) return { kind: "other", user };
  const rows = await linkedChildren(await getDatabase(), user.id), children = rows.map(({ id, name }) => ({ id, name }));
  const refused = (reason: PortalRefusal): PortalResolution => ({ kind: "refused", reason, actor: user, children });
  // The guardian's own session must be one that may act: an active account with its password set.
  if (user.status !== "active" || user.mustChangePassword) return refused("inactive");
  if (!rows.length) return refused("no_child");
  // A cookie that names a child decides, linked or not: an unlinked one is refused even when exactly one other child is linked (a write must never be retargeted).
  const chosen = cookie ? rows.find(row => row.id === cookie) : rows.length === 1 ? rows[0] : undefined;
  if (!chosen) return refused(cookie ? "unlinked" : "choose");
  if (write && write.claimedChild !== chosen.id) return refused("switched");
  return { kind: "context", context: { actor: user, player: asPlayer(chosen, user), guardian: true }, children };
}

/** True only when `childId` is a player account linked to this parent. The check of the active-child route. */
export async function isLinkedPlayer(database: D1Database, parentId: string, childId: string): Promise<boolean> {
  return (await linkedChildren(database, parentId)).some(child => child.id === childId);
}

const refusal = (message: string, status = 403) => Response.json({ error: message }, { status, headers: { "cache-control": "no-store" } });

/**
 * The answer for a request that may not reach a player API, or the user the API serves. A guardian without a usable child, or on a player-only surface
 * (`PLAYER_ONLY_SURFACES`), is refused 403. A signed-out visitor gives null and any other role gives the session user itself: the route's own checks answer them (401, or 403 from
 * `can(user, "player.self")`) exactly as before.
 */
export function playerApiGate(portal: PortalResolution, pathname: string): PortalUser | null | Response {
  if (portal.kind === "refused") return refusal(PORTAL_REFUSALS[portal.reason], portalRefusalStatus(portal.reason));
  if (portal.kind === "context") return portal.context.guardian && playerOnlySurface(pathname) ? refusal(PORTAL_REFUSALS.player_only) : portal.context.player;
  return portal.kind === "other" ? { ...portal.user, actorId: portal.user.id, actorName: portal.user.name } : null;
}

/** What a request that changes data says about the child it is for: undefined for a read (nothing to check), else the child its page named (undefined inside when it sent none). */
export const writeClaim = (request: Request): { claimedChild: string | undefined } | undefined =>
  isWriteMethod(request.method) ? { claimedChild: request.headers.get(ACTIVE_CHILD_HEADER)?.trim() || undefined } : undefined;

/** The portal for an API request: the session (a parent counts here, and only here), the active-child cookie and, for a write, the child the page named (`ACTIVE_CHILD_HEADER`). */
export async function portalForRequest(request: Request): Promise<PortalResolution> {
  const [{ getAuth }, { db }] = await Promise.all([import("./auth"), import("./db")]);
  const user = (await (await getAuth()).api.getSession({ headers: request.headers, allowParent: true }))?.user;
  return resolvePortalContext(db, user, cookieValue(request.headers.get("cookie"), ACTIVE_CHILD_COOKIE), writeClaim(request));
}

/**
 * The one entry of every `/api/player/*` route: `run` receives the player the request serves (the child, for a guardian) or null, and the response is refused before `run`
 * when a guardian may not act. The route files hold no session call of their own.
 */
export async function playerApi(request: Request, run: (user: PortalUser | null, portal: PortalResolution) => Promise<Response>): Promise<Response> {
  const portal = await portalForRequest(request), gated = playerApiGate(portal, new URL(request.url).pathname);
  return gated instanceof Response ? gated : run(gated, portal);
}
