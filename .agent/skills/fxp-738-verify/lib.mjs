// Pure logic for fxp-738-verify: production guard, AC catalog, gating, verdict, allow-list, and markdown report.

export const STAGING_URL = "https://portal-staging.futxperform1.workers.dev";
export const STAGING_DB = "portal-db-staging";
export const LOCAL_DB = "portal-db-local";
export const PREFIX = "e738verify";
export const NAME_MARK = "E738 Verify";
export const SYNTHETIC_PHONE = "+12025550138";
export const LAUNCH_KEY = "mail:launch:flag-payment-screen";
export const SHIPPED_VERSION = "0.226.0";

export const versionAtLeast = (have, need) => {
  const parse = text => String(text ?? "").split(".").map(part => Number.parseInt(part, 10) || 0);
  const [a, b] = [parse(have), parse(need)];
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return true;
};

// ---------- production guard ----------
const PRODUCTION = /production|portal\.futxperform\.com|portal-db-(?!staging|local)/i;
const ENV_NAMES = ["APP_URL", "BASE_URL", "PORTAL_URL", "FXP_BASE_URL", "FXP_TARGET", "CLOUDFLARE_ENV", "WRANGLER_ENV", "ENVIRONMENT", "DEPLOY_ENV", "CF_PAGES_BRANCH"];

