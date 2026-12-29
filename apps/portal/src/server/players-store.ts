import { BODY_MEASURE_KEYS, resolveMeasure } from "@/lib/body-measures";
import type { BodyMeasure, MeasureSources } from "@/lib/body-measures";
import { ageFrom, facetsOf, hasAdvanced, levelFields, matchesAdvanced, playerRange, PLAYER_TABS, withListedPositions } from "@/lib/players";
import type { PaymentCell, Player, PlayerFacets, PlayerTab } from "@/lib/players";
import { filtersOf, rankOf, sortRows } from "@/lib/player-query";
import { matchesIssues, playerIssues } from "@/lib/player-issues";
import { levelTier, playerTier } from "@/lib/levels";
import type { LevelRange } from "@/lib/levels";
import type { PlayerQuery, SortableRow, ViewTab } from "@/lib/player-query";
import type { PlayerSnapshot } from "@/lib/player-import";
import { countRegistrations, openRegistrations } from "./onboarding-registrations";
import { listPartners, partnersByPlayer } from "./partners";
import { tooFewClipsByRow } from "./too-few-clips";
import { onboardFacts, paidLockedSubmissions, paymentCells, planLevels, videoStateOf, videoStatuses } from "./player-list-extras";
import type { OnboardFacts } from "./player-list-extras";
import { playerNumbersFor } from "./player-numbers";
import { youtubeLinksFor } from "./shortlist";
import { storedBalance } from "@/lib/ghl-balance";
import { migratedContactIds } from "./migrated-access";
import { containsSql } from "./sql-text";
import { savedLevelRanges, withRangeInUse } from "./player-level";

/**
 * Players from D1 (plan 0083 PR B): `player_contacts` decides who is a player, the tab (status) and the list columns (`list_json`, the snapshot an import wrote).
 * Counts and the search run in SQL; filters, sort, paging and facets run in memory over the snapshots (a few hundred rows; revisit past a few thousand). No GHL call anywhere here.
 * Issue #140: a player's partners come from `player_partners` (D1), not from the snapshot's GHL copy (`withPartners`).
 */
export type PlayerPage = { rows: Player[]; total: number; page: number; pageSize: number };
export type PlayerCounts = Record<PlayerTab, number>;

/** Whether the seed has been applied (plan 0083 decision 2): until then the Players page shows "Not seeded yet". A primary-key lookup. */
export async function isSeeded(database: D1Database): Promise<boolean> {
  return !!(await database.prepare("SELECT 1 AS seeded FROM player_seed WHERE id = 1").first<{ seeded: number }>());
}

/** `migrated` (issue #501): 1 when the contact is a migrated player (`migratedContactSql`); only then does the row carry the GHL balance. */
type Row = { contact_id: string; first_name: string; last_name: string; list_json: string; migrated?: number; /** Issue #622: the CV and GHL values the snapshot may lack, read by the Players list (`bodySources`). */ body?: Record<BodyMeasure, MeasureSources> };

