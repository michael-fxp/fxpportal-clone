/**
 * Deterministic staging teardown of the capture (issue #682, AC 7). It removes what ONE run created and nothing else: the registration, its plan, letters, proofs, CV, video and
 * Airwallex rows, the opportunity request, the throwaway player account, and the R2 objects under those ids. The staff accounts and every row that existed before the run stay.
 *
 * How it stays exact:
 * - the targets are ids the run itself wrote to its state file (submission, contact, plan, deposits, events, the throwaway player account, the opportunity), never a pattern over other data;
 * - the lead's GHL contact ID is not a target, so no row is deleted for it; after the teardown the capture checks that no table names it except the ones that already did before
 *   the run (`protectedTables`, found before the first mutation);
 * - the public CV photo (`cv-photos/<uuid>.<ext>`) is an exact key the capture read before the rows went (`objects`);
 * - the SQL is built from the database's own schema (every id-like column and every foreign key), children first, as .agent/skills/fxp-epic-657-verify/cleanup.mjs does.
 * Staging only: the database is portal-db-staging with `--env staging`, the bucket is portal-files-staging.
 */

export const STAGING_DB = "portal-db-staging";
export const STAGING_BUCKET = "portal-files-staging";
/** An id the teardown may match: id characters only, and at least 16 of them, because key columns and `notifications.href` match it as a substring (UUIDs, GHL contact ids, `skipped-…`). */
export const SAFE_ID = /^[A-Za-z0-9_-]{16,64}$/;
const ID_COLUMN = /(id|_by)$/i, KEY_COLUMN = /key$/i; // case-blind, as the LIKE that picks them (`credential.userId`)
const safe = name => /^[A-Za-z0-9_]+$/.test(name);
const list = ids => ids.map(id => `'${String(id).replace(/'/g, "''")}'`).join(",");

/** Every id-like (`...id`, `..._by`) and key column of every table. */
export const COLUMNS_SQL = "SELECT m.name t, p.name c FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%' AND m.name NOT LIKE '_cf_%' AND (p.name LIKE '%id' OR p.name LIKE '%_by' OR p.name LIKE '%key')";
/** Every foreign key: child table and column, parent table and column. */
export const FOREIGN_KEYS_SQL = "SELECT m.name t, f.\"from\" c, f.\"table\" r, f.\"to\" rc FROM sqlite_master m JOIN pragma_foreign_key_list(m.name) f WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%' AND m.name NOT LIKE '_cf_%'";

/** An exact R2 key of the run outside its folders: the public CV photo (#695). */
export const PHOTO_KEY = /^cv-photos\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$/i;
/** The ids a run owns, from its state: only ids that look like ids are kept (the capture refuses a state that holds any other). `objects`: exact R2 keys (PHOTO_KEY only). */
export function targetsOf({ submissions = [], contacts = [], accounts = [], extra = [], objects = [] }) {
  const clean = ids => [...new Set(ids.filter(id => typeof id === "string" && SAFE_ID.test(id)))];
  return { submissions: clean(submissions), contacts: clean(contacts), accounts: clean(accounts), extra: clean(extra), objects: [...new Set(objects.filter(key => typeof key === "string" && PHOTO_KEY.test(key)))] };
}

/**
 * Which tables already hold a row that names one of `ids` in an id-like column (read BEFORE the run creates anything): for the real lead's contact ID these are the tables teardown must not touch.
 * `columns`: rows of COLUMNS_SQL. Answers one SELECT for each table (all its id-like columns, joined by OR) for the caller to run; the tables with a count above 0 are the ones that hold a row.
 */
export const preexistingQueries = (columns, ids) => {
  const byTable = new Map();
  for (const { t, c } of columns) if (safe(t) && safe(c) && t !== "account" && ID_COLUMN.test(c) && ids.length) byTable.set(t, [...(byTable.get(t) ?? []), c]);
  return [...byTable].map(([table, cols]) => ({ table, sql: `SELECT count(*) AS n FROM "${table}" WHERE ${cols.map(c => `"${c}" IN (${list(ids)})`).join(" OR ")}` }));
};

