// Pure parts of verify.mjs: the scratch Worker, the Effect fingerprint, the lint probes, the check rows, the verdict and the report. selftest.mjs tests them.

/** The bridge under test, relative to the repo root. */
export const BRIDGE = "apps/portal/src/server/effect-http.ts";

/** String literals that Effect 4 keeps in a minified bundle (checked on a minified Worker build of the bridge). A file with any of them holds Effect. */
export const FINGERPRINTS = ["~effect/", "effect/Data/Error/plainArgs", "effect/Cause/StackTrace", "effect/Effect/Yield"];
export const fingerprintCount = text => FINGERPRINTS.filter(needle => text.includes(needle)).length;

/** Marker the defect scenario throws. It must never appear in the body or the log line. */
export const SECRET = "SECRET-MARKER-627 jane@example.test";
export const GENERIC_500 = "Internal server error.";

/** What the scratch Worker must answer: `status`, a `check` of the body and headers, and `log`, the expected x-route-log header (the log lines the bridge wrote). */
export const SCENARIOS = [
  { id: "workerd-success-passthrough", path: "/success", status: 201, check: r => r.text === "created" && r.headers["x-passthrough"] === "1", expect: "201, own body and header untouched, no log", log: "" },
  { id: "workerd-401-unauthorized", path: "/unauthorized", status: 401, check: r => r.json?.error === "Sign in to continue.", expect: "401 { error }", log: "" },
  { id: "workerd-403-forbidden", path: "/forbidden", status: 403, check: r => r.json?.error === "You do not have access to this.", expect: "403 { error }", log: "" },
  { id: "workerd-404-not-found", path: "/not-found", status: 404, check: r => r.json?.error === "Not found.", expect: "404 { error }", log: "" },
  { id: "workerd-409-conflict", path: "/conflict", status: 409, check: r => r.json?.error === "This conflicts with the current state.", expect: "409 { error }", log: "" },
  { id: "workerd-400-validation", path: "/validation", status: 400, check: r => r.json?.error === "Check the form." && r.json?.issues?.[0]?.path === "email", expect: "400 { error, issues }", log: "" },
  { id: "workerd-502-upstream", path: "/upstream-502", status: 502, check: r => typeof r.json?.error === "string" && !r.text.includes("ghl-internal"), expect: "502 { error }, service name not in body", log: "" },
  { id: "workerd-503-upstream", path: "/upstream-503", status: 503, check: r => typeof r.json?.error === "string" && !r.text.includes("ghl-internal"), expect: "503 { error }, service name not in body", log: "" },
  { id: "workerd-500-defect", path: "/defect", status: 500, check: r => r.json?.error === GENERIC_500 && Object.keys(r.json).length === 1 && !/SECRET-MARKER|jane@example|stack| at /.test(r.text), expect: `500 { error: "${GENERIC_500}" }, no message or stack`, log: JSON.stringify({ event: "verify_defect" }) },
  { id: "workerd-zod-failure", path: "/zod?email=not-an-email", status: 400, check: r => r.json?.issues?.length === 1 && r.json.issues[0].path === "email" && !r.text.includes("not-an-email"), expect: "400 { error, issues: [{ path: email }] }, input not echoed", log: "" },
  { id: "workerd-zod-success", path: "/zod?email=a@example.test", status: 200, check: r => r.json?.email === "a@example.test", expect: "200 with the parsed output", log: "" },
];

