import { withDefaults } from "@/lib/onboarding";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { REGISTRATION_STATUSES, registrationRow } from "@/lib/players";
import type { Player, RegistrationStatus } from "@/lib/players";
import { listTab } from "./players-store";
import type { PlayerPage } from "./players-store";

/**
 * Saved onboarding registrations that are not approved yet, for the Players Onboarding tab: a registration saved from the Onboard Player form
 * (awaiting payment), one waiting for the approver (pending review) and one sent back for changes. A corrected registration replaces the one it
 * corrects, and rejected or approved ones are left out (an approved player is listed from `player_contacts` once an import or the sync adds it, plan 0083). Newest first.
 */
const WHERE = `s.status IN (${REGISTRATION_STATUSES.map(status => `'${status}'`).join(", ")})
  AND NOT EXISTS (SELECT 1 FROM onboarding_submissions r WHERE r.resubmitted_from = s.id)`;
const NAME = "lower(trim(coalesce(json_extract(s.answers_json, '$.firstName'), '') || ' ' || coalesce(json_extract(s.answers_json, '$.lastName'), '')))";

/** The search as a LIKE pattern on the name and the player's email, wildcards escaped. */
const pattern = (q: string) => `%${q.trim().toLowerCase().replace(/[\\%_]/g, match => `\\${match}`)}%`;

export async function listRegistrations(database: D1Database, options: { q?: string; offset: number; limit: number }): Promise<{ rows: Player[]; total: number }> {
  const q = options.q?.trim();
  const where = q ? `${WHERE} AND (${NAME} LIKE ?1 ESCAPE '\\' OR lower(s.player_email) LIKE ?1 ESCAPE '\\')` : WHERE;
  const binds = q ? [pattern(q)] : [];
  const [count, page] = await Promise.all([
    database.prepare(`SELECT COUNT(*) AS n FROM onboarding_submissions s WHERE ${where}`).bind(...binds).first<{ n: number }>(),
    options.limit > 0
      ? database.prepare(`SELECT s.id, s.status, s.submitted_at, s.answers_json FROM onboarding_submissions s WHERE ${where} ORDER BY s.submitted_at DESC, s.id DESC LIMIT ${Math.trunc(options.limit)} OFFSET ${Math.max(0, Math.trunc(options.offset))}`)
        .bind(...binds).all<{ id: string; status: RegistrationStatus; submitted_at: string; answers_json: string }>()
      : Promise.resolve({ results: [] as { id: string; status: RegistrationStatus; submitted_at: string; answers_json: string }[] }),
  ]);
  const rows = page.results.map(row => {
    let answers: OnboardingAnswers;
    try { answers = withDefaults(JSON.parse(row.answers_json) as Partial<OnboardingAnswers>); } catch { answers = withDefaults({}); }
    return registrationRow({ id: row.id, status: row.status, submittedAt: row.submitted_at, answers });
  });
  return { rows, total: count?.n ?? 0 };
}

/**
 * One page of the Onboarding tab without advanced filters: the saved registrations first (newest first), then the Onboarding players in D1 (plan 0083), paged as one list.
 * The page's offset runs through the registrations, and what is left of the page comes from `player_contacts` at the matching offset.
 * A registration lookup failure is logged and leaves the players list as it was. Advanced filters match the players' list columns only, so with them the caller lists players alone.
 */
export async function onboardingPage(database: D1Database, options: { page: number; pageSize: number; q?: string; players?: boolean }): Promise<PlayerPage> {
  const { page, pageSize, q } = options, offset = (page - 1) * pageSize;
  const registrations = await listRegistrations(database, { q, offset, limit: pageSize }).catch(() => {
    console.error(JSON.stringify({ event: "players_registrations_lookup_failed" }));
    return { rows: [] as Player[], total: 0 };
  });
  const need = pageSize - registrations.rows.length;
  // Before the seed (`players: false`) the registrations are listed alone.
  const players = options.players === false ? { rows: [], total: 0 } : await listTab(database, "onboarding", { q, offset: Math.max(0, offset - registrations.total), limit: Math.max(0, need) });
  return { rows: [...registrations.rows, ...players.rows], total: registrations.total + players.total, page, pageSize };
}
