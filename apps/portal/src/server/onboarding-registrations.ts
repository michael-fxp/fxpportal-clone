import { withDefaults } from "@/lib/onboarding";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { REGISTRATION_STATUSES, registrationRow } from "@/lib/players";
import type { Player, RegistrationStatus } from "@/lib/players";
import type { SortableRow } from "@/lib/player-query";
import { likePattern } from "./players-store";

/**
 * Saved onboarding registrations that are not approved yet, for the Players Onboarding and All tabs: flow 1 (awaiting payment, pending review, changes requested)
 * and, since issue #153, flow 2 (awaiting payment, proof uploaded, card requested, card link sent, funds received). A corrected registration replaces the one it
 * corrects, and rejected or approved ones are left out. Issue #153: a registration linked to a contact already in `player_contacts` is left out too, as the contact's
 * own row stands for it (an approved player is listed from `player_contacts` once an import, the sync or a staging approval adds it, plan 0083).
 */
const WHERE = `s.status IN (${REGISTRATION_STATUSES.map(status => `'${status}'`).join(", ")})
  AND NOT EXISTS (SELECT 1 FROM onboarding_submissions r WHERE r.resubmitted_from = s.id)
  AND (s.ghl_contact_id IS NULL OR NOT EXISTS (SELECT 1 FROM player_contacts c WHERE c.contact_id = s.ghl_contact_id))`;
/** The name the search matches (with the player's email), by plain LIKE: case-insensitive for A-Z only, accents as typed (see `likePattern`). */
const NAME = "trim(coalesce(json_extract(s.answers_json, '$.firstName'), '') || ' ' || coalesce(json_extract(s.answers_json, '$.lastName'), ''))";
type Stored = { id: string; status: RegistrationStatus; submitted_at: string; answers_json: string };

const search = (q: string | undefined) => {
  const text = q?.trim();
  return text ? { where: `${WHERE} AND (${NAME} LIKE ?1 ESCAPE '\\' OR s.player_email LIKE ?1 ESCAPE '\\')`, binds: [likePattern(text)] } : { where: WHERE, binds: [] as string[] };
};
const answersOf = (row: Stored) => {
  try { return withDefaults(JSON.parse(row.answers_json) as Partial<OnboardingAnswers>); } catch { return withDefaults({}); }
};
const toPlayer = (row: Stored, answers: OnboardingAnswers) => registrationRow({ id: row.id, status: row.status, submittedAt: row.submitted_at, answers });

/** How many open registrations there are (the Onboarding tab count and the dashboard). */
export async function countRegistrations(database: D1Database, q?: string): Promise<number> {
  const { where, binds } = search(q);
  return (await database.prepare(`SELECT COUNT(*) AS n FROM onboarding_submissions s WHERE ${where}`).bind(...binds).first<{ n: number }>())?.n ?? 0;
}

/** Every open registration that matches the search (name or `player_email`), newest first, as rows the Players list can filter and sort. */
export async function openRegistrations(database: D1Database, q?: string): Promise<SortableRow[]> {
  const { where, binds } = search(q);
  const { results } = await database.prepare(`SELECT s.id, s.status, s.submitted_at, s.answers_json FROM onboarding_submissions s WHERE ${where} ORDER BY s.submitted_at DESC, s.id DESC`)
    .bind(...binds).all<Stored>();
  return results.map(row => {
    const answers = answersOf(row);
    // The level comes from the registration's plan (`planLevels` in the store), so it is blank here.
    return { player: toPlayer(row, answers), added: row.submitted_at, firstName: answers.firstName, lastName: answers.lastName, level: null };
  });
}

/** A page of the open registrations, newest first, and their total for this search. The dashboard asks for the total only (`limit` 0). */
export async function listRegistrations(database: D1Database, options: { q?: string; offset: number; limit: number }): Promise<{ rows: Player[]; total: number }> {
  const { where, binds } = search(options.q);
  const [total, page] = await Promise.all([
    countRegistrations(database, options.q),
    options.limit > 0
      ? database.prepare(`SELECT s.id, s.status, s.submitted_at, s.answers_json FROM onboarding_submissions s WHERE ${where} ORDER BY s.submitted_at DESC, s.id DESC LIMIT ${Math.trunc(options.limit)} OFFSET ${Math.max(0, Math.trunc(options.offset))}`)
        .bind(...binds).all<Stored>()
      : Promise.resolve({ results: [] as Stored[] }),
  ]);
  return { rows: page.results.map(row => toPlayer(row, answersOf(row))), total };
}
