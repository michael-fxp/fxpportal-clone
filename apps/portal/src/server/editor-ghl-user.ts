import { Effect } from "effect";
import { can } from "@/lib/permissions";
import { ForbiddenError, NotFoundError, UnauthorizedError, UpstreamError, runEffectRoute } from "./effect-http";
import { ghlConfig, getLocationUsers } from "./ghl";
import type { GhlConfig } from "./ghl";
import type { UserAdminDeps } from "./user-admin";
import { userById } from "./users";
import type { UserRow } from "./users";
import { ghlUserFor } from "./video-ghl-payload";

/**
 * Issue #724: the admin's reads of the location's GHL users for a Highlight Editor's GHL user setting. The save is part of the user PATCH (`user-admin.ts`); Owner on
 * assignment is `video-ghl-writes.ts`.
 */
export type GhlUserDeps = { ghl?: () => Promise<GhlConfig> };
export const GHL_USERS_FAILED = "GHL users could not be loaded";

/** For a page read or a save: one try (`once`), so a GHL outage costs seconds and not the job's retries. */
export const readGhlUsers = async (ghl: () => Promise<GhlConfig> = ghlConfig) => getLocationUsers({ ...await ghl(), once: true });

/** The name of the other account that has this GHL user, or nothing. */
export async function ghlUserHolder(database: D1Database, ghlUserId: string, exceptId: string) {
  return (await database.prepare("SELECT name FROM account WHERE ghl_user_id=? AND id<>?").bind(ghlUserId, exceptId).first<{ name: string }>())?.name;
}

/**
 * GET /api/users/[id]/ghl-users: `{ users: [{ id, name, email, takenBy }], suggestedId }`. `takenBy` is the name of the other account that has the user. `suggestedId` is the
 * untaken user with the account's email, only while nothing is saved. A GHL failure is 502.
 */
export function listGhlUserChoices(deps: UserAdminDeps & GhlUserDeps, request: Request, id: string): Promise<Response> {
  return runEffectRoute(Effect.gen(function* () {
    const user = (yield* Effect.promise(() => deps.auth.api.getSession({ headers: request.headers })))?.user;
    if (!user) return yield* Effect.fail(new UnauthorizedError({ message: "Sign in required." }));
    if (!can(user, "users.manage") || user.status !== "active" || user.mustChangePassword) return yield* Effect.fail(new ForbiddenError({ message: "Not allowed." }));
    const target = yield* Effect.promise(() => userById(id, deps.database));
    if (!target) return yield* Effect.fail(new NotFoundError({ message: "User not found." }));
    const listed = yield* Effect.tryPromise({ try: () => readGhlUsers(deps.ghl), catch: () => new UpstreamError({ service: "ghl", status: 502, message: GHL_USERS_FAILED }) });
    const { results } = yield* Effect.promise(() => deps.database.prepare("SELECT name, ghl_user_id FROM account WHERE ghl_user_id IS NOT NULL AND id<>?").bind(id).all<{ name: string; ghl_user_id: string }>());
    const holders = new Map(results.map(row => [row.ghl_user_id, row.name]));
    const users = listed.map(entry => ({ ...entry, takenBy: holders.get(entry.id) ?? null }));
    const suggestedId = target.ghlUserId ? null : ghlUserFor(users.filter(entry => entry.takenBy === null), target.email)?.id ?? null;
    return Response.json({ users, suggestedId }, { headers: { "cache-control": "no-store" } });
  }), { event: "ghl_users_failed" });
}

/** The Users list: each linked account gets its GHL user's name, or null when the list cannot be loaded or lacks them. No GHL read when no row has a saved user. */
export async function withGhlUserNames<T extends UserRow>(rows: T[], deps: GhlUserDeps = {}): Promise<(T & { ghlUserName?: string | null })[]> {
  if (!rows.some(row => row.ghlUserId)) return rows;
  const names = new Map((await readGhlUsers(deps.ghl).catch(() => [])).map(user => [user.id, user.name || user.email]));
  return rows.map(row => ({ ...row, ghlUserName: row.ghlUserId ? names.get(row.ghlUserId) ?? null : null }));
}
