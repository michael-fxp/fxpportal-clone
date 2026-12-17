#!/usr/bin/env node
// Controls for verify.mjs: the staging guard, the gate (no row turns PASS without a run), the catalog, the report and the fixture SQL.
// Usage: node selftest.mjs [--d1]   (--d1 also applies the fixture and cleanup SQL to a throwaway local D1 built from apps/portal/migrations; about two minutes)
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CHECKS, CLEANUP_COLUMNS_SQL, FOREIGN_KEYS_SQL, PREFIX, STAGING_URL, actionResetSql, cleanupSql, cleanupTargets, combine, exitCodeOf, gate, isReadOnlySql, markdown, parseArgs, r2Prefixes, refusal, verdictOf } from "./lib.mjs";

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
for (const id of ["605-ac1", "605-ac2", "605-ac3", "605-ac4-message", "605-ac4-checkin", "605-ac4-cv", "605-ac4-cv-approve", "605-ac4-footage", "605-ac4-video-approve", "605-ac4-opportunity", "605-ac4-payment", "605-ac5", "605-ac6", "605-ac7", "605-stale-tab", "604-ac2", "604-ac3", "604-ac4", "604-ac5", "604-ac6", "604-ac7", "438-trouble", "438-gated-thread", "438-sent-from", "438-payment-pending", "438-setting-off", "setting-restored", "smoke", "refuse-production"]) expect(`catalog has ${id}`, ids.has(id));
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

// Cleanup SQL: deletes only, by test ids, children before parents (D1 does not defer foreign keys in a remote file), accounts last.
const targets = cleanupTargets(["4b0f-guardian-uuid", "bad id'; DROP"]);
expect("cleanup ignores a malformed id", !targets.accounts.some(id => id.includes("DROP")));
const sql = cleanupSql([{ t: "messages", c: "player_account_id" }, { t: "account", c: "id" }, { t: "bad;name", c: "x" }], targets);
const statements = sql.trim().replace(/;$/, "").split(";\n");
expect("cleanup is DELETEs only", statements.every(statement => statement.startsWith("DELETE FROM ")));
expect("cleanup deletes accounts last, only test ids", statements.at(-1).startsWith("DELETE FROM \"account\" WHERE id IN ('e606verify-alex'") && !statements.slice(0, -1).some(statement => statement.startsWith("DELETE FROM \"account\"")));
expect("cleanup skips an unsafe table name", !sql.includes("bad;name"));
expect("cleanup clears a camelCase id column (credential.userId)", cleanupSql([{ t: "credential", c: "userId" }], cleanupTargets([])).includes(`DELETE FROM "credential" WHERE "userId" IN ('e606verify-alex'`));
const FKS = [
  { t: "player_video_events", c: "video_id", r: "player_videos", rc: "id" }, { t: "opportunity_responses", c: "request_id", r: "opportunity_requests", rc: "id" },
  { t: "opportunity_requests", c: "account_id", r: "account", rc: "id" }, { t: "plan_payments", c: "submission_id", r: "onboarding_submissions", rc: "id" },
  { t: "onboarding_submissions", c: "player_account_id", r: "account", rc: "id" }, { t: "guardian_notice_reads", c: "notification_id", r: "notifications", rc: "id" },
];
const COLUMNS = [{ t: "player_videos", c: "ghl_contact_id" }, { t: "player_video_events", c: "video_id" }, { t: "opportunity_requests", c: "account_id" }, { t: "opportunity_responses", c: "request_id" },
  { t: "onboarding_submissions", c: "id" }, { t: "plan_payments", c: "submission_id" }, { t: "deleted_file_keys", c: "file_key" }, { t: "notifications", c: "account_id" }, { t: "guardian_notice_reads", c: "parent_account_id" }, { t: "account", c: "id" }];
