import { migratedLiveSql, newContactStatusSql, newFlowContactSql } from "@/lib/player-stage";
import { contactRow, importContact } from "@/lib/player-import";
import { syncRunOf } from "@/lib/player-sync";
import type { SyncError, SyncRun, SyncRunRow, SyncTrigger } from "@/lib/player-sync";
import { GhlError, GhlIncompleteError, ghlConfig, readPlayerContacts } from "./ghl";
import type { GhlConfig } from "./ghl";
import { refreshStatement, saveFields, writeChunks } from "./ghl-copy";
import { APPLY_JSON_LIMIT } from "./player-import";
import { envValue } from "./runtime-env";
import { assignMissingNumbers } from "./player-numbers";
import { ghlStatusStatements } from "./player-workflow";
import { accountsAfterImport, SYNC_ACTOR } from "./player-accounts";
import type { AccountDeps } from "./player-accounts";
import type { PlayerTab } from "@/lib/players";

/**
 * The GHL contact sync (plan 0083, PR C; plan 0084): run every 15 minutes in production (issue #502; nightly before) by the ghl-contact-sync cron Worker through
 * POST /api/players/sync/cron, or by an admin's "Sync now". It ADDS players (contacts the GHL rule puts in a tab that are not in D1 yet) and REFRESHES every D1 player
 * GHL returns: names, email, list columns and the GHL copy (plan 0084 decision 1). It never changes `added_by`.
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
 * 1. the add batch, which D1 runs as one transaction: INSERT the contacts the GHL rule puts in a tab and D1 lacks, ON CONFLICT DO NOTHING (a run in between),
 *    `added_by` = this run; and close an open pause of each row this run added that is not paused (decision 13; `resumed_by_user_id` stays NULL);
 * 2. `ghl_fields` (plan 0084);
 * 3. the refresh, in byte-bounded chunks of one batch each (plan 0084 decision 7): names, email, list columns and the copy of every D1 player GHL returned, the
 *    rows just added included. A failed chunk ends the run as `failed` (`write_failed`); earlier chunks stay, and the next run redoes them (they are idempotent);
 * 4. the GHL status changes (issue #502, `syncGhlStatuses`); a failed write ends the run as `failed` (`write_failed`), and the next run redoes it;
 * 5. issue #526: a password-less `invited` account for each player this run added, through the seed's code path (`accountsAfterImport`, issue #486): no email is sent, an
 *    existing account or linked login is never duplicated, and a contact with no, an invalid or a shared email gets none. A failure there is logged and never fails the run;
 *    Create accounts on the import page finishes it. Without `accounts` (tests that do not exercise it) no account is made;
 * 6. the run row.
 */
