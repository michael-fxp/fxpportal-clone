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
  { id: "fixtures", issue: "harness", ac: "-", needs: [], phase: "scenario", rule: "Test players e606verify-alex, -blair (funds received) and -casey (payment gate) exist with a fresh password" },
  { id: "guardian", issue: "harness", ac: "-", needs: ["605"], phase: "scenario", rule: "Staff Invite parent links the e606verify guardian to Alex; a new guardian sets a password from its link" },
  { id: "605-ac1", issue: "605", ac: "AC1", needs: ["605"], phase: "scenario", rule: "One child: /parent opens /player/home with \"Acting as Guardian for E606 Verify Alex\"" },
  { id: "605-ac2", issue: "605", ac: "AC2", needs: ["605"], phase: "scenario", rule: "Two children: /parent shows the picker; the choice sets an HttpOnly cookie; the switcher changes child across pages" },
  { id: "605-ac4", issue: "605", ac: "AC4", needs: ["605"], phase: "scenario", rule: "Guardian actions succeed for the child: 1:1 team message (seen by the player), check-in" },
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

/** The account ids, submission ids and contact ids of the test data, for cleanup. The guardian's id is random (made by Invite parent), so the caller passes it. */
export function cleanupTargets(guardianIds) {
  const slots = ["alex", "blair", "casey"];
  return {
    accounts: [...slots.map(slot => `${PREFIX}-${slot}`), ...guardianIds.filter(id => /^[A-Za-z0-9-]{1,64}$/.test(id))],
    submissions: slots.map(slot => `${PREFIX}-sub-${slot}`),
    contacts: slots.map(slot => `skipped-${PREFIX}-${slot}`),
  };
}

/** Cleanup SQL: deletes every row whose id-like column holds a test id, then the notices that point at the test threads, then the accounts. `columns` is [{ t, c }]. */
export function cleanupSql(columns, targets) {
  const ids = [...targets.accounts, ...targets.submissions, ...targets.contacts];
  const list = ids.map(id => `'${id.replace(/'/g, "''")}'`).join(",");
  const skip = new Set(["account", "d1_migrations"]);
  const statements = ["PRAGMA defer_foreign_keys = ON"];
  for (const { t, c } of columns) if (!skip.has(t) && /^[A-Za-z0-9_]+$/.test(t) && /^[A-Za-z0-9_]+$/.test(c)) statements.push(`DELETE FROM "${t}" WHERE "${c}" IN (${list})`);
  statements.push(`DELETE FROM notifications WHERE href LIKE '%${PREFIX}%' OR title LIKE '%E606 Verify%'`);
  statements.push(`DELETE FROM account WHERE id IN (${targets.accounts.map(id => `'${id}'`).join(",")})`);
  return `${statements.join(";\n")};\n`;
}