const order = text => text.trim().replace(/;$/, "").split(";\n").map(statement => statement.match(/^DELETE FROM "([a-z_]+)"/)?.[1]);
const full = cleanupSql(COLUMNS, cleanupTargets(["g-1"]), FKS), fullOrder = order(full), before = (child, parent) => fullOrder.indexOf(child) >= 0 && fullOrder.indexOf(child) < fullOrder.indexOf(parent);
expect("every child table before its parent", before("player_video_events", "player_videos") && before("opportunity_responses", "opportunity_requests") && before("plan_payments", "onboarding_submissions") && before("guardian_notice_reads", "notifications") && fullOrder.at(-1) === "account", fullOrder.join());
expect("a video's events go through the test contact", full.includes(`DELETE FROM "player_video_events" WHERE "video_id" IN ('e606verify-alex'`) && /"player_video_events"[^;]*"video_id" IN \(SELECT "id" FROM "player_videos" WHERE [^;]*'skipped-e606verify-alex'/.test(full));
expect("key rows that name a test id go", /DELETE FROM "deleted_file_keys" WHERE [^;]*"file_key" LIKE '%skipped-e606verify-dana%'/.test(full));
expect("the full cleanup clears notices that name the guardian", /DELETE FROM "notifications" WHERE [^;]*title LIKE '%E606 Verify Guardian%'/.test(full));
const danaSql = cleanupSql(COLUMNS, cleanupTargets([], ["dana"]), FKS);
expect("dana's reset names only dana", !/alex|blair|casey|Verify Guardian/i.test(danaSql) && danaSql.includes("'e606verify-dana'"), danaSql);
expect("dana's reset clears a guardian's read marks on her notices", /DELETE FROM "guardian_notice_reads" WHERE [^;]*"notification_id" IN \(SELECT "id" FROM "notifications" WHERE [^;]*e606verify-dana/.test(danaSql));
const reset = actionResetSql([{ t: "player_cvs", c: "contact_id" }, ...COLUMNS], FKS), resetOrder = order(reset);
expect("the AC4 reset deletes only Alex's rows and their children", reset.trim().split(";\n").every(statement => statement.startsWith("DELETE FROM ") && /e606verify-alex/.test(statement)) && !/blair|casey|dana/.test(reset), reset);
expect("the AC4 reset never reaches a parent", !resetOrder.includes("account") && !resetOrder.includes("onboarding_submissions") && !resetOrder.includes("notifications"), resetOrder.join());
expect("the AC4 reset deletes children first", resetOrder.indexOf("player_video_events") < resetOrder.indexOf("player_videos") && resetOrder.indexOf("opportunity_responses") < resetOrder.indexOf("opportunity_requests"));
expect("the AC4 reset names no missing table", !reset.includes("player_cv_events"));
expect("R2 folders all hold a test id and end in /", r2Prefixes(cleanupTargets([])).every(prefix => prefix.includes(PREFIX) && prefix.endsWith("/")) && r2Prefixes(cleanupTargets([])).includes("plans/e606verify-sub-dana/"));

// Fixtures (tsx): three slots, renamed, staging-mailable addresses.
const fixture = spawnSync(join(PORTAL, "node_modules/.bin/tsx"), [join(HERE, "fixtures.mts")], { cwd: PORTAL, encoding: "utf8", env: { ...process.env, E606_PASSWORD: "selftest-password-0123456789" } });
expect("fixtures.mts runs", fixture.status === 0, fixture.stderr.split("\n")[0]);
const short = spawnSync(join(PORTAL, "node_modules/.bin/tsx"), [join(HERE, "fixtures.mts")], { cwd: PORTAL, encoding: "utf8", env: { ...process.env, E606_PASSWORD: "short" } });
expect("fixtures.mts refuses a short password", short.status === 3);
let plan = null;
if (fixture.status === 0) {
  plan = JSON.parse(fixture.stdout);
  expect("four slots", plan.slots.map(slot => slot.slot).join() === "alex,blair,casey,dana");
  expect("addresses pass the staging mail guard", plan.slots.every(slot => /^delivered\+[a-z0-9._-]+@resend\.dev$/.test(slot.email)));
  const created = Object.values(plan.create).join("\n");
  expect("no seed token left", !/seed|example\.test|QA[A-Z]{4}/i.test(created));
  expect("distinct public codes", new Set(created.match(/'E6V[A-Z]{3}'/g)).size === 4);
  expect("casey is held by the payment gate", /'e606verify-sub-casey'[^;]*'awaiting_payment'/.test(plan.create.casey));
  expect("dana waits for the Terms and the first proof", /'e606verify-sub-dana'[^;]*'awaiting_payment'/.test(plan.create.dana) && !/terms-of-service/.test(plan.create.dana.split("INSERT INTO payment_plans")[1]?.split(";")[0] ?? "x"));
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
    expect("four test accounts", count("SELECT count(*) n FROM account WHERE id LIKE 'e606verify-%'") === 4);
    expect("four plans", count("SELECT count(*) n FROM payment_plans WHERE submission_id LIKE 'e606verify-sub-%'") === 4);
    writeFileSync(file, Object.values(plan.passwordFor).join("\n"));
    expect("password reset applies on a rerun", exec(["--file", file]).status === 0);
    const columns = JSON.parse(exec(["--json", "--command", CLEANUP_COLUMNS_SQL]).stdout)[0].results, fks = JSON.parse(exec(["--json", "--command", FOREIGN_KEYS_SQL]).stdout)[0].results;
    writeFileSync(file, actionResetSql(columns, fks));
    expect("the AC4 reset applies", exec(["--file", file]).status === 0);
    writeFileSync(file, cleanupSql(columns, cleanupTargets([]), fks));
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
