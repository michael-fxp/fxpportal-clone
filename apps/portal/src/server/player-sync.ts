import { newFlowContactSql } from "@/lib/player-stage";
import { importContact } from "@/lib/player-import";
import { syncRunOf } from "@/lib/player-sync";
import type { SyncError, SyncRun, SyncRunRow, SyncTrigger } from "@/lib/player-sync";
import { GhlError, GhlIncompleteError, ghlConfig, readPlayerContacts } from "./ghl";
import type { FieldList, GhlConfig } from "./ghl";
import { WRITE_TRIES, heldPlayers, readTimeStatement, saveFields, syncWrite, syncWriteStatement, withNewestFields, writeChunks } from "./ghl-copy";
import { envValue } from "./runtime-env";
import { ghlStatusStatements } from "./player-workflow";
import type { PlayerTab } from "@/lib/players";

/**
 * The GHL contact sync (plan 0083, PR C; plan 0084): run every 15 minutes in production (issue #502; nightly before) by the ghl-contact-sync cron Worker through
 * POST /api/players/sync/cron, or by an admin's "Sync now". It REFRESHES the names and email of every D1 player GHL returns, and the level and positions of those with no new-flow registration. Issue #532: it never adds
 * a player (decision 2) and changes no other profile field of `contact_json` or `list_json` (decision 6, narrowed by issue #876). It never changes `added_by`.
 * Issue #502 (owner decision 2, 9 Dec 2026, on epic #500, replacing plan 0083 decision 7 for status): it copies a status that CHANGED IN GHL since the last sync
 * (`syncGhlStatuses`), so a status set in the portal stands until GHL changes again. Contacts with a new-flow registration never take part.
 * Every run ends with one `ghl_sync_runs` row; a run that crashes leaves none, and the next one retries.
 */
export const CRON_HEADER = "x-fxp-cron";

const RUN_COLUMNS = `id, "trigger", started_at, finished_at, status, seen, added, refreshed, skipped, error`;

const log = (run: SyncRun) => console.log(JSON.stringify({ event: "player_sync_run", trigger: run.trigger, status: run.status, seen: run.seen, added: run.added, refreshed: run.refreshed, skipped: run.skipped, error: run.error }));

/**
 * The run row, written when the run ends. `added` is counted in SQL over `added_by`, so overlapping runs each count only their own rows (0 when nothing was written);
 * `refreshed` is the rows the refresh chunks updated.
 */
async function finish(database: D1Database, run: Omit<SyncRun, "finishedAt" | "added" | "refreshed">, refreshed = 0): Promise<SyncRun> {
  const row = await database.prepare(`INSERT INTO ghl_sync_runs (${RUN_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, (SELECT count(*) FROM player_contacts WHERE added_by = ?), ?, ?, ?) RETURNING ${RUN_COLUMNS}`)
    .bind(run.id, run.trigger, run.startedAt, new Date().toISOString(), run.status, run.seen, run.id, refreshed, run.skipped, run.error).first<SyncRunRow>();
  const done = syncRunOf(row!);
  log(done);
  return done;
}

/** What a GHL failure is recorded as: the token refused, an incomplete read (GhlIncompleteError, see searchComplete in ghl.ts) or anything else. */
function readError(error: unknown): SyncError {
  if (error instanceof GhlIncompleteError) return "ghl_incomplete";
  if (error instanceof GhlError && (error.upstream === 401 || error.upstream === 403)) return "ghl_denied";
  return "ghl_error";
}

/**
 * One run. Order: the seed check (a skipped run until the seed exists), the full GHL read with the dateAdded sort and the distinct-id check (a failed run on
 * any GHL error or an incomplete read), a read of which of those contacts D1 already has, then:
 * 1. `ghl_fields` (plan 0084), unless D1 holds a list that GHL was asked for later, which is then used instead (issue #876);
 * 2. the refresh, in byte-bounded chunks of one batch each (plan 0084 decision 7): the names and email of every D1 player GHL returned, and the level and position keys of both copies of the migrated ones (`syncWrite`), no other key. An anonymised player is left alone. Each player is
 *    written only when their copies are older than the read of their page of contacts, whichever run or refresh it was; the read time is kept for the players with nothing new too. A row
 *    that another writer changed meanwhile is worked out again; one that still changes after 3 tries ends the run as `failed` (`write_failed`), never as done, and so does a player whose write is too large, after the others are written.
 *    Issue #532 (decision 6): any other profile data changes only in the portal after the seed. A level range set in the portal stays (issue #876). A failed chunk ends the run as `failed` (`write_failed`); earlier chunks
 *    stay, and the next run redoes them (they are idempotent);
 * 3. the GHL status changes (issue #502, `syncGhlStatuses`); a failed write ends the run as `failed` (`write_failed`), and the next run redoes it;
 * 4. the run row.
 * Issue #532 (decision 2): the sync never adds a player, whatever the GHL rule says. New players come in through Import by email. `skipped` counts the contacts GHL
 * returned that are not players in D1; `added` stays 0.
 */