/** One stored row as a Players table row: the snapshot with the age worked out from the date of birth today. A broken snapshot still lists the player by name. */
export function rowToPlayer(row: Row, now = new Date()): Player {
  let snapshot: Partial<PlayerSnapshot> = {};
  try { const parsed = JSON.parse(row.list_json) as unknown; if (parsed && typeof parsed === "object") snapshot = parsed as Partial<PlayerSnapshot>; } catch { /* listed by name below */ }
  const list = (value: unknown) => (Array.isArray(value) ? value.map(String) : []);
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  return withListedPositions({
    id: row.contact_id,
    name: text(snapshot.name) || `${row.first_name} ${row.last_name}`.trim() || "Unnamed player",
    window: snapshot.window === "Double" || snapshot.window === "" ? snapshot.window : "Single",
    passportRegion: text(snapshot.passportRegion), passportCountry: list(snapshot.passportCountry), positions: list(snapshot.positions), partners: list(snapshot.partners),
    // Issue #153 PR B: an older snapshot has no split (unknown until the next sync or import rewrites it) and no level.
    ...(Array.isArray(snapshot.primaryPositions) && Array.isArray(snapshot.secondaryPositions) ? { primaryPositions: list(snapshot.primaryPositions), secondaryPositions: list(snapshot.secondaryPositions) } : {}),
    ...(Array.isArray(snapshot.listedPositions) ? { listedPositions: list(snapshot.listedPositions) } : {}),
    // Issue #844: the lower end of a GHL text range is kept only while it reads as a range with the level.
    ...levelFields(playerRange({ level: levelTier(text(snapshot.level)) ?? "", levelFrom: levelTier(text(snapshot.levelFrom)) ?? undefined })),
    cvUrl: text(snapshot.cvUrl), videoUrl: text(snapshot.videoUrl), tmUrl: text(snapshot.tmUrl),
    age: ageFrom(snapshot.dateOfBirth ?? null, now), preferredCountries: list(snapshot.preferredCountries), club: text(snapshot.club),
    paymentPlan: snapshot.paymentPlan === "full" || snapshot.paymentPlan === "split" || snapshot.paymentPlan === "custom" ? snapshot.paymentPlan : "",
    // Issue #501: the GHL balance, for a migrated player only (QA fix: a new-flow player's money is their plan's). Empty before #501 until the next sync or import.
    ...(row.migrated === 1 ? { balance: storedBalance(snapshot.balance) } : {}),
    // Issue #622: the player's CV answers (submitted, then draft), else GHL: the snapshot's copy, else the contact's own `contact_json` (a snapshot that predates the change).
    heightCm: resolveMeasure("height", { ...row.body?.height, snapshot: snapshot.heightCm }), weightKg: resolveMeasure("weight", { ...row.body?.weight, snapshot: snapshot.weightKg }),
  });
}

/** The players with their partners' names from D1 (issue #140), replacing the snapshot's GHL copy. */
async function withPartners(database: D1Database, players: Player[]): Promise<Player[]> {
  if (!players.length) return players;
  const byPlayer = await partnersByPlayer(database, players.map(player => player.id));
  return players.map(player => ({ ...player, partners: (byPlayer.get(player.id) ?? []).map(partner => partner.name) }));
}

/** A snapshot text read only from valid JSON: `json_extract` fails the whole query on a malformed snapshot, and such a row must still list and match by name (issue #153). */
const snap = (path: string) => `CASE WHEN json_valid(list_json) THEN json_extract(list_json, '${path}') END`;
/**
 * First and last name together (so a full-name search works), the last name alone, the email, and (issue #153) the club and the passport countries of the snapshot.
 * Search uses these, not the shown name. There is no phone column. Passport countries are a JSON list, so a part of one country's name matches.
 */
const SEARCH = `(${["first_name || ' ' || last_name", "last_name", "email", snap("$.club"), snap("$.passportCountry")].map(column => containsSql(`(${column})`, "?1")).join(" OR ")})`;

/**
 * Issue #622: the height and weight sources of a contact row, read in SQL so the list never loads `contact_json` or the CV answers whole. A malformed JSON column
 * reads as nothing (`json_extract` fails the whole query on one). Answers: `$.personal.height`; the contact copy: GHL's field keys `contact.height_cm` and `contact.weight_kg`.
 */
const BODY_COLUMNS = { height: { cv: "height", ghl: "contact.height_cm" }, weight: { cv: "weight", ghl: "contact.weight_kg" } } as const satisfies Record<BodyMeasure, { cv: string; ghl: string }>;
const cvAnswer = (column: "submitted_answers" | "answers", field: string) => `(SELECT CASE WHEN json_valid(x.${column}) THEN json_extract(x.${column}, '$.personal.${field}') END FROM player_cv_answers x WHERE x.contact_id = player_contacts.contact_id)`;
const BODY_SQL = BODY_MEASURE_KEYS.map(measure => { const { cv, ghl } = BODY_COLUMNS[measure];
  return `${cvAnswer("submitted_answers", cv)} AS ${measure}_submitted, ${cvAnswer("answers", cv)} AS ${measure}_draft, CASE WHEN json_valid(contact_json) THEN json_extract(contact_json, '$.custom."${ghl}"') END AS ${measure}_ghl`; }).join(", ");