export function refusal(args, env = {}) {
  for (const arg of args) {
    if (PRODUCTION.test(arg)) return `an argument names production: ${arg.slice(0, 60)}.`;
    if (!/^https?:\/\//i.test(arg)) continue;
    let url;
    try { url = new URL(arg); } catch { return `${arg.slice(0, 60)} is not a URL.`; }
    if (url.origin !== STAGING_URL && !["localhost", "127.0.0.1"].includes(url.hostname)) return `${url.origin} is neither a local server nor ${STAGING_URL}.`;
  }
  for (const name of ENV_NAMES) if (env[name] && PRODUCTION.test(String(env[name]))) return `the environment variable ${name} names production.`;
  if (env.DOTENV_PRIVATE_KEY_PRODUCTION) return "DOTENV_PRIVATE_KEY_PRODUCTION is set: refusing to touch live integrations.";
  const at = args.indexOf("--env");
  if (at >= 0 && !["staging", "local"].includes(args[at + 1])) return "only --env staging or local is allowed.";
  const target = args.indexOf("--target");
  if (target >= 0 && !["local", "staging"].includes(args[target + 1])) return `--target ${args[target + 1]}: use local or staging.`;
  return null;
}

export const isReadOnlySql = sql => /^\s*(SELECT|WITH|PRAGMA)\b/i.test(sql) && !/;\s*\S/.test(sql) && !/\b(INSERT|UPDATE|DELETE|REPLACE|DROP|ALTER|CREATE|ATTACH)\b/i.test(sql.replace(/'[^']*'/g, "''"));

export const GHL_SWITCH_SQL = "SELECT key, value FROM portal_settings WHERE key = 'ghl_staging_writes'";
export const ghlSwitchRefusal = rows => (rows ?? []).length
  ? "ghl_staging_writes is enabled in staging portal_settings: staging writes reach production GHL while it is set. Turn it off before running."
  : null;

export function takeSecret(env, name) {
  const value = env[name];
  delete env[name];
  return value;
}

const VALUE_FLAGS = ["--target", "--port", "--out", "--cron-secret-env", "--cron-secret-file", "--ardia-profile"];
const BOOL_FLAGS = ["--yes", "--headed", "--no-ardia", "--reuse-server", "--no-unit", "--keep-server", "--keep-data"];

export function parseArgs(argv) {
  const value = name => { const at = argv.indexOf(name); return at >= 0 ? argv[at + 1] : undefined; };
  const command = argv[0] && !argv[0].startsWith("--") ? argv[0] : "run";
  const unknown = argv.filter((arg, index) => arg.startsWith("--") && !VALUE_FLAGS.includes(arg) && !BOOL_FLAGS.includes(arg) && !(index > 0 && VALUE_FLAGS.includes(argv[index - 1])));
  return {
    command,
    unknown,
    target: value("--target") ?? "local",
    port: Number(value("--port") ?? 3108),
    out: value("--out"),
    yes: argv.includes("--yes"),
    headed: argv.includes("--headed"),
    ardia: !argv.includes("--no-ardia"),
    reuseServer: argv.includes("--reuse-server"),
    unit: !argv.includes("--no-unit"),
    keepServer: argv.includes("--keep-server"),
    keepData: argv.includes("--keep-data"),
    cronSecretEnv: value("--cron-secret-env") ?? "STAGING_SYNC_CRON_SECRET",
    cronSecretFile: value("--cron-secret-file"),
    ardiaProfile: value("--ardia-profile") ?? "FXP QA",
  };
}

export const accountId = slot => `${PREFIX}-${slot}`;
export const submissionId = slot => `${PREFIX}-sub-${slot}`;
export const contactId = slot => `skipped-${PREFIX}-${slot}`;

// ---------- check catalog ----------
const row = (id, ac, rule, extra = {}) => ({ id, issue: "738", ac, rule, phase: "scenario", targets: ["local", "staging"], ...extra });

export const CHECKS = [
  { id: "smoke", issue: "harness", ac: "-", phase: "read", targets: ["local", "staging"], rule: "Target answers /login and /api/health with the expected environment" },
  { id: "refuse-production", issue: "harness", ac: "-", phase: "read", targets: ["local", "staging"], rule: "Script refuses production URLs, production env vars, and DOTENV_PRIVATE_KEY_PRODUCTION with exit 3" },
  { id: "deployed", issue: "harness", ac: "-", phase: "read", targets: ["local", "staging"], rule: `Portal version on target is at least ${SHIPPED_VERSION}` },

  row("738-ac1", "AC1", "awaiting_payment with player payment_screen_shown >= 15m after launchedAt sends 1 bell notice + 1 email to active submitting closer naming player, links to /approvals/<id>, logs flag_raised"),
  row("738-ac2", "AC2", "Linked parent/guardian opening payment screen >= 15m ago alerts closer with copy explicitly stating parent/guardian opened the payment screen for the player"),
  row("738-ac3", "AC3", "payment_screen_shown < 15m ago sends no alert and does not claim flag:payment_screen:<id>"),
  row("738-ac4", "AC4", "proof_uploaded, unrejected plan_payments row, funds_received_at set, card_requested, card_link_sent, or expired offer sends no alert"),
  row("738-ac5", "AC5", "Repeated and concurrent runPaymentJobs calls send no duplicate bell notice, email, or flag_raised event"),
  row("738-ac6", "AC6", "payment_screen_shown earlier than launchedAt cutoff sends no alert and does not claim scheduled_sends"),
  row("738-ac7", "AC7", "Disabled or missing submitting closer sends no alert to admins or other closers and completes cleanly"),
  row("738-ac8", "AC8", "Closer signs in, opens bell (persists across reload), follows /approvals/<id>, sees Awaiting payment, amount due, offer expiry, payer contact details, and Activity history (Payment screen shown + Flag raised) cleanly"),
  row("738-ac9", "AC9", "Issue #738 unit tests and payment-flow cron tests pass locally", { phase: "unit", targets: ["local"], tests: ["payment-screen-closer-alert-738.test.ts", "payment-flow-cron.test.ts"] }),

  { id: "clean-run", issue: "harness", ac: "-", phase: "scenario", targets: ["local", "staging"], rule: "Zero console errors, zero page errors, and zero unexpected >=400 responses across all browser sessions" },
  { id: "ardia", issue: "harness", ac: "-", phase: "scenario", targets: ["local", "staging"], rule: "Evidence 2x screenshots (1440px and 390px, non-e738verify PII blurred) captured in Ardia FXP QA or Playwright fallback" },
  { id: "cleanup", issue: "harness", ac: "-", phase: "scenario", targets: ["local", "staging"], rule: "Throwaway e738verify data removed and local server stopped while preserving report and screenshots" },
];

export function gate(check, env) {
  if (!check.targets.includes(env.target)) return { result: "SKIP", detail: `not run on ${env.target} (${check.targets.join(" or ")} only)` };
  if (check.phase === "read") return null;
  if (check.issue !== "harness" && env.version && !versionAtLeast(env.version, SHIPPED_VERSION)) {
    return { result: "FAIL", detail: `#738 is not deployed on ${env.target} (portal ${env.version}, needs >= ${SHIPPED_VERSION})` };
  }
  if (check.phase === "unit") return env.unit === false ? { result: "SKIP", detail: "--no-unit" } : null;
  if (!env.yes) return { result: "SKIP", detail: `writes throwaway data (${PREFIX}): rerun with --yes` };
  if (env.target === "staging" && !env.hasCronSecret && check.issue === "738") {
    return { result: "SKIP", detail: "needs STAGING_SYNC_CRON_SECRET or --cron-secret-file to trigger POST /api/payment-flow/cron on staging" };
  }
  return null;
}

export const verdictOf = rows => rows.some(item => item.result === "FAIL") ? "FAIL" : rows.some(item => item.result === "SKIP") ? "INCOMPLETE" : "PASS";
export const exitCodeOf = verdict => ({ PASS: 0, FAIL: 1, INCOMPLETE: 2 })[verdict] ?? 3;

const cell = value => String(value ?? "").replace(/\|/g, "/").replace(/\s*\n\s*/g, " ");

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

export function combine(parts) {
  const failed = parts.filter(part => part.ok === false);
  const unknown = parts.filter(part => part.ok === null || part.ok === undefined);
  const detail = parts.map(part => `${part.label}: ${part.ok === true ? "yes" : part.ok === false ? "NO" : "not seen"}${part.note ? ` (${part.note})` : ""}`).join("; ");
  return { result: failed.length ? "FAIL" : unknown.length ? "SKIP" : "PASS", detail };
}

// ---------- allow-list ----------
export const ALLOWED_RESPONSES = [
  { method: "POST", path: /^\/api\/web-vitals$/, status: [401, 403], reason: "web-vitals beacon refused when no session cookie matches on local no-key stack", local: true },
  { method: "GET", path: /^\/api\/auth\/get-session$/, status: [401], reason: "signed-out page checks session once", scope: "signed-out" },
  { method: "GET", path: /^\/api\/notifications$/, status: [500], max: 1, reason: "local SQLite read contention while wrangler queries portal-db-local", local: true },
];

export const ALLOWED_FAILURES = [
  { text: /^GET \/api\/notifications(\?|\s).*(ERR_ABORTED|aborted)/i, reason: "bell poll cancelled during navigation" },
  { text: /^GET \/_next\/static\/chunks\/(\S+\.js|\[redacted\]) 404$/, reason: "Next dev lazy chunk hash refreshed during compile", local: true },
  { text: /^(POST|PUT|PATCH|DELETE) \S+ cut after [23]\d\d$/, reason: "write succeeded with 2xx before navigation aborted response body" },
  { text: /^GET \S+ failed net::ERR_ABORTED$/, reason: "in-flight GET cancelled on navigation" },
];

export const ALLOWED_CONSOLE = [
  { text: /Download the React DevTools|\[HMR\]|\[Fast Refresh\]/i, reason: "development-server information" },
];

export function classify(log, { scopes = [], target = "local", used = new Map() } = {}) {
  const expected = [];
  const unexpected = { network: [], console: [], pageErrors: [...(log.pageErrors ?? [])] };
  const allowedStatus = new Set();
  for (const line of log.network ?? []) {
    const match = /^(\w+) (\S+) (\d{3})$/.exec(line);
    const found = match && ALLOWED_RESPONSES.find(entry => entry.method === match[1] && entry.path.test(match[2].split("?")[0]) && entry.status.includes(Number(match[3]))
      && (!entry.scope || scopes.includes(entry.scope)) && (!entry.local || target === "local") && (!entry.max || (used.get(entry) ?? 0) < entry.max));
    const failed = ALLOWED_FAILURES.find(entry => entry.text.test(line) && (!entry.local || target === "local"));
    if (found) {
      used.set(found, (used.get(found) ?? 0) + 1);
      allowedStatus.add(Number(match[3]));
      expected.push({ line, reason: found.reason });
    } else if (failed) {
      const status = / (\d{3})$/.exec(line)?.[1];
      if (status) allowedStatus.add(Number(status));
      expected.push({ line, reason: failed.reason });
    } else {
      unexpected.network.push(line);
    }
  }
  for (const line of log.console ?? []) {
    if (!line.startsWith("error")) continue;
    const found = ALLOWED_CONSOLE.find(entry => entry.text.test(line) && (!entry.scope || scopes.includes(entry.scope)) && (!entry.local || target === "local"));
    const echoStatus = /Failed to load resource: the server responded with a status of (\d{3})/.exec(line)?.[1];
    const echo = echoStatus !== undefined && allowedStatus.has(Number(echoStatus)) && unexpected.network.length === 0;
    if (found) expected.push({ line, reason: found.reason });
    else if (echo) expected.push({ line, reason: "browser echo of an allow-listed response" });
    else unexpected.console.push(line);
  }
  return { expected, unexpected, clean: !unexpected.network.length && !unexpected.console.length && !unexpected.pageErrors.length };
}
