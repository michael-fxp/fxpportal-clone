#!/usr/bin/env node
// Issue #738 verification driver (local or staging). Refuses production. Read-only without --yes.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CHECKS, LAUNCH_KEY, PREFIX, SHIPPED_VERSION, STAGING_URL, accountId, classify, combine, exitCodeOf, gate, markdown, parseArgs, refusal, submissionId, takeSecret, verdictOf, versionAtLeast } from "./lib.mjs";
import { GhlSwitchOn, REPO, buildFixtures, capturedMailsSince, cleanData, cleanupOnSignal, guardGhlSwitch, launchBrowser, logSize, makeD1, makeEvidence, openSession, runUnit, settle, short, startServer, visit } from "./harness.mjs";

const argv = process.argv.slice(2);
const refused = refusal(argv, process.env);
if (refused) { console.error(`Refusing to run: ${refused}`); process.exit(3); }
const opts = parseArgs(argv);
if (opts.unknown.length || !["run", "cleanup"].includes(opts.command)) {
  console.error(`Usage: node verify.mjs [run|cleanup] [--target local|staging] [--yes] [--port N] [--out DIR] [--headed] [--no-ardia] [--no-unit] [--keep-data] [--keep-server] [--reuse-server]. Unknown: ${opts.unknown.join(" ") || opts.command}`);
  process.exit(3);
}
const target = opts.target;
const stagingCronSecret = opts.cronSecretFile ? readFileSync(opts.cronSecretFile, "utf8").trim() : takeSecret(process.env, opts.cronSecretEnv);
const step = message => console.error(`- ${message}`);

if (opts.command === "cleanup") {
  const d1 = makeD1(target, { yes: opts.yes });
  if (target === "staging") {
    try { guardGhlSwitch(d1); } catch (error) { if (error instanceof GhlSwitchOn) { console.error(`Refusing to run: ${error.message}`); process.exit(3); } throw error; }
  }
  const done = cleanData(d1, { dry: !opts.yes });
  console.log(opts.yes ? `Removed ${done.accounts} accounts (${done.statements} statements) on ${target}.` : `Dry run on ${target}: ${done.accounts} accounts, ${done.statements} statements. Rerun with --yes.`);
  process.exit(0);
}

const OUT = resolve(opts.out ?? join(tmpdir(), "fxp-738-verify", new Date().toISOString().replace(/[:.]/g, "-")));
const SHOTS = join(OUT, "shots");
mkdirSync(SHOTS, { recursive: true });

const rows = new Map();
const gates = new Map();
const catalog = id => CHECKS.find(check => check.id === id);
const record = (id, outcome) => rows.set(id, { ...catalog(id), ...outcome, shots: outcome.shots ?? [] });
const cursor = new Map();
const used = new Map();

const takeLog = () => {
  const log = { network: [], console: [], pageErrors: [] };
  for (const session of ctx.sessions) {
    const at = cursor.get(session) ?? { network: 0, console: 0, pageErrors: 0 };
    log.network.push(...session.log.network.slice(at.network));
    log.console.push(...session.log.console.slice(at.console));
    log.pageErrors.push(...session.log.pageErrors.slice(at.pageErrors));
    cursor.set(session, session.mark());
  }
  const verdict = classify(log, { scopes: ctx.scopes, target, used });
  const bad = [...verdict.unexpected.network, ...verdict.unexpected.console, ...verdict.unexpected.pageErrors];
  ctx.expected.push(...verdict.expected);
  ctx.unexpected.push(...bad);
  return { clean: verdict.clean, bad, expected: verdict.expected.length };
};

const ctx = {
  opts, target, base: target === "staging" ? STAGING_URL : `http://localhost:${opts.port}`,
  shotsDir: SHOTS, sessions: [], expected: [], unexpected: [], fixtures: null, creds: {},
  ev: null, browser: null, d1: null, server: null, scopes: [], used,
  prevLaunchAt: null, createdLaunchKey: false,
  row(id, parts, shots = []) {
    if (!catalog(id) || gates.has(id)) return;
    const all = [...parts];
    rows.set(id, { ...catalog(id), ...combine(all), parts: all, shots });
  },
  browserRow(id, parts, shots = []) {
    if (!catalog(id) || gates.has(id)) return;
    const log = takeLog();
    const all = [...parts, { label: "clean browser session (0 console/page errors, 0 unexpected >=400)", ok: log.clean, note: log.clean ? `${log.expected} expected` : log.bad.slice(0, 3).join(" | ").slice(0, 220) }];
    rows.set(id, { ...catalog(id), ...combine(all), parts: all, shots });
  },
};

