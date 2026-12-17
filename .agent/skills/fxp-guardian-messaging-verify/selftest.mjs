#!/usr/bin/env node
// Controls for verify.mjs: the staging guard, the gate (no row turns PASS without a run), the catalog, the report and the fixture SQL.
// Usage: node selftest.mjs [--d1]   (--d1 also applies the fixture and cleanup SQL to a throwaway local D1 built from apps/portal/migrations; about two minutes)
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CHECKS, STAGING_URL, cleanupSql, cleanupTargets, combine, exitCodeOf, gate, isReadOnlySql, markdown, parseArgs, refusal, verdictOf } from "./lib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), PORTAL = resolve(HERE, "../../../apps/portal");
let failures = 0, passes = 0;
const expect = (name, ok, detail = "") => { if (ok) passes++; else { failures++; console.log(`FAIL ${name}${detail ? `: ${detail}` : ""}`); } };

// Guard: production in any form is refused; staging is allowed.
for (const args of [["https://portal.futxperform.com"], ["--out", "/tmp/x", "https://example.com/player"], ["portal-db-production"], ["--env", "production"], ["--env", "local"], ["https://portal-staging.futxperform1.workers.dev.evil.com"]])
  expect(`refuses ${args.join(" ")}`, refusal(args) !== null);
for (const args of [[], ["--yes", "--out", "/tmp/out"], [STAGING_URL], [`${STAGING_URL}/player/home`], ["--env", "staging"]]) expect(`allows ${args.join(" ") || "no args"}`, refusal(args) === null, refusal(args));
const live = spawnSync(process.execPath, [join(HERE, "verify.mjs"), "https://portal.futxperform.com", "--yes"], { encoding: "utf8", timeout: 30000 });
expect("verify.mjs exits 3 on a production URL before any work", live.status === 3 && /Refusing to run/.test(live.stderr), `exit ${live.status}`);
const usage = spawnSync(process.execPath, [join(HERE, "verify.mjs"), "--bogus"], { encoding: "utf8", timeout: 30000 });
expect("verify.mjs exits 3 on an unknown flag", usage.status === 3, `exit ${usage.status}`);

// Read-only SQL.
for (const sql of ["SELECT 1", " with x as (select 1) select * from x", "PRAGMA table_info(messages)", "SELECT id FROM account WHERE note = 'DELETE me'"]) expect(`read-only: ${sql}`, isReadOnlySql(sql));
for (const sql of ["DELETE FROM account", "SELECT 1; DELETE FROM account", "INSERT INTO x VALUES (1)", "UPDATE portal_settings SET value = 'on'", "WITH x AS (SELECT 1) DELETE FROM account"]) expect(`write refused: ${sql}`, !isReadOnlySql(sql));

// Args.
const parsed = parseArgs(["--yes", "--staff-email-file", "/a", "--staff-password-file", "/b", "--only", "605,438"]);
expect("parseArgs", parsed.command === "run" && parsed.yes && parsed.staffEmailFile === "/a" && parsed.only.has("438") && !parsed.unknown.length);
expect("parseArgs cleanup", parseArgs(["cleanup"]).command === "cleanup" && !parseArgs(["cleanup"]).yes);
expect("parseArgs unknown flag", parseArgs(["--prod"]).unknown.includes("--prod"));

// Catalog: every acceptance criterion the brief names has a row.
const ids = new Set(CHECKS.map(check => check.id));
for (const id of ["605-ac1", "605-ac2", "605-ac3", "605-ac4", "605-ac5", "605-ac6", "605-ac7", "605-stale-tab", "604-ac2", "604-ac3", "604-ac4", "604-ac5", "604-ac6", "604-ac7", "438-trouble", "438-gated-thread", "438-sent-from", "438-payment-pending", "438-setting-off", "setting-restored", "smoke", "refuse-production"]) expect(`catalog has ${id}`, ids.has(id));
expect("ids unique", ids.size === CHECKS.length);
expect("every non-read check names its deployments", CHECKS.every(check => check.phase === "read" || Array.isArray(check.needs)));