/** The scratch Worker: it imports the real bridge and answers each scenario. It reports its runtime and the log lines it captured in headers. */
export function workerSource(bridgeFile) {
  return `import { Effect } from "effect";
import { z } from "zod";
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError, UpstreamError, ValidationError, parseWithZod, runEffectRoute } from ${JSON.stringify(bridgeFile)};

const Query = z.object({ email: z.email() });
const routes: Record<string, () => Effect.Effect<Response, any>> = {
  "/success": () => Effect.succeed(new Response("created", { status: 201, headers: { "x-passthrough": "1" } })),
  "/unauthorized": () => Effect.fail(new UnauthorizedError()),
  "/forbidden": () => Effect.fail(new ForbiddenError()),
  "/not-found": () => Effect.fail(new NotFoundError()),
  "/conflict": () => Effect.fail(new ConflictError()),
  "/validation": () => Effect.fail(new ValidationError({ message: "Check the form.", issues: [{ path: "email", message: "Enter a valid email." }] })),
  "/upstream-502": () => Effect.fail(new UpstreamError({ service: "ghl-internal", status: 502 })),
  "/upstream-503": () => Effect.fail(new UpstreamError({ service: "ghl-internal", status: 503 })),
  "/defect": () => Effect.die(new Error(${JSON.stringify(SECRET)})),
};

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/runtime") return Response.json({ userAgent: navigator.userAgent });
    const lines: string[] = [];
    const effect = url.pathname === "/zod"
      ? Effect.map(parseWithZod(Query, { email: url.searchParams.get("email") }), parsed => Response.json(parsed))
      : routes[url.pathname]?.();
    if (!effect) return new Response("no such scenario", { status: 404 });
    const response = await runEffectRoute(effect, { event: "verify_defect", log: line => lines.push(line) });
    const headers = new Headers(response.headers);
    headers.set("x-route-log", lines.join("|"));
    return new Response(response.body, { status: response.status, headers });
  },
};
`;
}

/** Eslint probes: the same two Effect imports linted as if they sat in each path (eslint --stdin-filename, cwd apps/portal). */
export const LINT_SOURCE = 'import { Effect } from "effect";\nimport { Data } from "effect/Data";\nexport const scratch = [Effect, Data];\n';
export const LINT_REJECT = ["src/components/scratch.tsx", "src/lib/scratch.ts", "src/app/(app)/scratch/page.tsx"];
export const LINT_ALLOW = ["src/server/scratch.ts", "src/app/api/scratch/route.ts", "tests/scratch.test.ts"];
export const restrictedImports = messages => messages.filter(message => message.ruleId === "no-restricted-imports").length;

export function parseArgs(argv) {
  const valued = ["--out"];
  const flags = ["--skip-build"];
  const unknown = argv.filter((arg, index) => arg.startsWith("--") ? !valued.includes(arg) && !flags.includes(arg) : !valued.includes(argv[index - 1]));
  const out = argv.flatMap((arg, index) => arg === "--out" && index + 1 < argv.length ? [argv[index + 1]] : [])[0];
  return { unknown, skipBuild: argv.includes("--skip-build"), out };
}

export const usageError = args => args.unknown.length ? `unknown argument: ${args.unknown.join(" ")}` : null;

const row = (id, status, detail) => ({ id, status, detail });
const PASS = "PASS", FAIL = "FAIL", SKIP = "SKIP";

/** AC 1: effect ^4 in apps/portal/package.json and installed 4.x. */
export function versionRow({ spec, installed }) {
  const ok = typeof spec === "string" && /^\^4(\.|$)/.test(spec) && typeof installed === "string" && /^4\.\d+\.\d+/.test(installed);
  return row("effect-installed", ok ? PASS : FAIL, `package.json "effect": ${JSON.stringify(spec ?? null)}, installed ${installed ?? "none"}`);
}

/** The Worker rows. `responses` maps a scenario path to { status, text, json, headers } or null when the request failed. */
export function workerRows({ runtime, responses }) {
  const rows = [row("workerd-runtime", runtime === "Cloudflare-Workers" ? PASS : FAIL, `navigator.userAgent = ${JSON.stringify(runtime ?? null)} (workerd reports "Cloudflare-Workers")`)];
  for (const scenario of SCENARIOS) {
    const response = responses[scenario.path];
    const { id } = scenario;
    if (!response) { rows.push(row(id, FAIL, `${scenario.path}: no response`)); continue; }
    const logged = response.headers["x-route-log"] ?? null;
    const ok = response.status === scenario.status && scenario.check(response) && logged === scenario.log && !(logged ?? "").includes("SECRET-MARKER");
    rows.push(row(id, ok ? PASS : FAIL, `${scenario.path}: status ${response.status} (want ${scenario.status}); ${scenario.expect}; log ${JSON.stringify(logged)} (want ${JSON.stringify(scenario.log)})`));
  }
  return rows;
}