const probe = async () => ({
  health: await fetch(`${ctx.base}/api/health`, { headers: { connection: "close" } }).then(res => res.json()).catch(() => null),
  login: await fetch(`${ctx.base}/login`, { redirect: "manual", headers: { connection: "close" } }).then(res => res.status).catch(() => 0),
});

let seen = await probe();
if (seen.health?.environment === "production") { console.error("Refusing to run: target reports production."); process.exit(3); }

const gateEnv = {
  target,
  yes: opts.yes,
  hasCronSecret: target === "local" || !!stagingCronSecret,
  version: target === "staging" ? seen.health?.version ?? null : null,
  unit: opts.unit,
};
for (const check of CHECKS) {
  const blocked = gate(check, gateEnv);
  if (blocked) { gates.set(check.id, blocked); record(check.id, blocked); }
}

// Read-only check: refuse-production
{
  const here = fileURLToPath(import.meta.url);
  const viaUrl = spawnSync(process.execPath, [here, "--target", "staging", "https://portal.futxperform.com"], { encoding: "utf8", timeout: 20_000 });
  const viaEnv = spawnSync(process.execPath, [here], { encoding: "utf8", timeout: 20_000, env: { ...process.env, APP_URL: "https://portal.futxperform.com" } });
  const viaKey = spawnSync(process.execPath, [here], { encoding: "utf8", timeout: 20_000, env: { ...process.env, DOTENV_PRIVATE_KEY_PRODUCTION: "fake" } });
  const ok = viaUrl.status === 3 && viaEnv.status === 3 && viaKey.status === 3;
  record("refuse-production", { result: ok ? "PASS" : "FAIL", detail: `prod URL exit ${viaUrl.status}, APP_URL exit ${viaEnv.status}, DOTENV_PRIVATE_KEY_PRODUCTION exit ${viaKey.status}` });
}

const recordSmokeAndDeployed = () => {
  record("smoke", {
    result: seen.login === 200 && seen.health?.ready && seen.health.environment === target ? "PASS" : "FAIL",
    detail: `/login ${seen.login || "no answer"}; /api/health ${seen.health ? `${seen.health.environment}, portal ${seen.health.version}, ready ${seen.health.ready}` : "no answer"}`,
  });
  const version = seen.health?.version;
  record("deployed", target === "local"
    ? { result: "PASS", detail: `local checkout (portal ${version ?? "pending"})` }
    : version
      ? { result: versionAtLeast(version, SHIPPED_VERSION) ? "PASS" : "FAIL", detail: `staging portal ${version} (needs >= ${SHIPPED_VERSION})` }
      : { result: "SKIP", detail: "/api/health returned no version" });
};

if (target === "staging" || !opts.yes) recordSmokeAndDeployed();

const callCron = async secret => {
  const res = await fetch(`${ctx.base}/api/payment-flow/cron`, {
    method: "POST",
    headers: { "x-fxp-cron": secret, origin: ctx.base, connection: "close" },
  });
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
};

