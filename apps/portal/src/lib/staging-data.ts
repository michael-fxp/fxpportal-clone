/**
 * The pure part of the staging scripts (plan 0081): `staging-wipe`, `staging-seed` and `staging-check` in scripts/. What is reused from the removed `staging:refresh` (plan 0055) is the guard, the table ordering,
 * the count query and the redaction. Staging no longer holds a copy of production: accounts and business rows are made up, and GHL data enters only through the search seed (plan 0081, Staging data rules).
 * Nothing here prints or reads a value of a row: checks answer with names and counts.
 */

/** The tables D1 and SQLite keep for themselves. They are neither dropped nor counted. */
export const isInternalTable = (name: string) => /^(sqlite_|_cf_)/i.test(name);

const unquote = (identifier: string) => {
  const quote = identifier[0];
  if (quote === '"' || quote === "`") return identifier.slice(1, -1).replaceAll(quote + quote, quote);
  if (quote === "[") return identifier.slice(1, -1);
  return identifier;
};
export const quoteIdentifier = (name: string) => `"${name.replaceAll('"', '""')}"`;

const NAME = '("(?:[^"]|"")+"|`[^`]+`|\\[[^\\]]+\\]|[A-Za-z_][A-Za-z0-9_]*)';

/**
 * Parents before children. Tables keep their given order except where a foreign key says otherwise, so the result is stable. A reference to a table that is not in the
 * list is ignored (SQLite allows it; nothing can be inserted into such a table anyway while foreign keys are on), and so is a table's reference to itself. Cycles throw.
 */
export function parentFirst(tables: { name: string; references: string[] }[]): string[] {
  const byName = new Map(tables.map(table => [table.name, table]));
  const done = new Set<string>(), visiting: string[] = [], order: string[] = [];
  const visit = (name: string) => {
    if (done.has(name)) return;
    if (visiting.includes(name)) throw new Error(`Tables reference each other in a cycle (${[...visiting.slice(visiting.indexOf(name)), name].join(" -> ")}); the scripts cannot order them.`);
    visiting.push(name);
    for (const parent of byName.get(name)?.references ?? []) if (byName.has(parent) && parent !== name) visit(parent);
    visiting.pop();
    done.add(name);
    order.push(name);
  };
  for (const table of tables) visit(table.name);
  return order;
}

/** What a staging table references, read from its CREATE TABLE text (the tables already in the staging database). */
export const referencesOf = (name: string, createSql: string) => [...new Set([...createSql.matchAll(new RegExp(`REFERENCES\\s+${NAME}`, "gi"))].map(found => unquote(found[1])).filter(target => target !== name))];

/** A single SELECT that counts the rows of every table. */
export const countQuery = (names: string[]) => names.map(name => `SELECT ${"'" + name.replaceAll("'", "''") + "'"} AS t, COUNT(*) AS n FROM ${quoteIdentifier(name)}`).join(" UNION ALL ");

export type Side = { database_name: string; database_id: string; bucket: string };

const refuse = (why: string): never => { throw new Error(`Refusing to run: ${why}. These scripts only ever write to staging.`); };

/** Only the staging environment can be the target; production (or anything else) is refused before any configuration is read. */
export function assertStagingEnv(env: string) {
  if (env !== "staging") refuse(`the target environment is "${env}"`);
}

/** Throws unless `target` is clearly a staging copy that shares nothing with `source`. The script calls this before it reads or writes anything. */
export function assertStagingTarget(env: string, source: Side, target: Side) {
  assertStagingEnv(env);
  for (const [what, value] of [["database", target.database_name], ["bucket", target.bucket]] as const) {
    if (!/-staging$/.test(value)) refuse(`the target ${what} "${value}" is not a -staging resource`);
    if (/production/i.test(value)) refuse(`the target ${what} "${value}" names production`);
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(target.database_id)) refuse("the staging database id in wrangler.jsonc is not a real id");
  if (target.database_name === source.database_name || target.database_id === source.database_id) refuse("the target database is the source database");
  if (target.bucket === source.bucket) refuse("the target bucket is the source bucket");
  if (!/-production$/.test(source.database_name) || !/-production$/.test(source.bucket)) refuse("the source is not the -production database and bucket");
}

