import { contactRow, importContact } from "@/lib/player-import";
import { syncRunOf } from "@/lib/player-sync";
import type { SyncError, SyncRun, SyncRunRow, SyncTrigger } from "@/lib/player-sync";
import { GhlError, GhlIncompleteError, ghlConfig, readPlayerContacts } from "./ghl";
import type { GhlConfig } from "./ghl";
import { APPLY_JSON_LIMIT } from "./player-import";
import { envValue } from "./runtime-env";

/**
 * The GHL contact sync (plan 0083, PR C): run nightly by the ghl-contact-sync cron Worker through POST /api/players/sync/cron, or by an admin's "Sync now".
 * It only ADDS players: contacts the GHL rule puts in a tab that are not in D1 yet. It never changes an existing player and never opens a pause (a cron has no user).
 * Every run ends with one `ghl_sync_runs` row; a run that crashes leaves none, and the next one retries.
 */
export const CRON_HEADER = "x-fxp-cron";

const RUN_COLUMNS = `id, "trigger", started_at, finished_at, status, seen, added, skipped, error`;

const log = (run: SyncRun) => console.log(JSON.stringify({ event: "player_sync_run", trigger: run.trigger, status: run.status, seen: run.seen, added: run.added, skipped: run.skipped, error: run.error }));

/** A run that wrote no player: skipped (no seed) or failed. */
async function finishEmpty(database: D1Database, run: Omit<SyncRun, "finishedAt" | "added">): Promise<SyncRun> {
  const done: SyncRun = { ...run, added: 0, finishedAt: new Date().toISOString() };
  await database.prepare(`INSERT INTO ghl_sync_runs (${RUN_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`)
    .bind(done.id, done.trigger, done.startedAt, done.finishedAt, done.status, done.seen, done.skipped, done.error).run();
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
 * any GHL error or an incomplete read), a read of which of those contacts D1 already has, then one `db.batch`, which D1 runs as one transaction:
 * 1. INSERT the contacts the GHL rule puts in a tab and D1 lacks, ON CONFLICT DO NOTHING (a run in between), `added_by` = this run, so an existing player is never touched;
 * 2. close an open pause of each row this run added that is not paused (decision 13; `resumed_by_user_id` stays NULL);
 * 3. the done run row, its `added` counted in SQL over `added_by`, so overlapping runs each count only their own rows.
 */
export async function runSync(database: D1Database, trigger: SyncTrigger, config: () => Promise<GhlConfig> = ghlConfig): Promise<SyncRun> {
  const base = { id: crypto.randomUUID(), trigger, startedAt: new Date().toISOString(), seen: 0, skipped: 0 };
  if (!(await database.prepare("SELECT 1 AS seeded FROM player_seed WHERE id = 1").first())) return finishEmpty(database, { ...base, status: "skipped", error: "not_seeded" });

  let settings: GhlConfig;
  try { settings = await config(); } catch { return finishEmpty(database, { ...base, status: "failed", error: "ghl_unconfigured" }); }
  let read;
  try { read = await readPlayerContacts(settings); } catch (error) { return finishEmpty(database, { ...base, status: "failed", error: readError(error) }); }
  const contacts = read.contacts.map(contact => importContact(contact, read.defs)), listed = contacts.filter(contact => contact.ghlStatus !== null);
  const counts = { seen: contacts.length, skipped: contacts.length - listed.length };
  const writeFailed = () => {
    console.error(JSON.stringify({ event: "player_sync_write_failed", trigger }));
    return finishEmpty(database, { ...base, ...counts, status: "failed", error: "write_failed" });
  };

  // Only the contacts D1 lacks go into the INSERT's JSON, so the size limit counts new players, not the whole list.
  let known: Set<string>;
  try {
    const ids = JSON.stringify(listed.map(contact => contact.contactId));
    known = new Set((await database.prepare("SELECT contact_id FROM player_contacts WHERE contact_id IN (SELECT value FROM json_each(?))").bind(ids).all<{ contact_id: string }>()).results.map(row => row.contact_id));
  } catch { return writeFailed(); }
  const rowsJson = JSON.stringify(listed.filter(contact => !known.has(contact.contactId)).map(contact => ({ ...contactRow(contact), status: contact.ghlStatus })));
  if (new TextEncoder().encode(rowsJson).length > APPLY_JSON_LIMIT) return finishEmpty(database, { ...base, ...counts, status: "failed", error: "too_large" });

  const now = new Date().toISOString(), field = (name: string) => `json_extract(j.value, '$.${name}')`;
  try {
    const results = await database.batch([
      // SQLite needs the WHERE before an upsert on a SELECT.
      database.prepare(`INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at)
        SELECT ${field("id")}, ${field("first")}, ${field("last")}, ${field("email")}, ${field("status")}, ${field("list")}, ?, ?, ? FROM json_each(?) AS j WHERE true
        ON CONFLICT (contact_id) DO NOTHING`).bind(base.id, now, now, rowsJson),
      database.prepare(`UPDATE player_pause SET resumed_at = ? WHERE resumed_at IS NULL
        AND contact_id IN (SELECT contact_id FROM player_contacts WHERE added_by = ? AND status <> 'paused')`).bind(now, base.id),
      database.prepare(`INSERT INTO ghl_sync_runs (${RUN_COLUMNS}) VALUES (?, ?, ?, ?, 'done', ?, (SELECT count(*) FROM player_contacts WHERE added_by = ?), ?, NULL) RETURNING ${RUN_COLUMNS}`)
        .bind(base.id, trigger, base.startedAt, now, counts.seen, base.id, counts.skipped),
    ]);
    const run = syncRunOf((results[2].results as SyncRunRow[])[0]);
    log(run);
    return run;
  } catch { return writeFailed(); }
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