let phase = "start";
let cleanedOnSignal = false;
const dropInterruptCleanup = cleanupOnSignal(() => {
  if (cleanedOnSignal) return;
  cleanedOnSignal = true;
  if (ctx.fixtures && ctx.d1 && !opts.keepData) {
    try {
      cleanData(ctx.d1, {
        restoreLaunchKey: target === "local" ? ctx.prevLaunchAt : null,
        dropLaunchKey: target === "local" && ctx.createdLaunchKey,
      });
    } catch { /* best-effort cleanup on interrupt */ }
  }
});
try {
  const needsScenario = CHECKS.some(c => c.phase === "scenario" && c.issue === "738" && !gates.has(c.id));
  if (needsScenario) {
    ctx.d1 = makeD1(target, { yes: opts.yes });
    try { guardGhlSwitch(ctx.d1); } catch (error) {
      if (error instanceof GhlSwitchOn) { console.error(`Refusing to run: ${error.message}`); process.exit(3); }
      throw error;
    }

    phase = "server";
    let cronSecret = stagingCronSecret;
    if (target === "local") {
      step("applying local D1 migrations");
      const migrate = spawnSync("pnpm", ["--filter", "@fxp/portal", "db:migrate:local"], { cwd: REPO, encoding: "utf8", env: process.env });
      if (migrate.status !== 0) throw new Error(`db:migrate:local failed: ${(migrate.stderr || migrate.stdout).split("\n").slice(-4).join(" ").slice(0, 300)}`);
      if (opts.reuseServer) {
        if (!(await probe()).login) throw new Error(`--reuse-server: nothing listening on ${ctx.base}`);
        if (!cronSecret) throw new Error("--reuse-server requires --cron-secret-env / --cron-secret-file");
      } else {
        ctx.server = await startServer({ port: opts.port, logPath: join(OUT, "server.log"), step });
        cronSecret = ctx.server.cronSecret;
      }
      seen = await probe();
      recordSmokeAndDeployed();
      if (seen.login !== 200) throw new Error(`/login answered ${seen.login} on ${ctx.base}`);
    }

    // Check existing launch key before seeding
    const existingLaunch = ctx.d1.read(`SELECT sent_at FROM scheduled_sends WHERE key = '${LAUNCH_KEY}'`)[0]?.sent_at ?? null;
    if (target === "staging") {
      const ageMs = existingLaunch ? Date.now() - Date.parse(existingLaunch) : -1;
      if (!existingLaunch || ageMs < 16 * 60_000) {
        for (const id of ["738-ac1", "738-ac2", "738-ac3", "738-ac4", "738-ac5", "738-ac6", "738-ac7", "738-ac8"]) {
          record(id, { result: "SKIP", detail: `staging ${LAUNCH_KEY} is ${existingLaunch ? `only ${Math.floor(ageMs / 60_000)}m old` : "not initialized yet"}; wait 16m after first cron run rather than backdating staging rollout state` });
        }
      }
    }

    if (!rows.has("738-ac1")) {
      ctx.prevLaunchAt = existingLaunch;
      ctx.createdLaunchKey = target === "local" && !existingLaunch;

      phase = "seed";
      step(`cleaning prior ${PREFIX} rows and seeding fresh fixtures on ${target}`);
      cleanData(ctx.d1);
      if (target === "local") ctx.d1.write("DELETE FROM auth_rate_limits");
      const password = randomBytes(18).toString("base64url");
      ctx.fixtures = buildFixtures({ target, password, launchedAt: target === "staging" ? existingLaunch : undefined });
      ctx.creds.closer = { email: ctx.fixtures.closerEmail, password };
      ctx.d1.write(ctx.fixtures.sql);

      phase = "cron";
      const mailOffsetBefore = ctx.server ? logSize(ctx.server.logPath) : 0;
      step("calling POST /api/payment-flow/cron (run 1)");
      const run1 = await callCron(cronSecret);
      if (run1.status !== 200) throw new Error(`POST /api/payment-flow/cron answered ${run1.status}: ${JSON.stringify(run1.body)}`);
      const mailsRun1 = ctx.server ? capturedMailsSince(ctx.server.logPath, mailOffsetBefore) : [];

      const qSub = id => `'${id.replace(/'/g, "''")}'`;
      const noticesOf = href => ctx.d1.read(`SELECT account_id, kind, title, body, href FROM notifications WHERE href = ${qSub(href)} AND kind = 'payment_flag_payment_screen_unpaid'`);
      const eventsOf = id => ctx.d1.read(`SELECT kind, detail_json FROM plan_events WHERE submission_id = ${qSub(id)} AND kind = 'flag_raised'`);
      const claimOf = id => ctx.d1.read(`SELECT key, sent_at FROM scheduled_sends WHERE key = ${qSub(`flag:payment_screen:${id}`)}`);

      // AC1: player opened payment screen >= 15m ago
      const ac1 = ctx.fixtures.cases.ac1;
      const ac1Notices = noticesOf(`/approvals/${ac1.submissionId}`);
      const ac1Events = eventsOf(ac1.submissionId).map(e => JSON.parse(e.detail_json));
      const ac1Claim = claimOf(ac1.submissionId);
      const ac1Mails = mailsRun1.filter(m => m.subject.includes(ac1.playerName));
      ctx.row("738-ac1", [
        { label: "cron status 200 and paymentScreenFlags >= 2", ok: run1.status === 200 && Number(run1.body?.paymentScreenFlags ?? 0) >= 2, note: `paymentScreenFlags=${run1.body?.paymentScreenFlags}` },
        { label: "1 bell notice to active submitting closer", ok: ac1Notices.length === 1 && ac1Notices[0].account_id === accountId("closer"), note: `count=${ac1Notices.length}` },
        { label: "notice names player and links to /approvals/<id>", ok: ac1Notices[0]?.title.includes(ac1.playerName) && /opened the payment screen/i.test(ac1Notices[0]?.title ?? "") && ac1Notices[0]?.href === `/approvals/${ac1.submissionId}`, note: ac1Notices[0]?.title ?? "missing" },
        { label: "flag_raised event logged with audience=closer", ok: ac1Events.some(e => e.kind === "payment_screen_unpaid" && e.audience === "closer" && e.recipients === 1), note: JSON.stringify(ac1Events[0] ?? null) },
        { label: "scheduled_sends key claimed", ok: ac1Claim.length === 1 },
        ...(target === "local" ? [{ label: "1 closer email captured with player name and /approvals/<id> link", ok: ac1Mails.length === 1 && (ac1Mails[0].text ?? "").includes(`/approvals/${ac1.submissionId}`), note: ac1Mails[0]?.subject ?? `captured=${ac1Mails.length}` }] : []),
      ]);

      // AC2: linked parent/guardian opened payment screen >= 15m ago
      const ac2 = ctx.fixtures.cases.ac2;
      const ac2Notices = noticesOf(`/approvals/${ac2.submissionId}`);
      const ac2Events = eventsOf(ac2.submissionId).map(e => JSON.parse(e.detail_json));
      const ac2Mails = mailsRun1.filter(m => m.subject.includes(ac2.playerName));
      const guardianWorded = text => /parent\/guardian/i.test(text ?? "") && text.includes(ac2.playerName);
      ctx.row("738-ac2", [
        { label: "1 bell notice to active submitting closer", ok: ac2Notices.length === 1 && ac2Notices[0].account_id === accountId("closer"), note: `count=${ac2Notices.length}` },
        { label: "bell copy explicitly names parent/guardian and player", ok: guardianWorded(ac2Notices[0]?.title) && guardianWorded(ac2Notices[0]?.body), note: ac2Notices[0]?.title ?? "missing" },
        { label: "flag_raised logged with viewer=guardian", ok: ac2Events.some(e => e.kind === "payment_screen_unpaid" && e.audience === "closer" && e.viewer === "guardian") },
        ...(target === "local" ? [{ label: "1 closer email captured with parent/guardian wording", ok: ac2Mails.length === 1 && guardianWorded(ac2Mails[0].subject) && guardianWorded(ac2Mails[0].text), note: ac2Mails[0]?.subject ?? `captured=${ac2Mails.length}` }] : []),
      ]);

      // AC3: < 15 minutes ago
      const ac3Id = submissionId("ac3");
      ctx.row("738-ac3", [
        { label: "0 bell notices for <15m view", ok: noticesOf(`/approvals/${ac3Id}`).length === 0 },
        { label: "0 flag_raised events", ok: eventsOf(ac3Id).length === 0 },
        { label: "flag:payment_screen:<id> NOT claimed", ok: claimOf(ac3Id).length === 0 },
      ]);

      // AC4: proof uploaded, unrejected plan_payments, funds received, card_requested, card_link_sent, expired
      const ac4Slots = ["ac4-proof", "ac4-unrej", "ac4-paid", "ac4-cardreq", "ac4-cardlink", "ac4-expired"];
      const ac4Parts = ac4Slots.map(slot => {
        const id = submissionId(slot);
        const ok = noticesOf(`/approvals/${id}`).length === 0 && eventsOf(id).length === 0 && claimOf(id).length === 0;
        return { label: `${slot} suppressed`, ok };
      });
      ctx.row("738-ac4", ac4Parts);

      // AC6: pre-launch payment_screen_shown
      const ac6Id = submissionId("ac6");
      ctx.row("738-ac6", [
        { label: "0 bell notices for pre-launch event", ok: noticesOf(`/approvals/${ac6Id}`).length === 0 },
        { label: "0 flag_raised events", ok: eventsOf(ac6Id).length === 0 },
        { label: "flag:payment_screen:<id> NOT claimed", ok: claimOf(ac6Id).length === 0 },
      ]);

      // AC7: disabled or missing submitting closer
      const ac7DisId = submissionId("ac7-disabled");
      const ac7MisId = submissionId("ac7-missing");
      const otherNotices = ctx.d1.read(`SELECT account_id, href FROM notifications WHERE kind = 'payment_flag_payment_screen_unpaid' AND account_id IN ('${accountId("admin")}', '${accountId("other-closer")}', '${accountId("disabled-closer")}')`);
      const ac7HrefNotices = [...noticesOf(`/approvals/${ac7DisId}`), ...noticesOf(`/approvals/${ac7MisId}`)];
      const ac7Mails = mailsRun1.filter(m => m.subject.includes("Discloser") || m.subject.includes("Nocloser"));
      ctx.row("738-ac7", [
        { label: "0 notices to admins, other closers, or disabled closer", ok: otherNotices.length === 0 && ac7HrefNotices.length === 0, note: `other=${otherNotices.length}, ac7=${ac7HrefNotices.length}` },
        { label: "0 emails sent for disabled/missing closer", ok: ac7Mails.length === 0 },
        { label: "cron completed cleanly with 200", ok: run1.status === 200 },
      ]);

      // AC5: idempotency on repeat + concurrent cron calls
      step("calling POST /api/payment-flow/cron again sequentially and concurrently (AC5)");
      const mailOffsetAfter1 = ctx.server ? logSize(ctx.server.logPath) : 0;
      const run2 = await callCron(cronSecret);
      const [concA, concB] = await Promise.all([callCron(cronSecret), callCron(cronSecret)]);
      const mailsAfter1 = ctx.server ? capturedMailsSince(ctx.server.logPath, mailOffsetAfter1) : [];
      const dupNotices = noticesOf(`/approvals/${ac1.submissionId}`).length === 1 && noticesOf(`/approvals/${ac2.submissionId}`).length === 1;
      const dupEvents = eventsOf(ac1.submissionId).length === 1 && eventsOf(ac2.submissionId).length === 1;
      ctx.row("738-ac5", [
        { label: "repeat and concurrent cron calls return 200 with 0 new paymentScreenFlags", ok: run2.status === 200 && concA.status === 200 && concB.status === 200 && (run2.body?.paymentScreenFlags ?? -1) === 0 && (concA.body?.paymentScreenFlags ?? -1) === 0 && (concB.body?.paymentScreenFlags ?? -1) === 0 },
        { label: "still exactly 1 bell notice each for AC1 and AC2", ok: dupNotices },
        { label: "still exactly 1 flag_raised event each for AC1 and AC2", ok: dupEvents },
        ...(target === "local" ? [{ label: "0 duplicate emails captured", ok: mailsAfter1.length === 0, note: `extraMails=${mailsAfter1.length}` }] : []),
      ]);

      // AC8: real browser walk as the active submitting closer
      phase = "browser";
      step("starting browser walk as active submitting closer (AC8)");
      ctx.browser = await launchBrowser({ headed: opts.headed });
      ctx.ev = makeEvidence(ctx);
      const shots = [];
      const s = await openSession(ctx, { as: "closer", width: 1440 });
      await visit(s, "/approvals");

      // Open bell, check both AC1 and AC2 notices appear
      const bellBtn = s.page.getByRole("button", { name: /Notifications/i }).first();
      await bellBtn.waitFor({ state: "visible", timeout: 15_000 });
      await bellBtn.click();
      await s.page.getByText(ac1.playerName).first().waitFor({ state: "visible", timeout: 10_000 });
      const bellTextBeforeReload = await s.page.locator(".fxp-bell__card").innerText();
      const sawBothInBell = bellTextBeforeReload.includes(ac1.playerName) && bellTextBeforeReload.includes(ac2.playerName) && /parent\/guardian/i.test(bellTextBeforeReload);
      shots.push(await ctx.ev.pageShot(s.page, { label: "closer-bell", width: 1440 }));

      // Reload page to confirm bell notification persistence
      await s.page.reload({ waitUntil: "domcontentloaded" });
      await settle(s.page);
      await s.page.getByRole("button", { name: /Notifications/i }).first().click();
      const ac1Link = s.page.locator(`.fxp-bell__card a[href="/approvals/${ac1.submissionId}"]`).first();
      await ac1Link.waitFor({ state: "visible", timeout: 10_000 });
      const bellPersisted = await ac1Link.isVisible();

      // Click the /approvals/<submissionId> link from the bell
      await ac1Link.click();
      await s.page.waitForURL(new RegExp(`/approvals/${ac1.submissionId}$`), { timeout: 20_000 });
      await settle(s.page);
      const pageText = await s.page.locator("main").innerText();
      const hasStatus = /Awaiting payment/i.test(pageText);
      const hasAmount = /€2,500\.00/.test(pageText);
      const hasExpiry = /Offer expiry/i.test(pageText);
      const hasPayer = pageText.includes(ac1.playerEmail) && (pageText.includes(ac1.payerPhone) || pageText.includes("2025550138"));
      const activityText = await s.page.locator("#review-activity").innerText().catch(() => "");
      const hasActivity = /Payment screen shown/i.test(activityText) && /Flag raised/i.test(activityText);

      shots.push(await ctx.ev.pageShot(s.page, { label: "approvals-detail", width: 1440 }));
      await s.page.locator("#review-activity").scrollIntoViewIfNeeded();
      await settle(s.page);
      shots.push(await ctx.ev.pageShot(s.page, { label: "approvals-activity", width: 1440 }));

      // 390px mobile evidence shot (Ardia FXP QA on macOS, Playwright fallback on Linux)
      const mobileShots = await ctx.ev.shot({ label: "approvals-mobile", as: "closer", path: `/approvals/${ac1.submissionId}`, widths: [390] });
      shots.push(...mobileShots);

      ctx.browserRow("738-ac8", [
        { label: "bell shows player (AC1) and parent/guardian (AC2) notices", ok: sawBothInBell },
        { label: "bell notice persists after full page reload", ok: bellPersisted },
        { label: "bell link navigates to /approvals/<id>", ok: s.page.url().endsWith(`/approvals/${ac1.submissionId}`) },
        { label: "Awaiting payment status visible", ok: hasStatus },
        { label: "amount due (€2,500.00) visible", ok: hasAmount },
        { label: "offer expiry visible", ok: hasExpiry },
        { label: "payer contact details visible", ok: hasPayer },
        { label: "Activity history shows Payment screen shown and Flag raised", ok: hasActivity },
      ], shots);
    }
  }

  phase = "unit";
  const unitCheck = catalog("738-ac9");
  if (!gates.has("738-ac9") && unitCheck) {
    step("running #738 unit tests");
    record("738-ac9", runUnit(unitCheck));
  }
} catch (error) {
  console.error(`Stopped in ${phase}: ${short(error)}`);
  for (const check of CHECKS) {
    if (!rows.has(check.id) && !["cleanup", "clean-run", "ardia"].includes(check.id)) {
      record(check.id, { result: "SKIP", detail: `stopped in ${phase}: ${short(error)}` });
    }
  }
} finally {
  const driver = ctx.ev?.driver;
  let closed = true;
  if (driver) closed = await ctx.ev.close().catch(() => false);
  const judged = driver?.name === "ardia" ? driver.judge() : { expected: [], unexpected: [] };
  if (!gates.has("ardia") && ctx.ev) {
    record("ardia", driver.name === "ardia"
      ? { result: driver.count > 0 && closed ? "PASS" : "FAIL", detail: `${driver.count} 2x shots in Ardia (${opts.ardiaProfile}); tab closed: ${closed}` }
      : { result: driver.count > 0 ? "PASS" : "SKIP", detail: `Playwright headless fallback (${process.platform !== "darwin" ? "Linux" : "Ardia unreachable or --no-ardia"}): ${driver.count} 2x shots captured` });
  }
  if (ctx.sessions.length && !gates.has("clean-run")) {
    takeLog();
    const unexpectedAll = [...ctx.unexpected, ...judged.unexpected.map(line => `ardia ${line}`)];
    record("clean-run", {
      result: unexpectedAll.length ? "FAIL" : "PASS",
      detail: unexpectedAll.length ? `${unexpectedAll.length} unexpected (${unexpectedAll.slice(0, 3).join(" | ").slice(0, 300)})` : `${ctx.sessions.length} browser sessions: 0 console errors, 0 page errors, 0 unexpected >=400`,
    });
  }
  for (const session of ctx.sessions) await session.context.close().catch(() => undefined);
  await ctx.browser?.close().catch(() => undefined);

  if (!gates.has("cleanup") && ctx.fixtures) {
    const detail = [];
    try {
      if (opts.keepData) {
        detail.push(`--keep-data: ${PREFIX} rows kept`);
      } else {
        const done = cleanData(ctx.d1, {
          restoreLaunchKey: target === "local" ? ctx.prevLaunchAt : null,
          dropLaunchKey: target === "local" && ctx.createdLaunchKey,
        });
        detail.push(`removed ${done.accounts} throwaway accounts (${done.statements} SQL statements)`);
      }
      if (ctx.server && !opts.keepServer) {
        detail.push((await ctx.server.stop()) ? `local server on ${opts.port} stopped` : `local server on ${opts.port} did NOT stop`);
      } else if (ctx.server) {
        detail.push(`--keep-server: server on ${opts.port} kept running`);
      }
      record("cleanup", { result: detail.some(t => /NOT/.test(t)) ? "FAIL" : "PASS", detail: detail.join("; ") });
    } catch (error) {
      record("cleanup", { result: "FAIL", detail: `cleanup failed: ${short(error)}` });
    }
  } else if (ctx.server && !opts.keepServer) {
    await ctx.server.stop().catch(() => undefined);
  }
  dropInterruptCleanup();
}