// Gate: no deployment, no credentials or no --yes never runs a scenario, and never answers PASS.
const all = ok => ({ 605: { ok, detail: "x" }, 604: { ok, detail: "x" }, 438: { ok, detail: "x" } });
for (const check of CHECKS) {
  const notDeployed = gate(check, { deployed: all(false), yes: true, staff: true }), unknown = gate(check, { deployed: all(null), yes: true, staff: true });
  const noStaff = gate(check, { deployed: all(true), yes: true, staff: false }), noYes = gate(check, { deployed: all(true), yes: false, staff: true });
  const open = gate(check, { deployed: all(true), yes: true, staff: true });
  if (check.phase === "read") { expect(`${check.id} read always runs`, [notDeployed, noStaff, noYes, open].every(item => item === null)); continue; }
  expect(`${check.id} open when everything is there`, open === null);
  expect(`${check.id} never PASS from the gate`, [notDeployed, unknown, noStaff, noYes].every(item => item === null || item.result !== "PASS"));
  if (check.needs.length) expect(`${check.id} not deployed is ${check.issue === "harness" ? "SKIP" : "FAIL"}`, notDeployed?.result === (check.issue === "harness" ? "SKIP" : "FAIL"), JSON.stringify(notDeployed));
  if (check.needs.length) expect(`${check.id} unknown deployment is SKIP`, unknown?.result === "SKIP");
  expect(`${check.id} no staff is SKIP`, noStaff?.result === "SKIP");
  expect(`${check.id} ${check.phase === "scenario" ? "needs --yes" : "runs without --yes"}`, check.phase === "scenario" ? noYes?.result === "SKIP" : noYes === null);
}
const only605 = { 605: { ok: true, detail: "" }, 604: { ok: false, detail: "migration 0121 missing" }, 438: { ok: false, detail: "" } };
expect("#604 rows fail when only #605 is deployed", gate(CHECKS.find(check => check.id === "604-ac2"), { deployed: only605, yes: true, staff: true })?.result === "FAIL");
expect("#605 rows run when only #605 is deployed", gate(CHECKS.find(check => check.id === "605-ac1"), { deployed: only605, yes: true, staff: true }) === null);

// Verdict, combine, report.
const row = result => ({ id: "x", issue: "605", ac: "AC1", rule: "r", result, detail: "d", shots: ["/tmp/out/shots/01-x.png"] });
expect("verdict PASS", verdictOf([row("PASS")]) === "PASS" && exitCodeOf("PASS") === 0);
expect("verdict FAIL wins", verdictOf([row("PASS"), row("SKIP"), row("FAIL")]) === "FAIL" && exitCodeOf("FAIL") === 1);
expect("verdict INCOMPLETE on SKIP", verdictOf([row("PASS"), row("SKIP")]) === "INCOMPLETE" && exitCodeOf("INCOMPLETE") === 2);
expect("combine all yes", combine([{ label: "a", ok: true }, { label: "b", ok: true }]).result === "PASS");
expect("combine one no", combine([{ label: "a", ok: true }, { label: "b", ok: false }, { label: "c", ok: null }]).result === "FAIL");
expect("combine not seen", combine([{ label: "a", ok: true }, { label: "b", ok: null }]).result === "SKIP");
const md = markdown("T", [row("PASS"), { ...row("FAIL"), detail: "a | b" }], { shotsBase: "shots/" });
expect("markdown table", md.includes("| Issue | AC | Check | Result | Detail | Evidence |") && md.includes("[01-x.png](shots/01-x.png)") && md.includes("a / b") && md.includes("Verdict: **FAIL** (1 PASS, 1 FAIL, 0 SKIP)"));

// Cleanup SQL: deletes only, by test ids, accounts last.
const targets = cleanupTargets(["4b0f-guardian-uuid", "bad id'; DROP"]);
expect("cleanup ignores a malformed id", !targets.accounts.some(id => id.includes("DROP")));
const sql = cleanupSql([{ t: "messages", c: "player_account_id" }, { t: "account", c: "id" }, { t: "bad;name", c: "x" }], targets);
const statements = sql.trim().replace(/;$/, "").split(";\n");
expect("cleanup is PRAGMA then DELETEs", statements[0] === "PRAGMA defer_foreign_keys = ON" && statements.slice(1).every(statement => statement.startsWith("DELETE FROM ")));
expect("cleanup deletes accounts last, only test ids", statements.at(-1).startsWith("DELETE FROM account WHERE id IN ('e606verify-alex'") && !statements.slice(1, -1).some(statement => statement.startsWith("DELETE FROM \"account\"")));
expect("cleanup skips an unsafe table name", !sql.includes("bad;name"));

