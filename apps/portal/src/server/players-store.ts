import { ageFrom, facetsOf, hasAdvanced, matchesAdvanced, PLAYER_TABS } from "@/lib/players";
import type { AdvancedFilters, Player, PlayerFacets, PlayerTab } from "@/lib/players";
import type { PlayerSnapshot } from "@/lib/player-import";
import { listPartners, partnersByPlayer } from "./partners";

/**
 * Players from D1 (plan 0083 PR B): `player_contacts` decides who is a player, the tab (status) and the list columns (`list_json`, the snapshot an import wrote).
 * Lists, counts and the search run in SQL; advanced filters and facets run in memory over the snapshots (a few hundred rows). No GHL call anywhere here.
 * Issue #140: a player's partners come from `player_partners` (D1), not from the snapshot's GHL copy (`withPartners`).
 */
export type PlayerPage = { rows: Player[]; total: number; page: number; pageSize: number };
export type PlayerCounts = Record<PlayerTab, number>;

/** Whether the seed has been applied (plan 0083 decision 2): until then the Players page shows "Not seeded yet". A primary-key lookup. */
export async function isSeeded(database: D1Database): Promise<boolean> {
  return !!(await database.prepare("SELECT 1 AS seeded FROM player_seed WHERE id = 1").first<{ seeded: number }>());
}

type Row = { contact_id: string; first_name: string; last_name: string; list_json: string };

/** One stored row as a Players table row: the snapshot with the age worked out from the date of birth today. A broken snapshot still lists the player by name. */
export function rowToPlayer(row: Row, now = new Date()): Player {
  let snapshot: Partial<PlayerSnapshot> = {};
  try { const parsed = JSON.parse(row.list_json) as unknown; if (parsed && typeof parsed === "object") snapshot = parsed as Partial<PlayerSnapshot>; } catch { /* listed by name below */ }
  const list = (value: unknown) => (Array.isArray(value) ? value.map(String) : []);
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  return {
    id: row.contact_id,
    name: text(snapshot.name) || `${row.first_name} ${row.last_name}`.trim() || "Unnamed player",
    window: snapshot.window === "Double" || snapshot.window === "" ? snapshot.window : "Single",
    passportRegion: text(snapshot.passportRegion), passportCountry: list(snapshot.passportCountry), positions: list(snapshot.positions), partners: list(snapshot.partners),
    cvUrl: text(snapshot.cvUrl), videoUrl: text(snapshot.videoUrl), tmUrl: text(snapshot.tmUrl),
    age: ageFrom(snapshot.dateOfBirth ?? null, now), preferredCountries: list(snapshot.preferredCountries), club: text(snapshot.club),
    paymentPlan: snapshot.paymentPlan === "full" || snapshot.paymentPlan === "split" || snapshot.paymentPlan === "custom" ? snapshot.paymentPlan : "",
  };
}

/** The players with their partners' names from D1 (issue #140), replacing the snapshot's GHL copy. */
async function withPartners(database: D1Database, players: Player[]): Promise<Player[]> {
  if (!players.length) return players;
  const byPlayer = await partnersByPlayer(database, players.map(player => player.id));
  return players.map(player => ({ ...player, partners: (byPlayer.get(player.id) ?? []).map(partner => partner.name) }));
}

/**
 * The search as a LIKE pattern, the term as typed with its wildcards escaped (use with `ESCAPE '\\'`). SQLite's LIKE ignores case for A-Z only and folds no accents
 * (the plan's LIKE search): "Álvaro" and "ÁLVARO" find "Álvaro", "álvaro" does not. Shared with the Onboarding registrations search.
 */
export const likePattern = (q: string) => `%${q.trim().replace(/[\\%_]/g, match => `\\${match}`)}%`;
/** First and last name together (so a full-name search works), the last name alone and the email. Search uses these, not the shown name. There is no phone column. */
const SEARCH = "((first_name || ' ' || last_name) LIKE ?2 ESCAPE '\\' OR last_name LIKE ?2 ESCAPE '\\' OR email LIKE ?2 ESCAPE '\\')";
const ORDER = "ORDER BY first_name COLLATE NOCASE, last_name COLLATE NOCASE, contact_id";

