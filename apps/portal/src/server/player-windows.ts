import { actorIdOf } from "@/lib/portal-context";
import { PAYMENT_ONLY, playerGate } from "@/lib/payment-plan";
import {
  DATES_SAVE_FAILED, NOT_ELIGIBLE_ERROR, WINDOW_OPTION_ERROR, WINDOW_REFUSED, WINDOW_SEND_FAILED, adminWindowBlock, datesInput, isDoubleWindow, plannedWindow2, programOf, utcDay,
  windowAlert, windowOptionOk,
} from "@/lib/player-windows";
import type { AdminWindowBlock, WindowAlert, WindowRow } from "@/lib/player-windows";
import { workflowDenied } from "./player-workflow";
import { requireSameOrigin } from "./security";

/**
 * Issue #141: the Double Window alert's reads and writes (`player_windows`, migration 0074). Logs carry an event name only.
 * Each write is one conditional statement that re-checks, at write time, every rule the route checked before (eligibility, ownership, the payment gate, the dates), so a
 * registration purged, re-gated or replaced between the check and the write changes nothing (400). The activity log gets one `plan_events` row per real change
 * (`window_dates_set` by an admin, `window_preferred` by the player), written in the same batch and only when the value differs.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const headers = { "cache-control": "no-store" };
const answer = (body: unknown, status = 200) => Response.json(body, { status, headers });

/** Decision 5 in SQL (aliases `s` registration, `p` its payment plan): not purged; the plan's package is two_window, or with no plan the answer `program` is Double Window. */
export const ELIGIBLE_SQL = `s.purged_at IS NULL AND (p.package = 'two_window'
  OR (p.submission_id IS NULL AND json_valid(s.answers_json) AND json_extract(s.answers_json, '$.program') = 'Double Window'))`;
/** `playerGate` in SQL (alias `s`): old-flow passes; new-flow is not payment-only and, after the payment, has sent the invoice details. */
export const GATE_SQL = `(s.flow_version <> 2 OR (s.status NOT IN (${PAYMENT_ONLY.map(status => `'${status}'`).join(", ")})
  AND NOT (s.status IN ('proof_uploaded', 'funds_received') AND NOT EXISTS (SELECT 1 FROM invoice_details d WHERE d.submission_id = s.id))))`;

type Joined = {
  id: string; flow_version: number; status: string; purged_at: string | null; answers_json: string | null; package: string | null; activated_at: string | null; details: number;
  first_window_ends_on: string | null; program_ends_on: string | null; preferred_window: string | null; answered_at: string | null; has_row: number;
  window1: string | null; window2_months: number | null;
};
const JOINED = `SELECT s.id, s.flow_version, s.status, s.purged_at, s.answers_json, p.package, p.activated_at,
    EXISTS (SELECT 1 FROM invoice_details d WHERE d.submission_id = s.id) AS details,
    w.first_window_ends_on, w.program_ends_on, w.preferred_window, w.answered_at, w.submission_id IS NOT NULL AS has_row, pp.window1, pp.window2_months
  FROM onboarding_submissions s LEFT JOIN payment_plans p ON p.submission_id = s.id LEFT JOIN player_windows w ON w.submission_id = s.id
  LEFT JOIN plan_pathway pp ON pp.submission_id = s.id`;
const eligible = (row: Joined) => isDoubleWindow({ purgedAt: row.purged_at, planPackage: row.package, program: programOf(row.answers_json) });
const windowRow = (row: Joined): WindowRow | null => row.has_row
  ? { firstWindowEndsOn: row.first_window_ends_on, programEndsOn: row.program_ends_on, preferredWindow: row.preferred_window, answeredAt: row.answered_at } : null;
const planned = (row: Joined) => plannedWindow2(row.window1 ? { window1: row.window1, window2Months: Number(row.window2_months) } : null);

/** The signed-in player's newest registration (by account, never by GHL contact or email), with its plan, window row and pathway. */
async function newestRegistration(database: D1Database, accountId: string) {
  return database.prepare(`${JOINED} WHERE s.player_account_id = ? ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1`).bind(accountId).first<Joined>();
}
const gated = (row: Joined) => !!playerGate({ flowVersion: row.flow_version, status: row.status, invoiceDetails: row.details === 1 });

