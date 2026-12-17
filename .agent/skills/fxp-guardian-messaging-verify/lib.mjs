// Pure parts of verify.mjs: the staging guard, the check catalog, the gate that decides whether a check may run, the verdict and the report. selftest.mjs tests them.

export const STAGING_URL = "https://portal-staging.futxperform1.workers.dev";
export const STAGING_DB = "portal-db-staging";
export const PREFIX = "e606verify";
export const GUARDIAN = { email: `delivered+${PREFIX}-guardian@resend.dev`, name: "E606 Verify Guardian" };

/** Why the arguments must not run, or null. Anything that names production, another database or another origin is refused before any work. */
export function refusal(args) {
  if (args.some(arg => /production|portal-db-(?!staging)|portal\.futxperform\.com/i.test(arg))) return "an argument names production.";
  for (const arg of args) {
    if (!/^https?:\/\//i.test(arg)) continue;
    let origin;
    try { origin = new URL(arg).origin; } catch { return `${arg} is not a URL.`; }
    if (origin !== STAGING_URL) return `only ${STAGING_URL} is allowed.`;
  }
  const env = args.indexOf("--env");
  if (env >= 0 && args[env + 1] !== "staging") return "only --env staging is allowed.";
  return null;
}

/** Statements allowed without --yes. One statement, SELECT, WITH or PRAGMA only. */
export const isReadOnlySql = sql => /^\s*(SELECT|WITH|PRAGMA)\b/i.test(sql) && !/;\s*\S/.test(sql) && !/\b(INSERT|UPDATE|DELETE|REPLACE|DROP|ALTER|CREATE|ATTACH)\b/i.test(sql.replace(/'[^']*'/g, "''"));

export function parseArgs(argv) {
  const value = name => { const at = argv.indexOf(name); return at >= 0 ? argv[at + 1] : undefined; };
  const known = new Set(["--yes", "--out", "--staff-email-file", "--staff-password-file", "--only", "--headed"]);
  const command = argv[0] && !argv[0].startsWith("--") ? argv[0] : "run";
  const unknown = argv.filter((arg, index) => arg.startsWith("--") && !known.has(arg) && !(index > 0 && ["--out", "--staff-email-file", "--staff-password-file", "--only"].includes(argv[index - 1])));
  return {
    command, unknown, yes: argv.includes("--yes"), headed: argv.includes("--headed"), out: value("--out"),
    staffEmailFile: value("--staff-email-file"), staffPasswordFile: value("--staff-password-file"),
    only: value("--only") ? new Set(value("--only").split(",").map(item => item.trim())) : null,
  };
}

/**
 * Every row the report can hold. `phase`: `read` runs on every call and writes nothing; `staff-read` signs staff in and reads (no test data); `scenario` writes test data and needs
 * --yes and staff credentials. `needs`: the issues that must be deployed on staging for the row to run.
 */
export const CHECKS = [
  { id: "smoke", issue: "harness", ac: "-", phase: "read", rule: "Playwright reaches staging /login" },
  { id: "refuse-production", issue: "harness", ac: "-", phase: "read", rule: "The script refuses a production URL before it does anything" },
  { id: "deployed-605", issue: "605", ac: "-", phase: "read", rule: "#605 is on staging: /api/parent/active-child answers and migration 0120 is applied" },
  { id: "deployed-604", issue: "604", ac: "-", phase: "read", rule: "#604 is on staging: migration 0121 (messages.sender_role, guardian_reads) is applied" },
  { id: "deployed-438", issue: "438", ac: "-", phase: "read", rule: "#438 is on staging: migration 0122 (messages.context) is applied" },
  { id: "604-ac5", issue: "604", ac: "AC5", needs: ["604"], phase: "staff-read", rule: "Messages from before #604 (no sender_role) read as Player for staff" },
  { id: "fixtures", issue: "harness", ac: "-", needs: [], phase: "scenario", rule: "Test players e606verify-alex, -blair (funds received), -casey (payment gate) and -dana (Terms and payment open, made again each run) exist with a fresh password" },
  { id: "guardian", issue: "harness", ac: "-", needs: ["605"], phase: "scenario", rule: "Staff Invite parent links the e606verify guardian to Alex; a new guardian sets a password from its link" },
  { id: "605-ac1", issue: "605", ac: "AC1", needs: ["605"], phase: "scenario", rule: "One child: /parent opens /player/home with \"Acting as Guardian for E606 Verify Alex\"" },
  { id: "605-ac2", issue: "605", ac: "AC2", needs: ["605"], phase: "scenario", rule: "Two children: /parent shows the picker; the choice sets an HttpOnly cookie; the switcher changes child across pages" },
  // #605 AC4 (each action succeeds for the child) with AC5 (the stored actor is the guardian, the target is the child): one row per action.
  { id: "605-ac4-message", issue: "605", ac: "AC4, AC5", needs: ["605"], phase: "scenario", rule: "Guardian sends a 1:1 team message for Alex: stored in Alex's thread, sender the guardian, seen by Alex" },
  { id: "605-ac4-checkin", issue: "605", ac: "AC4, AC5", needs: ["605"], phase: "scenario", rule: "Guardian answers Alex's check-in: Alex's check-in answered, event actor the guardian" },
  { id: "605-ac4-cv", issue: "605", ac: "AC4, AC5", needs: ["605"], phase: "scenario", rule: "Guardian uploads and edits Alex's CV: Create CV, PDF upload, photo, answers, Send to team; CV events by the guardian on Alex's CV" },
  { id: "605-ac4-cv-approve", issue: "605", ac: "AC4, AC5", needs: ["605"], phase: "scenario", rule: "Guardian approves the CV PDF staff sent to Alex: Alex's CV approved, event actor the guardian" },
  { id: "605-ac4-footage", issue: "605", ac: "AC4, AC5", needs: ["605"], phase: "scenario", rule: "Guardian uploads highlight footage for Alex (2 photos, 1 clip) and sends it: Alex's video, events by the guardian" },
  { id: "605-ac4-video-approve", issue: "605", ac: "AC4, AC5", needs: ["605"], phase: "scenario", rule: "Guardian approves Alex's edited video: Alex's video done, event actor the guardian" },
  { id: "605-ac4-opportunity", issue: "605", ac: "AC4, AC5", needs: ["605"], phase: "scenario", rule: "Guardian requests a live staging opportunity for Alex, then declines the club's response: Alex's request, requested and answered by the guardian" },
  { id: "605-ac4-payment", issue: "605", ac: "AC4, AC5", needs: ["605"], phase: "scenario", rule: "Guardian sends Dana's proof of payment with the Terms tick: Dana's plan in Proof uploaded, proof and Terms by the guardian" },
  { id: "604-ac2", issue: "604", ac: "AC2", needs: ["605", "604"], phase: "scenario", rule: "Guardian message: staff thread shows the guardian name with the Guardian badge, and staff get a bell notice" },
  { id: "604-ac3", issue: "604", ac: "AC3", needs: ["605", "604"], phase: "scenario", rule: "Player message shows the Player badge; staff message shows no badge" },
  { id: "604-ac4", issue: "604", ac: "AC4", needs: ["605", "604"], phase: "scenario", rule: "Inbox row badge follows the newest message: Guardian, Player, none for staff" },
  { id: "605-ac5", issue: "605", ac: "AC5", needs: ["605"], phase: "scenario", rule: "Admin activity log names the guardian as \"E606 Verify Guardian (Guardian)\"" },
  { id: "605-ac7", issue: "605", ac: "AC7", needs: ["605", "604"], phase: "scenario", rule: "Unread messages and bell notices are separate for the guardian and the player" },
  { id: "604-ac6", issue: "604", ac: "AC6", needs: ["605", "604"], phase: "scenario", rule: "Staff reply: guardian and player each have unread; reading as one does not clear the other" },
  { id: "605-ac6", issue: "605", ac: "AC6", needs: ["605"], phase: "scenario", rule: "Group chats and privacy are refused (403) and hidden for a guardian; the guardian keeps own settings and Sign out" },
  { id: "605-stale-tab", issue: "605", ac: "AC2 (review)", needs: ["605"], phase: "scenario", rule: "A write whose x-fxp-child names another child than the cookie is refused with 409 and stores nothing" },
  { id: "605-ac3", issue: "605", ac: "AC3", needs: ["605"], phase: "scenario", rule: "Unlinked child: 404 on active-child, 403 on its API; no child left: /parent shows the empty state with Sign out" },
  { id: "604-ac7", issue: "604", ac: "AC7", needs: ["605", "604"], phase: "scenario", rule: "After unlink the guardian's earlier message still shows the Guardian badge to staff" },
  { id: "438-trouble", issue: "438", ac: "Stories 1-2", needs: ["438"], phase: "scenario", rule: "support_messaging on: the gated payment screen's trouble panel offers \"Message the team\" to the team thread" },
  { id: "438-gated-thread", issue: "438", ac: "Stories 3-6, 9", needs: ["438"], phase: "scenario", rule: "Gated player reaches only the team thread: prefilled line, \"Back to payment\", sends; groups and other pages stay held" },
  { id: "438-sent-from", issue: "438", ac: "Story 19", needs: ["438"], phase: "scenario", rule: "Staff thread shows \"Sent from: payment screen\" on that message" },
  { id: "438-payment-pending", issue: "438", ac: "Story 18", needs: ["438"], phase: "scenario", rule: "Staff inbox row of the gated player has the \"Payment pending\" tag" },
  { id: "438-setting-off", issue: "438", ac: "Story 23", needs: ["438"], phase: "scenario", rule: "support_messaging off: email link in the trouble panel, team thread held by the gate" },
  { id: "setting-restored", issue: "harness", ac: "-", needs: ["438"], phase: "scenario", rule: "support_messaging is back to its value from before the run" },
];

/**
 * Whether a check may run, or the row it gets instead. `deployed` maps an issue to `{ ok: true|false|null, detail }` (null: could not tell). Never answers PASS: only a run does.
 * A needed issue not deployed is a FAIL (staging lacks the behaviour), and a SKIP for a harness step. Unknown deployment, missing staff credentials and, for a scenario, missing --yes are SKIP.
 */
export function gate(check, env) {
  if (check.phase === "read") return null;
  for (const issue of check.needs) {
    const state = env.deployed[issue];
    // A harness row is a step, not a behaviour: it is SKIP when its issue is missing, and the issue's own rows carry the FAIL.
    if (state?.ok === false) return { result: check.issue === "harness" ? "SKIP" : "FAIL", detail: `#${issue} is not deployed on staging (${state.detail})` };
    if (!state || state.ok !== true) return { result: "SKIP", detail: `cannot tell whether #${issue} is deployed${state?.detail ? ` (${state.detail})` : ""}` };
  }
  if (!env.staff) return { result: "SKIP", detail: "needs --staff-email-file and --staff-password-file (an admin)" };
  if (check.phase === "scenario" && !env.yes) return { result: "SKIP", detail: "writes test data on staging: rerun with --yes" };
  return null;
}

export const verdictOf = rows => rows.some(row => row.result === "FAIL") ? "FAIL" : rows.some(row => row.result === "SKIP") ? "INCOMPLETE" : "PASS";
export const exitCodeOf = verdict => ({ PASS: 0, FAIL: 1, INCOMPLETE: 2 })[verdict] ?? 3;

const cell = value => String(value ?? "").replace(/\|/g, "/").replace(/\s*\n\s*/g, " ");
export function markdown(title, rows, { shotsBase = "" } = {}) {
  const lines = [`### ${title}`, "", "| Issue | AC | Check | Result | Detail | Evidence |", "|---|---|---|---|---|---|"];
  for (const row of rows) {
    const shots = (row.shots ?? []).map(path => `[${path.split("/").pop()}](${shotsBase}${path.split("/").pop()})`).join(" ");
    lines.push(`| ${row.issue === "harness" ? "-" : `#${row.issue}`} | ${cell(row.ac)} | ${cell(row.rule)} | ${row.result} | ${cell(row.detail)} | ${shots} |`);
  }
  const counts = ["PASS", "FAIL", "SKIP"].map(result => `${rows.filter(row => row.result === result).length} ${result}`).join(", ");
  lines.push("", `Verdict: **${verdictOf(rows)}** (${counts})`);
  return lines.join("\n");
}

/** One check's outcome from the parts it found: every part must hold for PASS; a part that could not be seen is a SKIP unless another part failed. */
export function combine(parts) {
  const failed = parts.filter(part => part.ok === false), unknown = parts.filter(part => part.ok === null || part.ok === undefined);
  const detail = parts.map(part => `${part.label}: ${part.ok === true ? "yes" : part.ok === false ? "no" : "not seen"}${part.note ? ` (${part.note})` : ""}`).join("; ");
  return { result: failed.length ? "FAIL" : unknown.length ? "SKIP" : "PASS", detail };
}

export const SLOT_NAMES = ["alex", "blair", "casey", "dana"];

/** The account ids, submission ids and contact ids of the test data, for cleanup. The guardian's id is random (made by Invite parent), so the caller passes it. `slots` narrows it (dana's reset). */
export function cleanupTargets(guardianIds, slots = SLOT_NAMES) {
  const ids = guardianIds.filter(id => /^[A-Za-z0-9-]{1,64}$/.test(id));
  return {
    accounts: [...slots.map(slot => `${PREFIX}-${slot}`), ...ids],
    /** The names in notice titles ("New message from E606 Verify Guardian, guardian of E606 Verify Alex"). */
    names: [...slots.map(slot => `E606 Verify ${slot[0].toUpperCase()}${slot.slice(1)}`), ...(ids.length ? [GUARDIAN.name] : [])],
    submissions: slots.map(slot => `${PREFIX}-sub-${slot}`),
    contacts: slots.map(slot => `skipped-${PREFIX}-${slot}`),
  };
}

const ID_COLUMN = /(id|_by)$/i, KEY_COLUMN = /key$/i; // case-blind, as the LIKE that picked them (`credential.userId`)
const list = ids => ids.map(id => `'${id.replace(/'/g, "''")}'`).join(",");
const safe = name => /^[A-Za-z0-9_]+$/.test(name);

/**
 * DELETE statements for the rows `own` names (table -> SQL conditions) and for every row that points at one of them by a foreign key, children first.
 * D1 runs a remote `--file` without deferred foreign keys, so a parent deleted before its children fails the whole file: the order is the check.
 * A child's condition takes its parent's (`col IN (SELECT key FROM parent WHERE ...)`), so a row that points at test data only through another row (a video's events, a request's club
 * response, a guardian's read mark on a test notice) goes too. `fks` is [{ t, c, r, rc }] (child table and column, parent table and column).
 */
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
 * Cleanup SQL: every row whose id-like column holds a test id or whose key column names one (an R2 key `videos/skipped-e606verify-alex/...`, a send key), the notices that name the
 * targets, the rows that point at any of them, and the accounts last. `columns` is [{ t, c }] (CLEANUP_COLUMNS_SQL), `fks` is FOREIGN_KEYS_SQL's rows. The R2 files are verify.mjs's (`r2Prefixes`).
 */
export function cleanupSql(columns, targets, fks = []) {
  const ids = [...targets.accounts, ...targets.submissions, ...targets.contacts], own = new Map();
  for (const { t, c } of columns) {
    if (!safe(t) || !safe(c) || t === "account") continue;
    if (ID_COLUMN.test(c)) addOwn(own, t, `"${c}" IN (${list(ids)})`);
    else if (KEY_COLUMN.test(c)) for (const id of ids) addOwn(own, t, `"${c}" LIKE '%${id}%'`);
  }
  // Notices that name the targets only (a staff bell notice links /messages/<test id> or names the player): a narrower reset (dana) keeps the other test players' notices.
  for (const id of ids) addOwn(own, "notifications", `href LIKE '%${id}%'`);
  for (const name of targets.names ?? []) addOwn(own, "notifications", `title LIKE '%${name.replace(/'/g, "''")}%'`);
  own.set("account", [`id IN (${list(targets.accounts)})`]);
  return `${orderedDeletes(fks, own).join(";\n")};\n`;
}

/** The columns cleanup reads: id-like (`...id`, `..._by`) and key columns of every table. */
export const CLEANUP_COLUMNS_SQL = "SELECT m.name t, p.name c FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%' AND m.name NOT LIKE '_cf_%' AND (p.name LIKE '%id' OR p.name LIKE '%_by' OR p.name LIKE '%key')";
/** Every foreign key: child table and column, parent table and column. */
export const FOREIGN_KEYS_SQL = "SELECT m.name t, f.\"from\" c, f.\"table\" r, f.\"to\" rc FROM sqlite_master m JOIN pragma_foreign_key_list(m.name) f WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%' AND m.name NOT LIKE '_cf_%'";

/**
 * Before #605 AC4 runs again for Alex: the CV, the video and the opportunity requests a run made, so each action starts from the state it needs (no CV, no video, no request).
 * Only Alex's own rows (by contact or account) and the rows that point at them.
 */
export function actionResetSql(columns, fks = [], slot = "alex") {
  const contact = `skipped-${PREFIX}-${slot}`, account = `${PREFIX}-${slot}`, own = new Map(), has = table => columns.some(column => column.t === table);
  for (const table of ["player_cv_events", "player_cv_answers", "player_cv_versions", "player_cv_imports", "player_cv_update_requests", "cv_partner_copies", "cv_partner_rejected_copies", "cv_generator_tokens", "player_cvs"].filter(has)) own.set(table, [`contact_id = '${contact}'`]);
  if (has("player_videos")) own.set("player_videos", [`ghl_contact_id = '${contact}'`]);
  for (const table of ["opportunity_requests", "opportunity_request_pauses", "player_filming_guide"].filter(has)) own.set(table, [`account_id = '${account}'`]);
  if (has("deleted_file_keys")) own.set("deleted_file_keys", [`file_key LIKE '%${contact}%'`]);
  // Only the children of these tables follow; a parent (the account, the contact) never does.
  const reach = new Set(own.keys());
  for (let grew = true; grew;) { grew = false; for (const fk of fks) if (reach.has(fk.r) && !reach.has(fk.t)) { reach.add(fk.t); grew = true; } }
  return `${orderedDeletes(fks.filter(fk => reach.has(fk.t) && reach.has(fk.r)), own).join(";\n")};\n`;
}

/** The R2 folders of the test data in the staging bucket (as `personalPrefixes` in src/server/privacy.ts, plus the proofs under `plans/`). Every key under them holds a test id. */
export function r2Prefixes(targets) {
  return [
    ...targets.contacts.flatMap(id => [`cv/${id}/`, `cv-upload/${id}/`, `cv-redacted/${id}/`, `cvs/${id}/`, `videos/${id}/`]),
    ...targets.submissions.flatMap(id => [`submissions/${id}/`, `letters/${id}/`, `plans/${id}/`, `invoices/${id}/`]),
  ];
}