type BodyColumns = { [K in `${BodyMeasure}_${"submitted" | "draft" | "ghl"}`]: unknown };
const bodySources = (row: BodyColumns): NonNullable<Row["body"]> => ({
  height: { submitted: row.height_submitted, draft: row.height_draft, ghl: row.height_ghl }, weight: { submitted: row.weight_submitted, draft: row.weight_draft, ghl: row.weight_ghl },
});

type ContactRow = Row & BodyColumns & { status: PlayerTab; created_at: string; manager_account_id: string | null; manager_name: string | null; vsl_only: number };
/** Tab counts (issue #153): the whole tab, whatever the search and filters; All is the four tabs together (they do not overlap). */
export type TabCounts = Record<ViewTab, number>;
/** Rows of the filtered set by passport region. Rows with no passport (every registration, and contacts with none) are `unknown`, in neither badge. */
export type RegionCounts = { EU: number; NonEU: number; unknown: number };
export type PlayerQueryResult = PlayerPage & { counts: TabCounts | null; regionCounts: RegionCounts };
/**
 * Issue #356: who is asking (`manager=me` resolves to them) and the clock of the onboard-by rule (BUSINESS_TIME_ZONE and now).
 * Defaults: no viewer (so `me` matches no row), Asia/Manila and the current time.
 */
export type ListContext = { viewerId?: string; zone?: string; nowMs?: number };

/** The contacts of a tab (every tab for All) that match the search, with their D1 status and when they were added. */
async function contactRows(database: D1Database, tab: ViewTab, q: string): Promise<SortableRow[]> {
  // The search is ?1 when there is one; the status takes the next number. Only the numbers used are bound.
  const binds = [...(q ? [q.trim()] : []), ...(tab === "all" ? [] : [tab])];
  const where = [q ? SEARCH : "", tab === "all" ? "" : `status = ?${binds.length}`].filter(Boolean).join(" AND ");
  // Issue #356: the manager's name from `account` (a subquery, so the search's bare column names stay unambiguous). A manager whose account is gone shows by ID.
  const { results } = await database.prepare(`SELECT contact_id, first_name, last_name, status, created_at, list_json, manager_account_id, vsl_only, ${BODY_SQL},
      (SELECT m.name FROM account m WHERE m.id = player_contacts.manager_account_id) AS manager_name FROM player_contacts${where ? ` WHERE ${where}` : ""}`)
    .bind(...binds).all<ContactRow>();
  // Issue #501: the GHL balance shows only on migrated contacts. Read apart, so a failure there hides the balances and still lists everyone.
  const migrated = await migratedContactIds(database).catch(() => { console.error(JSON.stringify({ event: "players_migrated_lookup_failed" })); return new Set<string>(); });
  return results.map(row => {
    const manager = row.manager_account_id ? { id: row.manager_account_id, name: row.manager_name?.trim() || row.manager_account_id } : null;
    const player = { ...rowToPlayer({ ...row, migrated: migrated.has(row.contact_id) ? 1 : 0, body: bodySources(row) }), status: row.status, manager, ...(row.vsl_only === 1 ? { vslOnly: true } : {}) };
    return { player, added: row.created_at, firstName: row.first_name, lastName: row.last_name, level: rankOf(player) };
  });
}

/**
 * Every row of the query's filtered set, sorted (issue #153, plan 0115 PR A; split out in PR C so the page, Export and Copy share one row set). The rows of the tab:
 * contacts from `player_contacts`, plus on All and Onboarding the open registrations (flow 1 and flow 2; a registration linked to a listed contact is shown once, as the
 * contact). Then the filters in memory over every row and the sort. `page` and `pageSize` are not read. Partners come from D1 (issue #140) for every row only when the
 * partners filter needs them (`partnered`). A registration lookup failure is logged and leaves the contacts.
 * Issue #356: payment, video and the issues (`playerIssues`) are worked out for every row of the filtered set before the `issues` filter, the sort and paging, with each
 * lookup read once per request. `complete` is false when a lookup failed (the rules of that lookup then add nothing).
 */
