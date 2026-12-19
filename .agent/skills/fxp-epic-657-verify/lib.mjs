// Pure parts of verify.mjs: the target guard, the check catalog (one row for each acceptance criterion of #652 to #659), the gate, the verdict, the report, the allow-list of
// expected errors and the two measurements (page height, tab and field parity). selftest.mjs tests them without a browser, a server or a database.

export const STAGING_URL = "https://portal-staging.futxperform1.workers.dev";
export const STAGING_DB = "portal-db-staging";
export const LOCAL_DB = "portal-db-local";
export const PREFIX = "e657verify";
/**
 * The CV Generator address of the local server. The portal's handoff accepts a generator only on https://futxperform.com, so this is the real page's address; the run never loads it:
 * Playwright answers every request to that host with a stub page, and Ardia steps never open it.
 */
export const GENERATOR_URL = "https://futxperform.com/pages/admin-cv-generator-2026";
/** Every throwaway player, account and partner this skill makes is named with this mark, so a screenshot can blur every row that does not hold it. */
export const NAME_MARK = "E657 Verify";

/** The portal version that shipped each issue (the commit subject on main says `portal X`). On staging an older version means "not deployed", not "broken". */
export const SHIPPED = { 658: "0.196.5", 653: "0.197.0", 659: "0.198.0", 654: "0.199.0", 655: "0.200.0", 656: "0.202.0", 652: "0.203.0" };
export const ISSUES = Object.keys(SHIPPED);

export const versionAtLeast = (have, need) => {
  const parse = text => String(text ?? "").split(".").map(part => Number.parseInt(part, 10) || 0);
  const [a, b] = [parse(have), parse(need)];
  for (let i = 0; i < 3; i++) { if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0); }
  return true;
};

// ---------- guard ----------
const PRODUCTION = /production|portal\.futxperform\.com|portal-db-(?!staging|local)/i;
/** Environment variables that would point a run (or a wrangler call under it) at production. */
const ENV_NAMES = ["APP_URL", "BASE_URL", "PORTAL_URL", "FXP_BASE_URL", "FXP_TARGET", "CLOUDFLARE_ENV", "WRANGLER_ENV", "ENVIRONMENT", "DEPLOY_ENV", "CF_PAGES_BRANCH"];
/**
 * Why the arguments or the environment must not run, or null. Production is refused by host (any URL that is neither localhost, 127.0.0.1 nor the staging origin), by name (production,
 * portal.futxperform.com, another portal-db-*) and by environment (a variable that names production). Nothing runs before this answers null.
 */
