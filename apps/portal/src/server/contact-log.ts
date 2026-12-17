import { actorIdOf, guardianActorLabel, isGuardianRole } from "@/lib/portal-context";
import { z } from "zod";
import { canUseCloserDashboard } from "@/lib/hubs";
import { CONTACT_TARGETS } from "@/lib/whatsapp";
import { requireSameOrigin } from "./security";
import { can } from "@/lib/permissions";

/**
 * The contact log (issue #181): each WhatsApp tap from the player's contacts card (when, closer or support) and each staff note on the player record, in one table, add only.
 * Admins see every registration's log; a closer only the players they onboarded (another's answers 404); players never read it. `canSeeContactLog` is the one access rule.
 * Logs carry an event name only, never a note.
 */
export type ContactLogViewer = { id: string; actorId?: string; role: string; status: string; mustChangePassword?: boolean | null };
export type ContactLogDeps = { database: D1Database; session: (request: Request) => Promise<ContactLogViewer | null>; now?: () => number };
export type ContactLogEntry = { id: string; kind: "whatsapp_tap" | "staff_note"; target: "closer" | "support" | null; body: string | null; at: string; actorName: string | null };

/** A second tap on the same button within this time is not logged again. */
export const TAP_DEDUPE_MS = 10_000;
export const NOTE_MAX = 2000;
const ID = /^[A-Za-z0-9-]{1,64}$/;
const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const log = (event: string) => console.error(JSON.stringify({ event }));

/** Whether this viewer may read and add to a registration's contact log: an active admin (any registration) or an active closer (only the players they onboarded). */
export async function canSeeContactLog(database: D1Database, viewer: ContactLogViewer | null | undefined, submissionId: string): Promise<boolean> {
  if (!viewer || !ID.test(submissionId)) return false;
  // The Approvals rule (canViewApprovals): an active admin or closer past the default password.
  if (viewer.status !== "active" || viewer.mustChangePassword || !canUseCloserDashboard(viewer.role)) return false;
  const owner = can(viewer, "registrations.all") ? null : viewer.id;
  const row = await database.prepare(`SELECT 1 AS ok FROM onboarding_submissions WHERE id = ?${owner ? " AND submitted_by_user_id = ?" : ""}`).bind(submissionId, ...(owner ? [owner] : [])).first();
  return !!row;
}

export async function contactLogEntries(database: D1Database, submissionId: string): Promise<ContactLogEntry[]> {
  const { results } = await database.prepare(`SELECT l.id, l.kind, l.target, l.body, l.at, a.name AS actor_name, a.role AS actor_role FROM contact_log l LEFT JOIN account a ON a.id = l.actor_user_id
    WHERE l.submission_id = ? ORDER BY l.at DESC, l.rowid DESC`).bind(submissionId).all<{ id: string; kind: ContactLogEntry["kind"]; target: ContactLogEntry["target"]; body: string | null; at: string; actor_name: string | null; actor_role: string | null }>();
  return results.map(row => ({ id: row.id, kind: row.kind, target: row.target, body: row.body, at: row.at, actorName: isGuardianRole(row.actor_role) ? guardianActorLabel(row.actor_name) : row.actor_name }));
}

const tapBody = z.strictObject({ target: z.enum(CONTACT_TARGETS) });
/**
 * POST /api/player/contacts/tap `{ target: "closer" | "support" }`, sent with `navigator.sendBeacon` (a text body) when the player presses a WhatsApp button on the contacts card.
 * The registration comes from the session (the account's newest, as the card uses); nothing in the body names a player. The same button again within 10 seconds is not logged twice.
 */