async function matchingRows(database: D1Database, query: PlayerQuery, withCounts: boolean, context: ListContext = {}) {
  const q = query.q.trim(), filters = filtersOf(query);
  const withRegistrations = query.tab === "all" || query.tab === "onboarding";
  let registrationsOk = true;
  const [contacts, registrations, counts, levels, ranges, managerKnown] = await Promise.all([
    contactRows(database, query.tab, q),
    withRegistrations ? openRegistrations(database, q).catch(() => {
      console.error(JSON.stringify({ event: "players_registrations_lookup_failed" }));
      registrationsOk = false;
      return [] as SortableRow[];
    }) : Promise.resolve([] as SortableRow[]),
    withCounts ? tabCounts(database) : Promise.resolve(null),
    // Issue #635 decision 2: the plan tiers, the fallback when GHL has none. A failure keeps the snapshot's level.
    planLevels(database).catch(() => {
      console.error(JSON.stringify({ event: "players_level_lookup_failed" }));
      return null;
    }),
    // Issue #844: the ranges admins saved. A failure shows each player's single level.
    savedLevelRanges(database).catch(() => {
      console.error(JSON.stringify({ event: "players_level_range_lookup_failed" }));
      return new Map<string, LevelRange>();
    }),
    // Issue #356: an account ID that names no account is no filter.
    query.manager && query.manager !== "none" && query.manager !== "me"
      ? database.prepare("SELECT 1 AS found FROM account WHERE id = ?").bind(query.manager).first<{ found: number }>().then(row => !!row, () => false)
      : Promise.resolve(true),
  ]);
  let rows = [...contacts, ...registrations];
  // Issue #635: `playerTier`, the GHL tier in the snapshot first (a registration has none), then the plan's; the row's own level when neither names one (or the plan lookup failed).
  // Issue #844: that tier is the upper end of the range in use (`withRangeInUse`).
  rows = rows.map(row => {
    const { player } = row, tier = (player.registration ? playerTier(null, levels?.submissions.get(player.id)) : playerTier(player.level, levels?.contacts.get(player.id))) ?? levelTier(player.level);
    if (!tier) return row;
    const next = withRangeInUse(player, tier, player.registration ? null : ranges.get(player.id) ?? null);
    return { ...row, player: next, level: rankOf(next) };
  });
  const partnered = !!filters.partners?.length;
  if (partnered) {
    const players = await withPartners(database, rows.map(row => row.player));
    rows = rows.map((row, index) => ({ ...row, player: players[index] }));
  }
  if (hasAdvanced(filters)) rows = rows.filter(row => matchesAdvanced(row.player, filters));
  const manager = managerKnown ? query.manager : "";
  // Issue #532: the "VSL only" filter; a registration never has the mark.
  if (query.vsl) rows = rows.filter(row => row.player.vslOnly);
  if (manager) rows = rows.filter(row => !row.player.registration && (manager === "none" ? !row.player.manager : row.player.manager?.id === (manager === "me" ? context.viewerId : manager)));
  const facts = await listFacts(database, rows.map(row => row.player), context);
  rows = rows.map(row => ({ ...row, player: withFacts(row.player, facts) }));
  if (query.issues) rows = rows.filter(row => matchesIssues(row.player.issues, query.issues));
  return { rows: sortRows(rows, query.sort, query.dir).map(row => row.player), counts, partnered, complete: facts.complete && registrationsOk };
}

type ListFacts = { payments: Record<string, PaymentCell> | null; videos: Record<string, string> | null; fewClips: Record<string, string> | null; locked: Set<string> | null; onboard: OnboardFacts | null; complete: boolean };

