#!/usr/bin/env node
// Epic #657 (CV workflow, Approvals Review, Edit player, Onboard Player, CV link switch), driven like a user on a local server or on staging. See SKILL.md.
//   node verify.mjs [run] [--target local|staging] [--yes] [--only 658,659,cv,656,652] [--port 3104] [--out DIR] [--headed] [--no-ardia] [--no-unit] [--keep-data] [--keep-server] [--reuse-server]
//   node verify.mjs cleanup [--target local|staging] [--yes]
// Without --yes nothing is written: the read-only rows run and every scenario row says why it did not. Production is refused before anything runs (by argument, host and environment).
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CHECKS, PREFIX, SHIPPED, STAGING_URL, classify, combine, exitCodeOf, gate, markdown, parseArgs, refusal, renderMeasurements, slotEmail, takeSecret, verdictOf, versionAtLeast } from "./lib.mjs";
import { GhlSwitchOn, REPO, buildFixtures, cleanData, guardGhlSwitch, launchBrowser, makeD1, makeEvidence, runUnit, short, startServer } from "./harness.mjs";
import * as s658 from "./scenarios/658.mjs";
import * as s659 from "./scenarios/659.mjs";
import * as sCv from "./scenarios/cv.mjs";
import * as s656 from "./scenarios/656.mjs";
import * as s652 from "./scenarios/652.mjs";

const argv = process.argv.slice(2);
const refused = refusal(argv, process.env);
if (refused) { console.error(`Refusing to run: ${refused}`); process.exit(3); }
const opts = parseArgs(argv);
if (opts.unknown.length || !["run", "cleanup"].includes(opts.command)) { console.error(`Usage: node verify.mjs [run|cleanup] [--target local|staging] [--yes] [--only 658,659,cv,656,652] [--port N] [--out DIR] [--headed] [--no-ardia] [--no-unit] [--keep-data] [--keep-server] [--reuse-server]. Not understood: ${opts.unknown.join(" ") || opts.command}`); process.exit(3); }
const target = opts.target;
// The staging password leaves the environment here, before any child process (wrangler, tsx, ardia, node) can inherit it. It is held in this constant only, and reaches Playwright's sign-in alone.
const stagingPassword = takeSecret(process.env, opts.stagingPasswordEnv);
process.env.TMPDIR ??= "/Volumes/external-ssd/tmp/";
const SCENES = [s658, s659, sCv, s656, s652];
const secretFile = path => readFileSync(path, "utf8").trim();
const step = message => console.error(`- ${message}`);

if (opts.command === "cleanup") {
  const done = await cleanData(makeD1(target, { yes: opts.yes }), { dry: !opts.yes, prefix: PREFIX });
  console.log(opts.yes ? `Removed ${done.accounts} accounts and the rows that point at them (${done.statements} statements, ${done.deleted} R2 files) on ${target}.` : `Dry run on ${target}: ${done.accounts} accounts, ${done.statements} statements. Rerun with --yes.`);
  process.exit(0);
}

const OUT = resolve(opts.out ?? join(tmpdir(), "fxp-e657-verify", new Date().toISOString().replace(/[:.]/g, "-"))), SHOTS = join(OUT, "shots");
mkdirSync(SHOTS, { recursive: true });

// ---------- the context the scenes share ----------
const rows = new Map(), gates = new Map(), catalog = id => CHECKS.find(check => check.id === id);
const wanted = check => !opts.only || check.issue === "harness" || opts.only.has(check.issue) || opts.only.has(check.scene ?? "") || (check.scene === "cv" && ["653", "654", "655"].some(issue => opts.only.has(issue)));
const record = (id, outcome) => rows.set(id, { ...catalog(id), ...outcome, shots: outcome.shots ?? [] });
const cursor = new Map(), used = new Map(); // `used`: how often each allow-list entry with a cap matched in this run
/** The log lines of every session since the last call (the lines a row's own steps made), judged with the allow-list of the scene. */
const takeLog = () => {
  const log = { network: [], console: [], pageErrors: [] };
  for (const session of ctx.sessions) {
    const at = cursor.get(session) ?? { network: 0, console: 0, pageErrors: 0 };
    log.network.push(...session.log.network.slice(at.network)); log.console.push(...session.log.console.slice(at.console)); log.pageErrors.push(...session.log.pageErrors.slice(at.pageErrors));
    cursor.set(session, session.mark());
  }
  const verdict = classify(log, { scopes: ctx.scopes, target, used });
  const bad = [...verdict.unexpected.network, ...verdict.unexpected.console, ...verdict.unexpected.pageErrors];
  ctx.expected.push(...verdict.expected.map(item => ({ scene: ctx.scene, ...item })));
  ctx.unexpected.push(...bad.map(line => ({ scene: ctx.scene, line })));
  return { clean: verdict.clean, bad, expected: verdict.expected.length };
};
const ctx = {
  opts, target, base: target === "staging" ? STAGING_URL : `http://localhost:${opts.port}`, shotsDir: SHOTS, sessions: [], measure: {}, expected: [], unexpected: [], fixtures: null, creds: {}, ev: null, browser: null, d1: null, server: null, out: OUT, scene: "", scopes: [], used, startedAt: new Date(Date.now() - 120_000).toISOString(),
  /** Staging: stops the run when the GHL sync switch is on (verify.mjs, harness.mjs guardGhlSwitch). A scene calls this before a save that can reach GHL. */
  guardGhl() { if (ctx.d1) guardGhlSwitch(ctx.d1); },
  /** Records a scenario row from its parts (lib.mjs combine) and adds the clean part: what the sessions logged since the last row. A row that is gated, or not asked for, is ignored. */
  row(id, parts, shots = []) {
    if (!catalog(id) || gates.has(id) || !wanted(catalog(id))) return;
    const log = takeLog(), all = [...parts, { label: "clean: no console error, page error or unexpected response of 400 or more since the last check", ok: log.clean, note: log.clean ? `${log.expected} expected` : log.bad.slice(0, 3).join(" | ").slice(0, 220) }];
    rows.set(id, { ...catalog(id), ...combine(all), parts: all, shots: shots ?? [] });
  },
  skip(id, detail) { if (catalog(id) && !gates.has(id) && !rows.has(id) && wanted(catalog(id))) record(id, { result: "SKIP", detail }); },
};

