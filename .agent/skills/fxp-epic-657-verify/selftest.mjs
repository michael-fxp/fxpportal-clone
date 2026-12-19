#!/usr/bin/env node
// Controls for verify.mjs: the production guard, the read-only SQL rule, the gate (no row turns PASS without a run), the catalog (a row for every acceptance criterion), the allow-list, the two
// measurements, the report, and the fixture and cleanup SQL. Fast, no server and no database. `--browser` also runs the page scripts (blur, measure) in headless Chromium on a tiny page.
// Usage: node selftest.mjs [--browser]
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CHECKS, GHL_SWITCH_SQL, PREFIX, SHIPPED, STAGING_URL, classify, combine, exitCodeOf, gate, ghlSwitchRefusal, heightVerdict, isReadOnlySql, markdown, mayPressUpdate, parseArgs, parseBaselineHeights, parseParityBefore, parityTable, refusal, renderMeasurements, slotEmail, takeSecret, textPdf, verdictOf, versionAtLeast, contactId, submissionId } from "./lib.mjs";
import { Ardia, GhlSwitchOn, cleanupOnSignal, ghlEventsSince, guardGhlSwitch, logSize, r2Put } from "./harness.mjs";
import { CLEANUP_COLUMNS_SQL, FOREIGN_KEYS_SQL, cleanupSql, cleanupTargets, r2Prefixes } from "./cleanup.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), PORTAL = resolve(HERE, "../../../apps/portal");
let failures = 0, passes = 0;
const expect = (name, ok, detail = "") => { if (ok) passes++; else { failures++; console.log(`FAIL ${name}${detail ? `: ${detail}` : ""}`); } };

// ---- guard: production in any form is refused; local and staging are allowed ----
for (const args of [["https://portal.futxperform.com"], ["--target", "production"], ["portal-db-production"], ["--env", "production"], ["https://example.com/x"], ["--target", "staging", "https://portal-staging.futxperform1.workers.dev.evil.com"]])
  expect(`refuses ${args.join(" ")}`, refusal(args) !== null);
for (const args of [[], ["--yes", "--out", "/tmp/out"], ["--target", "staging"], [STAGING_URL], ["http://localhost:3104/login"], ["http://127.0.0.1:3104"]]) expect(`allows ${args.join(" ") || "no args"}`, refusal(args) === null, String(refusal(args)));
for (const name of ["APP_URL", "CLOUDFLARE_ENV", "WRANGLER_ENV"]) expect(`refuses ${name}=production`, refusal([], { [name]: "https://portal.futxperform.com" }) !== null || refusal([], { [name]: "production" }) !== null);
expect("refuses the production dotenvx key", refusal([], { DOTENV_PRIVATE_KEY_PRODUCTION: "x" }) !== null);
const live = spawnSync(process.execPath, [join(HERE, "verify.mjs"), "--target", "staging", "https://portal.futxperform.com", "--yes"], { encoding: "utf8", timeout: 30_000 });
expect("verify.mjs exits 3 on a production URL before any work", live.status === 3 && /Refusing to run/.test(live.stderr), `exit ${live.status}`);
const usage = spawnSync(process.execPath, [join(HERE, "verify.mjs"), "--bogus"], { encoding: "utf8", timeout: 30_000 });
expect("verify.mjs exits 3 on an unknown flag", usage.status === 3, `exit ${usage.status}`);

// ---- read-only SQL: what a staging read may send ----
for (const sql of ["SELECT 1", " with x as (select 1) select * from x", "PRAGMA table_info(account)", "SELECT id FROM account WHERE note = 'DELETE me'"]) expect(`read-only: ${sql}`, isReadOnlySql(sql));
for (const sql of ["DELETE FROM account", "SELECT 1; DELETE FROM account", "INSERT INTO x VALUES (1)", "UPDATE portal_settings SET value = 'on'", "WITH x AS (SELECT 1) DELETE FROM account", "DROP TABLE account"]) expect(`not read-only: ${sql}`, !isReadOnlySql(sql));