export function refusal(args, env = {}) {
  for (const arg of args) {
    if (PRODUCTION.test(arg)) return `an argument names production: ${arg.slice(0, 60)}.`;
    if (!/^https?:\/\//i.test(arg)) continue;
    let url;
    try { url = new URL(arg); } catch { return `${arg.slice(0, 60)} is not a URL.`; }
    if (url.origin !== STAGING_URL && !["localhost", "127.0.0.1"].includes(url.hostname)) return `${url.origin} is neither a local server nor ${STAGING_URL}.`;
  }
  for (const name of ENV_NAMES) if (env[name] && PRODUCTION.test(String(env[name]))) return `the environment variable ${name} names production.`;
  if (env.DOTENV_PRIVATE_KEY_PRODUCTION) return "DOTENV_PRIVATE_KEY_PRODUCTION is set: that key opens live GHL, mail and payments.";
  const at = args.indexOf("--env");
  if (at >= 0 && !["staging", "local"].includes(args[at + 1])) return "only --env staging or local is allowed.";
  const target = args.indexOf("--target");
  if (target >= 0 && !["local", "staging"].includes(args[target + 1])) return `--target ${args[target + 1]}: use local or staging.`;
  return null;
}

/** Statements allowed without --yes on a remote database: one statement, SELECT, WITH or PRAGMA only. */
export const isReadOnlySql = sql => /^\s*(SELECT|WITH|PRAGMA)\b/i.test(sql) && !/;\s*\S/.test(sql) && !/\b(INSERT|UPDATE|DELETE|REPLACE|DROP|ALTER|CREATE|ATTACH)\b/i.test(sql.replace(/'[^']*'/g, "''"));

/**
 * Staging uses the PRODUCTION GHL location. An admin can turn on the GHL sync switch there (issue #329: a `ghl_staging_writes` row in `portal_settings`), which lets the portal write to that
 * location for 60 minutes. While any such row exists a save of #659 (Edit player) would reach production GHL, so this run neither starts nor goes on, whatever the row's expiry says.
 */
export const GHL_SWITCH_SQL = "SELECT key, value FROM portal_settings WHERE key = 'ghl_staging_writes'";
export const ghlSwitchRefusal = rows => (rows ?? []).length ? "a ghl_staging_writes row exists in staging portal_settings (the GHL sync switch of #329): staging writes to the PRODUCTION GHL location while it is there. Ask an admin to turn the switch off, then run again." : null;
/** Whether Update of the #652 card may be pressed: only on a server whose Preview said writes are not allowed (a refusal is what AC5 proves; an allowed write would reach GHL). */
export const mayPressUpdate = preview => preview?.writes?.allowed === false;
/** Reads a secret out of `env` and removes it there, so no child process (wrangler, tsx, ardia, a node child) inherits it. Answers undefined when it is not set. */
export function takeSecret(env, name) {
  const value = env[name];
  delete env[name];
  return value;
}

const VALUE_FLAGS = ["--target", "--port", "--only", "--out", "--staff-email-file", "--staff-password-file", "--staging-password-env", "--staging-email", "--baseline-dir", "--ardia-profile"];
const BOOL_FLAGS = ["--yes", "--headed", "--no-ardia", "--reuse-server", "--no-unit", "--keep-server", "--keep-data"];
export function parseArgs(argv) {
  const value = name => { const at = argv.indexOf(name); return at >= 0 ? argv[at + 1] : undefined; };
  const command = argv[0] && !argv[0].startsWith("--") ? argv[0] : "run";
  const unknown = argv.filter((arg, index) => arg.startsWith("--") && !VALUE_FLAGS.includes(arg) && !BOOL_FLAGS.includes(arg) && !(index > 0 && VALUE_FLAGS.includes(argv[index - 1])));
  const only = value("--only");
  return {
    command, unknown, target: value("--target") ?? "local", port: Number(value("--port") ?? 3104), out: value("--out"),
    yes: argv.includes("--yes"), headed: argv.includes("--headed"), ardia: !argv.includes("--no-ardia"), reuseServer: argv.includes("--reuse-server"), unit: !argv.includes("--no-unit"), keepServer: argv.includes("--keep-server"), keepData: argv.includes("--keep-data"),
    only: only ? new Set(only.split(",").map(item => item.trim()).filter(Boolean)) : null,
    staffEmailFile: value("--staff-email-file"), staffPasswordFile: value("--staff-password-file"), stagingPasswordEnv: value("--staging-password-env") ?? "STAGING_SEED_PASSWORD",
    stagingEmail: value("--staging-email") ?? "seed-admin@example.test", baselineDir: value("--baseline-dir"), ardiaProfile: value("--ardia-profile") ?? "FXP QA",
  };
}

// ---------- the catalog ----------
/**
 * `phase`: `read` runs on every call and writes nothing; `scenario` needs --yes (throwaway data, prefixed `e657verify`); `unit` runs the repo tests that the issue's last AC names, locally.
 * `targets`: where the row can run. `scene`: the module in scenarios/ that records it.
 */
const row = (id, issue, ac, rule, extra = {}) => ({ id, issue, ac, rule, phase: "scenario", targets: ["local", "staging"], ...extra });
export const CHECKS = [
  { id: "smoke", issue: "harness", ac: "-", phase: "read", targets: ["local", "staging"], rule: "The target answers /login and /api/health, and it is the target asked for (local or staging)" },
  { id: "refuse-production", issue: "harness", ac: "-", phase: "read", targets: ["local", "staging"], rule: "The script refuses a production URL and a production environment variable before it does anything" },
  { id: "deployed", issue: "harness", ac: "-", phase: "read", targets: ["local", "staging"], rule: "Each issue's portal version (SHIPPED) is on the target; an issue that is not deployed fails its rows" },

  row("658-ac1", "658", "AC1", "A closer on Onboard Player: Eligibility & positions shows Country, Date of birth, Passports and Positions, and no Nationality", { scene: "658" }),
  row("658-ac2", "658", "AC2", "Setup with passports Nigeria, Ireland (and a stored nationality American): the unpaid home draft CV shows Nationality Nigeria and the Me card shows that flag", { scene: "658", needs: ["unpaid"] }),
  row("658-ac3", "658", "AC3", "Setup with no passports: the draft CV and the Me card show no nationality fact and no empty row", { scene: "658" }),
  row("658-ac4", "658", "AC4", "A plan with a stored nationality still loads (home, staff Approvals), reading leaves it stored, and saving a setup again (even one that still sends nationality) does not fail and stores none", { scene: "658" }),
  row("658-ac5", "658", "AC5", "The unit tests and the onboarding test named by the issue pass", { phase: "unit", targets: ["local"], tests: ["nationality-658.test.ts", "registration.test.ts", "unpaid-journey.test.ts"] }),

  row("659-ac1", "659", "AC1", "Edit player from Player detail: the modal's tabs have the page's names and order (Overview, GHL Details, Assets, Opportunities) and every editable value is in the tab where the page shows it", { scene: "659" }),
  row("659-ac2", "659", "AC2", "On the page's Assets tab, Edit opens the modal on Assets with CV Link visible", { scene: "659" }),
  row("659-ac3", "659", "AC3", "Partners: change and save in the modal; the partners update (after a reload and in D1) and the Edit partners button is gone", { scene: "659" }),
  row("659-ac4", "659", "AC4", "Players table: Actions > Edit player... opens the same modal; after a save the row shows the new value without a reload (and it persists)", { scene: "659" }),
  row("659-ac5", "659", "AC5", "A non-admin (staff) sees no Edit action on the page or in the table; a closer cannot open the Players page", { scene: "659" }),
  row("659-ac6", "659", "AC6", "The Edit player unit tests named by the issue pass", { phase: "unit", targets: ["local"], tests: ["player-edit-659.test.ts", "player-edit.test.ts", "player-sections-659.test.ts", "partners.test.ts"] }),

  row("653-ac1", "653", "AC1", "A portal CV in For Review: the review page shows Open CV Generator and Upload PDF as steps 1 and 2, in that order, above every other action (no Approve)", { scene: "cv" }),
  row("653-ac2", "653", "AC2", "Open CV Generator opens the generator, which receives the token once, never in a URL; the token route answers 200 and the generator data holds the player's answers and photo", { scene: "cv" }),
  row("653-ac3", "653", "AC3", "Upload PDF moves the CV to Sent to Player (after a reload and in D1) and the player gets one in-app notice (the email is checked by the unit test)", { scene: "cv" }),
  row("653-ac4", "653", "AC4", "Regenerate CV is not a main action: it is only in the More CV actions menu", { scene: "cv" }),
  row("653-ac5", "653", "AC5", "The CV lifecycle unit tests named by the issue pass", { phase: "unit", targets: ["local"], tests: ["cv-lifecycle.test.ts", "cv-answers-api.test.ts", "cv-notices.test.ts", "cv-ux.test.ts", "cv.test.ts"] }),

  row("654-ac1", "654", "AC1", "Player Ask for a change: the CV is For Revision, the admin gets a cv_change_request notice with the note, and the player's card shows no form and no send-again button", { scene: "cv" }),
  row("654-ac2", "654", "AC2", "In For Revision the admin page shows the player's note, then Open CV Generator (the token route answers 200) and Upload PDF", { scene: "cv" }),
  row("654-ac3", "654", "AC3", "The admin uploads: Sent to Player again, the player gets the cv_revised notice, and neither the notice nor the card mentions the form", { scene: "cv" }),
  row("654-ac4", "654", "AC4", "The player can no longer move a portal CV from For Revision to For Review (edit and submit answered 409, the status is unchanged)", { scene: "cv" }),
  row("654-ac5", "654", "AC5", "The full loop (ask, upload, ready) ran on the real pages, and the notice unit tests pass", { phase: "unit", targets: ["local"], tests: ["cv-notices.test.ts", "cv-answers-api.test.ts", "player-cv-api.test.ts", "cv-lifecycle.test.ts"] }),

  row("655-ac1", "655", "AC1", "An active player's bell shows 1 unread Your CV is ready to review after the admin's upload, and opening it goes to the CV card", { scene: "cv" }),
  row("655-ac2", "655", "AC2", "An invited player with no password: the upload stores the notice, and after the first sign-in (set password) the bell shows it", { scene: "cv", needs: ["invited"] }),
  row("655-ac3", "655", "AC3", "An upload in For Revision gives the player a cv_revised notice", { scene: "cv" }),
  row("655-ac4", "655", "AC4", "A linked guardian's bell shows the child's CV notice", { scene: "cv", needs: ["guardian"] }),
  row("655-ac5", "655", "AC5", "A double click on Upload PDF and a retry of the same upload make exactly one notice", { scene: "cv" }),
  row("655-ac6", "655", "AC6", "The CV notice unit tests named by the issue pass", { phase: "unit", targets: ["local"], tests: ["cv-notices.test.ts", "cv-lifecycle.test.ts", "player-cv-api.test.ts"] }),

  row("656-ac1", "656", "AC1", "An Awaiting payment record at 1440x900: the status, the amount due, the offer expiry and the next action are visible without scrolling", { scene: "656" }),
  row("656-ac2", "656", "AC2", "Offer expiry, package and reference each show once (duplicate-fact count recorded against the baseline)", { scene: "656" }),
  row("656-ac3", "656", "AC3", "Change plan, Offer expiry, Card link and Invite parent are closed on load, open with one click, keep their validation and save, and the saves persist", { scene: "656" }),
  row("656-ac4a", "656", "AC4 (1440)", "With every form closed the Awaiting page is at most half its baseline height at 1440 (baseline 5078 px)", { scene: "656" }),
  row("656-ac4b", "656", "AC4 (390)", "With every form closed the Awaiting page is at most half its baseline height at 390 (baseline 6907 px)", { scene: "656" }),
  row("656-ac5", "656", "AC5", "Every action available before is still reachable: the Awaiting and Proofs actions are found by name within one click", { scene: "656" }),
  row("656-ac6", "656", "AC6", "The layout uses design system components and Phosphor icons only (no hand-drawn svg in the DOM or the source)", { scene: "656" }),
  row("656-ac7", "656", "AC7", "Before and after screenshots at 1440 and 390 exist for the Awaiting and Proofs records (after: Ardia FXP QA)", { scene: "656" }),

  row("656-ac8", "656", "AC8", "The Approvals Review unit tests of the issue pass", { phase: "unit", targets: ["local"], tests: ["approval-review-dom-656.test.ts", "approval-review-next-step-656.test.ts", "approval-details-543.test.ts"] }),

  row("652-ac1", "652", "AC1", "Preview on the card: the 3 players with a portal CV and a Drive link are listed as will change, the player with no portal CV is skipped with the reason, nothing is written (D1 and GHL unchanged)", { scene: "652", targets: ["local", "staging"] }),
  row("652-ac2", "652", "AC2", "Update writes the portal link to GHL CV Link for the 3 players (local stub), list_json.cvUrl matches and each player has an audit row holding the old link", { scene: "652", targets: ["local"] }),
  row("652-ac3", "652", "AC3", "Update again changes 0 players and writes nothing more to GHL", { scene: "652", targets: ["local"] }),
  row("652-ac4", "652", "AC4", "A player whose hosted link shows CV not available is skipped with the reason no partner copy", { scene: "652" }),
  row("652-ac5", "652", "AC5", "With GHL_READ_ONLY set (the default server, staging) Update is refused, no GHL write happens and the card says so; Preview still works", { scene: "652" }),
  row("652-ac6", "652", "AC6", "Only admins can run the switch: staff and closer have no card and the route refuses them", { scene: "652" }),
  row("652-ac7", "652", "AC7", "The selection and repeat-run unit tests named by the issue pass", { phase: "unit", targets: ["local"], tests: ["cv-link-switch.test.ts", "cv-link-switch-card.test.ts"] }),

  { id: "clean-run", issue: "harness", ac: "-", phase: "scenario", targets: ["local", "staging"], rule: "The whole run had zero console errors, zero page errors and zero unexpected responses of 400 or more (allow-listed ones are listed with a reason)" },
  { id: "ardia", issue: "harness", ac: "-", phase: "scenario", targets: ["local", "staging"], rule: "The evidence screenshots (1440 and 390, personal data blurred) were taken in Ardia, profile FXP QA" },
  { id: "cleanup", issue: "harness", ac: "-", phase: "scenario", targets: ["local", "staging"], rule: "The throwaway data was removed or restored, and the server this run started is stopped" },
];

/**
 * Whether a check may run, or the row it gets instead. `env`: { target, yes, staff, version }. Never answers PASS: only a run does.
 * A row that needs data needs --yes (every scenario writes throwaway rows); on staging it also needs an admin's credentials.
 */
export function gate(check, env) {
  if (!check.targets.includes(env.target)) return { result: "SKIP", detail: `not run on ${env.target} (${check.targets.join(" or ")} only)` };
  if (check.phase === "read") return null;
  if (check.issue !== "harness" && env.version && SHIPPED[check.issue] && !versionAtLeast(env.version, SHIPPED[check.issue])) return { result: "FAIL", detail: `#${check.issue} is not deployed on ${env.target} (portal ${env.version}, shipped in ${SHIPPED[check.issue]})` };
  if (check.phase === "unit") return env.unit === false ? { result: "SKIP", detail: "--no-unit" } : null;
  if (!env.yes) return { result: "SKIP", detail: `writes throwaway data (${PREFIX}): rerun with --yes` };
  if (env.target === "staging" && !env.staff) return { result: "SKIP", detail: "needs an admin's credentials (STAGING_SEED_PASSWORD or --staff-email-file and --staff-password-file)" };
  return null;
}

export const verdictOf = rows => rows.some(item => item.result === "FAIL") ? "FAIL" : rows.some(item => item.result === "SKIP") ? "INCOMPLETE" : "PASS";
export const exitCodeOf = verdict => ({ PASS: 0, FAIL: 1, INCOMPLETE: 2 })[verdict] ?? 3;

const cell = value => String(value ?? "").replace(/\|/g, "/").replace(/\s*\n\s*/g, " ");
/** One row for each acceptance criterion: issue, AC, rule, result, detail (what was seen), evidence (file names). `shotsBase` is the folder the report links to. */
export function markdown(title, rows, { shotsBase = "" } = {}) {
  const lines = [`### ${title}`, "", "| Issue | AC | Check | Result | Detail | Evidence |", "|---|---|---|---|---|---|"];
  for (const item of rows) {
    const shots = (item.shots ?? []).map(path => `[${path.split("/").pop()}](${shotsBase}${path.split("/").pop()})`).join(" ");
    lines.push(`| ${item.issue === "harness" ? "-" : `#${item.issue}`} | ${cell(item.ac)} | ${cell(item.rule)} | ${item.result} | ${cell(item.detail)} | ${shots} |`);
  }
  const counts = ["PASS", "FAIL", "SKIP"].map(result => `${rows.filter(item => item.result === result).length} ${result}`).join(", ");
  lines.push("", `Verdict: **${verdictOf(rows)}** (${counts})`);
  return lines.join("\n");
}

/** One check's outcome from its parts: every part must hold for PASS; a part that could not be seen is a SKIP unless another part failed. */
export function combine(parts) {
  const failed = parts.filter(part => part.ok === false), unknown = parts.filter(part => part.ok === null || part.ok === undefined);
  const detail = parts.map(part => `${part.label}: ${part.ok === true ? "yes" : part.ok === false ? "NO" : "not seen"}${part.note ? ` (${part.note})` : ""}`).join("; ");
  return { result: failed.length ? "FAIL" : unknown.length ? "SKIP" : "PASS", detail };
}

// ---------- the allow-list: errors a page may show, each with the reason ----------
/**
 * Responses of 400 or more that are expected, with the reason. A response that matches none is an unexpected one and fails the run's clean-run row.
 * `scope` narrows an entry to a scene; `local` marks one that only the local no-key stack produces.
 */
export const ALLOWED_RESPONSES = [
  { method: "POST", path: /^\/api\/web-vitals$/, status: [401, 403], reason: "the web-vitals beacon is refused when no session cookie fits it (signed-out pages, local no-key stack); unrelated to the six issues", local: true },
  { method: "POST", path: /^\/api\/player\/cv\/answers\/submit$/, status: [409], reason: "#654 AC4: the check sends the player's submit from For Revision on purpose and expects the refusal", scope: "654" },
  { method: "PUT", path: /^\/api\/player\/cv\/answers$/, status: [409], reason: "#654 AC4: the check edits the answers from For Revision on purpose and expects the refusal", scope: "654" },
  { method: "POST", path: /^\/api\/cv-review\/[^/]+\/file$/, status: [409], reason: "#655 AC5: the check repeats an upload on purpose; the repeat must be refused, not make a second notice", scope: "655" },
  { method: "POST", path: /^\/api\/cv-generator\/data$/, status: [401], reason: "#653 AC2: the check redeems the generator's one-time token a second time on purpose and expects the refusal", scope: "653" },
  { method: "POST", path: /^\/api\/cv-review\/[^/]+\/generator-token$/, status: [409], reason: "#653 AC2: the generator token is refused once the CV is Sent to Player (asserted on purpose)", scope: "653" },
  { method: "POST", path: /^\/api\/players\/import\/cv-links$/, status: [403, 409], reason: "#652 AC5/AC6: the check presses Update on a read-only server (409) and posts as a non-admin (403), and expects the refusal", scope: "652" },
  { method: "PATCH", path: /^\/api\/players\/[^/]+$/, status: [401, 403], reason: "#659 AC5: the check sends the Edit player save as staff and expects the refusal", scope: "659" },
  { method: "GET", path: /^\/api\/auth\/get-session$/, status: [401], reason: "a signed-out page asks for its session once", scope: "signed-out" },
  { method: "GET", path: /^\/api\/notifications$/, status: [500], max: 1, reason: "local only, seen once in three runs: the bell's poll answered 500 (the route logs notifications_route_failed and hides the cause) while the harness read the same local D1 file through wrangler, the same contention that makes a wrangler read fail now and then (each read retries). Not one of the seven issues' ACs; staging has no such entry, so a 500 there fails the run", local: true },
];
/** The failed-request texts the browser may report without a response (an aborted poll when the page navigates away). */
export const ALLOWED_FAILURES = [
  { text: /^GET \/api\/notifications(\?|\s).*(ERR_ABORTED|aborted)/i, reason: "the bell's poll is cancelled when a page navigates away" },
  { text: /^GET \/_next\/static\/chunks\/(\S+\.js|\[redacted\]) 404$/, reason: "Turbopack's dev server: a lazy chunk asked for under an older hash while its module was being recompiled; a production build has fixed hashes, so staging has no such entry", local: true },
  { text: /^(POST|PUT|PATCH|DELETE) \S+ cut after [23]\d\d$/, reason: "the server answered the write (200 range) and the page moved on before the browser read the whole answer; every scene proves the write itself by a full reload and a D1 readback, so a cut answer is not a failed write. A write that got no answer at all is never allowed" },
  { text: /^GET \S+ failed net::ERR_ABORTED$/, reason: "the browser cancels a GET the page no longer needs (a fetch aborted when a modal closes, or a page that navigates away); a cancelled POST, PUT or PATCH is never allowed" },
];
/** Console messages that are not errors of the product (the browser's own notices). */
export const ALLOWED_CONSOLE = [
  { text: /Download the React DevTools|\[HMR\]|\[Fast Refresh\]/i, reason: "development-server information" },
  { text: /cannot be a descendant of|cannot contain a nested/i, reason: "KNOWN, not an AC of #657 (reported to the lead): the draft CV preview in the unpaid home's CV card modal is rendered inside the modal's description, a <p>; React's dev build warns about the h3, div and dl in it. A production build prints nothing", scope: "658", local: true },
];

/**
 * Splits a session log into what is expected (with its reason) and what is not. `log`: { network: ["POST /api/x 409", ...], console: ["error: ...", ...], pageErrors: [...] }. `scopes`: the scenes
 * whose allow-list entries apply. `target`: local-only entries apply only there. `used`: a Map the caller keeps for the whole run, which counts the matches of an entry that has a `max` (a
 * response that is allowed once is unexpected the second time, in any later call too).
 */
export function classify(log, { scopes = [], target = "local", used = new Map() } = {}) {
  const expected = [], unexpected = { network: [], console: [], pageErrors: [...(log.pageErrors ?? [])] }, allowedStatus = new Set();
  for (const line of log.network ?? []) {
    const match = /^(\w+) (\S+) (\d{3})$/.exec(line);
    const found = match && ALLOWED_RESPONSES.find(entry => entry.method === match[1] && entry.path.test(match[2].split("?")[0]) && entry.status.includes(Number(match[3]))
      && (!entry.scope || scopes.includes(entry.scope)) && (!entry.local || target === "local") && (!entry.max || (used.get(entry) ?? 0) < entry.max));
    const failed = ALLOWED_FAILURES.find(entry => entry.text.test(line) && (!entry.local || target === "local"));
    if (found) { used.set(found, (used.get(found) ?? 0) + 1); allowedStatus.add(Number(match[3])); expected.push({ line, reason: found.reason }); } else if (failed) { const status = / (\d{3})$/.exec(line)?.[1]; if (status) allowedStatus.add(Number(status)); expected.push({ line, reason: failed.reason }); } else unexpected.network.push(line);
  }
  for (const line of log.console ?? []) {
    if (!line.startsWith("error")) continue;
    const found = ALLOWED_CONSOLE.find(entry => entry.text.test(line) && (!entry.scope || scopes.includes(entry.scope)) && (!entry.local || target === "local"));
    // A failed resource also logs "Failed to load resource: the server responded with a status of 409": it repeats a response line, which is classified above. Only the status of a response that was
    // itself allowed in this log is excused (an allowed 409 does not excuse a console line about a 500).
    const echoStatus = /Failed to load resource: the server responded with a status of (\d{3})/.exec(line)?.[1];
    const echo = echoStatus !== undefined && allowedStatus.has(Number(echoStatus)) && unexpected.network.length === 0;
    if (found) expected.push({ line, reason: found.reason }); else if (echo) expected.push({ line, reason: "the browser's echo of an allow-listed response" }); else unexpected.console.push(line);
  }
  return { expected, unexpected, clean: !unexpected.network.length && !unexpected.console.length && !unexpected.pageErrors.length };
}

// ---------- measurement 1 (#656): page height against the baseline ----------
/** The numbers of /Volumes/external-ssd/tmp/epic657/656/baseline.md (origin/main before #666, forms as shipped). `--baseline-dir` reads that file instead. */
export const HEIGHT_BASELINE = { awaiting: { 1440: 5078, 390: 6907 }, proofs: { 1440: 3502, 390: 5022 } };
/** The baseline's duplicate-fact leaf counts (the facts the issue names) and the amount-due figure. */
export const FACT_BASELINE = { awaiting: { expiry: 2, package: 2, reference: 2, amount: 3 }, proofs: { expiry: 2, package: 2, reference: 2, amount: 4 } };

/** Reads the four heights from baseline.md ("Page height, forms as shipped (px) | 5078 | 6907 | 3502 | 5022"). Null when the line is not there. */
export function parseBaselineHeights(md) {
  const line = String(md).split("\n").find(text => /^\|\s*Page height, forms as shipped/i.test(text));
  const numbers = line ? [...line.matchAll(/\|\s*(\d{3,5})\s*(?=\|)/g)].map(match => Number(match[1])) : [];
  return numbers.length === 4 ? { awaiting: { 1440: numbers[0], 390: numbers[1] }, proofs: { 1440: numbers[2], 390: numbers[3] } } : null;
}

/** AC4: the page is at most half its baseline. Answers the limit, the ratio and whether it holds. */
export function heightVerdict(after, before) {
  const limit = Math.floor(before / 2);
  return { after, before, limit, ratio: Math.round((after / before) * 100) / 100, ok: after <= limit, saved: before - after };
}

// ---------- measurement 2 (#659): tab and field parity between the Player detail page and the Edit player modal ----------
const norm = text => String(text ?? "").replace(/\s*\*$/, "").replace(/\s+/g, " ").trim().toLowerCase();
/**
 * The parity table. `page`: { tab: [row labels] } of the Player detail tabs that hold editable details; `modal`: { tab: [field labels] } of the modal's tabs; `readOnly`: row labels
 * that the page shows and nobody edits (derived or read-only); `alias`: a page row that the modal edits under other names (Position is Primary Position and Secondary Position).
 * A page row is in parity when a modal field with its name (or an alias) sits in the modal tab of the same name. Answers rows and the counts.
 */
export function parityTable({ page, modal, readOnly = [], alias = {} }) {
  const lower = list => (list ?? []).map(norm);
  const modalTabs = Object.keys(modal), rows = [], covers = label => (alias[label] ?? [label]).map(norm);
  for (const [tab, labels] of Object.entries(page)) {
    const sameTab = modalTabs.find(name => norm(name) === norm(tab));
    for (const label of labels) {
      if (readOnly.map(norm).includes(norm(label))) { rows.push({ tab, label, editable: false, modalTab: "-", ok: true }); continue; }
      const names = covers(label);
      const inSame = sameTab ? lower(modal[sameTab]).filter(field => names.includes(field)) : [];
      const elsewhere = modalTabs.find(name => name !== sameTab && lower(modal[name]).some(field => names.includes(field)));
      // The same GHL field in another modal tab is still where the page shows it when that page tab shows it too (the page's Overview shows Level and Passport, and so does GHL Details).
      const shownThere = !!elsewhere && Object.entries(page).some(([pageTab, pageLabels]) => norm(pageTab) === norm(elsewhere) && pageLabels.some(other => covers(other).some(name => names.includes(name))));
      rows.push({ tab, label, editable: true, modalTab: inSame.length ? sameTab : (elsewhere ?? "none"), ok: names.every(name => inSame.includes(name)) || shownThere });
    }
  }
  const editable = rows.filter(item => item.editable), ok = editable.filter(item => item.ok);
  return { rows, editable: editable.length, inSameTab: ok.length, missing: editable.filter(item => item.modalTab === "none").length, elsewhere: editable.length - ok.length };
}

/** Reads "Editable page rows: 84 ... same-named tab in the modal: 64. Elsewhere or missing: 20" from parity-before.md. */
export function parseParityBefore(md) {
  const match = /Editable page rows:\*\*\s*(\d+)\.\s*\*\*In the same-named tab in the modal:\*\*\s*(\d+)\.\s*\*\*Elsewhere or missing:\*\*\s*(\d+)/.exec(String(md));
  return match ? { editable: Number(match[1]), inSameTab: Number(match[2]), elsewhere: Number(match[3]) } : null;
}
/** The before table's counts if the file is not given (parity-before.md, untouched main 0.196.5). */
export const PARITY_BEFORE = { editable: 84, inSameTab: 64, elsewhere: 20, modalTabs: ["Profile", "Contact", "Links", "GHL Details"] };
/** What the modal's tabs must be and the order, after #659. */
export const EXPECTED_MODAL_TABS = ["Overview", "GHL Details", "Assets", "Opportunities"];

// ---------- which pages the evidence needs, and the blur ----------
/** The IDs the runner uses for the throwaway data of one target. `email`: staging mail goes only to Resend's test inbox. */
export const slotEmail = (slot, target) => target === "staging" ? `delivered+${PREFIX}-${slot}@resend.dev` : `${PREFIX}-${slot}@example.test`;
export const accountId = slot => `${PREFIX}-${slot}`;
/** The #659 players (pat, quin) are in GHL, or Edit player is off for them; every other test player is portal-only (a `skipped-` contact). */
export const GHL_SLOTS = ["pat", "quin", "cva", "cvb", "cvc", "cvn", "cvl"];
export const contactId = slot => GHL_SLOTS.includes(slot) ? `${PREFIX}-ct-${slot}` : `skipped-${PREFIX}-${slot}`;
export const submissionId = slot => `${PREFIX}-sub-${slot}`;
export const nameOf = slot => `${NAME_MARK} ${slot[0].toUpperCase()}${slot.slice(1)}`;

/** The upload bytes: a one-page PDF with a text layer, as `textPdf` of the other verify skills builds it. */
export function textPdf(lines) {
  const text = `BT /F1 12 Tf 72 720 Td 16 TL ${lines.map(line => `(${line.replace(/[\\()]/g, char => `\\${char}`)}) Tj T*`).join(" ")} ET`;
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => { const at = pdf.length; pdf += `${index + 1} 0 obj\n${object}\nendobj\n`; return at; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(at => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

// ---------- the measurements table of the report ----------
/** The measurements of a run as markdown: #656 page heights against the baseline and the duplicate facts, and the #659 parity table. Missing parts are left out. */
export function renderMeasurements(measure = {}) {
  const out = [];
  if (measure.heights) {
    out.push("### #656 page height (px, forms closed) against the baseline", "", "| Record | Width | Before | After | Limit (half) | Ratio | AC4 |", "|---|---|---|---|---|---|---|");
    for (const [record, byWidth] of Object.entries(measure.heights)) for (const [width, after] of Object.entries(byWidth)) {
      const before = (measure.baseline ?? HEIGHT_BASELINE)[record]?.[width], verdict = before ? heightVerdict(after, before) : null;
      out.push(`| ${record} | ${width} | ${before ?? "?"} | ${after} | ${verdict?.limit ?? "?"} | ${verdict?.ratio ?? "?"} | ${verdict ? (verdict.ok ? "within" : "NOT within") : "?"} |`);
    }
    out.push("", "Baseline: origin/main before #666 with the same record shapes; the seeded content here differs from the baseline's, so read the ratio as indicative.", "");
  }
  if (measure.facts) {
    out.push("### #656 duplicate facts (leaf nodes that show the same fact)", "", "| Record | Fact | Before | After |", "|---|---|---|---|");
    for (const [record, facts] of Object.entries(measure.facts)) for (const [fact, after] of Object.entries(facts)) out.push(`| ${record} | ${fact} | ${FACT_BASELINE[record]?.[fact] ?? "?"} | ${after} |`);
    out.push("");
  }
  if (measure.fold) {
    out.push("### #656 above the fold at 1440x900 (what a reader sees without scrolling)", "", "| Record | Status | Amount due | Offer expiry | Next action |", "|---|---|---|---|---|");
    for (const [record, fold] of Object.entries(measure.fold)) out.push(`| ${record} | ${fold.status ? "yes" : "NO"} | ${fold.amount ? "yes" : "NO"} | ${fold.expiry ? "yes" : "NO"} | ${fold.action ? "yes" : "NO"} |`);
    out.push("");
  }
  if (measure.parity) {
    const { before = PARITY_BEFORE, after } = measure.parity;
    out.push("### #659 Edit player against Player detail: tabs and fields", "", `Modal tabs before: ${before.modalTabs.join(", ")}. After: ${after.tabs.join(", ")} (expected ${EXPECTED_MODAL_TABS.join(", ")}).`, "",
      "| | Editable page rows | In the same-named modal tab | Elsewhere or missing |", "|---|---|---|---|", `| Before (main 0.196.5) | ${before.editable} | ${before.inSameTab} | ${before.elsewhere} |`, `| After | ${after.editable} | ${after.inSameTab} | ${after.elsewhere} |`, "");
    const off = (after.rows ?? []).filter(item => item.editable && !item.ok);
    if (off.length) out.push(`Rows not in their tab: ${off.map(item => `${item.tab}: ${item.label} (${item.modalTab})`).join("; ")}`, "");
  }
  return out.join("\n");
}
