import { z } from "zod";
import { can } from "@/lib/permissions";
import { parsePlayerQuery } from "@/lib/player-query";
import type { PlayerQuery } from "@/lib/player-query";
import { getAuth } from "./auth";
import { db } from "./db";
import { isSeeded, MAX_SELECTED_IDS } from "./players-store";
import { envValue } from "./runtime-env";
import { requireSameOrigin } from "./security";

/**
 * The shared door of the Players bulk routes (issue #153, plan 0115 PR C): Export and Copy. Same-origin POST, a signed-in active account that `can(user, "players.list")`
 * (401 or 403 otherwise), and the body `{ query, ids? }`: `query` is the page's query string, read by `parsePlayerQuery` (its `page` and `pageSize` are ignored downstream),
 * `ids` at most 1000 row ids. Throws a `Response` for every refusal, so a route answers it as it is.
 */
const body = z.object({
  query: z.string().max(4000),
  ids: z.array(z.string().min(1).max(120)).max(MAX_SELECTED_IDS).optional(),
}).strict();

export type BulkRequest = { actorId: string; database: D1Database; query: PlayerQuery; ids?: string[] };

export async function bulkRequest(request: Request): Promise<BulkRequest> {
  requireSameOrigin(request);
  const current = await (await getAuth()).api.getSession({ headers: request.headers });
  if (!current?.user || current.user.status !== "active") throw Response.json({ error: "Sign in required." }, { status: 401 });
  if (!can(current.user, "players.list")) throw Response.json({ error: "Not allowed." }, { status: 403 });
  const input = body.safeParse(await request.json().catch(() => undefined));
  if (!input.success) throw Response.json({ error: `Invalid request. Send the list's query and at most ${MAX_SELECTED_IDS} selected players.` }, { status: 400 });
  const database = await db();
  if (!(await isSeeded(database))) throw Response.json({ error: "Players is not seeded yet." }, { status: 409 });
  return { actorId: current.user.id, database, query: parsePlayerQuery(input.data.query.replace(/^\?/, "")), ids: input.data.ids ? [...new Set(input.data.ids)] : undefined };
}

/** Issue #356: the business time zone of the onboard-by rule (BUSINESS_TIME_ZONE, else Asia/Manila). */
export async function businessZone(): Promise<string> {
  return (await envValue("BUSINESS_TIME_ZONE").catch(() => undefined)) || "Asia/Manila";
}