/** The player's alert on Home, or null (not Double Window, gated, purged, no dates, or the first window has not ended). */
export async function playerWindowAlert(database: D1Database, accountId: string, nowMs: number): Promise<WindowAlert | null> {
  const row = await newestRegistration(database, accountId);
  if (!row || !eligible(row) || gated(row)) return null;
  return windowAlert(row.id, windowRow(row), planned(row), utcDay(nowMs));
}

/** Home: the alert, or null on a failed read (logged; Home still renders). */
export const safePlayerWindowAlert = (database: D1Database, accountId: string, nowMs: number) =>
  playerWindowAlert(database, accountId, nowMs).catch(() => { log("player_windows_failed"); return null; });

type Viewer = Parameters<typeof workflowDenied>[0] & { id: string; actorId?: string };

export type WindowDeps = { database: D1Database; now?: () => number };

/**
 * The player's answer: `{ submissionId, window }`. The registration is the session's newest; `submissionId` (rendered into the form) must be it, the alert must be asking or
 * answered (days remain) and the window one of today's options. One conditional UPDATE re-checks all of it; 0 rows changed is 400.
 */
export async function answerWindow(deps: WindowDeps, user: Viewer, body: unknown): Promise<{ ok: true; window: string } | { ok: false; status: 400; error: string }> {
  const { submissionId, window } = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as { submissionId?: unknown; window?: unknown };
  const nowMs = (deps.now ?? Date.now)(), today = utcDay(nowMs), at = new Date(nowMs).toISOString(), database = deps.database;
  if (typeof submissionId !== "string" || !submissionId) return { ok: false, status: 400, error: WINDOW_REFUSED };
  if (!windowOptionOk(window, today)) return { ok: false, status: 400, error: WINDOW_OPTION_ERROR };
  const alert = await playerWindowAlert(database, user.id, nowMs);
  if (!alert || alert.submissionId !== submissionId || alert.state === "closed") return { ok: false, status: 400, error: WINDOW_REFUSED };
  // ?1 registration, ?2 window, ?3 today, ?4 account, ?5 now; the event also ?6 (its id).
  const where = `w.submission_id = ?1 AND w.first_window_ends_on IS NOT NULL AND w.first_window_ends_on < ?3 AND w.program_ends_on IS NOT NULL AND w.program_ends_on > ?3
    AND ?1 = (SELECT n.id FROM onboarding_submissions n WHERE n.player_account_id = ?4 ORDER BY n.submitted_at DESC, n.rowid DESC LIMIT 1)
    AND EXISTS (SELECT 1 FROM onboarding_submissions s LEFT JOIN payment_plans p ON p.submission_id = s.id WHERE s.id = ?1 AND s.player_account_id = ?4 AND ${ELIGIBLE_SQL} AND ${GATE_SQL})`;
  const results = await database.batch([
    database.prepare(`INSERT INTO plan_events (id, submission_id, at, kind, actor_user_id, detail_json)
      SELECT ?6, ?1, ?5, 'window_preferred', ?7, json_object('window', ?2) FROM player_windows w WHERE ${where} AND w.preferred_window IS NOT ?2`)
      .bind(submissionId, window, today, user.id, at, crypto.randomUUID(), actorIdOf(user)),
    database.prepare(`UPDATE player_windows AS w SET preferred_window = ?2, answered_at = ?5 WHERE ${where}`).bind(submissionId, window, today, user.id, at),
  ]);
  return results[1].meta.changes ? { ok: true, window } : { ok: false, status: 400, error: WINDOW_REFUSED };
}

/** POST /api/player/window: player role only (a signed-in parent, staff or admin is 403). */
export async function answerWindowRoute(request: Request, deps: WindowDeps, user: Viewer | null | undefined): Promise<Response> {
  try { requireSameOrigin(request); } catch { return answer({ error: "Not allowed." }, 403); }
  const refused = workflowDenied(user, "player.self");
  if (refused) return refused;
  const body = await request.json().catch(() => undefined);
  try {
    const result = await answerWindow(deps, user!, body);
    return result.ok ? answer({ window: result.window }) : answer({ error: result.error }, result.status);
  } catch { log("player_window_answer_failed"); return answer({ error: WINDOW_SEND_FAILED }, 500); }
}