export async function runSync(database: D1Database, trigger: SyncTrigger, config: () => Promise<GhlConfig> = ghlConfig): Promise<SyncRun> {
  const base = { id: crypto.randomUUID(), trigger, startedAt: new Date().toISOString(), seen: 0, skipped: 0 };
  if (!(await database.prepare("SELECT 1 AS seeded FROM player_seed WHERE id = 1").first())) return finish(database, { ...base, status: "skipped", error: "not_seeded" });

  let settings: GhlConfig;
  try { settings = await config(); } catch { return finish(database, { ...base, status: "failed", error: "ghl_unconfigured" }); }
  let read;
  try { read = await readPlayerContacts(settings); } catch (error) { return finish(database, { ...base, status: "failed", error: readError(error) }); }
  const writeFailed = (counts: { seen: number; skipped: number }, refreshed = 0) => {
    console.error(JSON.stringify({ event: "player_sync_write_failed", trigger }));
    return finish(database, { ...base, ...counts, status: "failed", error: "write_failed" }, refreshed);
  };

  const now = new Date().toISOString();
  const none = { seen: read.contacts.length, skipped: 0 };
  let list: FieldList;
  try { await saveFields(database, read, now); list = await withNewestFields(database, read); } catch { return writeFailed(none); }
  let players: ReadonlySet<string> = new Set(), refreshed = 0, tooLarge = 0;
  const contactCounts = () => ({ ...none, skipped: read.contacts.filter(contact => !players.has(contact.id)).length });
  // A player whose row changed between the read of D1 and the write is worked out again from the row as it is now, up to `WRITE_TRIES` times.
  let waiting = read.contacts;
  for (let tries = 0; waiting.length; tries++) {
    if (tries === WRITE_TRIES) return writeFailed(contactCounts(), refreshed);
    let held: Awaited<ReturnType<typeof heldPlayers>>;
    try {
      if (tries) list = await withNewestFields(database, read);
      held = await heldPlayers(database, waiting.map(contact => contact.id), list.defs, list.fields);
    } catch { return writeFailed(tries ? contactCounts() : none, refreshed); }
    if (!tries) players = new Set(held.keys());
    const items = waiting.flatMap(contact => {
      const row = held.get(contact.id), item = row && syncWrite({ ...list, contact, readAt: read.readAt.get(contact.id)! }, row);
      return item && typeof item === "object" ? [item] : [];
    });
    const done = new Set<string>();
    for (const changed of [true, false]) {
      const wrote = await writeChunks(database, items.filter(item => item.changed === changed).map(item => item.write), json => (changed ? syncWriteStatement(database, json, now) : readTimeStatement(database, json)), changed ? "player_sync_refresh" : "player_sync_read");
      if (changed) refreshed += wrote.landed.length;
      if (wrote.failed) return writeFailed(contactCounts(), refreshed);
      tooLarge += wrote.tooLarge.length;
      for (const id of [...wrote.landed, ...wrote.tooLarge]) done.add(id);
    }
    const left = new Set(items.map(item => item.write.id).filter(id => !done.has(id)));
    waiting = waiting.filter(contact => left.has(contact.id));
  }
  const counts = contactCounts(), known = read.contacts.filter(contact => players.has(contact.id)).map(contact => importContact(contact, list.defs, list.fields));
  try { await syncGhlStatuses(database, known.map(contact => ({ contactId: contact.contactId, ghl: contact.ghlStatus })), now); }
  catch { return writeFailed(counts, refreshed); }
  // A player whose write was too large (`writeChunks` logs it) still has the old values, so the run is not done.
  return tooLarge ? writeFailed(counts, refreshed) : finish(database, { ...base, ...counts, status: "done", error: null }, refreshed);
}

export type GhlStatusPlan = { contactId: string; from: PlayerTab; seen: PlayerTab | null; ghl: PlayerTab | null; change: boolean };
/**
 * What the sync does with one contact's GHL status, pure. Null: nothing (no change in GHL since the last sync). `change` false:
 * only `ghl_status` is recorded (the first sync after migration 0105, or the portal already has GHL's status). Decision 2 copies ANY change, Onboarding included (QA fix on
 * PR #513): a move to Onboarding closes an open pause and writes the event like any other; the player stays live (`migrated_live_at` is kept).
 * Issue #526 decision 5 (no backfill): `marked` is false for a row whose `ghl_status` the exact-case rule computed before this release (`ghl_status_rule` NULL, migration
 * 0106). Its first sync only records the #526 value and marks it, so its status never moves only because the matching got looser; a real GHL change on such a row is
 * absorbed that once. Every row added since 0106 is marked, and every marked row was written from a GHL read, so on it `ghl_status` NULL means "GHL put it in no list"
 * (for example a skipped contact an admin gave a status at seed), never "not seen yet": a GHL move from no list to a status is a change and applies (QA fix 2 on PR #528).
 * `ghl` null (GHL puts the contact in no list now) is only recorded: no list is not a status to copy.
 * Issue #516 QA: a new-flow contact (`newFlowContactSql`, on the contact or a linked account) is checked first and is only ever recorded, whatever `marked` says: its status
 * is the portal's own (#502 decision 2), so GHL never changes it, opens a pause or writes a status event.
 */