// ---- args ----
const parsed = parseArgs(["--yes", "--only", "656,652", "--port", "3200", "--baseline-dir", "/b", "--no-unit"]);
expect("parseArgs", parsed.command === "run" && parsed.yes && parsed.only.has("652") && parsed.port === 3200 && parsed.baselineDir === "/b" && parsed.unit === false && parsed.target === "local" && !parsed.unknown.length);
expect("parseArgs flags an unknown flag", parseArgs(["--nope"]).unknown.includes("--nope"));
expect("the staging password comes from an environment variable named, never from an argument", parseArgs([]).stagingPasswordEnv === "STAGING_SEED_PASSWORD" && !("stagingPassword" in parseArgs([])));

// ---- versions and the gate ----
expect("versionAtLeast", versionAtLeast("0.203.1", "0.203.0") && versionAtLeast("0.203.0", "0.203.0") && !versionAtLeast("0.202.9", "0.203.0") && versionAtLeast("1.0.0", "0.203.0"));
const sceneRow = CHECKS.find(check => check.id === "656-ac3"), unitRow = CHECKS.find(check => check.id === "656-ac8"), localOnly = CHECKS.find(check => check.id === "652-ac2");
expect("a scenario row without --yes is SKIP, never PASS", gate(sceneRow, { target: "local", yes: false })?.result === "SKIP");
expect("a scenario row with --yes runs locally", gate(sceneRow, { target: "local", yes: true }) === null);
expect("on staging a scenario row needs an admin's credentials", gate(sceneRow, { target: "staging", yes: true, staff: false })?.result === "SKIP" && gate(sceneRow, { target: "staging", yes: true, staff: true }) === null);
expect("Update (#652 AC2) runs only locally", gate(localOnly, { target: "staging", yes: true, staff: true })?.result === "SKIP");
expect("a unit row runs without --yes and honours --no-unit", gate(unitRow, { target: "local", yes: false, unit: true }) === null && gate(unitRow, { target: "local", yes: false, unit: false })?.result === "SKIP");
expect("an issue that staging does not run yet fails its rows", gate(sceneRow, { target: "staging", yes: true, staff: true, version: "0.196.0" })?.result === "FAIL" && gate(sceneRow, { target: "staging", yes: true, staff: true, version: SHIPPED[656] }) === null);

// ---- the catalog: a row for every acceptance criterion; ids are unique ----
const ids = CHECKS.map(check => check.id);
expect("row ids are unique", new Set(ids).size === ids.length);
const COUNT = { 658: 5, 659: 6, 653: 5, 654: 5, 655: 6, 656: 9, 652: 7 }; // acceptance criteria of each issue (656 AC4 has a row for each width; 652 and 656 AC7/AC8 are the screenshots and the unit tests)
for (const [issue, count] of Object.entries(COUNT)) expect(`#${issue} has ${count} rows`, CHECKS.filter(check => check.issue === issue).length === count, `${CHECKS.filter(check => check.issue === issue).length}`);
expect("every scenario row names its scene and every unit row its tests", CHECKS.filter(check => check.phase === "scenario" && check.issue !== "harness").every(check => check.scene) && CHECKS.filter(check => check.phase === "unit").every(check => check.tests?.length));
expect("the harness rows are in the catalog", ["smoke", "refuse-production", "deployed", "clean-run", "ardia", "cleanup"].every(id => ids.includes(id)));

// ---- verdict, combine, report ----
expect("combine: every part must hold", combine([{ ok: true }, { ok: true }]).result === "PASS" && combine([{ ok: true }, { ok: false }]).result === "FAIL" && combine([{ ok: true }, { ok: null }]).result === "SKIP" && combine([{ ok: false }, { ok: null }]).result === "FAIL");
expect("verdictOf", verdictOf([{ result: "PASS" }]) === "PASS" && verdictOf([{ result: "PASS" }, { result: "SKIP" }]) === "INCOMPLETE" && verdictOf([{ result: "SKIP" }, { result: "FAIL" }]) === "FAIL");
expect("exit codes", exitCodeOf("PASS") === 0 && exitCodeOf("FAIL") === 1 && exitCodeOf("INCOMPLETE") === 2);
const report = markdown("T", [{ issue: "656", ac: "AC1", rule: "a | b", result: "PASS", detail: "x\ny", shots: ["/a/b.png"] }], { shotsBase: "shots/" });
expect("markdown keeps one row on one line and links the evidence", report.includes("[b.png](shots/b.png)") && !/a \| b/.test(report) && /Verdict: \*\*PASS\*\*/.test(report));