/** Issue #356: the D1 facts the Payment and Video columns and the critical rules read, for every row at once. Each failure is logged and leaves that fact out. */
async function listFacts(database: D1Database, players: readonly Player[], context: ListContext): Promise<ListFacts> {
  if (!players.length) return { payments: {}, videos: {}, fewClips: {}, locked: new Set(), onboard: { submissions: new Map(), contacts: new Map() }, complete: true };
  const failed = (event: string) => () => { console.error(JSON.stringify({ event })); return null; };
  const nowMs = context.nowMs ?? Date.now(), contacts = players.filter(player => !player.registration).map(player => player.id);
  const [payments, videos, fewClips, critical] = await Promise.all([
    paymentCells(database, players, nowMs).catch(failed("players_payment_lookup_failed")),
    videoStatuses(database, contacts).catch(failed("players_video_lookup_failed")),
    tooFewClipsByRow(database, players.map(player => player.id)).catch(failed("players_few_clips_lookup_failed")),
    // The paid-but-locked and onboard-by rules: one lookup, one log line when it fails.
    Promise.all([paidLockedSubmissions(database), onboardFacts(database, context.zone || "Asia/Manila", nowMs)]).catch(failed("players_issues_lookup_failed")),
  ]);
  return { payments, videos, fewClips, locked: critical?.[0] ?? null, onboard: critical?.[1] ?? null, complete: !!(payments && videos && fewClips && critical) };
}

const GHL_PLAN = { full: "Full", split: "Split", custom: "Custom", "": "" } as const;
/** A row with its payment, video and issues. A failed payment lookup keeps GHL's plan with no state; a failed video lookup leaves the video unset (the dash). */
function withFacts(row: Player, facts: ListFacts): Player {
  const payment = facts.payments?.[row.id] ?? { plan: GHL_PLAN[row.paymentPlan] };
  const plan = payment.plan === "Full" || payment.plan === "Full (card)" ? "full" : payment.plan === "Split" ? "split" : payment.plan === "Custom" ? "custom" : "";
  const video = !row.registration && facts.videos ? videoStateOf(facts.videos[row.id], row.videoUrl) : undefined;
  const onboard = row.registration ? { submissionId: row.id, overdue: facts.onboard?.submissions.get(row.id) ?? false } : facts.onboard?.contacts.get(row.id);
  // Issue #822: a video by any route comes before the mark.
  const tooFewClipsAt = row.videoUrl || facts.videos?.[row.id] ? undefined : facts.fewClips?.[row.id];
  const player: Player = { ...row, payment, paymentPlan: plan, ...(video ? { video } : {}), ...(tooFewClipsAt ? { tooFewClipsAt } : {}) };
  const issues = playerIssues({ player, facts: { paidLocked: !!row.registration && !!facts.locked?.has(row.id), onboardByPassed: !!onboard?.overdue, submissionId: onboard?.submissionId ?? null } });
  return { ...player, issues };
}

/** The players' partners from D1 (issue #140) when the filter step has not read them already; registrations keep theirs (none). */
async function contactsWithPartners(database: D1Database, players: Player[]): Promise<Player[]> {
  const list = await withPartners(database, players.filter(player => !player.registration));
  const byId = new Map(list.map(player => [player.id, player]));
  return players.map(player => byId.get(player.id) ?? player);
}

/**
 * One page of the Players list (issue #153, plan 0115 PR A): the filtered set (`matchingRows`), its region counts, and the page (a page past the end gives the last page).
 * Tab counts ignore the search and filters; region counts are over the filtered set.
 */
export async function queryPlayers(database: D1Database, query: PlayerQuery, context: ListContext = {}): Promise<PlayerQueryResult> {
  const pageSize = Math.min(100, Math.max(1, query.pageSize));
  const { rows, counts, partnered } = await matchingRows(database, query, true, context);
  const regionCounts: RegionCounts = { EU: 0, NonEU: 0, unknown: 0 };
  for (const player of rows) regionCounts[player.passportRegion === "EU" ? "EU" : player.passportRegion === "Non-EU" ? "NonEU" : "unknown"]++;
  const total = rows.length, pages = Math.max(1, Math.ceil(total / pageSize)), page = Math.min(Math.max(1, query.page), pages);
  const shown = rows.slice((page - 1) * pageSize, page * pageSize);
  const contactsShown = partnered ? shown : await contactsWithPartners(database, shown);
  return { rows: await withPageExtras(database, contactsShown, { listed: true }), total, page, pageSize, counts, regionCounts };
}

/** The most ids Export and Copy take (issue #153): a longer list is refused (400) before any lookup. */
export const MAX_SELECTED_IDS = 1000;
/** D1 binds at most 100 values per statement (`player-workflow.ts`): the page-only lookups run over the set in batches of this size. */
export const EXTRAS_BATCH = 100;
export type SelectedPlayers = { players: Player[]; skipped: number };