for (const check of CHECKS) {
  if (!rows.has(check.id)) record(check.id, { result: "SKIP", detail: check.id === "cleanup" ? "nothing was seeded" : "did not run" });
}
const ordered = CHECKS.map(check => rows.get(check.id));
const title = `Issue #738 verification on ${target} (${ctx.base}${seen.health?.version ? `, portal ${seen.health.version}` : ""}), ${new Date().toISOString().slice(0, 16)}Z`;
const md = `${markdown(title, ordered, { shotsBase: "shots/" })}\n`;
writeFileSync(join(OUT, "report.md"), md);
writeFileSync(join(OUT, "report.json"), JSON.stringify({
  title,
  checkedAt: new Date().toISOString(),
  target,
  base: ctx.base,
  portalVersion: seen.health?.version ?? null,
  verdict: verdictOf(ordered),
  evidenceDriver: ctx.ev?.driver?.name ?? null,
  checks: ordered.map(r => ({ id: r.id, issue: r.issue, ac: r.ac, rule: r.rule, result: r.result, detail: r.detail, parts: r.parts, shots: (r.shots ?? []).map(p => p.split("/").pop()) })),
  expectedErrors: ctx.expected,
  unexpectedErrors: ctx.unexpected,
}, null, 2));
console.log(md);
console.log(`\nReport: ${join(OUT, "report.md")}\nJSON: ${join(OUT, "report.json")}\nScreenshots: ${SHOTS}`);
process.exit(exitCodeOf(verdictOf(ordered)));
