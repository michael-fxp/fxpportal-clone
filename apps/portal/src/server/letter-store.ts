import { letterRefText } from "@/lib/letter-header";
import type { LetterValues } from "@/lib/letter-fields";

/**
 * Issue #225: the Acceptance Letter's number (FXP-ACC-YYYY-NNNN, `letter_refs`) and the stored letter PDF (`letter_files`, the portal's private bucket under `letters/`).
 * Logs carry event names only: never a name, an amount or a key.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));

/**
 * The plan's letter number, assigned once. One statement takes the next sequence of the year (MAX + 1) and does nothing when the plan already has a number, so a retry or two
 * concurrent calls end with the same single row; the UNIQUE (year, seq) pair refuses a duplicate number, and the loser reads the winner's row. Later years start at 0001.
 */
export async function assignLetterRef(database: D1Database, submissionId: string, year: number, at: string): Promise<string> {
  const read = () => database.prepare("SELECT year, seq FROM letter_refs WHERE submission_id = ?").bind(submissionId).first<{ year: number; seq: number }>();
  for (let attempt = 0; attempt < 5; attempt++) {
    const found = await read();
    if (found) return letterRefText(found.year, found.seq);
    try {
      await database.prepare(`INSERT INTO letter_refs(submission_id, year, seq, created_at) SELECT ?, ?, COALESCE(MAX(seq), 0) + 1, ? FROM letter_refs WHERE year = ?
        ON CONFLICT(submission_id) DO NOTHING`).bind(submissionId, year, at, year).run();
    } catch { /* a number taken at the same moment (UNIQUE year, seq): read again and retry */ }
  }
  const found = await read();
  if (!found) throw new Error("letter number not assigned");
  return letterRefText(found.year, found.seq);
}

/** SHA-256 of the values the PDF is drawn from, hex. */
async function valuesHash(values: LetterValues): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(values)));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}
/** The object key: letters/<submission>/<letter number or payment reference>.pdf. Both parts are checked, so nothing outside letters/ can be written. */
export function letterKey(submissionId: string, name: string): string {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(submissionId) || !/^[A-Za-z0-9-]{1,40}$/.test(name)) throw new Error("not a letter key");
  return `letters/${submissionId}/${name}.pdf`;
}

/**
 * The letter PDF for these values: the stored bytes when they were drawn from the same values, else drawn by the Worker (`render`). A new drawing is stored (and the row points
 * to it) when `store` is true: the caller passes true until the player letter is sent, so a changed snapshot before then (an extension) replaces the file, and a copy after
 * it attaches the player's bytes. A storage failure never stops a letter: the bytes go out and the next call stores them.
 */
export async function storedLetter(deps: { database: D1Database; files?: R2Bucket; now?: () => number }, submissionId: string, values: LetterValues, render: (values: LetterValues) => Promise<Uint8Array | undefined>, store: boolean): Promise<Uint8Array | undefined> {
  const hash = await valuesHash(values);
  const row = await deps.database.prepare("SELECT object_key, values_hash FROM letter_files WHERE submission_id = ?").bind(submissionId).first<{ object_key: string; values_hash: string }>().catch(() => null);
  if (row && row.values_hash === hash && deps.files) {
    try {
      const object = await deps.files.get(row.object_key);
      if (object) { log("letter_pdf_reused"); return new Uint8Array(await object.arrayBuffer()); }
    } catch { log("letter_pdf_read_failed"); }
  }
  const bytes = await render(values);
  if (!bytes || !deps.files || (row && !store)) return bytes;
  try {
    const key = letterKey(submissionId, values.header?.letterRef ?? values.reference);
    await deps.files.put(key, bytes, { httpMetadata: { contentType: "application/pdf" } });
    await deps.database.prepare(`INSERT INTO letter_files(submission_id, object_key, values_hash, stored_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(submission_id) DO UPDATE SET object_key = excluded.object_key, values_hash = excluded.values_hash, stored_at = excluded.stored_at`)
      .bind(submissionId, key, hash, new Date((deps.now ?? Date.now)()).toISOString()).run();
    log("letter_pdf_stored");
  } catch { log("letter_pdf_store_failed"); }
  return bytes;
}

/** The stored letter PDF of a plan, or null. */
export async function readStoredLetter(database: D1Database, files: R2Bucket | undefined, submissionId: string): Promise<R2ObjectBody | null> {
  if (!files) return null;
  const row = await database.prepare("SELECT object_key FROM letter_files WHERE submission_id = ?").bind(submissionId).first<{ object_key: string }>();
  return row ? files.get(row.object_key) : null;
}
export const hasStoredLetter = async (database: D1Database, submissionId: string) =>
  !!(await database.prepare("SELECT 1 FROM letter_files WHERE submission_id = ?").bind(submissionId).first().catch(() => null));
