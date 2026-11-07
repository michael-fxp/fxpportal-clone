import { hashPassword } from "./password";

/**
 * The one writer of passwords (plan 0081). Better Auth reads the `credential` table; there is no dual-write, so account.password_hash stays frozen for rollback and is only ever cleared,
 * by `clearPassword` (a re-invite, so that neither the cutover script nor a rollback can bring an old password back). tests/better-auth-regression.test.ts fails if another file writes that column.
 * These return statements, not results, so callers keep them in the one batch that also changes the account: D1 has no interactive transactions, and a batch is atomic.
 */

/** Only when the batch's earlier statement won a claim: the SQL condition and its values, as in the reset link's `auth_tokens` claim. */
export type WriteGuard = { sql: string; values: unknown[] };

/** Creates or replaces the row. New rows get a random id and updatedAt always moves, so the cutover script can never mistake this for an untouched backfill row. */
export function setPasswordStatement(database: D1Database, accountId: string, hash: string, guard?: WriteGuard): D1PreparedStatement {
  const at = new Date().toISOString();
  return database.prepare(`INSERT INTO credential(id,accountId,providerId,userId,password,createdAt,updatedAt) SELECT ?,?,'credential',?,?,?,? WHERE ${guard?.sql ?? "1=1"} ON CONFLICT(userId,providerId) DO UPDATE SET password=excluded.password,updatedAt=excluded.updatedAt`)
    .bind(crypto.randomUUID(), accountId, accountId, hash, at, at, ...(guard?.values ?? []));
}

/** Hashes and writes a password outside any other change (seeds and scripts use the statement directly). */
export async function setPassword(database: D1Database, accountId: string, password: string) {
  await setPasswordStatement(database, accountId, await hashPassword(password)).run();
}

/** A deliberate clear: no credential, and the frozen column goes too. */
export const clearPasswordStatements = (database: D1Database, accountId: string): D1PreparedStatement[] => [
  database.prepare("DELETE FROM credential WHERE userId=?").bind(accountId),
  database.prepare("UPDATE account SET password_hash=NULL WHERE id=?").bind(accountId),
];

/** The stored hash for an account, for flows that check the current password. */
export const storedPassword = async (database: D1Database, accountId: string) =>
  (await database.prepare("SELECT password FROM credential WHERE userId=? AND providerId='credential'").bind(accountId).first<{ password: string | null }>())?.password ?? null;

/** The same statement as text, for scripts that run through `wrangler d1 execute`. Values are SQL-quoted; the hash and ids hold no secret beyond the hash itself. */
export function setPasswordSql(accountId: string, hash: string, id: string = crypto.randomUUID(), at: string = new Date().toISOString()) {
  const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
  return `INSERT INTO credential(id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES (${quote(id)},${quote(accountId)},'credential',${quote(accountId)},${quote(hash)},${quote(at)},${quote(at)}) ON CONFLICT(userId,providerId) DO UPDATE SET password=excluded.password,updatedAt=excluded.updatedAt;`;
}
