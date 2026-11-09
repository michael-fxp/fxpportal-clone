import { withDefaults } from "@/lib/onboarding";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { REGISTRATION_STATUSES, registrationRow } from "@/lib/players";
import type { Player, RegistrationStatus } from "@/lib/players";
import { listPlayers } from "./ghl";
import type { GhlConfig, PlayerPage } from "./ghl";

/**
 * Saved onboarding registrations that are not approved yet, for the Players Onboarding tab: a registration saved from the Onboard Player form
 * (awaiting payment), one waiting for the approver (pending review) and one sent back for changes. A corrected registration replaces the one it
 * corrects, and rejected or approved ones are left out (an approved player is a GHL contact, listed from GHL). Newest first.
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
 * One page of the Onboarding tab without advanced filters: the saved registrations first (newest first), then the GHL onboarding contacts, paged as one list.
 * The page's offset runs through the registrations, and what is left of the page comes from GHL at the matching offset (one or two GHL pages).
 * A registration lookup failure is logged and leaves the GHL list as it was. Advanced filters match GHL fields only, so with them the caller lists GHL alone.
 */
export async function onboardingPage(config: GhlConfig, database: D1Database, options: { page: number; pageSize: number; q?: string }): Promise<PlayerPage> {
  const { page, pageSize, q } = options, offset = (page - 1) * pageSize;
  const registrations = await listRegistrations(database, { q, offset, limit: pageSize }).catch(() => {
    console.error(JSON.stringify({ event: "players_registrations_lookup_failed" }));
    return { rows: [] as Player[], total: 0 };
  });
  const need = pageSize - registrations.rows.length;
  if (need <= 0) {
    const { total } = await listPlayers(config, { tab: "onboarding", page: 1, pageSize: 1, q });
    return { rows: registrations.rows, total: registrations.total + total, page, pageSize };
  }
  const ghlOffset = Math.max(0, offset - registrations.total), first = Math.floor(ghlOffset / pageSize) + 1;
  const head = await listPlayers(config, { tab: "onboarding", page: first, pageSize, q });
  let contacts = head.rows.slice(ghlOffset % pageSize);
  if (contacts.length < need && first * pageSize < head.total) contacts = contacts.concat((await listPlayers(config, { tab: "onboarding", page: first + 1, pageSize, q })).rows);
  return { rows: [...registrations.rows, ...contacts.slice(0, need)], total: registrations.total + head.total, page, pageSize };
}