/** One safe line from a wrangler failure: no ANSI colours, quoted text (which could be a row value) replaced, and cut short. */
export function redact(text: string): string {
  const line = text.replace(/\u001b\[[0-9;]*m/g, "").split(/\r?\n/).map(part => part.trim()).find(part => /error|failed|invalid|cannot|no such|constraint/i.test(part)) ?? "no message";
  return line.replace(/'[^']*'/g, "'...'").replace(/"[^"]*"/g, '"..."').replace(/[0-9a-f]{32,}/gi, "<hex>").slice(0, 160);
}

/** The tables the wipe keeps: the record of which migrations ran, so the next deploy applies only what is new. */
export const KEPT_TABLES: readonly string[] = ["d1_migrations"];
export const wipeableTables = (names: string[]) => names.filter(name => !isInternalTable(name) && !KEPT_TABLES.includes(name));
export const ENGINE_TABLES = ["search_contact", "search_index_runs"] as const;

/** Every seed account is on this domain. A real address anywhere is a failure of the check. */
export const MADE_UP_EMAIL = /^[^\s@]+@example\.test$/i;
/** Contact IDs a made-up row may carry: seed data, an e2e run, or the ID read-only GHL makes up for an approval. */
export const MADE_UP_CONTACT = /^(seed-|pwtest|skipped-)/;

export type CheckMode = "full" | "before-fill" | "expect-empty";

/** What `staging-check` reads. Addresses and contact IDs stay inside the checker; the result holds only names and counts. */
export type StagingSnapshot = {
  tableCounts: Record<string, number>;
  emails: { table: string; values: (string | null)[] }[];
  contactIds: { table: string; values: (string | null)[] }[];
  legacyCredentials: number;
  passwordHashes: number;
  backfillCredentials: number;
  credentialsOffDomain: number;
  objectKeys: string[];
  allowedObjectKeys: string[];
  engine: { contacts: number; runs: number; latestRunDone: boolean; contactsFromNoSeedRun: number };
  /** Answers signed in as seed-admin. Left out with --before-fill's no-network mode and --expect-empty. */
  http?: { searchStatus: number; searchDone: boolean; searchContacts: number };
};

/** The rule, as a list of failures by name and count. Empty means pass. It cannot prove a value is not real, only that it came through the allowed paths. */
export function evaluateStaging(snapshot: StagingSnapshot, mode: CheckMode): string[] {
  const problems: string[] = [];
  if (mode === "expect-empty") {
    for (const [table, n] of Object.entries(snapshot.tableCounts)) if (n > 0 && !KEPT_TABLES.includes(table)) problems.push(`${table}: ${n} rows, expected 0`);
    if (snapshot.engine.contacts + snapshot.engine.runs > 0) problems.push(`search engine: ${snapshot.engine.contacts + snapshot.engine.runs} rows, expected 0`);
    if (snapshot.objectKeys.length) problems.push(`bucket: ${snapshot.objectKeys.length} objects, expected 0`);
    return problems;
  }
  for (const { table, values } of snapshot.emails) {
    const bad = values.filter(value => value !== null && !MADE_UP_EMAIL.test(value)).length;
    if (bad) problems.push(`${table}: ${bad} addresses not on @example.test`);
  }
  for (const { table, values } of snapshot.contactIds) {
    const bad = values.filter(value => value !== null && !MADE_UP_CONTACT.test(value)).length;
    if (bad) problems.push(`${table}: ${bad} contact IDs that did not come from a made-up path`);
  }
  if (snapshot.legacyCredentials) problems.push(`legacy_credentials: ${snapshot.legacyCredentials} rows, expected 0`);
  if (snapshot.passwordHashes) problems.push(`account.password_hash: ${snapshot.passwordHashes} set, expected NULL on every row`);
  if (snapshot.backfillCredentials) problems.push(`credential: ${snapshot.backfillCredentials} backfill rows, so a hash was copied`);
  if (snapshot.credentialsOffDomain) problems.push(`credential: ${snapshot.credentialsOffDomain} rows that do not belong to an @example.test account`);
  const allowed = new Set(snapshot.allowedObjectKeys), extra = snapshot.objectKeys.filter(key => !allowed.has(key)).length;
  if (extra) problems.push(`bucket: ${extra} objects that neither the seed nor a row accounts for`);
  if (mode === "before-fill") {
    if (snapshot.engine.contacts + snapshot.engine.runs > 0) problems.push(`search engine: ${snapshot.engine.contacts + snapshot.engine.runs} rows before the fill, expected 0`);
    return problems;
  }
  // Plan 0083 PR B: Players reads D1 now, so the search engine's status (its run reads GHL) is the proof that GHL answers.
  if (snapshot.http?.searchStatus !== 200) problems.push(`GET /api/search/status answered ${snapshot.http?.searchStatus ?? "nothing"}, so the search status route is not answering`);
  if (!snapshot.http?.searchDone || !snapshot.engine.latestRunDone) problems.push("search: the latest run is not done");
  if (!snapshot.engine.contacts || !snapshot.http?.searchContacts) problems.push("search: no contacts");
  if (snapshot.engine.contactsFromNoSeedRun) problems.push(`search_contact: ${snapshot.engine.contactsFromNoSeedRun} contacts from no seed run, so a copy was made by hand`);
  return problems;
}
