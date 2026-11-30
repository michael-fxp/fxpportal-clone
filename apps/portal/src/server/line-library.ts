import { letterLines, validateLineEdit } from "@/lib/line-library";
import type { StruggleLine } from "@/lib/line-library";
import { gate } from "./journey-admin";
import type { JourneyDeps } from "./journey-admin";

/**
 * Issue #199: the Line library (table `struggle_lines`, migration 0056). Admins list and edit the rows (problem line, fix line, group, sort order, active); there is no create and no
 * delete, and the label is fixed. Same guard as the unpaid journey's tables (`gate`: admin, password changed; writes same origin). Logs carry an event name only. Staff only.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const KEY = /^[a-z0-9_]{1,40}$/;
type Actor = Parameters<typeof gate>[1];

type LineRecord = { key: string; label: string; problem_line: string; fix_line: string; fix_group: number; sort_order: number; active: number; updated_at: string; updated_by: string | null };
const toLine = (row: LineRecord): StruggleLine => ({
  key: row.key, label: row.label, problemLine: row.problem_line, fixLine: row.fix_line, fixGroup: row.fix_group as 1 | 2 | 3, sortOrder: row.sort_order, active: row.active === 1,
  updatedAt: row.updated_at, updatedBy: row.updated_by,
});
/** Every row (active and inactive), in sort order. The admin page, the closer form and the GHL prefill read it. */
export async function listLines(database: D1Database): Promise<StruggleLine[]> {
  const { results } = await database.prepare("SELECT key, label, problem_line, fix_line, fix_group, sort_order, active, updated_at, updated_by FROM struggle_lines ORDER BY sort_order, key").all<LineRecord>();
  return results.map(toLine);
}
/** The rows the letter prints for a plan's struggles: at most 3, in library sort order (`letterLines`, issue #243). Read when the letter snapshot is built. */
export const linesFor = async (database: D1Database, keys: readonly string[]) => letterLines(await listLines(database), keys);

/** GET /api/line-library: the rows. */
export async function lineLibraryRoute(request: Request, deps: JourneyDeps, user: Actor): Promise<Response> {
  try {
    const denial = gate(request, user, "lineLibrary.manage");
    if (denial) return denial;
    return json({ rows: await listLines(deps.database) });
  } catch { log("line_library_route_failed"); return json({ error: "The Line library could not be loaded. Try again." }, 500); }
}

/** PATCH /api/line-library/[key]: `{ problemLine, fixLine, fixGroup, sortOrder, active }`. Errors are keyed by field (`errors`), with the first as `error`. */
export async function lineRoute(request: Request, deps: JourneyDeps, user: Actor, key: string): Promise<Response> {
  try {
    const denial = gate(request, user, "lineLibrary.manage");
    if (denial) return denial;
    if (!KEY.test(key)) return json({ error: "Line not found." }, 404);
    const { edit, errors } = validateLineEdit(await request.json().catch(() => undefined));
    if (!edit) return json({ error: Object.values(errors)[0] ?? "Invalid request.", errors }, 400);
    const at = new Date((deps.now ?? Date.now)()).toISOString();
    const result = await deps.database.prepare("UPDATE struggle_lines SET problem_line = ?, fix_line = ?, fix_group = ?, sort_order = ?, active = ?, updated_at = ?, updated_by = ? WHERE key = ?")
      .bind(edit.problemLine, edit.fixLine, edit.fixGroup, edit.sortOrder, edit.active ? 1 : 0, at, user!.id, key).run();
    return result.meta.changes === 1 ? json({ ok: true }) : json({ error: "Line not found." }, 404);
  } catch { log("line_route_failed"); return json({ error: "The line could not be saved. Try again." }, 500); }
}