/**
 * The rows Export and Copy write (issue #153, plan 0115 PR C), in list order, with every column: the query's whole filtered set (its `page` and `pageSize` are ignored),
 * or with `ids` only the ids that are in that set. Ids outside it (another tab, a filter that no longer matches, an unknown id) are dropped and counted in `skipped`;
 * a repeated id counts once. The page-only columns (payment, video, player number, YouTube) are read in batches of 100; Copy (`extras: false`) needs none of them.
 */
export async function selectedPlayers(database: D1Database, query: PlayerQuery, ids?: readonly string[], { extras = true, ...context }: { extras?: boolean } & ListContext = {}): Promise<SelectedPlayers> {
  const { rows, partnered } = await matchingRows(database, query, false, context);
  let picked = rows, skipped = 0;
  if (ids) {
    const wanted = new Set(ids), inSet = new Set(rows.map(player => player.id));
    picked = rows.filter(player => wanted.has(player.id));
    for (const id of wanted) if (!inSet.has(id)) skipped++;
  }
  if (!extras) return { players: picked, skipped };
  const out: Player[] = [];
  for (let start = 0; start < picked.length; start += EXTRAS_BATCH) {
    const batch = picked.slice(start, start + EXTRAS_BATCH);
    out.push(...await withPageExtras(database, partnered ? batch : await contactsWithPartners(database, batch), { listed: true }));
  }
  return { players: out, skipped };
}

/**
 * The page's rows with the columns read for the page only (issue #153 PR B): payment, video, player number (#297) and YouTube link. Each lookup that fails is logged
 * and hides that column's value only: the payment plan then stays GHL's with no state, the video shows the dash.
 * Issue #356: rows from the list (`listed`) already carry payment and video (read for the whole filtered set), so only the number and YouTube link are read here.
 */
export async function withPageExtras(database: D1Database, rows: Player[], { listed = false } = {}): Promise<Player[]> {
  if (!rows.length) return rows;
  const contacts = rows.filter(row => !row.registration).map(row => row.id);
  const failed = (event: string) => () => { console.error(JSON.stringify({ event })); return null; };
  const [payments, videos, numbers, youtube] = await Promise.all([
    listed ? Promise.resolve(null) : paymentCells(database, rows).catch(failed("players_payment_lookup_failed")),
    listed ? Promise.resolve(null) : videoStatuses(database, contacts).catch(failed("players_video_lookup_failed")),
    playerNumbersFor(database, contacts).catch(failed("players_number_lookup_failed")),
    youtubeLinksFor(database, contacts).catch(failed("players_youtube_lookup_failed")),
  ]);
  return rows.map(row => {
    if (listed) return row.registration ? row : { ...row, playerNumber: numbers?.[row.id]?.playerNumber ?? null, youtubeUrl: youtube?.[row.id] ?? "" };
    const payment = payments?.[row.id] ?? { plan: GHL_PLAN[row.paymentPlan] };
    const plan = payment.plan === "Full" || payment.plan === "Full (card)" ? "full" : payment.plan === "Split" ? "split" : payment.plan === "Custom" ? "custom" : "";
    return {
      ...row, payment, paymentPlan: plan,
      ...(row.registration ? {} : {
        ...(videos ? { video: videoStateOf(videos[row.id], row.videoUrl) } : {}),
        playerNumber: numbers?.[row.id]?.playerNumber ?? null, youtubeUrl: youtube?.[row.id] ?? "",
      }),
    };
  });
}

/** Tab counts: contacts per D1 status plus the open registrations in Onboarding. Null when a count fails, so the page hides the counts instead of showing wrong ones. */
export async function tabCounts(database: D1Database): Promise<TabCounts | null> {
  try {
    const [contacts, registrations] = await Promise.all([playerCounts(database), countRegistrations(database)]);
    const onboarding = contacts.onboarding + registrations;
    return { all: contacts.active + contacts.paused + contacts.completed + onboarding, active: contacts.active, paused: contacts.paused, onboarding, completed: contacts.completed };
  } catch {
    console.error(JSON.stringify({ event: "players_counts_failed" }));
    return null;
  }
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
