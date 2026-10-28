/**
 * The pure part of `pnpm staging:refresh` (plan 0055, item 9): reading a D1 export, deciding which tables are copied and in which order, and refusing a wrong target.
 * scripts/staging-refresh.ts runs it against wrangler; the tests run it on its own. Nothing here prints or reads a row of data.
 */

/**
 * Tables that are created in staging but get no rows: live sign-ins and one-time tokens, so nobody holds a production session or reset link that works on
 * staging. Accounts and their password hashes ARE copied, so people sign in to staging with their production passwords.
 */
export const EXCLUDED_TABLES: readonly string[] = ["session", "sign_in_sessions", "auth_tokens", "verification", "auth_rate_limits"];

/** The tables D1 and SQLite keep for themselves. They are neither dropped nor counted. */
export const isInternalTable = (name: string) => /^(sqlite_|_cf_)/i.test(name);

const unquote = (identifier: string) => {
  const quote = identifier[0];
  if (quote === '"' || quote === "`") return identifier.slice(1, -1).replaceAll(quote + quote, quote);
  if (quote === "[") return identifier.slice(1, -1);
  return identifier;
};
export const quoteIdentifier = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** Splits SQL text into statements at the semicolons that are not inside a string, a quoted name or a comment. Each statement keeps its closing semicolon. */
export function splitStatements(sql: string): string[] {
  const out: string[] = [];
  let start = 0, index = 0;
  const skipTo = (terminator: string, from: number) => { const end = sql.indexOf(terminator, from); return end === -1 ? sql.length : end + terminator.length; };
  while (index < sql.length) {
    const char = sql[index];
    if (char === "'" || char === '"' || char === "`") {
      // A doubled quote inside the literal is an escaped quote; the loop below simply treats it as one literal ending and another starting.
      index = skipTo(char, index + 1);
    } else if (char === "[") index = skipTo("]", index + 1);
    else if (char === "-" && sql[index + 1] === "-") index = skipTo("\n", index + 2);
    else if (char === "/" && sql[index + 1] === "*") index = skipTo("*/", index + 2);
    else if (char === ";") { out.push(sql.slice(start, index + 1).trim()); start = ++index; }
    else index++;
  }
  const rest = sql.slice(start).trim();
  if (rest) out.push(rest);
  return out.filter(statement => statement !== ";");
}

const NAME = '("(?:[^"]|"")+"|`[^`]+`|\\[[^\\]]+\\]|[A-Za-z_][A-Za-z0-9_]*)';
const stripComments = (statement: string) => statement.replace(/^(\s*(--[^\n]*\n|\/\*[\s\S]*?\*\/))*/g, "").trim();

export type ExportedTable = { name: string; create: string; references: string[]; inserts: string[] };
export type ExportedIndex = { name: string; table: string; sql: string };
export type ParsedExport = { tables: ExportedTable[]; indexes: ExportedIndex[]; sequence: string[] };

/**
 * Reads a `wrangler d1 export` file: the tables with their CREATE and INSERT statements (in export order), the indexes, and the sqlite_sequence statements.
 * It stops on anything it does not know how to load (triggers, views, virtual tables, ALTER, UPDATE, a DROP): the loader would have to learn them first.
 */
export function parseExport(sql: string): ParsedExport {
  const tables = new Map<string, ExportedTable>(), indexes: ExportedIndex[] = [], sequence: string[] = [];
  const pending: { table: string; statement: string }[] = [];
  for (const raw of splitStatements(sql)) {
    const statement = stripComments(raw);
    let match: RegExpExecArray | null;
    if (/^PRAGMA\s/i.test(statement)) continue;
    if ((match = new RegExp(`^CREATE\\s+(?:TEMP\\s+|TEMPORARY\\s+)?TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${NAME}`, "i").exec(statement))) {
      const name = unquote(match[1]);
      if (isInternalTable(name)) continue;
      const references = [...statement.matchAll(new RegExp(`REFERENCES\\s+${NAME}`, "gi"))].map(found => unquote(found[1])).filter(target => target !== name);
      tables.set(name, { name, create: statement, references: [...new Set(references)], inserts: [] });
    } else if ((match = new RegExp(`^CREATE\\s+(?:UNIQUE\\s+)?INDEX\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${NAME}\\s+ON\\s+${NAME}`, "i").exec(statement))) {
      if (!isInternalTable(unquote(match[2]))) indexes.push({ name: unquote(match[1]), table: unquote(match[2]), sql: statement });
    } else if (/^DELETE\s+FROM\s+sqlite_sequence\b/i.test(statement) || new RegExp(`^INSERT\\s+INTO\\s+("sqlite_sequence"|sqlite_sequence)\\b`, "i").test(statement)) {
      sequence.push(statement);
    } else if ((match = new RegExp(`^INSERT\\s+INTO\\s+${NAME}`, "i").exec(statement))) {
      pending.push({ table: unquote(match[1]), statement });
    } else {
      throw new Error(`The export has a statement the refresh cannot load (${statement.split(/\s+/).slice(0, 3).join(" ").toUpperCase()}). Teach scripts/staging-refresh.ts about it first.`);
    }
  }
  for (const { table, statement } of pending) {
    const found = tables.get(table);
    if (!found) { if (isInternalTable(table)) continue; throw new Error(`The export inserts into "${table}", which it never creates.`); }
    found.inserts.push(statement);
  }
  return { tables: [...tables.values()], indexes, sequence };
}

/**
 * Parents before children. Tables keep their given order except where a foreign key says otherwise, so the result is stable. A reference to a table that is not in the
 * list is ignored (SQLite allows it; nothing can be inserted into such a table anyway while foreign keys are on), and so is a table's reference to itself. Cycles throw.
 */