/** The admin "Windows" card: one block per eligible registration of the contact (usually one; siblings sharing a contact get one each, named). Empty: no card. */
export async function adminWindows(database: D1Database, contactId: string): Promise<AdminWindowBlock[]> {
  const { results } = await database.prepare(`${JOINED} WHERE s.ghl_contact_id = ? ORDER BY s.submitted_at DESC, s.rowid DESC`).bind(contactId).all<Joined>();
  return results.filter(eligible).map(row => {
    let name = "";
    try { const answers = JSON.parse(row.answers_json ?? "") as { firstName?: unknown; lastName?: unknown }; name = [answers.firstName, answers.lastName].filter(part => typeof part === "string" && part).join(" "); }
    catch { name = ""; }
    return adminWindowBlock({ submissionId: row.id, name: name || "Player", row: windowRow(row), activatedAt: row.activated_at, planned: planned(row) });
  });
}

export type AdminDeps = WindowDeps & { contactKnown: (contactId: string) => Promise<boolean> };
type SaveResult = { ok: true } | { ok: false; status: 400 | 404; error: string };

/**
 * The admin's dates: `{ submissionId, firstWindowEndsOn, programEndsOn }`, both required (a date or null). The registration must belong to the contact and be eligible.
 * One conditional upsert writes the dates and the audit columns only, never the player's answer.
 */
export async function saveWindowDates(deps: AdminDeps, actor: { id: string }, contactId: string, body: unknown): Promise<SaveResult> {
  const input = datesInput(body);
  if (!input.ok) return { ok: false, status: 400, error: input.error };
  const database = deps.database, at = new Date((deps.now ?? Date.now)()).toISOString();
  const { results } = await database.prepare(`${JOINED} WHERE s.ghl_contact_id = ?`).bind(contactId).all<Joined>();
  if (!results.length) return (await deps.contactKnown(contactId)) ? { ok: false, status: 400, error: NOT_ELIGIBLE_ERROR } : { ok: false, status: 404, error: "Player not found." };
  const row = results.find(item => item.id === input.submissionId);
  if (!row || !eligible(row)) return { ok: false, status: 400, error: NOT_ELIGIBLE_ERROR };
  // ?1 registration, ?2 contact, ?3 first window end, ?4 program end, ?5 now, ?6 admin; the event also ?7 (its id).
  const from = `FROM onboarding_submissions s LEFT JOIN payment_plans p ON p.submission_id = s.id
    WHERE s.id = ?1 AND s.ghl_contact_id = ?2 AND ${ELIGIBLE_SQL} AND (?3 IS NULL OR ?4 IS NULL OR ?4 >= ?3)`;
  const values = [input.submissionId, contactId, input.firstWindowEndsOn, input.programEndsOn, at, actor.id] as const;
  const results2 = await database.batch([
    database.prepare(`INSERT INTO plan_events (id, submission_id, at, kind, actor_user_id, detail_json)
      SELECT ?7, s.id, ?5, 'window_dates_set', ?6, json_object('firstWindowEndsOn', ?3, 'programEndsOn', ?4) ${from}
      AND NOT EXISTS (SELECT 1 FROM player_windows w WHERE w.submission_id = s.id AND w.first_window_ends_on IS ?3 AND w.program_ends_on IS ?4)`).bind(...values, crypto.randomUUID()),
    database.prepare(`INSERT INTO player_windows (submission_id, first_window_ends_on, program_ends_on, updated_at, updated_by_user_id) SELECT s.id, ?3, ?4, ?5, ?6 ${from}
      ON CONFLICT(submission_id) DO UPDATE SET first_window_ends_on = excluded.first_window_ends_on, program_ends_on = excluded.program_ends_on,
        updated_at = excluded.updated_at, updated_by_user_id = excluded.updated_by_user_id`).bind(...values),
  ]);
  return results2[1].meta.changes ? { ok: true } : { ok: false, status: 400, error: NOT_ELIGIBLE_ERROR };
}

/** PUT /api/players/[id]/window: admin only (`players.windows`). */
export async function saveWindowDatesRoute(request: Request, deps: AdminDeps, user: Viewer | null | undefined, contactId: string): Promise<Response> {
  try { requireSameOrigin(request); } catch { return answer({ error: "Not allowed." }, 403); }
  const refused = workflowDenied(user, "players.windows");
  if (refused) return refused;
  const body = await request.json().catch(() => undefined);
  try {
    const result = await saveWindowDates(deps, user!, contactId, body);
    return result.ok ? answer({ ok: true }) : answer({ error: result.error }, result.status);
  } catch { log("player_window_dates_failed"); return answer({ error: DATES_SAVE_FAILED }, 500); }
}
