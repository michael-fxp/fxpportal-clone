// Pure parts of verify.mjs: the targets, the read-only guard, p75, the checks of PRD #535 AC 5, 11 and 12 (issue #551), the verdict and the report. selftest.mjs tests them.

export const TARGETS = {
  production: { url: "https://portal.futxperform.com", db: "portal-db-production", env: "production" },
  staging: { url: "https://portal-staging.futxperform1.workers.dev", db: "portal-db-staging", env: "staging" },
};

/** The 10 pages of PRD #535 (decision 5), in the order of the epic's tables. Same list as VITALS_ROUTES in apps/portal/src/lib/web-vitals.ts. */
export const ROUTES = ["/players/[id]", "/player/home", "/player/profile", "/player/market", "/player/opportunities", "/onboarding", "/settings", "/players", "/approvals", "/messages"];
/** The web_vitals columns allowed by AC 11: route pattern, metric, value and time, plus the row id. Any other column (a user, account or session) fails. */
export const ALLOWED_COLUMNS = ["id", "route", "metric", "value", "recorded_at"];
export const BUDGET = { fcp: 1000, cls: 0.1 };
export const WINDOW_DAYS = 7;
export const DAY = 86_400_000;

/** One statement, SELECT, WITH or PRAGMA only. Every D1 call of this skill goes through it: the skill never writes. */
export const isReadOnlySql = sql => /^\s*(SELECT|WITH|PRAGMA)\b/i.test(sql) && !/;\s*\S/.test(sql) && !/\b(INSERT|UPDATE|DELETE|REPLACE|DROP|ALTER|CREATE|ATTACH)\b/i.test(sql.replace(/'[^']*'/g, "''"));

/** 75th percentile, nearest rank, as perf:baseline computes it (apps/portal/scripts/lib/perf-baseline.ts). Null for no values. */
export function p75(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * 0.75) - 1)];
}

export function parseArgs(argv) {
  const valued = ["--target", "--since", "--min-samples", "--out", "--perf-json", "--staff-email-file", "--staff-password-file", "--player-email-file", "--player-password-file", "--player-id"];
  const flags = ["--measure"];
  const values = name => argv.flatMap((arg, index) => arg === name && index + 1 < argv.length ? [argv[index + 1]] : []);
  const unknown = argv.filter((arg, index) => arg.startsWith("--") && !valued.includes(arg) && !flags.includes(arg)
    || !arg.startsWith("--") && !valued.includes(argv[index - 1]));
  const target = values("--target")[0] ?? "production";
  const minSamples = Number(values("--min-samples")[0] ?? 5);
  return {
    unknown, target, measure: argv.includes("--measure"), since: values("--since")[0], out: values("--out")[0], perfJson: values("--perf-json"),
    minSamples: Number.isInteger(minSamples) && minSamples > 0 ? minSamples : NaN,
    files: { staffEmail: values("--staff-email-file")[0], staffPassword: values("--staff-password-file")[0], playerEmail: values("--player-email-file")[0], playerPassword: values("--player-password-file")[0] },
    playerId: values("--player-id")[0],
  };
}

/** Why the arguments cannot run, or null. */
export function usageError(args) {
  if (args.unknown.length) return `unknown argument: ${args.unknown.join(" ")}`;
  if (!TARGETS[args.target]) return "--target is production or staging.";
  if (Number.isNaN(args.minSamples)) return "--min-samples is a whole number above 0.";
  if (args.since && Number.isNaN(Date.parse(args.since))) return "--since is a date or time (ISO 8601).";
  return null;
}

const ms = value => value === null ? "–" : `${Math.round(value)} ms`;
const clsText = value => value === null ? "–" : value.toFixed(3);
const days = value => (value / DAY).toFixed(1);

/**
 * The 7-day window of AC 12. It starts at `since` (the release that shipped the slices; by default the oldest web_vitals row) and is complete once 7 days have passed.
 * The p75 rows read the last 7 days, or everything since the start while the window is still open.
 */
export function windowOf({ now, since, oldest }) {
  const start = since ? Date.parse(since) : oldest ? Date.parse(oldest) : null;
  if (start === null) return { start: null, from: now - WINDOW_DAYS * DAY, complete: false, age: 0 };
  return { start, from: Math.max(start, now - WINDOW_DAYS * DAY), complete: now - start >= WINDOW_DAYS * DAY, age: now - start };
}

