#!/usr/bin/env node
// Controls for verify.mjs: the production guard, the read-only SQL rule, the gate (no row turns PASS without a run), the catalog (a row for every acceptance criterion), the allow-list, the two
// measurements, the report, and the fixture and cleanup SQL. Fast, no server and no database. `--browser` also runs the page scripts (blur, measure) in headless Chromium on a tiny page.
// Usage: node selftest.mjs [--browser]
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CHECKS, PREFIX, SHIPPED, STAGING_URL, classify, combine, exitCodeOf, gate, heightVerdict, isReadOnlySql, markdown, parseArgs, parseBaselineHeights, parseParityBefore, parityTable, refusal, renderMeasurements, slotEmail, textPdf, verdictOf, versionAtLeast, contactId, submissionId } from "./lib.mjs";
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
