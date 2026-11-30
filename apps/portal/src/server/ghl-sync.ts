import { can } from "@/lib/permissions";
import type { PermissionUser } from "@/lib/permissions";
import { GHL_SYNC_SETTING, ghlSyncUntil, ghlWriteGate } from "@/lib/ghl-write-gate";
import type { GhlSyncRead, GhlSyncState } from "@/lib/ghl-write-gate";
import type { AppEnvironment } from "@/lib/version";
import { requireSameOrigin } from "./security";

/**
 * Issue #329: the GHL sync switch on staging (one `portal_settings` row, the same upsert and delete as the payment settings). Turning it on, turning it off and its
 * expiry are `audit_events` rows (`ghl_sync.on`, `ghl_sync.off`, `ghl_sync.expired`), which the Activity log reads (source `ghl_sync`). No migration.
 * Staging has no cron, so expiry is found by a read: the first read after the expiry writes the expiry entry once and deletes the row.
 */
export const GHL_SYNC_ACTIONS = ["ghl_sync.on", "ghl_sync.off", "ghl_sync.expired"] as const;
const log = (event: string, detail: Record<string, unknown> = {}) => console.log(JSON.stringify({ event, ...detail }));

type Row = { value: string; updated_at: string; updated_by: string | null; name: string | null; email: string | null };

/** An audit row written only while the switch row still holds `value` (or any value when `value` is null), in the same batch as the change, so it is written once. */
const auditWhileSet = (database: D1Database, action: typeof GHL_SYNC_ACTIONS[number], actor: string, at: string, until: string, value: string | null) =>
  database.prepare(`INSERT INTO audit_events(id, actor_user_id, action, affected_user_id, metadata_json, created_at) SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM portal_settings WHERE key = ?${value === null ? "" : " AND value = ?"})`)
    .bind(crypto.randomUUID(), actor, action, actor, JSON.stringify({ until }), at, GHL_SYNC_SETTING, ...(value === null ? [] : [value]));

/**
 * The switch as stored, read once. `read` feeds the write gate; `state` is what the card and the shell show. A failed read is `failed` and shows as off (story 19).
 * An expired row is ended here: the expiry entry (actor: the admin who turned it on) and the delete run in one batch, conditional on the same row, so a second read
 * writes no second entry. A failure there is logged only: the gate already counts the row as off.
 */
export async function readGhlSync(database: D1Database, now: number): Promise<{ read: GhlSyncRead; state: GhlSyncState }> {
  let row: Row | null;
  try {
    row = await database.prepare("SELECT s.value, s.updated_at, s.updated_by, a.name, a.email FROM portal_settings s LEFT JOIN account a ON a.id = s.updated_by WHERE s.key = ?").bind(GHL_SYNC_SETTING).first<Row>();
  } catch { log("ghl_sync_read_failed"); return { read: { state: "failed" }, state: { on: false } }; }
  if (!row) return { read: { state: "absent" }, state: { on: false } };
  const read: GhlSyncRead = { state: "set", until: row.value };
  if (ghlWriteGate({ environment: "staging", readOnlySetting: undefined, sync: read, now }).readOnly) {
    try {
      const at = new Date(now).toISOString();
      await database.batch([
        ...(row.updated_by ? [auditWhileSet(database, "ghl_sync.expired", row.updated_by, at, row.value, row.value)] : []),
        database.prepare("DELETE FROM portal_settings WHERE key = ? AND value = ?").bind(GHL_SYNC_SETTING, row.value),
      ]);
      log("ghl_sync_expired");
    } catch { log("ghl_sync_expiry_failed"); }
    return { read, state: { on: false } };
  }
  return { read, state: { on: true, until: row.value, since: row.updated_at, byId: row.updated_by, byName: row.name?.trim() || row.email || null } };
}

/** Turns the switch on for `GHL_SYNC_MINUTES` from `now` (again: a new expiry), or off. Each change that took effect is one Activity log entry. */
export async function setGhlSync(database: D1Database, adminId: string, enabled: boolean, now: number): Promise<GhlSyncState> {
  const at = new Date(now).toISOString();
  // A row that already expired is ended first, so its expiry entry comes before this change.
  await readGhlSync(database, now);
  if (enabled) {
    const until = ghlSyncUntil(now);
    await database.batch([
      database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by").bind(GHL_SYNC_SETTING, until, at, adminId),
      auditWhileSet(database, "ghl_sync.on", adminId, at, until, until),
    ]);
  } else {
    const current = await database.prepare("SELECT value FROM portal_settings WHERE key = ?").bind(GHL_SYNC_SETTING).first<{ value: string }>();
    await database.batch([
      auditWhileSet(database, "ghl_sync.off", adminId, at, current?.value ?? "", null),
      database.prepare("DELETE FROM portal_settings WHERE key = ?").bind(GHL_SYNC_SETTING),
    ]);
  }
  log("ghl_sync_changed", { enabled });
  return (await readGhlSync(database, now)).state;
}

/** Whether this user sees the GHL sync card in Settings: an active admin, on staging only (stories 13 to 15). The API checks the same. */
export const showsGhlSync = (user: (PermissionUser & { status?: string; mustChangePassword?: boolean | null }) | null | undefined, environment: AppEnvironment) =>
  environment === "staging" && !!user && user.status === "active" && !user.mustChangePassword && can(user, "ghlSync.manage");

const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/**
 * GET and PUT /api/settings/ghl-sync. 404 outside staging, 403 for a cross-site request, 401 signed out, 403 for anyone but an active admin. PUT takes
 * `{ enabled: boolean }`; the server sets the expiry, never the client. Answers `{ sync }` (GhlSyncState).
 */
export async function ghlSyncRoute(request: Request, deps: { environment: AppEnvironment; database: () => Promise<D1Database>; now?: () => number },
  user: (PermissionUser & { id: string; status: string; mustChangePassword?: boolean | null }) | null): Promise<Response> {
  if (deps.environment !== "staging") return new Response("Not found", { status: 404 });
  try {
    if (request.method === "PUT") requireSameOrigin(request);
    else if (["cross-site", "same-site"].includes(request.headers.get("sec-fetch-site") ?? "")) throw new Error("cross-site");
  } catch { return json({ error: "Forbidden." }, 403); }
  if (!user || user.status !== "active") return json({ error: "Sign in required." }, 401);
  if (!showsGhlSync(user, deps.environment)) return json({ error: "Only an admin can change GHL sync." }, 403);
  const now = (deps.now ?? Date.now)();
  try {
    const database = await deps.database();
    if (request.method === "GET") return json({ sync: (await readGhlSync(database, now)).state });
    const body = await request.json().catch(() => null) as { enabled?: unknown } | null;
    if (!body || typeof body !== "object" || typeof body.enabled !== "boolean" || Object.keys(body).some(key => key !== "enabled")) return json({ error: "Invalid request." }, 400);
    return json({ sync: await setGhlSync(database, user.id, body.enabled, now) });
  } catch {
    console.error(JSON.stringify({ event: "ghl_sync_change_failed" }));
    return json({ error: "GHL sync could not be changed, so it is as it was. Try again." }, 500);
  }
}