/** Per route: sample counts and p75 of each metric over `samples` ({ route, metric, value }). This is the production after-table. */
export function routeStats(samples) {
  return ROUTES.map(route => {
    const of = metric => samples.filter(sample => sample.route === route && sample.metric === metric).map(sample => sample.value);
    return { route, n: of("FCP").length, nCls: of("CLS").length, fcp: p75(of("FCP")), lcp: p75(of("LCP")), cls: p75(of("CLS")), ttfb: p75(of("TTFB")), inp: p75(of("INP")) };
  });
}

/**
 * The check rows. Facts:
 * - `columns`: web_vitals column names; `recent`: row count in the window; `window`: windowOf(); `stats`: routeStats() over the window.
 * - `anonymousTiming`: the Server-Timing header of a signed-out (app) page load (the redirect to /login), or null.
 * - `perf`: perf:baseline JSON files ({ target, at, rows }) for this target, from --perf-json or --measure.
 */
export function checks({ target, columns, recent, window, stats, minSamples, anonymousTiming, perf }) {
  const rows = [];
  const row = (id, ac, rule, status, detail) => rows.push({ id, ac, rule, status, detail });
  const extra = columns.filter(column => !ALLOWED_COLUMNS.includes(column)), missing = ALLOWED_COLUMNS.filter(column => !columns.includes(column));
  row("ac11-columns", "AC 11", "web_vitals holds route pattern, metric, value and time only (no user, account or session id)",
    !columns.length ? "FAIL" : extra.length || missing.length ? "FAIL" : "PASS",
    !columns.length ? "no web_vitals table" : extra.length || missing.length ? `extra: ${extra.join(", ") || "none"}; missing: ${missing.join(", ") || "none"}` : `columns: ${columns.join(", ")}`);
  row("ac11-arrive", "AC 11", `web-vitals rows arrive in ${target} D1`, recent > 0 ? "PASS" : "FAIL", `${recent} rows since ${window.from ? new Date(window.from).toISOString() : "–"}`);

  const anonymousTotal = anonymousTiming !== null && /\btotal;dur=/.test(anonymousTiming);
  row("ac11-total-anonymous", "AC 11", "A signed-out (app) page response (the redirect to /login) has Server-Timing total",
    anonymousTiming === null ? "SKIP" : anonymousTotal ? "PASS" : "FAIL", anonymousTiming === null ? "not fetched" : `Server-Timing: ${anonymousTiming || "(none)"}`);
  const runs = perf.flatMap(file => file.rows.flatMap(page => page.runs.map(run => ({ route: page.route, ...run }))));
  const withGate = runs.filter(run => run.gate !== null && run.total !== null);
  row("ac11-gate-total", "AC 11", "Signed-in (app) page loads have Server-Timing gate and total",
    !runs.length ? "SKIP" : withGate.length === runs.length ? "PASS" : "FAIL",
    !runs.length ? "no perf:baseline runs for this target (--measure or --perf-json)" : `${withGate.length} of ${runs.length} page loads have both`);

  for (const file of perf) {
    for (const page of file.rows) {
      const id = `ac5-script-${page.route}`;
      if (page.skipped || !page.runs.length) { row(id, "AC 5", `perf:baseline CLS p75 < ${BUDGET.cls} on ${page.route}`, "SKIP", `skipped: ${(page.skipped ?? "no runs").split("\n")[0]}`); continue; }
      const cls = p75(page.runs.map(run => run.cls)), fcp = p75(page.runs.map(run => run.fcp).filter(value => value !== null));
      const moved = [...new Set(page.runs.map(run => run.finalPath).filter(path => path !== page.path))];
      row(id, "AC 5", `perf:baseline CLS p75 < ${BUDGET.cls} on ${page.route}`, cls < BUDGET.cls ? "PASS" : "FAIL",
        `${file.at}: CLS ${clsText(cls)}, FCP ${ms(fcp)} (info), ${page.runs.length} runs${moved.length ? `, redirected to ${moved.join(", ")}` : ""}`);
    }
  }

  row("ac12-window", "AC 12", `${WINDOW_DAYS} days of ${target} web-vitals since the slices shipped`, window.start === null ? "SKIP" : window.complete ? "PASS" : "SKIP",
    window.start === null ? "no web_vitals rows yet" : `${days(window.age)} of ${WINDOW_DAYS} days since ${new Date(window.start).toISOString()}${window.complete ? "" : `; complete on ${new Date(window.start + WINDOW_DAYS * DAY).toISOString()}`}`);
  for (const stat of stats) {
    const rule = `${stat.route}: p75 FCP < ${BUDGET.fcp} ms and p75 CLS < ${BUDGET.cls} over the window`;
    if (Math.min(stat.n, stat.nCls) < minSamples) { row(`ac12-${stat.route}`, "AC 12", rule, "SKIP", `${stat.n} FCP and ${stat.nCls} CLS samples; need ${minSamples} of each`); continue; }
    const pass = stat.fcp < BUDGET.fcp && stat.cls < BUDGET.cls;
    row(`ac12-${stat.route}`, "AC 12", rule, pass ? "PASS" : "FAIL", `FCP ${ms(stat.fcp)} (n ${stat.n}), CLS ${clsText(stat.cls)} (n ${stat.nCls})`);
  }
  return rows;
}