export function parentFirst(tables: { name: string; references: string[] }[]): string[] {
  const byName = new Map(tables.map(table => [table.name, table]));
  const done = new Set<string>(), visiting: string[] = [], order: string[] = [];
  const visit = (name: string) => {
    if (done.has(name)) return;
    if (visiting.includes(name)) throw new Error(`Tables reference each other in a cycle (${[...visiting.slice(visiting.indexOf(name)), name].join(" -> ")}); the refresh cannot order them.`);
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

export type RefreshPlan = {
  /** Staging's current tables, then the export's, dropped children first. */
  drop: string[];
  /** CREATE TABLE statements, parents first. */
  create: string[];
  /** The rows to insert per table, parents first. Excluded tables are listed with no statements. */
  data: { table: string; statements: string[] }[];
  /** sqlite_sequence statements (best effort), then the CREATE INDEX statements. */
  sequence: string[];
  indexes: string[];
  /** Rows expected in staging after the load, per table. */
  expected: Record<string, number>;
  indexNames: string[];
};

/** The whole load, decided: what to drop in staging, what to create, and what to insert in which order. `existing` is the staging database as it is now. */
export function planRefresh(parsed: ParsedExport, existing: { name: string; references: string[] }[], excluded: readonly string[] = EXCLUDED_TABLES): RefreshPlan {
  const exportedNames = new Set(parsed.tables.map(table => table.name));
  const loadOrder = parentFirst(parsed.tables);
  // Everything staging has now goes, children first. The export's definition of a table wins over staging's (it is the schema that comes back).
  const union = [...existing.filter(table => !exportedNames.has(table.name)), ...parsed.tables];
  const drop = parentFirst(union).reverse();
  const byName = new Map(parsed.tables.map(table => [table.name, table]));
  return {
    drop,
    create: loadOrder.map(name => byName.get(name)!.create),
    data: loadOrder.map(name => ({ table: name, statements: excluded.includes(name) ? [] : byName.get(name)!.inserts })),
    sequence: parsed.sequence,
    indexes: parsed.indexes.map(index => index.sql),
    expected: Object.fromEntries(parsed.tables.map(table => [table.name, excluded.includes(table.name) ? 0 : table.inserts.length])),
    indexNames: parsed.indexes.map(index => index.name).sort(),
  };
}

/** Statements grouped into files small enough for one `d1 execute --file` each. */
export function chunk(statements: string[], maxStatements = 400, maxBytes = 400_000): string[] {
  const files: string[] = [];
  let current: string[] = [], size = 0;
  for (const statement of statements) {
    if (current.length && (current.length >= maxStatements || size + statement.length > maxBytes)) { files.push(current.join("\n") + "\n"); current = []; size = 0; }
    current.push(statement);
    size += statement.length + 1;
  }
  if (current.length) files.push(current.join("\n") + "\n");
  return files;
}

/**
 * The row inserts of all tables, in load order, packed into as few files as the limits allow. A file keeps the order of its statements, so a parent's rows are
 * always loaded before its children's, within a file and from one file to the next. `tables` names the tables a file touches (for the step name).
 */
export function loadFiles(data: { table: string; statements: string[] }[], maxStatements = 400, maxBytes = 400_000): { text: string; tables: string[] }[] {
  const files: { text: string; tables: string[] }[] = [];
  let lines: string[] = [], tables: string[] = [], size = 0;
  const flush = () => { if (lines.length) files.push({ text: lines.join("\n") + "\n", tables }); lines = []; tables = []; size = 0; };
  for (const { table, statements } of data) for (const statement of statements) {
    if (lines.length && (lines.length >= maxStatements || size + statement.length > maxBytes)) flush();
    lines.push(statement);
    size += statement.length + 1;
    if (tables.at(-1) !== table) tables.push(table);
  }
  flush();
  return files;
}

export const dropStatements = (names: string[]) => names.map(name => `DROP TABLE IF EXISTS ${quoteIdentifier(name)};`);

/** A single SELECT that counts the rows of every table. */
export const countQuery = (names: string[]) => names.map(name => `SELECT ${"'" + name.replaceAll("'", "''") + "'"} AS t, COUNT(*) AS n FROM ${quoteIdentifier(name)}`).join(" UNION ALL ");

/** Where the receipts of a submission are kept: `submissions/<id>/<random>.<pdf|png|jpg|webp>` (src/server/onboarding.ts). */
export const RECEIPT_KEY = /^submissions\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.(pdf|png|jpg|webp)$/;

/** The receipt keys and content types in the `files_json` columns. A malformed column or key is counted, not echoed. */
export function receiptKeys(filesJson: (string | null | undefined)[]): { files: { key: string; type?: string }[]; unusable: number } {
  const seen = new Map<string, string | undefined>();
  let unusable = 0;
  for (const text of filesJson) {
    if (!text) continue;
    let list: unknown;
    try { list = JSON.parse(text); } catch { unusable++; continue; }
    if (!Array.isArray(list)) { unusable++; continue; }
    for (const item of list as { key?: unknown; type?: unknown }[]) {
      if (typeof item?.key === "string" && RECEIPT_KEY.test(item.key)) seen.set(item.key, typeof item.type === "string" && /^[\w.+-]+\/[\w.+-]+$/.test(item.type) ? item.type : undefined);
      else unusable++;
    }
  }
  return { files: [...seen].map(([key, type]) => ({ key, type })), unusable };
}

export type Side = { database_name: string; database_id: string; bucket: string };

const refuse = (why: string): never => { throw new Error(`Refusing to run: ${why}. staging:refresh only ever writes to staging.`); };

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
