// Foreign-key-ordered cleanup SQL for all e738verify-* throwaway records.
import { LAUNCH_KEY, NAME_MARK, PREFIX, accountId, contactId, submissionId } from "./lib.mjs";

export const ACCOUNT_SLOTS = [
  "closer", "other-closer", "disabled-closer", "admin", "guardian",
  "p-ac1", "p-ac2", "p-ac3", "p-ac4-proof", "p-ac4-unrej", "p-ac4-paid", "p-ac4-cardreq", "p-ac4-cardlink", "p-ac4-expired", "p-ac6", "p-ac7-disabled", "p-ac7-missing",
];

export const SUBMISSION_SLOTS = [
  "ac1", "ac2", "ac3", "ac4-proof", "ac4-unrej", "ac4-paid", "ac4-cardreq", "ac4-cardlink", "ac4-expired", "ac6", "ac7-disabled", "ac7-missing",
];

export const ACCOUNTS_SQL = `SELECT id FROM account WHERE id LIKE '${PREFIX}-%' OR email LIKE '%${PREFIX}%' OR id IN (SELECT parent_account_id FROM parent_links WHERE player_account_id LIKE '${PREFIX}-%')`;
export const SUBMISSIONS_SQL = `SELECT id, ghl_contact_id FROM onboarding_submissions WHERE player_email LIKE '%${PREFIX}%' OR id LIKE '${PREFIX}-%'`;
export const CLEANUP_COLUMNS_SQL = "SELECT m.name t, p.name c FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%' AND m.name NOT LIKE '_cf_%' AND (p.name LIKE '%id' OR p.name LIKE '%_by' OR p.name LIKE '%key')";
export const FOREIGN_KEYS_SQL = "SELECT m.name t, f.\"from\" c, f.\"table\" r, f.\"to\" rc FROM sqlite_master m JOIN pragma_foreign_key_list(m.name) f WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%' AND m.name NOT LIKE '_cf_%'";

export function cleanupTargets(foundAccounts = [], foundSubs = []) {
  const safeId = id => /^[A-Za-z0-9-]{1,64}$/.test(id);
  const accounts = [...new Set([...ACCOUNT_SLOTS.map(accountId), ...foundAccounts.filter(safeId)])];
  const submissions = [...new Set([...SUBMISSION_SLOTS.map(submissionId), ...foundSubs.filter(safeId)])];
  const contacts = [...new Set([...SUBMISSION_SLOTS.map(contactId), ...foundSubs.filter(id => id.startsWith(`skipped-${PREFIX}-`) && safeId(id))])];
  return { accounts, submissions, contacts };
}

const ID_COLUMN = /(id|_by)$/i;
const KEY_COLUMN = /key$/i;
const list = ids => ids.map(id => `'${id.replace(/'/g, "''")}'`).join(",");
const safe = name => /^[A-Za-z0-9_]+$/.test(name);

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
  tables.sort((a, b) => (a === "account") - (b === "account") || depth(b) - depth(a) || a.localeCompare(b));
  return tables.map(table => `DELETE FROM "${table}" WHERE ${condition(table)}`);
}

const addOwn = (own, table, condition) => own.set(table, [...(own.get(table) ?? []), condition]);

export function cleanupSql(columns, targets, fks = [], { restoreLaunchKey = null, dropLaunchKey = false } = {}) {
  const ids = [...targets.accounts, ...targets.submissions, ...targets.contacts];
  const own = new Map();
  const holds = (column, values) => `EXISTS (SELECT 1 FROM (VALUES ${values.map(value => `('${value.replace(/'/g, "''")}')`).join(",")}) WHERE ${column} LIKE '%' || column1 || '%')`;
  for (const { t, c } of columns) {
    if (!safe(t) || !safe(c) || t === "account") continue;
    if (ID_COLUMN.test(c)) addOwn(own, t, `"${c}" IN (${list(ids)})`);
    else if (KEY_COLUMN.test(c)) addOwn(own, t, holds(`"${c}"`, ids));
  }
  addOwn(own, "notifications", holds("href", ids));
  addOwn(own, "notifications", `title LIKE '%${NAME_MARK.replace(/'/g, "''")}%'`);
  addOwn(own, "player_contacts", `email LIKE '%${PREFIX}%'`);
  addOwn(own, "audit_events", `metadata_json LIKE '%${PREFIX}%'`);
  own.set("account", [`id IN (${list(targets.accounts)})`]);
  const statements = orderedDeletes(fks, own);
  if (restoreLaunchKey) {
    const q = v => `'${String(v).replace(/'/g, "''")}'`;
    statements.push(`INSERT INTO scheduled_sends(key, sent_at, completed_at) VALUES (${q(LAUNCH_KEY)}, ${q(restoreLaunchKey)}, ${q(restoreLaunchKey)}) ON CONFLICT(key) DO UPDATE SET sent_at = excluded.sent_at, completed_at = excluded.completed_at`);
  } else if (dropLaunchKey) {
    statements.push(`DELETE FROM scheduled_sends WHERE key = '${LAUNCH_KEY}'`);
  }
  return `${statements.join(";\n")};\n`;
}