/** PASS only when every row passed; FAIL when any failed; otherwise INCOMPLETE (a SKIP is never a pass). Exit codes 0, 1, 2. */
export function verdict(rows) {
  if (rows.some(row => row.status === "FAIL")) return { verdict: "FAIL", code: 1 };
  if (rows.some(row => row.status === "SKIP")) return { verdict: "INCOMPLETE", code: 2 };
  return { verdict: "PASS", code: 0 };
}

/** One perf:baseline results file ({ target, baseUrl, at, runs, rows }) as the table the script prints (markdownTable in apps/portal/scripts/lib/perf-baseline.ts). */
export function perfTable(file) {
  const lines = [`### perf:baseline ${file.target} (${file.baseUrl}), ${file.at}, p75 of ${file.runs} runs, desktop 1280x800, cold cache`, "",
    "| Page | Runs | FCP p75 | LCP p75 | CLS p75 | TTFB p75 | Server gate p75 | Server total p75 |", "|---|---|---|---|---|---|---|---|"];
  for (const row of file.rows) {
    if (row.skipped || !row.runs.length) { lines.push(`| \`${row.route}\` | 0 | skipped: ${cell((row.skipped ?? "no runs").split("\n")[0])} | | | | | |`); continue; }
    const of = key => p75(row.runs.map(run => run[key]).filter(value => value !== null));
    const moved = [...new Set(row.runs.map(run => run.finalPath).filter(path => path !== row.path))];
    lines.push(`| \`${row.route}\`${moved.length ? ` (redirected to ${moved.map(path => `\`${path}\``).join(", ")})` : ""} | ${row.runs.length} | ${ms(of("fcp"))} | ${ms(of("lcp"))} | ${clsText(of("cls"))} | ${ms(of("ttfb"))} | ${ms(of("gate"))} | ${ms(of("total"))} |`);
  }
  return lines.join("\n");
}

function cell(value) { return String(value).replace(/\|/g, "\\|").replace(/\n/g, " "); }


export function report({ target, at, rows, stats, window, perfTables }) {
  const { verdict: result } = verdict(rows);
  const lines = [
    `## Shell under 1 s (#535): ${target} check, ${at}`, "", `**Verdict: ${result}**`, "",
    "| Check | AC | Rule | Result | Detail |", "|---|---|---|---|---|",
    ...rows.map(row => `| \`${row.id}\` | ${row.ac} | ${cell(row.rule)} | ${row.status} | ${cell(row.detail)} |`), "",
    `### ${target} web-vitals, p75 since ${window.from ? new Date(window.from).toISOString() : "–"} (real page loads, full loads only)`, "",
    "| Page | Loads | FCP p75 | LCP p75 | CLS p75 | TTFB p75 | INP p75 |", "|---|---|---|---|---|---|---|",
    ...stats.map(stat => `| \`${stat.route}\` | ${stat.n} | ${ms(stat.fcp)} | ${ms(stat.lcp)} | ${clsText(stat.cls)} | ${ms(stat.ttfb)} | ${ms(stat.inp)} |`),
  ];
  for (const table of perfTables) lines.push("", table);
  return lines.join("\n") + "\n";
}