export function planGhlStatus(row: { contactId: string; status: PlayerTab; seen: PlayerTab | null; newFlow: boolean; marked: boolean }, ghl: PlayerTab | null): GhlStatusPlan | null {
  if (row.marked && row.seen === ghl) return null;
  const change = !row.newFlow && row.marked && ghl !== null && row.status !== ghl;
  return { contactId: row.contactId, from: row.status, seen: row.seen, ghl, change };
}

/**
 * Issue #502: copies the statuses that changed in GHL since the last sync (`ghl_status`, the last GHL status seen). Each change is one guarded batch
 * (`ghlStatusStatements`: the status, the pause "Changed in GHL", the audit row with actor NULL); the rest only record `ghl_status`, guarded on the value read, in one
 * statement. Returns the number of statuses changed. Logs counts only.
 */
export async function syncGhlStatuses(database: D1Database, contacts: readonly { contactId: string; ghl: PlayerTab | null }[], now: string): Promise<{ changed: number; recorded: number }> {
  if (!contacts.length) return { changed: 0, recorded: 0 };
  const ghlOf = new Map(contacts.map(contact => [contact.contactId, contact.ghl]));
  const { results } = await database.prepare(`SELECT c.contact_id, c.status, c.ghl_status, c.ghl_status_rule,
      ${newFlowContactSql("c.contact_id")} AS new_flow
    FROM player_contacts c WHERE c.contact_id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify([...ghlOf.keys()]))
    .all<{ contact_id: string; status: PlayerTab; ghl_status: PlayerTab | null; ghl_status_rule: number | null; new_flow: number }>();
  const plans = results.flatMap(row => planGhlStatus({ contactId: row.contact_id, status: row.status, seen: row.ghl_status, newFlow: row.new_flow === 1, marked: row.ghl_status_rule === 1 }, ghlOf.get(row.contact_id) ?? null) ?? []);
  const record = plans.filter(plan => !plan.change), changes = plans.filter(plan => plan.change);
  let changed = 0, recorded = 0;
  if (record.length) {
    const [result] = await database.batch([database.prepare(`UPDATE player_contacts SET ghl_status = json_extract(j.value, '$.ghl'), ghl_status_rule = 1 FROM json_each(?) AS j
      WHERE player_contacts.contact_id = json_extract(j.value, '$.id') AND player_contacts.ghl_status IS json_extract(j.value, '$.seen')`)
      .bind(JSON.stringify(record.map(plan => ({ id: plan.contactId, ghl: plan.ghl, seen: plan.seen }))))]);
    recorded = result.meta.changes ?? 0;
  }
  for (const plan of changes) {
    const [update] = await database.batch(ghlStatusStatements(database, { contactId: plan.contactId, from: plan.from, seen: plan.seen, to: plan.ghl!, now }));
    if (update.meta.changes) changed += 1;
  }
  if (changed || recorded) console.log(JSON.stringify({ event: "player_sync_statuses", changed, recorded }));
  return { changed, recorded };
}

/** The newest finished run, or null before the first one. */
export async function lastSyncRun(database: D1Database): Promise<SyncRun | null> {
  const row = await database.prepare(`SELECT ${RUN_COLUMNS} FROM ghl_sync_runs ORDER BY finished_at DESC, rowid DESC LIMIT 1`).first<SyncRunRow>();
  return row ? syncRunOf(row) : null;
}

/** Equal strings, compared in constant time: both are hashed first, so neither the length nor the first differing byte shows in the timing. */
export async function sameSecret(given: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([given, expected].map(async value => new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)))));
  let difference = 0;
  for (let index = 0; index < a.length; index++) difference |= a[index] ^ b[index];
  return difference === 0;
}

/**
 * The cron caller's check: the `x-fxp-cron` header equals the portal's SYNC_CRON_SECRET (dotenvx-encrypted in .env.<environment>). Without that secret every request is refused.
 * The route is called through a service binding, with no browser Origin, so it is exempt from requireSameOrigin; this secret is its only gate.
 * A request without the header is refused before the secret is read, so anonymous calls log nothing.
 */
export async function cronAuthorized(request: Request): Promise<boolean> {
  const given = request.headers.get(CRON_HEADER);
  if (!given) return false;
  let expected: string | undefined;
  try { expected = await envValue("SYNC_CRON_SECRET"); } catch { expected = undefined; }
  if (!expected) { console.error(JSON.stringify({ event: "player_sync_cron_unconfigured" })); return false; }
  return sameSecret(given, expected);
}