// ---- the allow-list: a refusal the check provokes is expected with a reason; anything else is not ----
const only = (lines, scopes = []) => classify({ network: lines, console: [], pageErrors: [] }, { scopes });
expect("a 409 the #654 check provokes is expected in its scene only", only(["POST /api/player/cv/answers/submit 409"], ["654"]).clean && !only(["POST /api/player/cv/answers/submit 409"], ["653"]).clean);
expect("a 500 is never expected", !only(["POST /api/player/cv/answers/submit 500"], ["654"]).clean);
expect("a write the server answered and the page cut is not a failed write", only(["POST /api/player/cv/answers/submit cut after 200"]).clean && only(["PUT /api/players/x/partners cut after 204"]).clean);
expect("a write that got no answer is a failure", !only(["POST /api/player/cv/answers/submit failed net::ERR_ABORTED"]).clean && !only(["PUT /api/players/x/partners failed net::ERR_CONNECTION_RESET"]).clean);
expect("a write cut after a 4xx or 5xx answer is not excused", !only(["POST /api/x cut after 500"]).clean);
expect("a cancelled GET is expected, a missing GET is not", only(["GET /api/notifications?limit=5 failed net::ERR_ABORTED"]).clean && !only(["GET /api/players 404"]).clean);
expect("local-only entries do not apply on staging", !classify({ network: ["GET /_next/static/chunks/x.js 404"], console: [], pageErrors: [] }, { target: "staging" }).clean && classify({ network: ["GET /_next/static/chunks/x.js 404"], console: [], pageErrors: [] }, { target: "local" }).clean);
expect("a dev chunk 404 whose address Ardia redacted is the same entry", only(["GET /_next/static/chunks/[redacted] 404"]).clean);
expect("a bell poll 500 is allowed on local only", classify({ network: ["GET /api/notifications?limit=5 500"] }, { target: "local" }).clean && !classify({ network: ["GET /api/notifications?limit=5 500"] }, { target: "staging" }).clean);
expect("any other 500 stays unexpected on local", !classify({ network: ["GET /api/players 500"] }, { target: "local" }).clean);
expect("a page error always fails", !classify({ network: [], console: [], pageErrors: ["boom"] }).clean);
expect("a console error fails, the echo of an allow-listed response does not", !classify({ network: [], console: ["error: boom"], pageErrors: [] }).clean
  && classify({ network: ["POST /api/player/cv/answers/submit 409"], console: ["error: Failed to load resource: the server responded with a status of 409 (Conflict)"], pageErrors: [] }, { scopes: ["654"] }).clean);

// ---- measurement 1 (#656): the baseline, half its height ----
const baselineMd = "| Page height, forms as shipped (px) | 5078 | 6907 | 3502 | 5022 |";
expect("parseBaselineHeights reads the four numbers", JSON.stringify(parseBaselineHeights(baselineMd)) === JSON.stringify({ awaiting: { 1440: 5078, 390: 6907 }, proofs: { 1440: 3502, 390: 5022 } }) && parseBaselineHeights("nothing") === null);
expect("heightVerdict: half is the limit", heightVerdict(2539, 5078).ok && !heightVerdict(2540, 5078).ok && heightVerdict(2198, 5078).ratio === 0.43);

// ---- measurement 2 (#659): parity ----
const table = parityTable({ page: { Overview: ["Level", "Position", "Balance"], Assets: ["CV Link"] }, modal: { Overview: ["Level", "Primary Position", "Secondary Position"], Assets: ["CV Link"] }, readOnly: ["Balance"], alias: { Position: ["Primary Position", "Secondary Position"] } });
expect("parityTable counts editable rows and what sits in its tab", table.editable === 3 && table.inSameTab === 3 && table.missing === 0, JSON.stringify(table));
expect("parityTable flags a row that is in another tab or missing", parityTable({ page: { Assets: ["CV Link"] }, modal: { Overview: ["CV Link"], Assets: [] } }).elsewhere === 1 && parityTable({ page: { Assets: ["CV Link"] }, modal: { Assets: [] } }).missing === 1);
expect("parseParityBefore reads the before counts", JSON.stringify(parseParityBefore("**Editable page rows:** 84. **In the same-named tab in the modal:** 64. **Elsewhere or missing:** 20")) === JSON.stringify({ editable: 84, inSameTab: 64, elsewhere: 20 }));
const md = renderMeasurements({ heights: { awaiting: { 1440: 2198 } }, facts: { awaiting: { expiry: 1 } }, fold: { awaiting: { status: true, amount: true, expiry: true, action: true } } });
expect("renderMeasurements prints the height table with the limit", /\| awaiting \| 1440 \| 5078 \| 2198 \| 2539 \| 0.43 \| within \|/.test(md) && /duplicate facts/.test(md) && /above the fold/.test(md));

