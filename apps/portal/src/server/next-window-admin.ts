import { Effect } from "effect";
import { z } from "zod";
import { NEXT_WINDOW_PRICE_ERROR, NEXT_WINDOW_PRICE_MAX_MINOR, PLACED_SETTINGS } from "@/lib/next-window";
import { can } from "@/lib/permissions";
import { ForbiddenError, NotFoundError, UnauthorizedError, ValidationError, parseWithZod, runEffectRoute } from "./effect-http";
import { adminNextWindow } from "./next-window";
import { accountForContact } from "./player-stage";
import { requireSameOrigin } from "./security";

/**
 * Issue #794 (epic #787): an admin sets whether a player counts as placed and their own next-window price. It never touches `player_stages`, so the player gets no stage notice.
 * Logs carry an event name only.
 */

const changeSchema = z.strictObject({
  placed: z.enum(PLACED_SETTINGS, "Choose follow the stage, placed or not placed.").optional(),
  priceMinor: z.number(NEXT_WINDOW_PRICE_ERROR).int(NEXT_WINDOW_PRICE_ERROR).positive(NEXT_WINDOW_PRICE_ERROR).max(NEXT_WINDOW_PRICE_MAX_MINOR, NEXT_WINDOW_PRICE_ERROR).nullable().optional(),
}).refine(body => body.placed !== undefined || body.priceMinor !== undefined, "Nothing to change.");

/** One setting's write: the audit row (as Edit player's, so both activity logs show it), only when the value differs, then the value. The two run in one batch. */
function change(database: D1Database, write: { accountId: string; contactId: string; actorId: string; at: string }, field: { column: "placed" | "price_minor"; label: string; value: string | number | null }) {
  const { accountId, contactId, actorId, at } = write, { column, label, value } = field;
  return [
    database.prepare(`INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json, created_at)
      SELECT ?1, ?2, 'player.edited', ?2, json_object('contactId', ?3, 'fields', json_array(?4), 'from', old.value, 'to', json(?5)), ?6
      FROM (SELECT ${column === "placed" ? "COALESCE((SELECT placed FROM player_next_window WHERE account_id = ?7), 'stage')" : "(SELECT price_minor FROM player_next_window WHERE account_id = ?7)"} AS value) old
      WHERE old.value IS NOT ?8`).bind(crypto.randomUUID(), actorId, contactId, label, JSON.stringify(value), at, accountId, value),
    database.prepare(`INSERT INTO player_next_window (account_id, ${column}, updated_at, updated_by) VALUES (?, ?, ?, ?)
      ON CONFLICT(account_id) DO UPDATE SET ${column} = excluded.${column}, updated_at = excluded.updated_at, updated_by = excluded.updated_by WHERE ${column} IS NOT excluded.${column}`).bind(accountId, value, at, actorId),
  ];
}

type Actor = { id: string; role: string; status: string; mustChangePassword?: boolean | null } | null | undefined;
const sameOrigin = (request: Request) => { try { requireSameOrigin(request); return true; } catch { return false; } };

/**
 * PUT /api/players/[id]/next-window `{ placed?, priceMinor? }`: admins only (`players.nextWindow`), same origin. Only the settings in the body change, so two admins on one player do not
 * undo each other; `priceMinor` null removes the player's own price. Answers the saved settings. 404 for a player with no portal account.
 */
export function saveNextWindow(request: Request, deps: { database: D1Database; now?: () => number }, user: Actor, contactId: string): Promise<Response> {
  const { database } = deps;
  return runEffectRoute(Effect.gen(function* () {
    if (!sameOrigin(request)) return yield* Effect.fail(new ForbiddenError({ message: "Not allowed." }));
    if (!user || user.status !== "active") return yield* Effect.fail(new UnauthorizedError());
    if (user.mustChangePassword || !can(user, "players.nextWindow")) return yield* Effect.fail(new ForbiddenError());
    const body = yield* Effect.promise(() => request.json().catch(() => undefined));
    const input = yield* parseWithZod(changeSchema, body).pipe(Effect.mapError(error => new ValidationError({ message: error.issues?.[0]?.message, issues: error.issues })));
    const accountId = yield* Effect.promise(() => accountForContact(database, contactId));
    if (!accountId) return yield* Effect.fail(new NotFoundError({ message: "This player has no portal account." }));
    const write = { accountId, contactId, actorId: user.id, at: new Date((deps.now ?? Date.now)()).toISOString() };
    yield* Effect.promise(() => database.batch([
      ...(input.placed === undefined ? [] : change(database, write, { column: "placed", label: "Next window: placed", value: input.placed })),
      ...(input.priceMinor === undefined ? [] : change(database, write, { column: "price_minor", label: "Next window: price", value: input.priceMinor })),
    ]));
    const saved = yield* Effect.promise(() => adminNextWindow(database, accountId));
    return Response.json(saved, { headers: { "cache-control": "no-store" } });
  }), { event: "player_next_window_failed" });
}
