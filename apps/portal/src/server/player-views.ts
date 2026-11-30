import { z } from "zod";
import { can } from "@/lib/permissions";
import { parsePlayerQuery, playerQueryString } from "@/lib/player-query";
import { getAuth } from "./auth";
import { db } from "./db";
import { requireSameOrigin } from "./security";

/**
 * Saved views of the Players list (issue #153, plan 0115 PR C; table `player_views`, migration 0077). Each admin has their own views only: every read and write is scoped
 * to the signed-in account, so another admin's view id answers 404. A view stores the normalised query (`playerQueryString` after `parsePlayerQuery`) without the page,
 * so opening it starts on page 1. At most 20 views per admin; names are 1 to 60 characters and unique per admin, ignoring case.
 */
export const MAX_VIEWS = 20;
export const VIEW_NAME_MAX = 60;
export type PlayerView = { id: string; name: string; query: string; createdAt: string; updatedAt: string };
type Row = { id: string; name: string; query: string; created_at: string; updated_at: string };
const toView = (row: Row): PlayerView => ({ id: row.id, name: row.name, query: row.query, createdAt: row.created_at, updatedAt: row.updated_at });

export class ViewError extends Error { constructor(message: string, readonly status: number) { super(message); } }

/** A view's stored query: the list query normalised, page 1 (the page is not part of a view), at most 2000 characters. */
export function viewQuery(raw: string): string {
  const query = playerQueryString({ ...parsePlayerQuery(raw.replace(/^\?/, "")), page: 1 });
  if (query.length > 2000) throw new ViewError("This view has too many filters to save.", 400);
  return query;
}
const name = z.string().transform(value => value.trim().replace(/\s+/g, " ")).pipe(z.string().min(1, "Give the view a name.").max(VIEW_NAME_MAX, `Use at most ${VIEW_NAME_MAX} characters.`));
export const createBody = z.object({ name, query: z.string().max(4000) }).strict();
export const updateBody = z.object({ name: name.optional(), query: z.string().max(4000).optional() }).strict().refine(value => value.name !== undefined || value.query !== undefined, "Nothing to change.");

export async function listViews(database: D1Database, accountId: string): Promise<PlayerView[]> {
  const { results } = await database.prepare("SELECT id, name, query, created_at, updated_at FROM player_views WHERE account_id = ? ORDER BY name COLLATE NOCASE, id").bind(accountId).all<Row>();
  return results.map(toView);
}

async function nameTaken(database: D1Database, accountId: string, viewName: string, exceptId = "") {
  return !!(await database.prepare("SELECT 1 AS taken FROM player_views WHERE account_id = ? AND lower(name) = lower(?) AND id <> ?").bind(accountId, viewName, exceptId).first());
}
const TAKEN = (viewName: string) => new ViewError(`You already have a view named "${viewName}".`, 409);
const isUnique = (error: unknown) => error instanceof Error && /UNIQUE constraint failed/i.test(error.message);

export async function createView(database: D1Database, accountId: string, input: z.infer<typeof createBody>, now = new Date().toISOString()): Promise<PlayerView> {
  const query = viewQuery(input.query);
  const count = (await database.prepare("SELECT count(*) AS n FROM player_views WHERE account_id = ?").bind(accountId).first<{ n: number }>())?.n ?? 0;
  if (count >= MAX_VIEWS) throw new ViewError(`You can save up to ${MAX_VIEWS} views. Delete one to save another.`, 409);
  if (await nameTaken(database, accountId, input.name)) throw TAKEN(input.name);
  const id = crypto.randomUUID();
  try {
    await database.prepare("INSERT INTO player_views (id, account_id, name, query, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").bind(id, accountId, input.name, query, now, now).run();
  } catch (error) { if (isUnique(error)) throw TAKEN(input.name); throw error; }
  return { id, name: input.name, query, createdAt: now, updatedAt: now };
}

/** Renames a view or saves a new query into it. Only the owner's own row: any other id is 404. */
export async function updateView(database: D1Database, accountId: string, id: string, input: z.infer<typeof updateBody>, now = new Date().toISOString()): Promise<PlayerView> {
  const row = await database.prepare("SELECT id, name, query, created_at, updated_at FROM player_views WHERE id = ? AND account_id = ?").bind(id, accountId).first<Row>();
  if (!row) throw new ViewError("This view was not found.", 404);
  const next = { name: input.name ?? row.name, query: input.query === undefined ? row.query : viewQuery(input.query) };
  if (input.name !== undefined && await nameTaken(database, accountId, next.name, id)) throw TAKEN(next.name);
  try {
    await database.prepare("UPDATE player_views SET name = ?, query = ?, updated_at = ? WHERE id = ? AND account_id = ?").bind(next.name, next.query, now, id, accountId).run();
  } catch (error) { if (isUnique(error)) throw TAKEN(next.name); throw error; }
  return toView({ ...row, ...next, updated_at: now });
}

export async function deleteView(database: D1Database, accountId: string, id: string): Promise<void> {
  const result = await database.prepare("DELETE FROM player_views WHERE id = ? AND account_id = ?").bind(id, accountId).run();
  if (!result.meta.changes) throw new ViewError("This view was not found.", 404);
}

/** The views routes' door: an active account that `can(user, "players.list")` (401 or 403), and for a change the same-origin check. Throws a `Response`. */
export async function viewsActor(request: Request, { mutating }: { mutating: boolean }) {
  if (mutating) requireSameOrigin(request);
  const current = await (await getAuth()).api.getSession({ headers: request.headers });
  if (!current?.user || current.user.status !== "active") throw Response.json({ error: "Sign in required." }, { status: 401 });
  if (!can(current.user, "players.list")) throw Response.json({ error: "Not allowed." }, { status: 403 });
  return { accountId: current.user.id, database: await db() };
}

/** A route's answer for a thrown refusal or failure. */
export function viewsFailure(error: unknown, event: string, message: string): Response {
  if (error instanceof Response) return error;
  if (error instanceof ViewError) return Response.json({ error: error.message }, { status: error.status });
  console.error(JSON.stringify({ event }));
  return Response.json({ error: message }, { status: 500 });
}
export const invalid = (issues: z.ZodError) => Response.json({ error: issues.issues[0]?.message || "Invalid request." }, { status: 400 });