// ---- test data ids ----
expect("slot emails are prefixed, and on staging go only to Resend's test inbox", slotEmail("ann", "local") === `${PREFIX}-ann@example.test` && slotEmail("ann", "staging") === `delivered+${PREFIX}-ann@resend.dev`);
expect("the CV link players are GHL contacts (not skipped-), every other CV player is portal-only", contactId("cva") === `${PREFIX}-ct-cva` && contactId("ann") === `skipped-${PREFIX}-ann` && submissionId("await") === `${PREFIX}-sub-await`);
const pdf = textPdf(["Hello (world)"]);
expect("textPdf makes a PDF with a text layer", pdf.subarray(0, 8).toString() === "%PDF-1.4" && pdf.toString("latin1").includes("(Hello \\(world\\)) Tj") && pdf.toString("latin1").trimEnd().endsWith("%%EOF"));

// ---- fixtures.mts: every id and email carries the prefix, no seed token survives, staging mail goes to resend.dev only ----
for (const target of ["local", "staging"]) {
  const run = spawnSync(join(PORTAL, "node_modules/.bin/tsx"), [join(HERE, "fixtures.mts")], { cwd: PORTAL, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, env: { ...process.env, E657_PASSWORD: "selftest-password-not-real", E657_RESET_TOKEN: "ab".repeat(32), E657_TARGET: target } });
  let out = null;
  try { out = JSON.parse(run.stdout); } catch { /* reported below */ }
  expect(`fixtures.mts (${target}) prints JSON`, run.status === 0 && !!out, (run.stderr || "").split("\n").slice(-3).join(" ").slice(0, 200));
  if (!out) continue;
  const sql = Object.values(out.create).join("\n");
  expect(`fixtures (${target}): slots for every role and player`, ["admin", "closer", "staff", "ann", "gus", "dee", "await", "proof", "uma", "una", "pat", "quin"].every(slot => out.slots[slot]));
  expect(`fixtures (${target}): no seed token survives`, !/seed-sub|seed-pay|QAWAIT|QAPRUF|seed-story/i.test(sql));
  expect(`fixtures (${target}): the letter fields of the Awaiting record are renamed`, /UPDATE payment_plans SET strategy_call_on[^;]*e657verify-sub-await/.test(sql));
  expect(`fixtures (${target}): the CV link players: 3 portal CVs, 1 legacy, 1 without a CV`, out.cvlinks.length === 5 && out.cvlinks.filter(item => item.fileKey).length === 3 && out.cvlinks.every(item => item.contactId.startsWith(`${PREFIX}-ct-`)));
  expect(`fixtures (${target}): CV link players carry the Drive link on the contact`, out.cvlinks.filter(item => item.link).every(item => sql.includes(item.link)));
  if (target === "staging") expect("fixtures (staging): no example.test address anywhere", !/@example\.test/.test(sql));
  expect(`fixtures (${target}): the password never appears in clear`, !sql.includes("selftest-password-not-real"));
}

// ---- cleanup: only rows that hold a test id; the accounts last; no expression deeper than SQLite allows ----
const targets = cleanupTargets(["e657verify-admin", "random-parent-id"], ["extra-id"]);
expect("cleanup targets are prefixed or named by the caller", targets.accounts.includes(`${PREFIX}-admin`) && targets.contacts.includes(contactId("cva")) && targets.submissions.includes(`${PREFIX}-cvsub-cva`));
const sql = cleanupSql([{ t: "player_cvs", c: "contact_id" }, { t: "notifications", c: "href" }, { t: "account", c: "id" }, { t: "audit_events", c: "actor_user_id" }], targets, [{ t: "notifications", c: "account_id", r: "account", rc: "id" }]);
expect("cleanup deletes the accounts last", sql.trimEnd().split(";\n").at(-1).startsWith('DELETE FROM "account"'), sql.slice(-200));
expect("cleanup never deletes without a condition", sql.split(";\n").filter(Boolean).every(statement => /WHERE/.test(statement)));
expect("cleanup columns and keys are read by two queries", /pragma_table_info/.test(CLEANUP_COLUMNS_SQL) && /pragma_foreign_key_list/.test(FOREIGN_KEYS_SQL));
expect("every R2 folder the cleanup sweeps holds a test id", r2Prefixes(targets).every(folder => folder.includes(PREFIX)));
expect("a plan a test account made in the app (random id) has its letters folder swept; an empty or odd id gives no folder", (() => { const folders = r2Prefixes({ contacts: ["", "a/b"], submissions: ["ad6aa80d-9bb6-4c19-a8d7-d49f379f56c3", "", "../x"] }); return folders.includes("letters/ad6aa80d-9bb6-4c19-a8d7-d49f379f56c3/") && folders.length === 5; })());


