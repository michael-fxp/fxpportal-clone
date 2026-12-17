#!/usr/bin/env node
// Verifies issue #627 (Effect 4 phase 0) on the real artifacts. Usage: node verify.mjs [--skip-build] [--out DIR]. See SKILL.md.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { BRIDGE, LINT_ALLOW, LINT_REJECT, LINT_SOURCE, SCENARIOS, budgetLine, clientRows, fingerprintCount, lintRows, parseArgs, report, usageError, verdict, versionRow, workerRows, workerSource } from "./lib.mjs";

const ROOT = resolve(import.meta.dirname, "../../..");
const PORTAL = join(ROOT, "apps/portal");
const WRANGLER = join(PORTAL, "node_modules/.bin/wrangler");
const HANDLER = join(PORTAL, ".open-next/server-functions/default/apps/portal/handler.mjs");
const sleep = ms => new Promise(done => setTimeout(done, ms));
const tmp = process.env.TMPDIR;

const args = parseArgs(process.argv.slice(2));
const problem = usageError(args) ?? (tmp ? null : "TMPDIR is not set. Export TMPDIR=/Volumes/external-ssd/tmp/ (wrangler and Miniflare write there).");
if (problem) { console.error(problem); process.exit(3); }

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const out = resolve(args.out ?? join(tmp, "fxp-e627-verify", stamp));
const scratch = mkdtempSync(join(tmp, "fxp-e627-scratch-"));
mkdirSync(out, { recursive: true });
let wrangler = null;

const freePort = () => new Promise((done, fail) => { const server = createServer(); server.listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => done(port)); }); server.on("error", fail); });

/** Files under `dir` ending in `.js` or `.mjs`. */
const scripts = dir => existsSync(dir) ? readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile() && /\.m?js$/.test(e.name)).map(e => join(e.parentPath, e.name)) : [];

function scanClient() {
  const files = [...scripts(join(PORTAL, ".next/static")), ...scripts(join(PORTAL, ".open-next/assets"))];
  return { scanned: files.length, hits: files.filter(file => fingerprintCount(readFileSync(file, "utf8")) > 0).map(file => file.slice(PORTAL.length + 1)) };
}

/** Build the Worker as the deploy does and let the repo's own budget judge it. Its output is the evidence. */
function runBudget() {
  const result = spawnSync("pnpm", ["--filter", "@fxp/portal", "run", "bundle:budget"], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28, env: process.env });
  writeFileSync(join(out, "bundle-budget.log"), `${result.stdout}${result.stderr}`);
  return { exit: result.status, ...budgetLine(result.stdout) };
}

/** Bundle the scratch Worker with minify, as a positive control for the fingerprint scan. */
function controlCount() {
  const run = spawnSync(WRANGLER, ["deploy", "--dry-run", "--minify", "--outdir", join(scratch, "dist")], { cwd: scratch, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`Bundling the scratch Worker failed:\n${run.stdout}${run.stderr}`);
  return scripts(join(scratch, "dist")).reduce((most, file) => Math.max(most, fingerprintCount(readFileSync(file, "utf8"))), 0);
}

async function startWorker() {
  const port = await freePort(), inspector = await freePort();
  wrangler = spawn(WRANGLER, ["dev", "--local", "--port", String(port), "--inspector-port", String(inspector), "--persist-to", join(scratch, "state")], { cwd: scratch, stdio: ["ignore", "pipe", "pipe"], detached: true });
  let log = "";
  for (const stream of [wrangler.stdout, wrangler.stderr]) stream.on("data", chunk => { log += chunk; });
  for (let i = 0; i < 120; i++) {
    if (wrangler.exitCode !== null) break;
    try { if ((await fetch(`http://127.0.0.1:${port}/runtime`)).ok) return port; } catch { /* not up yet */ }
    await sleep(500);
  }
  throw new Error(`The scratch Worker did not start:\n${log.replace(/\x1b\[[0-9;]*m/g, "").slice(-2000)}`);
}

async function driveWorker(port) {
  const get = async path => {
    try {
      const response = await fetch(`http://127.0.0.1:${port}${path}`);
      const text = await response.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* not JSON */ }
      return { status: response.status, text, json, headers: Object.fromEntries(response.headers) };
    } catch { return null; }
  };
  const responses = Object.fromEntries(await Promise.all(SCENARIOS.map(async s => [s.path, await get(s.path)])));
  return { runtime: (await get("/runtime"))?.json?.userAgent ?? null, responses };
}

/** ESLint on stdin, named as if the file sat at `path` under apps/portal. Nothing is written to the repo. */
function lintAs(path) {
  const run = spawnSync("pnpm", ["exec", "eslint", "--stdin", "--stdin-filename", path, "-f", "json"], { cwd: PORTAL, input: LINT_SOURCE, encoding: "utf8" });
  try { return JSON.parse(run.stdout)[0]?.messages ?? null; } catch { return null; }
}

try {
  writeFileSync(join(scratch, "worker.ts"), workerSource(join(ROOT, BRIDGE)));
  writeFileSync(join(scratch, "wrangler.jsonc"), JSON.stringify({ name: "fxp-e627-verify", main: "worker.ts", compatibility_date: "2026-10-20", compatibility_flags: ["nodejs_compat"] }));
  symlinkSync(join(PORTAL, "node_modules"), join(scratch, "node_modules"));

  const pkg = JSON.parse(readFileSync(join(PORTAL, "package.json"), "utf8"));
  const installedFile = join(PORTAL, "node_modules/effect/package.json");
  const rows = [versionRow({ spec: pkg.dependencies?.effect, installed: existsSync(installedFile) ? JSON.parse(readFileSync(installedFile, "utf8")).version : null })];

  const port = await startWorker();
  const { runtime, responses } = await driveWorker(port);
  rows.push(...workerRows({ runtime, responses }));

  const control = controlCount();
  const budget = args.skipBuild ? { exit: null } : runBudget();
  const built = existsSync(HANDLER);
  const client = args.skipBuild && !built ? { scanned: null, hits: [] } : scanClient();
  rows.push(...clientRows({ ...client, control, budget }));
  rows.push(...lintRows(Object.fromEntries([...LINT_REJECT, ...LINT_ALLOW].map(path => [path, lintAs(path)]))));

  const result = verdict(rows);
  const handlerBytes = built ? statSync(HANDLER).size : null;
  const text = report({ rows, responses, runtime, budget, handlerBytes, clientScanned: client.scanned, at: new Date().toISOString(), verdict: result });
  writeFileSync(join(out, "report.md"), text);
  writeFileSync(join(out, "report.json"), JSON.stringify({ verdict: result.verdict, rows, responses, runtime, handlerBytes, budget, client }, null, 2));
  console.log(text);
  console.log(`Evidence: ${out}`);
  process.exitCode = result.code;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 3;
} finally {
  if (wrangler?.pid) { try { process.kill(-wrangler.pid, "SIGKILL"); } catch { /* gone */ } }
  rmSync(scratch, { recursive: true, force: true });
}