export async function runSync(database: D1Database, trigger: SyncTrigger, config: () => Promise<GhlConfig> = ghlConfig, accounts?: AccountDeps): Promise<SyncRun> {
  const base = { id: crypto.randomUUID(), trigger, startedAt: new Date().toISOString(), seen: 0, skipped: 0 };
  if (!(await database.prepare("SELECT 1 AS seeded FROM player_seed WHERE id = 1").first())) return finish(database, { ...base, status: "skipped", error: "not_seeded" });

  let settings: GhlConfig;
  try { settings = await config(); } catch { return finish(database, { ...base, status: "failed", error: "ghl_unconfigured" }); }
  let read;
  try { read = await readPlayerContacts(settings); } catch (error) { return finish(database, { ...base, status: "failed", error: readError(error) }); }
  const contacts = read.contacts.map(contact => importContact(contact, read.defs, read.fields)), listed = contacts.filter(contact => contact.ghlStatus !== null);
  const counts = { seen: contacts.length, skipped: contacts.length - listed.length };
  const writeFailed = (refreshed = 0) => {
    console.error(JSON.stringify({ event: "player_sync_write_failed", trigger }));
    return finish(database, { ...base, ...counts, status: "failed", error: "write_failed" }, refreshed);
  };
  const inD1 = async (ids: string[]) => new Set((await database.prepare("SELECT contact_id FROM player_contacts WHERE contact_id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ids)).all<{ contact_id: string }>()).results.map(row => row.contact_id));

  // Only the contacts D1 lacks go into the INSERT's JSON, so the size limit counts new players, not the whole list.
  let known: Set<string>;
  try { known = await inD1(listed.map(contact => contact.contactId)); } catch { return writeFailed(); }
  const rowsJson = JSON.stringify(listed.filter(contact => !known.has(contact.contactId)).map(contact => ({ ...contactRow(contact), status: contact.ghlStatus })));
  if (new TextEncoder().encode(rowsJson).length > APPLY_JSON_LIMIT) return finish(database, { ...base, ...counts, status: "failed", error: "too_large" });

  const now = new Date().toISOString(), field = (name: string) => `json_extract(j.value, '$.${name}')`;
  try {
    await database.batch([
      // SQLite needs the WHERE before an upsert on a SELECT.
      // Issue #487, widened by #502: a contact added with any status (no new-flow registration) is a migrated live player. `ghl_status` starts as the GHL status it was added with.
      // Issue #516 (QA F1): a new-flow contact is added as Onboarding, never with GHL's status (`newContactStatusSql`).
      database.prepare(`INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at, migrated_live_at, ghl_status)
        SELECT ${field("id")}, ${field("first")}, ${field("last")}, ${field("email")}, ${newContactStatusSql(field("status"), field("id"))}, ${field("list")}, ?, ?, ?, ${migratedLiveSql(field("status"), field("id"))}, ${field("status")} FROM json_each(?) AS j WHERE true
        ON CONFLICT (contact_id) DO NOTHING`).bind(base.id, now, now, now, rowsJson),
      database.prepare(`UPDATE player_pause SET resumed_at = ? WHERE resumed_at IS NULL
        AND contact_id IN (SELECT contact_id FROM player_contacts WHERE added_by = ? AND status <> 'paused')`).bind(now, base.id),
      // Issue #297: a contact added already Active, Paused or Completed gets its permanent player number.
      assignMissingNumbers(database, "sync", now),
    ]);
  } catch { return writeFailed(); }

  // The refresh: every D1 player GHL returned, read after the add batch so the rows just added (by this run or another) are covered.
  let players: Set<string>;
  try {
    await saveFields(database, read.fields, now);
    players = await inD1(contacts.map(contact => contact.contactId));
  } catch { return writeFailed(); }
  const items = contacts.filter(contact => players.has(contact.contactId)).map(contact => ({ ...contactRow(contact), contact: contact.copy }));
  const refresh = await writeChunks(database, items, json => refreshStatement(database, json, now), "player_sync_refresh");
  if (refresh.failed) return writeFailed(refresh.written);
  try { await syncGhlStatuses(database, contacts.filter(contact => players.has(contact.contactId)).map(contact => ({ contactId: contact.contactId, ghl: contact.ghlStatus })), now); }
  catch { return writeFailed(refresh.written); }
  if (accounts) await addedAccounts(database, accounts, base.id);
  return finish(database, { ...base, ...counts, status: "done", error: null }, refresh.written);
}

/** Issue #526: the accounts of the players this run added (`added_by` = the run). Never throws; counts only in the log. */
async function addedAccounts(database: D1Database, accounts: AccountDeps, runId: string) {
  let ids: string[];
  try { ids = (await database.prepare("SELECT contact_id FROM player_contacts WHERE added_by = ?").bind(runId).all<{ contact_id: string }>()).results.map(row => row.contact_id); }
  catch { console.error(JSON.stringify({ event: "player_sync_accounts_failed" })); return; }
  if (!ids.length) return;
  const report = await accountsAfterImport(accounts, { id: SYNC_ACTOR }, ids);
  console.log(JSON.stringify({ event: "player_sync_accounts", added: ids.length, created: report.accountsCreated, error: !!report.accountsError }));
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
async function sameSecret(given: string, expected: string): Promise<boolean> {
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