/**
 * AC 1 of #627: no client bundle holds Effect.
 * `scanned` is how many client files were read, `hits` the files with a fingerprint, `control` the fingerprint count in a minified Worker build of the bridge (it must be above 0, or the scan could not see Effect).
 */
export function clientRows({ scanned, hits, control, budget }) {
  const rows = [row("fingerprint-control", control > 0 ? PASS : FAIL, `a minified Worker build of the bridge holds ${control} of ${FINGERPRINTS.length} fingerprints (must be above 0, or the scan is blind)`)];
  if (scanned === null) return [...rows, row("client-no-effect", SKIP, "no build: run without --skip-build, or build first"), row("bundle-budget", SKIP, "no build")];
  rows.push(row("client-chunks-scanned", scanned > 0 ? PASS : FAIL, `${scanned} client .js files read (.next/static and .open-next/assets)`));
  rows.push(row("client-no-effect", scanned > 0 && hits.length === 0 ? PASS : FAIL, `${hits.length} client files with an Effect fingerprint${hits.length ? `: ${hits.slice(0, 5).join(", ")}` : ""} (want 0)`));
  rows.push(row("bundle-budget", budget.exit === 0 ? PASS : budget.exit === null ? SKIP : FAIL, budget.exit === null ? "bundle:budget not run (--skip-build)" : `bundle:budget exit ${budget.exit}; ${budget.line ?? "no summary line"}`));
  return rows;
}

/** The numbers of bundle-budget's summary line, `handler.mjs 21.2 MB (budget 25.0 MB); 122 server chunks.` */
export function budgetLine(output) {
  const found = /handler\.mjs ([\d.]+) MB \(budget ([\d.]+) MB\); (\d+) server chunks\.?/.exec(output);
  return found ? { line: found[0], handlerMb: Number(found[1]), budgetMb: Number(found[2]), chunks: Number(found[3]) } : null;
}

/** AC 4: the lint rule fires outside the server paths and stays quiet inside them. `results` maps a probe path to its eslint messages. */
export function lintRows(results) {
  return [
    ...LINT_REJECT.map(path => { const n = restrictedImports(results[path] ?? []); return row(`lint-rejects-${path}`, n === 2 ? PASS : FAIL, `${n} no-restricted-imports errors (want 2: "effect" and "effect/Data")`); }),
    ...LINT_ALLOW.map(path => { const messages = results[path]; const n = restrictedImports(messages ?? []); return row(`lint-allows-${path}`, messages && n === 0 ? PASS : FAIL, messages ? `${n} no-restricted-imports errors (want 0)` : "no lint result"); }),
  ];
}

/** PASS only with every row PASS. A SKIP makes the run INCOMPLETE (exit 2), never a pass. */
export function verdict(rows) {
  if (rows.some(r => r.status === FAIL)) return { verdict: "FAIL", code: 1 };
  if (rows.some(r => r.status !== PASS)) return { verdict: "INCOMPLETE", code: 2 };
  return { verdict: "PASS", code: 0 };
}

export function report({ rows, responses, runtime, budget, handlerBytes, clientScanned, at, verdict: v }) {
  const table = rows.map(r => `| \`${r.id}\` | ${r.status} | ${r.detail.replace(/\|/g, "\\|")} |`).join("\n");
  const captures = SCENARIOS.map(s => {
    const r = responses[s.path];
    return r ? `| \`${s.path}\` | ${r.status} | \`${r.text.replace(/\|/g, "\\|").slice(0, 160)}\` | \`${r.headers["x-route-log"] ?? ""}\` |` : `| \`${s.path}\` | none | | |`;
  }).join("\n");
  return `# fxp-effect-http-verify (#627)

Verdict: **${v.verdict}** at ${at}

| Row | Status | Detail |
|---|---|---|
${table}

## Worker responses (workerd, runtime ${runtime ?? "unknown"})

| Path | Status | Body | x-route-log |
|---|---|---|---|
${captures}

## Bundle

- handler.mjs: ${handlerBytes === null ? "not built" : `${(handlerBytes / 1e6).toFixed(1)} MB`}${budget?.budgetMb ? ` (budget ${budget.budgetMb} MB), ${budget.chunks} server chunks` : ""}
- Client files scanned: ${clientScanned ?? "none"}
`;
}