export async function recordContactTap(request: Request, deps: ContactLogDeps): Promise<Response> {
  try {
    try { requireSameOrigin(request); } catch { return answer({ error: "Forbidden." }, 403); }
    const user = await deps.session(request);
    if (!user || user.status !== "active") return answer({ error: "Sign in required." }, 401);
    if (!can(user, "player.self") || user.mustChangePassword) return answer({ error: "Not allowed." }, 403);
    let raw: unknown;
    try { raw = JSON.parse((await request.text()).slice(0, 1000)); } catch { raw = undefined; }
    const parsed = tapBody.safeParse(raw);
    if (!parsed.success) return answer({ error: "Unknown contact." }, 400);
    const database = deps.database;
    const record = await database.prepare("SELECT id FROM onboarding_submissions WHERE player_account_id = ? ORDER BY submitted_at DESC, rowid DESC LIMIT 1").bind(user.id).first<{ id: string }>();
    if (!record) return answer({ error: "No registration." }, 404);
    const nowMs = (deps.now ?? Date.now)(), at = new Date(nowMs).toISOString(), since = new Date(nowMs - TAP_DEDUPE_MS).toISOString();
    const target = parsed.data.target;
    const result = await database.prepare(`INSERT INTO contact_log(id, submission_id, player_account_id, kind, target, body, actor_user_id, at) SELECT ?, ?, ?, 'whatsapp_tap', ?, NULL, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM contact_log WHERE submission_id = ? AND player_account_id = ? AND kind = 'whatsapp_tap' AND target = ? AND at > ?)`)
      .bind(crypto.randomUUID(), record.id, user.id, target, actorIdOf(user), at, record.id, user.id, target, since).run();
    return answer({ ok: true, logged: result.meta.changes === 1 });
  } catch { log("contact_tap_failed"); return answer({ error: "The tap could not be logged." }, 500); }
}

async function staffGate(request: Request, deps: ContactLogDeps, id: string) {
  try {
    if (request.method === "POST") requireSameOrigin(request);
    else if (["cross-site", "same-site"].includes(request.headers.get("sec-fetch-site") ?? "")) throw new Error("cross-site");
  } catch { return answer({ error: "Forbidden." }, 403); }
  const user = await deps.session(request);
  if (!user || user.status !== "active") return answer({ error: "Sign in required." }, 401);
  if (user.mustChangePassword || !canUseCloserDashboard(user.role)) return answer({ error: "Not allowed." }, 403);
  // Another closer's player answers 404, as the rest of Approvals does.
  if (!await canSeeContactLog(deps.database, user, id)) return answer({ error: "Submission not found." }, 404);
  return user;
}

/** GET /api/approvals/[id]/contact-log: the log, newest first. Admins and the closer who onboarded the player see the same entries. */
export async function getContactLog(request: Request, deps: ContactLogDeps, id: string): Promise<Response> {
  try {
    const user = await staffGate(request, deps, id);
    if (user instanceof Response) return user;
    return answer({ entries: await contactLogEntries(deps.database, id) });
  } catch { log("contact_log_read_failed"); return answer({ error: "The contact log could not be loaded. Try again." }, 500); }
}

const noteBody = z.strictObject({ note: z.string().trim().min(1, "Write a note first.").max(NOTE_MAX, `A note is at most ${NOTE_MAX} characters.`) });
/** POST /api/approvals/[id]/contact-log `{ note }`: adds a staff note (add only: notes are never edited or deleted). */
export async function addContactNote(request: Request, deps: ContactLogDeps, id: string): Promise<Response> {
  try {
    const user = await staffGate(request, deps, id);
    if (user instanceof Response) return user;
    const parsed = noteBody.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return answer({ error: parsed.error.issues[0]?.message ?? "Check the note and try again." }, 400);
    const at = new Date((deps.now ?? Date.now)()).toISOString();
    await deps.database.prepare(`INSERT INTO contact_log(id, submission_id, player_account_id, kind, target, body, actor_user_id, at)
      SELECT ?, id, player_account_id, 'staff_note', NULL, ?, ?, ? FROM onboarding_submissions WHERE id = ?`).bind(crypto.randomUUID(), parsed.data.note, user.id, at, id).run();
    return answer({ entries: await contactLogEntries(deps.database, id) }, 201);
  } catch { log("contact_note_failed"); return answer({ error: "The note could not be saved. Try again." }, 500); }
}