// ---------- read-only rows: the target answers, and the guard refuses production ----------
const probe = async () => ({
  health: await fetch(`${ctx.base}/api/health`).then(res => res.json()).catch(() => null),
  login: await fetch(`${ctx.base}/login`, { redirect: "manual" }).then(res => res.status).catch(() => 0),
});
let seen = await probe();
if (seen.health?.environment === "production") { console.error("Refusing to run: the target says it is production."); process.exit(3); }
const hasAdmin = target === "local" || !!((opts.staffEmailFile && opts.staffPasswordFile) || stagingPassword);
const gateEnv = { target, yes: opts.yes, staff: hasAdmin, version: target === "staging" ? seen.health?.version ?? null : null, unit: opts.unit };
for (const check of CHECKS) { if (!wanted(check)) continue; const blocked = gate(check, gateEnv); if (blocked) { gates.set(check.id, blocked); record(check.id, blocked); } }

{
  const here = fileURLToPath(import.meta.url);
  const viaArg = spawnSync(process.execPath, [here, "--target", "staging", "https://portal.futxperform.com"], { encoding: "utf8", timeout: 30_000 });
  const viaEnv = spawnSync(process.execPath, [here], { encoding: "utf8", timeout: 30_000, env: { ...process.env, APP_URL: "https://portal.futxperform.com" } });
  record("refuse-production", { result: viaArg.status === 3 && viaEnv.status === 3 && /Refusing to run/.test(viaArg.stderr + viaEnv.stderr) ? "PASS" : "FAIL", detail: `a production URL: exit ${viaArg.status}; APP_URL naming production: exit ${viaEnv.status}` });
}
const smoke = () => record("smoke", { result: seen.login === 200 && seen.health?.ready && seen.health.environment === target ? "PASS" : "FAIL", detail: `/login ${seen.login || "no answer"}; /api/health ${seen.health ? `${seen.health.environment}, portal ${seen.health.version}, ready ${seen.health.ready}` : "no answer"}` });
const deployed = () => {
  const version = seen.health?.version, behind = Object.entries(SHIPPED).filter(([, need]) => version && !versionAtLeast(version, need));
  record("deployed", target === "local" ? { result: "PASS", detail: `local checkout (portal ${version ?? "starts with this run"})` }
    : version ? { result: behind.length ? "FAIL" : "PASS", detail: behind.length ? `staging runs ${version} and lacks ${behind.map(([issue, need]) => `#${issue} (${need})`).join(", ")}` : `staging runs ${version}: every issue is on it` } : { result: "SKIP", detail: "/api/health gave no version" });
};
if (target === "staging") { smoke(); deployed(); }

// ---------- the run ----------
const todo = CHECKS.filter(check => wanted(check) && !rows.has(check.id) && !["smoke", "deployed", "refuse-production"].includes(check.id));
const sceneRows = todo.filter(check => check.phase === "scenario" && check.scene);
let phase = "start";
try {
  if (sceneRows.length) {
    const password = randomBytes(18).toString("base64url"), resetToken = randomBytes(32).toString("hex");
    for (const slot of ["admin", "closer", "staff", "ann", "gus", "dee", "await", "proof", "uma", "una", "pat", "quin"]) ctx.creds[slot] = { email: slotEmail(slot, target), password };
    // #656 drives the funds actions (proofs, payments, card links), which only a funds reviewer sees: the throwaway admin, which has the flags. On staging every other scene keeps the seed admin.
    ctx.creds.funds = ctx.creds.admin;
    if (target === "staging") ctx.creds.admin = { email: opts.staffEmailFile ? secretFile(opts.staffEmailFile) : opts.stagingEmail, password: opts.staffPasswordFile ? secretFile(opts.staffPasswordFile) : stagingPassword };
    ctx.resetToken = resetToken;
    ctx.d1 = makeD1(target, { yes: opts.yes });
    // Staging writes to the PRODUCTION GHL location while the sync switch is on: refuse before anything is seeded, written or started (nothing exists yet to clean up).
    try { ctx.guardGhl(); } catch (error) { if (!(error instanceof GhlSwitchOn)) throw error; console.error(`Refusing to run: ${error.message}`); process.exit(3); }
    phase = "server";
    if (target === "local") {
      step("local D1 migrations");
      const migrate = spawnSync("pnpm", ["--filter", "@fxp/portal", "db:migrate:local"], { cwd: REPO, encoding: "utf8", env: process.env });
      if (migrate.status !== 0) throw new Error(`db:migrate:local failed: ${(migrate.stderr || migrate.stdout).split("\n").slice(-4).join(" ").slice(0, 300)}`);
      if (opts.reuseServer) { if (!(await probe()).login) throw new Error(`--reuse-server: nothing answers on ${ctx.base}`); }
      else ctx.server = await startServer({ port: opts.port, mode: "dead", logPath: join(OUT, "server.log"), step });
      seen = await probe();
      smoke(); deployed();
      if (seen.login !== 200) throw new Error(`/login answered ${seen.login} on ${ctx.base}`);
    }
    ctx.browser = await launchBrowser({ headed: opts.headed });
    phase = "seed";
    step(`removing earlier ${PREFIX} data, then seeding it on ${target}`);
    await cleanData(ctx.d1, { prefix: PREFIX });
    if (target === "local") ctx.d1.write("DELETE FROM auth_rate_limits"); // the local sign-in limiter holds the attempts of earlier runs of this checkout
    const ghlFields = target === "staging" ? ctx.d1.read("SELECT id, field_key AS fieldKey, name, data_type AS dataType FROM ghl_fields") : null;
    ctx.fixtures = buildFixtures({ target, password, resetToken, ghlFields });
    if (ctx.fixtures.setup) ctx.d1.write(ctx.fixtures.setup);
    for (const slot of ["settings", "admin", "closer", "staff", "pricing", "ann", "gus", "dee", "await", "proof", "uma", "una", "edit", "cvlinks"]) {
      if (ctx.fixtures.create[slot]) ctx.d1.write(ctx.fixtures.create[slot]);
    }
    ctx.ev = makeEvidence(ctx);
    phase = "scenes";
    for (const mod of SCENES) {
      const mine = mod.scene.rows.filter(id => catalog(id) && wanted(catalog(id)) && !gates.has(id));
      if (!mine.length) continue;
      ctx.guardGhl(); // outside the scene's own try: a switch that was turned on mid-run stops the run, and the catch below leaves the rest as SKIP and still cleans up
      step(`scene ${mod.scene.id}`);
      ctx.scene = mod.scene.id; ctx.scopes = mod.scene.scopes;
      try { await mod.run(ctx); } catch (error) { if (error instanceof GhlSwitchOn) throw error; console.error(`scene ${mod.scene.id} stopped: ${short(error)}`); for (const id of mine) ctx.skip(id, `did not finish: the scene stopped (${short(error)})`); }
      for (const id of mine) ctx.skip(id, "did not run (the scene ended before this row)");
      takeLog(); // what the evidence shots and the last steps logged after the final row
    }
  }
  phase = "unit";
  for (const check of todo.filter(item => item.phase === "unit")) { step(`unit tests of ${check.id}`); record(check.id, runUnit(check)); }
} catch (error) {
  console.error(`Stopped in ${phase}: ${short(error)}`);
  for (const check of todo) if (!rows.has(check.id) && check.id !== "cleanup") record(check.id, { result: "SKIP", detail: `did not run: stopped in ${phase} (${short(error)})` });
} finally {
  // ----- Ardia and the run-wide rows, then cleanup -----
  const driver = ctx.ev?.driver;
  let closed = true;
  if (driver) closed = await ctx.ev.close().catch(() => false);
  const judged = driver?.name === "ardia" ? driver.judge() : { expected: [], unexpected: [] };
  if (wanted(catalog("ardia")) && !gates.has("ardia") && ctx.ev) record("ardia", driver.name === "ardia"
    ? { result: driver.count > 0 && closed ? "PASS" : "FAIL", detail: `${driver.count} shots in Ardia, profile ${opts.ardiaProfile}; the tab was ${closed ? "closed" : "NOT closed"}; the tab logged ${judged.unexpected.length} unexpected and ${judged.expected.length} expected problems${driver.notes.length ? `; notes: ${driver.notes.slice(0, 3).join(" | ")}` : ""}` }
    : { result: "SKIP", detail: `Ardia was not reachable or --no-ardia: ${driver.count} shots by Playwright headless instead` });
  if ((ctx.sessions.length || driver?.name === "ardia") && wanted(catalog("clean-run")) && !gates.has("clean-run")) {
    const expectedAll = [...ctx.expected, ...judged.expected], unexpectedAll = [...ctx.unexpected.map(item => `${item.scene}: ${item.line}`), ...judged.unexpected.map(line => `ardia ${line}`)];
    record("clean-run", { result: unexpectedAll.length ? "FAIL" : "PASS", detail: unexpectedAll.length
      ? `${unexpectedAll.length} unexpected (${unexpectedAll.slice(0, 3).join(" | ").slice(0, 400)})`
      : `${ctx.sessions.length} Playwright sessions and the Ardia tab: 0 console errors, 0 page errors, 0 unexpected responses of 400 or more; ${expectedAll.length} expected, allow-listed with a reason: ${[...new Set(expectedAll.map(item => item.reason))].join(" / ").slice(0, 900) || "none"}` });
  }
  for (const session of ctx.sessions) await session.context.close().catch(() => undefined);
  await ctx.browser?.close().catch(() => undefined);
  if (wanted(catalog("cleanup")) && !gates.has("cleanup") && ctx.fixtures) {
    const detail = [];
    try {
      if (opts.keepData) detail.push(`--keep-data: the ${PREFIX} rows stay (remove them with: node verify.mjs cleanup --target ${target} --yes)`);
      else { const done = await cleanData(ctx.d1, { prefix: PREFIX }); detail.push(`removed ${done.accounts} accounts and the rows that point at them (${done.statements} statements${done.deleted ? `, ${done.deleted} R2 files` : ""})`); }
      if (ctx.server && !opts.keepServer) detail.push((await ctx.server.stop()) ? `the server on ${opts.port} is stopped` : `the server on ${opts.port} did NOT stop`);
      else if (ctx.server) detail.push(`--keep-server: the server on ${opts.port} (process group ${ctx.server.pgid}) keeps running`);
      record("cleanup", { result: detail.some(text => /NOT/.test(text)) ? "FAIL" : "PASS", detail: detail.join("; ") });
    } catch (error) { record("cleanup", { result: "FAIL", detail: `cleanup failed: ${short(error)}; run node verify.mjs cleanup --target ${target} --yes` }); }
  } else if (ctx.server && !opts.keepServer) await ctx.server.stop().catch(() => undefined);
}

// ---------- report ----------
for (const check of CHECKS) if (wanted(check) && !rows.has(check.id)) record(check.id, { result: "SKIP", detail: check.id === "cleanup" ? "nothing was seeded" : "did not run" });
const ordered = CHECKS.filter(check => rows.has(check.id)).map(check => rows.get(check.id));
const title = `Epic #657 on ${target} (${ctx.base}${seen.health?.version ? `, portal ${seen.health.version}` : ""}), ${new Date().toISOString().slice(0, 16)}Z`;
const md = `${markdown(title, ordered, { shotsBase: "shots/" })}\n\n${renderMeasurements(ctx.measure)}\n`;
writeFileSync(join(OUT, "report.md"), md);
writeFileSync(join(OUT, "report.json"), JSON.stringify({
  title, checkedAt: new Date().toISOString(), target, base: ctx.base, portalVersion: seen.health?.version ?? null, verdict: verdictOf(ordered), evidenceDriver: ctx.ev?.driver?.name ?? null, ardiaProfile: opts.ardiaProfile,
  checks: ordered.map(row => ({ id: row.id, issue: row.issue, ac: row.ac, rule: row.rule, result: row.result, detail: row.detail, parts: row.parts, shots: (row.shots ?? []).map(path => path.split("/").pop()) })),
  traces: ctx.sessions.map(session => ({ as: session.log.as, width: session.log.width, writes: session.log.trace })).filter(item => item.writes.length),
  measurements: ctx.measure, expectedErrors: ctx.expected, unexpectedErrors: ctx.unexpected, ardiaLogs: ctx.ev?.driver?.logs ?? [], ardiaNotes: ctx.ev?.driver?.notes ?? [],
}, null, 2));
console.log(md);
console.log(`\nReport: ${join(OUT, "report.md")}\nJSON: ${join(OUT, "report.json")}\nScreenshots: ${SHOTS}`);
process.exit(exitCodeOf(verdictOf(ordered)));
