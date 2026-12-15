import { can } from "@/lib/permissions";
import type { PermissionUser } from "@/lib/permissions";
import { requireSameOrigin } from "./security";

/**
 * The scheduled contact sync switch in Settings (one `portal_settings` row). No row means on, so the cron keeps running as before until an admin turns it off.
 * Off stores "off". Only the scheduled run (POST /api/players/sync/cron) reads it: "Sync now" on the import page and the payment jobs are not changed.
 */
export const CONTACT_SYNC_CRON_SETTING = "contact_sync_cron";
export type ContactSyncCronState = { on: boolean; since: string | null; byName: string | null };

type Row = { value: string; updated_at: string; name: string | null; email: string | null };

/** The switch as stored. A failed read counts as on, so a database hiccup never stops the sync by itself. */
export async function readContactSyncCron(database: D1Database): Promise<ContactSyncCronState> {
  try {
    const row = await database.prepare("SELECT s.value, s.updated_at, a.name, a.email FROM portal_settings s LEFT JOIN account a ON a.id = s.updated_by WHERE s.key = ?")
      .bind(CONTACT_SYNC_CRON_SETTING).first<Row>();
    if (!row) return { on: true, since: null, byName: null };
    return { on: row.value !== "off", since: row.updated_at, byName: row.name?.trim() || row.email || null };
  } catch {
    console.error(JSON.stringify({ event: "contact_sync_cron_read_failed" }));
    return { on: true, since: null, byName: null };
  }
}

/** Stores on or off with who and when. Each change is one audit row. */
export async function setContactSyncCron(database: D1Database, adminId: string, enabled: boolean, now: number): Promise<ContactSyncCronState> {
  const at = new Date(now).toISOString();
  await database.batch([
    database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by")
      .bind(CONTACT_SYNC_CRON_SETTING, enabled ? "on" : "off", at, adminId),
    database.prepare("INSERT INTO audit_events(id, actor_user_id, action, affected_user_id, metadata_json, created_at) VALUES (?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), adminId, enabled ? "contact_sync_cron.on" : "contact_sync_cron.off", adminId, "{}", at),
  ]);
  console.log(JSON.stringify({ event: "contact_sync_cron_changed", enabled }));
  return readContactSyncCron(database);
}

type SettingsUser = PermissionUser & { id: string; status: string; mustChangePassword?: boolean | null };

/** Whether this user sees and may change the switch: an active admin (the players and sync permission). */
export const managesContactSyncCron = (user: (PermissionUser & { status?: string; mustChangePassword?: boolean | null }) | null | undefined) =>
  !!user && user.status === "active" && !user.mustChangePassword && can(user, "players.list");

const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/** GET and PUT /api/settings/contact-sync-cron. PUT takes `{ enabled: boolean }`. Answers `{ cron }` (ContactSyncCronState). */
export async function contactSyncCronRoute(request: Request, deps: { database: () => Promise<D1Database>; now?: () => number }, user: SettingsUser | null): Promise<Response> {
  try {
    if (request.method === "PUT") requireSameOrigin(request);
    else if (["cross-site", "same-site"].includes(request.headers.get("sec-fetch-site") ?? "")) throw new Error("cross-site");
  } catch { return json({ error: "Forbidden." }, 403); }
  if (!user || user.status !== "active") return json({ error: "Sign in required." }, 401);
  if (!managesContactSyncCron(user)) return json({ error: "Only an admin can change the scheduled contact sync." }, 403);
  try {
    const database = await deps.database();
    if (request.method === "GET") return json({ cron: await readContactSyncCron(database) });
    const body = await request.json().catch(() => null) as { enabled?: unknown } | null;
    if (!body || typeof body !== "object" || typeof body.enabled !== "boolean" || Object.keys(body).some(key => key !== "enabled")) return json({ error: "Invalid request." }, 400);
    return json({ cron: await setContactSyncCron(database, user.id, body.enabled, (deps.now ?? Date.now)()) });
  } catch {
    console.error(JSON.stringify({ event: "contact_sync_cron_change_failed" }));
    return json({ error: "The scheduled contact sync could not be changed, so it is as it was. Try again." }, 500);
  }
}