// Fixtures (tsx): three slots, renamed, staging-mailable addresses.
const fixture = spawnSync(join(PORTAL, "node_modules/.bin/tsx"), [join(HERE, "fixtures.mts")], { cwd: PORTAL, encoding: "utf8", env: { ...process.env, E606_PASSWORD: "selftest-password-0123456789" } });
expect("fixtures.mts runs", fixture.status === 0, fixture.stderr.split("\n")[0]);
const short = spawnSync(join(PORTAL, "node_modules/.bin/tsx"), [join(HERE, "fixtures.mts")], { cwd: PORTAL, encoding: "utf8", env: { ...process.env, E606_PASSWORD: "short" } });
expect("fixtures.mts refuses a short password", short.status === 3);
let plan = null;
if (fixture.status === 0) {
  plan = JSON.parse(fixture.stdout);
  expect("three slots", plan.slots.map(slot => slot.slot).join() === "alex,blair,casey");
  expect("addresses pass the staging mail guard", plan.slots.every(slot => /^delivered\+[a-z0-9._-]+@resend\.dev$/.test(slot.email)));
  const created = Object.values(plan.create).join("\n");
  expect("no seed token left", !/seed|example\.test|QA[A-Z]{4}/i.test(created));
  expect("distinct public codes", new Set(created.match(/'E6V[A-Z]{3}'/g)).size === 3);
  expect("casey is held by the payment gate", /'e606verify-sub-casey'[^;]*'awaiting_payment'/.test(plan.create.casey));
  expect("alex and blair are past funds", ["alex", "blair"].every(slot => new RegExp(`'${`e606verify-sub-${slot}`}'[^;]*'funds_received'`).test(plan.create[slot])));
  expect("password SQL is the credential row only", Object.values(plan.passwordFor).every(statement => statement.startsWith("INSERT INTO credential") && statement.split(";").filter(part => part.trim()).length === 1));
  expect("the hash is not the password", !created.includes("selftest-password-0123456789"));
}

// Optional: the fixture and cleanup SQL against the real schema (a throwaway local D1).
if (process.argv.includes("--d1") && plan) {
  const dir = mkdtempSync(join(tmpdir(), "fxp-e606-d1-")), wrangler = join(PORTAL, "node_modules/.bin/wrangler");
  const d1 = extra => spawnSync(wrangler, ["d1", ...extra, "portal-db-local", "--local", "--persist-to", dir], { cwd: PORTAL, encoding: "utf8", env: { ...process.env, CI: "1" }, maxBuffer: 64 * 1024 * 1024, input: "" });
  const exec = (extra) => d1(["execute", ...extra]);
  const count = sql => JSON.parse(exec(["--json", "--command", sql]).stdout)[0].results[0].n;
  try {
    expect("local D1 migrations", d1(["migrations", "apply"]).status === 0);
    const file = join(dir, "create.sql");
    writeFileSync(file, Object.values(plan.create).join("\n"));
    expect("fixture SQL applies", exec(["--file", file]).status === 0);
    expect("three test accounts", count("SELECT count(*) n FROM account WHERE id LIKE 'e606verify-%'") === 3);
    expect("three plans", count("SELECT count(*) n FROM payment_plans WHERE submission_id LIKE 'e606verify-sub-%'") === 3);
    writeFileSync(file, Object.values(plan.passwordFor).join("\n"));
    expect("password reset applies on a rerun", exec(["--file", file]).status === 0);
    const columns = JSON.parse(exec(["--json", "--command", "SELECT m.name t, p.name c FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%' AND m.name NOT LIKE '_cf_%' AND (p.name LIKE '%id' OR p.name LIKE '%_by')"]).stdout)[0].results;
    writeFileSync(file, cleanupSql(columns, cleanupTargets([])));
    const cleaned = exec(["--file", file]);
    expect("cleanup SQL applies", cleaned.status === 0, (cleaned.stderr || "").split("\n").find(line => /ERROR/.test(line)));
    expect("no test account left", count("SELECT count(*) n FROM account WHERE id LIKE 'e606verify-%'") === 0);
    expect("no test plan left", count("SELECT count(*) n FROM payment_plans WHERE submission_id LIKE 'e606verify-sub-%'") === 0);
    writeFileSync(file, Object.values(plan.create).join("\n"));
    expect("fixture SQL applies again after cleanup", exec(["--file", file]).status === 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

console.log(`${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