/** DELETE statements for the rows `own` names (table -> conditions) and for every row that points at one of them by a foreign key, children first. */
function orderedDeletes(fks, own, keep = new Set(["d1_migrations"])) {
  const edges = fks.filter(fk => fk.t !== fk.r && [fk.t, fk.c, fk.r, fk.rc].every(safe));
  const conditions = new Map();
  const condition = (table, path = []) => {
    if (conditions.has(table)) return conditions.get(table);
    if (path.includes(table)) return null;
    const parts = [...(own.get(table) ?? [])];
    for (const fk of edges.filter(edge => edge.t === table)) {
      const parent = condition(fk.r, [...path, table]);
      if (parent) parts.push(`"${fk.c}" IN (SELECT "${fk.rc}" FROM "${fk.r}" WHERE ${parent})`);
    }
    const result = parts.length ? parts.join(" OR ") : null;
    conditions.set(table, result);
    return result;
  };
  const depth = (table, path = []) => path.includes(table) ? 0 : Math.max(0, ...edges.filter(edge => edge.t === table).map(edge => 1 + depth(edge.r, [...path, table])));
  const tables = [...new Set([...own.keys(), ...edges.map(edge => edge.t), ...edges.map(edge => edge.r)])].filter(table => safe(table) && !keep.has(table) && condition(table));
  // Deepest first; the account rows last of all, since everything else may point at them.
  tables.sort((a, b) => (a === "account") - (b === "account") || depth(b) - depth(a) || a.localeCompare(b));
  return tables.map(table => `DELETE FROM "${table}" WHERE ${condition(table)}`);
}
const addOwn = (own, table, condition) => own.set(table, [...(own.get(table) ?? []), condition]);

/**
 * The teardown SQL, one statement per line. `columns`/`fks`: rows of COLUMNS_SQL and FOREIGN_KEYS_SQL. `targets`: `targetsOf(...)`. Every target is an id the run made, so a row naming
 * one is the run's in any table.
 */
export function cleanupSql(columns, fks, targets) {
  const ids = [...targets.submissions, ...targets.contacts, ...targets.accounts, ...targets.extra], own = new Map();
  if (!ids.length) throw new Error("no targets: nothing to tear down");
  // One term for any number of ids: SQLite refuses an expression deeper than 100, and a chain of OR (one LIKE for each id) is that deep.
  const holds = (column, values) => `EXISTS (SELECT 1 FROM (VALUES ${values.map(value => `('${String(value).replace(/'/g, "''")}')`).join(",")}) WHERE ${column} LIKE '%' || column1 || '%')`;
  for (const { t, c } of columns) {
    if (!safe(t) || !safe(c) || t === "account") continue;
    if (ID_COLUMN.test(c)) addOwn(own, t, `"${c}" IN (${list(ids)})`);
    else if (KEY_COLUMN.test(c)) addOwn(own, t, holds(`"${c}"`, ids));
  }
  addOwn(own, "notifications", holds("href", ids));
  addOwn(own, "audit_events", holds("metadata_json", [...targets.submissions, ...targets.contacts]));
  if (targets.accounts.length) own.set("account", [`id IN (${list(targets.accounts)})`]);
  return orderedDeletes(fks, own).join(";\n") + ";\n";
}

/** The R2 folders of the run's ids (as `personalPrefixes` in apps/portal/src/server/privacy.ts, plus the proofs under `plans/` and the receipts under `submissions/`). */
export function r2Prefixes(targets) {
  const safeId = value => /^[A-Za-z0-9-]{8,64}$/.test(value);
  return [
    ...targets.contacts.filter(safeId).flatMap(id => [`cv/${id}/`, `cv-upload/${id}/`, `cv-redacted/${id}/`, `cvs/${id}/`, `videos/${id}/`]),
    ...targets.submissions.filter(safeId).flatMap(id => [`submissions/${id}/`, `letters/${id}/`, `plans/${id}/`, `invoices/${id}/`, `cv-answers/${id}/`]),
    ...(targets.objects ?? []),
  ];
}

/**
 * The whole teardown. `io`: { read(sql) -> rows, write(sql), r2Clear(prefixes) -> count }. Answers a summary with counts only.
 */
export async function teardown(io, targets) {
  const columns = io.read(COLUMNS_SQL), fks = io.read(FOREIGN_KEYS_SQL);
  const sql = cleanupSql(columns, fks, targets);
  io.write(sql);
  const objects = await io.r2Clear(r2Prefixes(targets));
  return { statements: sql.split(";\n").filter(Boolean).length, r2Objects: objects };
}
