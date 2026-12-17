#!/usr/bin/env node
// PRD #535 (shell under 1 s), issue #551: checks AC 5, 11 and 12 on production (default) or staging. Read-only. See SKILL.md.
//   node verify.mjs [--target production|staging] [--since ISO] [--min-samples N] [--out DIR] [--perf-json FILE ...]
//                   [--measure --staff-email-file F --staff-password-file F --player-email-file F --player-password-file F --player-id ID]
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { TARGETS, checks, isReadOnlySql, parseArgs, perfTable, report, routeStats, usageError, verdict, windowOf } from "./lib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PORTAL = resolve(HERE, "../../../apps/portal");
const args = parseArgs(process.argv.slice(2));
const problem = usageError(args);
if (problem) { console.error(`Usage error: ${problem}\nnode verify.mjs [--target production|staging] [--since ISO] [--min-samples N] [--out DIR] [--perf-json FILE ...] [--measure ...]`); process.exit(3); }
const target = TARGETS[args.target];
const now = Date.now(), at = new Date(now).toISOString();
const out = resolve(args.out ?? join(process.env.TMPDIR ?? tmpdir(), "fxp-e535-verify", `${args.target}-${at.replace(/[:.]/g, "-")}`));

// ---------- D1: reads only ----------
const WRANGLER = join(PORTAL, "node_modules/.bin/wrangler");
function read(sql) {
  if (!isReadOnlySql(sql)) throw new Error(`read-only query refused: ${sql.slice(0, 60)}`);
  const run = spawnSync(WRANGLER, ["d1", "execute", target.db, "--env", target.env, "--remote", "--json", "--command", sql], { cwd: PORTAL, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`wrangler d1 execute failed (exit ${run.status}); run \`wrangler login\` with access to ${target.db}`);
  return JSON.parse(run.stdout)[0]?.results ?? [];
}

// ---------- perf:baseline (signed-in page loads, Server-Timing, CLS) ----------
function measure() {
  const env = { ...process.env };
  const fromFile = (file, name) => { if (file) env[name] = readFileSync(file, "utf8").trim(); };
  fromFile(args.files.staffEmail, "PERF_STAFF_EMAIL"); fromFile(args.files.staffPassword, "PERF_STAFF_PASSWORD");
  fromFile(args.files.playerEmail, "PERF_PLAYER_EMAIL"); fromFile(args.files.playerPassword, "PERF_PLAYER_PASSWORD");
  const extra = args.playerId ? ["--player-id", args.playerId] : [];
  console.error(`perf:baseline on ${target.url} (5 runs a page, a few minutes)...`);
  const run = spawnSync("pnpm", ["--silent", "perf:baseline", "--url", target.url, ...extra], { cwd: PORTAL, env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "inherit"] });
  const file = run.stdout.match(/^Raw runs: (.+)$/m)?.[1];
  if (!file) throw new Error(`perf:baseline wrote no results (exit ${run.status})`);
  return file.trim();
}

async function main() {
  const columns = read("PRAGMA table_info(web_vitals)").map(row => row.name);
  const oldest = columns.length ? read("SELECT min(recorded_at) AS oldest FROM web_vitals")[0]?.oldest ?? null : null;
  const window = windowOf({ now, since: args.since, oldest });
  const from = new Date(window.from).toISOString();
  const samples = columns.length ? read(`SELECT route, metric, value FROM web_vitals WHERE recorded_at >= '${from}'`) : [];
  const stats = routeStats(samples);

  const signedOut = await fetch(`${target.url}/players`, { redirect: "manual" }).catch(() => null);
  const anonymousTiming = signedOut ? signedOut.headers.get("server-timing") ?? "" : null;

  const perfFiles = [...args.perfJson];
  if (args.measure) perfFiles.push(measure());
  const perf = perfFiles.map(file => JSON.parse(readFileSync(file, "utf8")));
  const wrong = perf.find(file => file.target !== args.target);
  if (wrong) throw new Error(`a --perf-json file is for ${wrong.target}, not ${args.target}`);
  const perfTables = perf.map(perfTable);

  const rows = checks({ target: args.target, columns, recent: samples.length, window, stats, minSamples: args.minSamples, anonymousTiming, perf });
  const markdown = report({ target: args.target, at, rows, stats, window, perfTables });
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "report.md"), markdown);
  writeFileSync(join(out, "report.json"), JSON.stringify({ target: args.target, at, ...verdict(rows), window, rows, stats, perfFiles }, null, 2));
  console.log(markdown);
  console.log(`Report: ${join(out, "report.md")}`);
  process.exitCode = verdict(rows).code;
}

main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(3); });
