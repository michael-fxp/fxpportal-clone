import { Effect } from "effect";
import { z } from "zod";
import { can } from "@/lib/permissions";
import type { PermissionUser } from "@/lib/permissions";
import { ForbiddenError, UnauthorizedError, ValidationError, parseWithZod, runEffectRoute } from "./effect-http";
import { requireSameOrigin } from "./security";

/** Issue #817: the "Read CVs with AI" switch in Settings (one `portal_settings` row). Off until an admin turns it on: no row, any other value or a failed read is off. */
export const CV_AI_SETTING = "cv_ai";
export type CvAiState = { on: boolean; since: string | null; byName: string | null };
type SettingsUser = PermissionUser & { id: string; status: string; mustChangePassword?: boolean | null };

/** The switch as stored, with who changed it last and when. */
export async function readCvAi(database: D1Database): Promise<CvAiState> {
  try {
    const row = await database.prepare("SELECT s.value, s.updated_at, a.name, a.email FROM portal_settings s LEFT JOIN account a ON a.id = s.updated_by WHERE s.key = ?")
      .bind(CV_AI_SETTING).first<{ value: string; updated_at: string; name: string | null; email: string | null }>();
    return row ? { on: row.value === "on", since: row.updated_at, byName: row.name?.trim() || row.email || null } : { on: false, since: null, byName: null };
  } catch {
    console.error(JSON.stringify({ event: "cv_ai_setting_read_failed" }));
    return { on: false, since: null, byName: null };
  }
}
export const cvAiOn = async (database: D1Database) => (await readCvAi(database)).on;

/** Whether this user sees and may change the switch: an active admin past the default password. */
export const managesCvAi = (user: (PermissionUser & { status?: string; mustChangePassword?: boolean | null }) | null | undefined) =>
  !!user && user.status === "active" && !user.mustChangePassword && can(user, "cvAi.manage");

const bodySchema = z.strictObject({ enabled: z.boolean() });
const sameOrigin = (request: Request) => { try { requireSameOrigin(request); return true; } catch { return false; } };

/** PUT /api/settings/cv-ai `{ enabled }`, admins only, same origin. Stores the switch and one audit row together, and answers `{ cvAi }` (CvAiState). */
export function cvAiSettingRoute(request: Request, deps: { database: () => Promise<D1Database>; now?: () => number }, user: SettingsUser | null): Promise<Response> {
  return runEffectRoute(Effect.gen(function* () {
    if (!sameOrigin(request)) return yield* Effect.fail(new ForbiddenError({ message: "Not allowed." }));
    if (!user || user.status !== "active") return yield* Effect.fail(new UnauthorizedError());
    if (!managesCvAi(user)) return yield* Effect.fail(new ForbiddenError({ message: "Only an admin can change AI reading of CVs." }));
    const { enabled } = yield* parseWithZod(bodySchema, yield* Effect.promise(() => request.json().catch(() => undefined))).pipe(Effect.mapError(() => new ValidationError({ message: "Invalid request." })));
    const cvAi = yield* Effect.promise(async () => {
      const database = await deps.database(), at = new Date((deps.now ?? Date.now)()).toISOString();
      await database.batch([
        database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by")
          .bind(CV_AI_SETTING, enabled ? "on" : "off", at, user.id),
        database.prepare("INSERT INTO audit_events(id, actor_user_id, action, affected_user_id, metadata_json, created_at) VALUES (?,?,?,?,?,?)")
          .bind(crypto.randomUUID(), user.id, enabled ? "cv_ai.on" : "cv_ai.off", user.id, "{}", at),
      ]);
      return readCvAi(database);
    });
    return Response.json({ cvAi }, { headers: { "cache-control": "no-store" } });
  }), { event: "cv_ai_setting_change_failed" });
}