// ---- #673 review round: the safety controls (each one fails on the code before the fix) ----
const source = name => readFileSync(join(HERE, name), "utf8");
const run1 = source("verify.mjs"), harness = source("harness.mjs"), s652 = source("scenarios/652.mjs"), s659 = source("scenarios/659.mjs");

// B1: staging uses the production GHL location, so a `ghl_staging_writes` row (whatever its expiry) stops the run before it starts and between scenes.
expect("B1: no switch row, no refusal; any row refuses, even an expired one", ghlSwitchRefusal([]) === null && ghlSwitchRefusal(undefined) === null
  && /ghl_staging_writes/.test(ghlSwitchRefusal([{ key: "ghl_staging_writes", value: "2020-01-01T00:00:00.000Z" }]) ?? "") && ghlSwitchRefusal([{ key: "ghl_staging_writes", value: "2999-01-01T00:00:00.000Z" }]) !== null);
expect("B1: the switch query is one read-only statement on the setting's key", isReadOnlySql(GHL_SWITCH_SQL) && /portal_settings/.test(GHL_SWITCH_SQL) && /'ghl_staging_writes'/.test(GHL_SWITCH_SQL));
{
  const reads = [], d1 = rows => ({ target: "staging", read: sql => { reads.push(sql); return rows; } });
  let thrown = null;
  try { guardGhlSwitch(d1([{ key: "ghl_staging_writes", value: "2020-01-01T00:00:00.000Z" }])); } catch (error) { thrown = error; }
  expect("B1: guardGhlSwitch throws GhlSwitchOn on staging when a row exists", thrown instanceof GhlSwitchOn && reads.length === 1 && reads[0] === GHL_SWITCH_SQL);
  let quiet = null; try { guardGhlSwitch(d1([])); } catch (error) { quiet = error; }
  expect("B1: guardGhlSwitch is silent on staging when the switch is off", quiet === null);
  let touched = false; guardGhlSwitch({ target: "local", read: () => { touched = true; return [{}]; } });
  expect("B1: a local run never reads or refuses (its GHL is a dead port or a loopback stub)", !touched);
  let failed = null; try { guardGhlSwitch({ target: "staging", read: () => { throw new Error("wrangler failed"); } }); } catch (error) { failed = error; }
  expect("B1: a failed read of the switch stops the run too (fail closed)", failed?.message === "wrangler failed");
}
{
  const seedAt = run1.indexOf("await cleanData(ctx.d1, { prefix: PREFIX })"), startAt = run1.indexOf("ctx.guardGhl()"), sceneGuard = run1.indexOf("ctx.guardGhl(); //"), runAt = run1.indexOf("try { await mod.run(ctx)");
  expect("B1: verify.mjs checks the switch before it removes or seeds anything, and exits 3 on a row", startAt > 0 && startAt < seedAt && /GhlSwitchOn\)\) throw error; console\.error\(`Refusing to run: \$\{error\.message\}`\); process\.exit\(3\)/.test(run1));
  expect("B1: verify.mjs checks the switch at the start of every scene, outside the scene's own try", sceneGuard > startAt && sceneGuard < runAt && run1.slice(sceneGuard, runAt).split("try {").length === 1 && /if \(error instanceof GhlSwitchOn\) throw error/.test(run1));
  const saves = s659.split('name: "Save changes" }).click()').length - 1, guards = s659.split("ctx.guardGhl();").length - 1;
  expect("B1: #659 checks the switch right before each of its Edit player saves, and the scene lets that stop the run", saves === 2 && guards >= saves && s659.split('error?.name === "GhlSwitchOn"').length - 1 === 2);
}