/** The players of one tab, ordered by first then last name, then contact id: `limit` rows from `offset`, and the tab's total for this search. */
export async function listTab(database: D1Database, tab: PlayerTab, options: { q?: string; offset: number; limit: number }): Promise<{ rows: Player[]; total: number }> {
  const q = options.q?.trim(), where = `status = ?1${q ? ` AND ${SEARCH}` : ""}`, binds = q ? [tab, likePattern(q)] : [tab];
  const [count, page] = await Promise.all([
    database.prepare(`SELECT count(*) AS n FROM player_contacts WHERE ${where}`).bind(...binds).first<{ n: number }>(),
    options.limit > 0
      ? database.prepare(`SELECT contact_id, first_name, last_name, list_json FROM player_contacts WHERE ${where} ${ORDER} LIMIT ${Math.trunc(options.limit)} OFFSET ${Math.max(0, Math.trunc(options.offset))}`).bind(...binds).all<Row>()
      : Promise.resolve({ results: [] as Row[] }),
  ]);
  return { rows: await withPartners(database, page.results.map(row => rowToPlayer(row))), total: count?.n ?? 0 };
}

/** One page of a tab. With advanced filters, the tab's players (after the search) are read whole, filtered in memory and paged there. */
export async function listPlayers(database: D1Database, options: { tab: PlayerTab; page: number; pageSize: number; q?: string; advanced?: AdvancedFilters }): Promise<PlayerPage> {
  const pageSize = Math.min(100, Math.max(1, options.pageSize)), page = Math.max(1, options.page);
  if (!options.advanced || !hasAdvanced(options.advanced)) {
    const { rows, total } = await listTab(database, options.tab, { q: options.q, offset: (page - 1) * pageSize, limit: pageSize });
    return { rows, total, page, pageSize };
  }
  const q = options.q?.trim();
  const { results } = await database.prepare(`SELECT contact_id, first_name, last_name, list_json FROM player_contacts WHERE status = ?1${q ? ` AND ${SEARCH}` : ""} ${ORDER}`)
    .bind(...(q ? [options.tab, likePattern(q)] : [options.tab])).all<Row>();
  const matches = (await withPartners(database, results.map(row => rowToPlayer(row)))).filter(player => matchesAdvanced(player, options.advanced!));
  return { rows: matches.slice((page - 1) * pageSize, page * pageSize), total: matches.length, page, pageSize };
}

/** Players per tab (the tabs do not overlap), for the dashboard. One grouped count. */
export async function playerCounts(database: D1Database): Promise<PlayerCounts> {
  const { results } = await database.prepare("SELECT status, count(*) AS n FROM player_contacts GROUP BY status").all<{ status: PlayerTab; n: number }>();
  const counts = Object.fromEntries(PLAYER_TABS.map(tab => [tab, 0])) as PlayerCounts;
  for (const row of results) if (row.status in counts) counts[row.status] = row.n;
  return counts;
}

/**
 * Suggestions for the Advanced filters inputs, across every player. Issue #140: the partners are every partner in D1 that is active or still on a player,
 * by name (not only the 200 most used), so the filter offers each one.
 */
export async function playerFacets(database: D1Database): Promise<PlayerFacets> {
  const { results } = await database.prepare("SELECT contact_id, first_name, last_name, list_json FROM player_contacts").all<Row>();
  const [facets, partners] = await Promise.all([facetsOf(results.map(row => rowToPlayer(row))), listPartners(database)]);
  return { ...facets, partners: partners.filter(partner => !partner.archived || partner.players > 0).map(partner => partner.name) };
}

/** The player's status in D1, or null without a row (not in a list). Player Detail and the player's Home show it (plan 0083 PR B step 4). */
export async function playerStatus(database: D1Database, contactId: string): Promise<PlayerTab | null> {
  return (await database.prepare("SELECT status FROM player_contacts WHERE contact_id = ?").bind(contactId).first<{ status: PlayerTab }>())?.status ?? null;
}
