// Cleanup SQL for the throwaway data: every row whose id-like column holds a test id, the rows that point at them (foreign keys, children first) and the accounts last.
// The same method as fxp-guardian-messaging-verify: a remote `wrangler d1 execute --file` does not defer foreign keys, so a parent deleted before its children fails the whole file.
import { PREFIX, contactId, submissionId } from "./lib.mjs";

export const SLOT_NAMES = ["admin", "closer", "staff", "ann", "gus", "dee", "await", "proof", "uma", "una", "pat", "quin", "cva", "cvb", "cvc", "cvn", "cvl"];
export const PARTNER_IDS = [1, 2, 3].map(number => `${PREFIX}-pt-${number}`);

/** The ids of the test data. `accountIds` also holds the accounts a check made (a parent invited by Invite parent has a random id): the caller reads them by `ACCOUNTS_SQL`. */
export function cleanupTargets(accountIds = [], extraIds = []) {
  const found = accountIds.filter(id => /^[A-Za-z0-9-]{1,64}$/.test(id));
  extraIds = extraIds.filter(id => /^[A-Za-z0-9-]{1,64}$/.test(id));
  const slots = SLOT_NAMES;
  return {
    accounts: [...new Set([...slots.map(slot => `${PREFIX}-${slot}`), ...found])],
    names: slots.map(slot => `E657 Verify ${slot[0].toUpperCase()}${slot.slice(1)}`),
    submissions: [...slots.map(submissionId), ...["ann", "dee", "cva", "cvb", "cvc", "cvl"].map(slot => `${PREFIX}-cvsub-${slot}`)],
    contacts: slots.map(contactId),
    extra: [...PARTNER_IDS, `${PREFIX}-pl`, `${PREFIX}-pr-one`, `${PREFIX}-pr-two`, ...extraIds],
  };
}
/** Accounts that belong to the run: by prefix, by the email a check typed, and the parents linked to a test player. */
/** Registrations the closer's save made (random ids, the test player's email): their ids and contact ids join the targets. */
export const SUBMISSIONS_SQL = `SELECT id, ghl_contact_id FROM onboarding_submissions WHERE player_email LIKE '%${PREFIX}%' OR id LIKE '${PREFIX}-%'`;
export const ACCOUNTS_SQL = `SELECT id FROM account WHERE id LIKE '${PREFIX}-%' OR email LIKE '%${PREFIX}%' OR id IN (SELECT parent_account_id FROM parent_links WHERE player_account_id LIKE '${PREFIX}-%')`;

const ID_COLUMN = /(id|_by)$/i, KEY_COLUMN = /key$/i; // case-blind, as the LIKE that picked them (`credential.userId`)
const list = ids => ids.map(id => `'${id.replace(/'/g, "''")}'`).join(",");
const safe = name => /^[A-Za-z0-9_]+$/.test(name);

/** DELETE statements for the rows `own` names (table -> SQL conditions) and for every row that points at one of them by a foreign key, children first. */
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

/** `columns`: [{ t, c }] (CLEANUP_COLUMNS_SQL), `fks`: FOREIGN_KEYS_SQL's rows. The R2 files are verify.mjs's (`r2Prefixes`). */
export function cleanupSql(columns, targets, fks = []) {
  const ids = [...targets.accounts, ...targets.submissions, ...targets.contacts, ...(targets.extra ?? [])], own = new Map();
  // One term for any number of ids: SQLite refuses an expression deeper than 100, and a chain of OR (one LIKE for each id) is that deep.
  const holds = (column, values) => `EXISTS (SELECT 1 FROM (VALUES ${values.map(value => `('${value.replace(/'/g, "''")}')`).join(",")}) WHERE ${column} LIKE '%' || column1 || '%')`;
  for (const { t, c } of columns) {
    if (!safe(t) || !safe(c) || t === "account") continue;
    if (ID_COLUMN.test(c)) addOwn(own, t, `"${c}" IN (${list(ids)})`);
    else if (KEY_COLUMN.test(c)) addOwn(own, t, holds(`"${c}"`, ids));
  }
  addOwn(own, "notifications", holds("href", ids));
  if ((targets.names ?? []).length) addOwn(own, "notifications", holds("title", targets.names));
  // The test accounts' email (a plan's payer, a partner login): rows that carry it as text.
  addOwn(own, "player_contacts", `email LIKE '%${PREFIX}%'`);
  // On staging the actor and the affected user of an Edit player save (`player.edited`) is the seed admin, who is never deleted; only the metadata holds the test contact id. Without this the rows of
  // an earlier run stay and the next run counts them (#659 AC4).
  addOwn(own, "audit_events", `metadata_json LIKE '%${PREFIX}%'`);
  own.set("account", [`id IN (${list(targets.accounts)})`]);
  return `${orderedDeletes(fks, own).join(";\n")};\n`;
}

/** The columns cleanup reads: id-like (`...id`, `..._by`) and key columns of every table. */
export const CLEANUP_COLUMNS_SQL = "SELECT m.name t, p.name c FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%' AND m.name NOT LIKE '_cf_%' AND (p.name LIKE '%id' OR p.name LIKE '%_by' OR p.name LIKE '%key')";
/** Every foreign key: child table and column, parent table and column. */
export const FOREIGN_KEYS_SQL = "SELECT m.name t, f.\"from\" c, f.\"table\" r, f.\"to\" rc FROM sqlite_master m JOIN pragma_foreign_key_list(m.name) f WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%' AND m.name NOT LIKE '_cf_%'";

/** The R2 folders of the test data (as `personalPrefixes` in src/server/privacy.ts, plus the proofs under `plans/`). Every key under them holds a test id. */
export function r2Prefixes(targets) {
  const safeId = value => /^[A-Za-z0-9-]{8,64}$/.test(value);
  return [
    ...targets.contacts.filter(safeId).flatMap(id => [`cv/${id}/`, `cv-upload/${id}/`, `cv-redacted/${id}/`, `cvs/${id}/`, `videos/${id}/`]),
    ...targets.submissions.filter(safeId).flatMap(id => [`submissions/${id}/`, `letters/${id}/`, `plans/${id}/`, `invoices/${id}/`, `cv-answers/${id}/`]),
  ];
}