// S1: Update (which writes to GHL when the server allows it) is pressed only on a server whose Preview said writes are refused.
expect("S1: Update is pressed only when Preview says writes.allowed is false", mayPressUpdate({ writes: { allowed: false } }) && !mayPressUpdate({ writes: { allowed: true } }) && !mayPressUpdate({}) && !mayPressUpdate(null) && !mayPressUpdate(undefined) && !mayPressUpdate({ writes: {} }));
expect("S1: the read-only part of #652 asks mayPressUpdate before it presses Update, and records why when it does not", /mayPressUpdate\(first\.json\) \? await update\(admin, box\) : \{ error: "Update not pressed/.test(s652));

// S2: the Edit player audit rows of staging name the seed admin: only their metadata holds the test contact, so cleanup finds them there, and a run counts only its own.
{
  const cleaned = cleanupSql([{ t: "audit_events", c: "actor_user_id" }, { t: "account", c: "id" }], cleanupTargets([], []), []);
  expect("S2: cleanup deletes audit rows by the test id in their metadata (the seed admin is never deleted)", cleaned.split(";\n").some(statement => statement.startsWith('DELETE FROM "audit_events" WHERE') && statement.includes(`metadata_json LIKE '%${PREFIX}%'`)), cleaned.slice(0, 300));
  expect("S2: the audit counts of #659 and #652 only look at rows made since the run started", /datetime\(created_at\) >= datetime\(\$\{quote\(ctx\.startedAt\)\}\)/.test(s659) && /datetime\(created_at\) >= datetime\(\$\{quote\(since\)\}\)/.test(s652));
}

// S3 and nit 9: the staging password never goes into an Ardia script, and an Ardia failure carries no detail; it leaves the environment before any child process starts.
{
  const SECRET = "hunter2-selftest-secret";
  const scripts = [], tab = new Ardia({ base: "https://portal.invalid" });
  tab.navigate = async () => undefined;
  tab.eval = script => { scripts.push(script); throw new Error(`ardia eval failed: ${script}`); };
  tab.browse = () => ({ status: 1, stdout: SECRET, stderr: SECRET });
  let error = null; try { await tab.signIn("admin", async () => [{ name: "session", value: SECRET, path: "/" }]); } catch (caught) { error = caught; }
  expect("S3: a failed Ardia sign-in throws one generic error that holds no detail", error?.message === "Ardia sign-in failed", String(error?.message).slice(0, 80));
  tab.eval = () => 200; tab.browse = () => ({ status: 1, stdout: "", stderr: `cookie ${SECRET}` });
  let second = null; try { await tab.signIn("admin", async () => [{ name: "session", value: SECRET, path: "/" }]); } catch (caught) { second = caught; }
  expect("S3: a failed cookie set (Ardia's stderr) is as generic", second?.message === "Ardia sign-in failed" && !String(second?.message).includes(SECRET));
  const classText = harness.slice(harness.indexOf("export class Ardia"), harness.indexOf("export function makeEvidence"));
  expect("S3: no Ardia script is built from a password, and closing the tab signs the run's session out", !/password/i.test(classText.replace(/\/\*\*[\s\S]*?\*\//g, "")) && /async close\(\) \{[^}]*await this\.signOut\(\)/.test(classText));
  const env = { STAGING_SEED_PASSWORD: SECRET, PATH: "/bin" };
  expect("nit 9: takeSecret hands the value over and leaves the environment without it", takeSecret(env, "STAGING_SEED_PASSWORD") === SECRET && !("STAGING_SEED_PASSWORD" in env) && env.PATH === "/bin" && takeSecret(env, "STAGING_SEED_PASSWORD") === undefined);
  const takeAt = run1.indexOf("takeSecret(process.env"), firstChild = run1.indexOf("spawnSync(");
  expect("nit 9: verify.mjs takes the password out of the environment before it starts any child process, and never reads it from there again", takeAt > 0 && takeAt < firstChild && !/process\.env\[opts\.stagingPasswordEnv\]/.test(run1));
}

// S4: a SIGINT or SIGTERM removes `.dev.vars` and stops the server's process group (process.once("exit") does not run for a signal).
for (const signal of ["SIGINT", "SIGTERM"]) {
  const dir = mkdtempSync(join(tmpdir(), "fxp-e657-selftest-")), marker = join(dir, "dev.vars"), script = join(dir, "child.mjs");
  writeFileSync(marker, "APP_URL=http://127.0.0.1:1\n");
  writeFileSync(script, `import { spawn } from "node:child_process"; import { rmSync } from "node:fs"; import { cleanupOnSignal } from ${JSON.stringify(join(HERE, "harness.mjs"))};
    const sleeper = spawn("sleep", ["120"], { detached: true, stdio: "ignore" }); sleeper.unref();
    cleanupOnSignal(() => { rmSync(${JSON.stringify(marker)}, { force: true }); try { process.kill(-sleeper.pid, "SIGTERM"); } catch {} });
    console.log("ready " + sleeper.pid); setInterval(() => {}, 1000);`);
  const child = spawn(process.execPath, [script], { stdio: ["ignore", "pipe", "inherit"] });
  const pid = await new Promise(done => { let text = ""; child.stdout.on("data", chunk => { text += chunk; const match = /ready (\d+)/.exec(text); if (match) done(Number(match[1])); }); setTimeout(() => done(0), 20_000); });
  child.kill(signal);
  const code = await new Promise(done => { child.once("exit", value => done(value)); setTimeout(() => done(-1), 20_000); });
  await new Promise(done => setTimeout(done, 300));
  const alive = pid ? (() => { try { process.kill(pid, 0); return true; } catch { return false; } })() : true;
  expect(`S4: ${signal} removes the file, stops the process group and exits ${signal === "SIGINT" ? 130 : 143}`, pid > 0 && !existsSync(marker) && !alive && code === (signal === "SIGINT" ? 130 : 143), `pid ${pid}, file ${existsSync(marker) ? "left" : "gone"}, alive ${alive}, exit ${code}`);
  if (alive && pid) try { process.kill(-pid, "SIGKILL"); } catch { /* gone */ }
  rmSync(dir, { recursive: true, force: true });
}
expect("S4: startServer registers that cleanup for its server's group and its .dev.vars, and unregisters it on stop", /cleanupOnSignal\(\(\) => \{ dropDevVars\(\); killGroup\(\)/.test(harness) && /dropSignalHandlers\(\);\s*return !listening/.test(harness));
expect("S4: cleanupOnSignal answers a function that takes its handlers away", (() => { const before = process.listenerCount("SIGTERM"), off = cleanupOnSignal(() => undefined), during = process.listenerCount("SIGTERM"); off(); return during === before + 1 && process.listenerCount("SIGTERM") === before; })());

// S5: AC4's fresh save goes through the Onboard Player form (role locators); only the stale payload is posted by hand.
{
  const s658 = source("scenarios/658.mjs");
  expect("S5: #658 AC4 fills and sends the form for the fresh setup, and posts by fetch only the stale one", /fillOnboardingForm\(closer\.page/.test(s658) && s658.split('fetch("/api/onboarding"').length - 1 === 1 && /ctx\.fixtures\.payloads\.stale/.test(s658) && !/payloads\.fresh,?\s*\)/.test(s658));
}

// nit 7: r2Put checks --yes itself.
for (const args of [["staging", `cv/${PREFIX}/a.pdf`, Buffer.from("x"), {}], ["local", `cv/${PREFIX}/a.pdf`, Buffer.from("x")], ["staging", `cv/${PREFIX}/a.pdf`, Buffer.from("x"), { yes: false }]]) {
  let refused = null; try { r2Put(...args); } catch (error) { refused = error; }
  expect(`nit 7: r2Put without --yes refuses before it runs wrangler (${args[0]})`, /without --yes/.test(refused?.message ?? ""), refused?.message);
}
{ let refused = null; try { r2Put("staging", "cv/someone-else/a.pdf", Buffer.from("x"), { yes: true }); } catch (error) { refused = error; }
  expect("nit 7: with --yes a key that holds no test id is still refused", /no test id/.test(refused?.message ?? ""), refused?.message); }

// nit 1: what the server logged while Preview ran.
{
  const dir = mkdtempSync(join(tmpdir(), "fxp-e657-selftest-")), log = join(dir, "server.log");
  writeFileSync(log, '{"event":"ghl_write_skipped","method":"PUT","path":"/contacts/old"}\n');
  const from = logSize(log);
  appendFileSync(log, "GET /players/import 200\n");
  const quiet = ghlEventsSince(log, from).length;
  appendFileSync(log, '{"event":"ghl_write_skipped","method":"PUT","path":"/contacts/x"}\n{"event":"ghl_write","method":"PUT"}\n');
  expect("nit 1: the server log slice counts GHL write events after the mark, and only those", quiet === 0 && ghlEventsSince(log, from).length === 2);
  rmSync(dir, { recursive: true, force: true });
  expect("nit 1: the Preview check of #652 reads that slice on a local server", /first\.ghlLogged\?\.length === 0/.test(s652) && /ghlEventsSince\(ctx\.server\.logPath, logFrom\)/.test(s652));
}

// nit 2 and 3: the browser's echo of a failed resource is excused only for a response that was allowed with the same status; the bell's poll 500 is allowed once for the run.
expect("nit 2: an allowed 409 does not excuse the console line of a 500", !classify({ network: ["POST /api/player/cv/answers/submit 409"], console: ["error: Failed to load resource: the server responded with a status of 500 (Internal Server Error)"], pageErrors: [] }, { scopes: ["654"] }).clean
  && classify({ network: ["POST /api/player/cv/answers/submit 409"], console: ["error: Failed to load resource: the server responded with a status of 409 (Conflict)"], pageErrors: [] }, { scopes: ["654"] }).clean
  && !classify({ network: [], console: ["error: Failed to load resource: the server responded with a status of 409 (Conflict)"], pageErrors: [] }, { scopes: ["654"] }).clean);
{
  const poll = { network: ["GET /api/notifications?limit=5 500"], console: [], pageErrors: [] };
  expect("nit 3: the bell's poll 500 is allowed once in a log, not twice", classify(poll, { target: "local" }).clean && !classify({ ...poll, network: [...poll.network, ...poll.network] }, { target: "local" }).clean);
  const used = new Map();
  expect("nit 3: and once for the whole run when the caller shares `used`", classify(poll, { target: "local", used }).clean && !classify(poll, { target: "local", used }).clean);
}

// ---- the page scripts, in a real page (optional) ----
if (process.argv.includes("--browser")) {
  const { createRequire } = await import("node:module");
  const { chromium } = createRequire(join(PORTAL, "package.json"))("@playwright/test");
  const { blurPage, measureRecord, nextActionBox } = await import("./page-scripts.mjs");
  const browser = await chromium.launch({ headless: true }), page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.setContent(`<main><h1>E657 Verify Await</h1><p>Mail me: a.b@example.test or call +34 600 111 222</p><input value="x@y.test" type="email"><table><tbody><tr><td>Other Player</td></tr><tr><td>E657 Verify Row</td></tr></tbody></table>
    <div><span>Offer expiry</span><span>December 26, 2026</span></div><div><span>Next action</span><span>Check the proof</span></div><button data-next-action>Check the proof</button><svg viewBox="0 0 256 256"></svg><svg viewBox="0 0 24 24"></svg><span class="ds-ring"><svg viewBox="0 0 112 112"></svg></span><div style="height:3000px"></div></main>`);
  const blurred = await page.evaluate(blurPage, { mark: "E657 Verify" });
  expect("blurPage blurs the email, the phone number, the input and the row without the mark (and not the marked row)", blurred >= 4 && (await page.locator("[data-pii]").count()) === 2 && (await page.locator("tr[style*=blur]").count()) === 1, `${blurred}`);
  expect("blurPage is idempotent", (await page.evaluate(blurPage, { mark: "E657 Verify" })) <= blurred && (await page.locator("[data-pii]").count()) === 2);
  const measured = await page.evaluate(measureRecord, { status: "E657 Verify Await", amount: "€1", expiry: "December 26, 2026", package: "One Window", reference: "FXP-X" });
  expect("measureRecord reads the height, the fold and the svgs (a ring is counted apart, a non-Phosphor svg is flagged)", measured.pageHeight >= 3000 && measured.fold.expiry?.inFold === true && measured.counts.expiry.leaf === 1 && measured.svgCount === 3 && measured.svgRings === 1 && measured.svgNotPhosphor === 1, JSON.stringify({ h: measured.pageHeight, svg: [measured.svgCount, measured.svgRings, measured.svgNotPhosphor], fold: measured.fold.expiry }));
  const next = await page.evaluate(nextActionBox);
  expect("nextActionBox finds the tile and the button", next.tile?.inFold === true && next.button?.label === "Check the proof");
  await browser.close();
}

console.log(`${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
