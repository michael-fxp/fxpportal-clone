#!/usr/bin/env node
// Epic #606 on staging, driven like a user: #605 (guardian portal), #604 (Player and Guardian badges) and #438 (support through Portal Messages). See SKILL.md.
//   node verify.mjs [--staff-email-file F --staff-password-file F] [--yes] [--out DIR] [--only 605,604,438] [--headed]
//   node verify.mjs cleanup [--yes]
// Without --yes nothing is written: the read-only checks run and every scenario row says why it did not. Production is refused before anything runs.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CHECKS, GUARDIAN, PREFIX, STAGING_DB, STAGING_URL, cleanupSql, cleanupTargets, combine, exitCodeOf, gate, isReadOnlySql, markdown, parseArgs, refusal, verdictOf } from "./lib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PORTAL = resolve(HERE, "../../../apps/portal");
const argv = process.argv.slice(2);
const refused = refusal(argv);
if (refused) { console.error(`Refusing to run: ${refused}`); process.exit(3); }
const options = parseArgs(argv);
if (options.unknown.length || !["run", "cleanup"].includes(options.command)) { console.error(`Usage: node verify.mjs [run|cleanup] [--yes] [--staff-email-file F --staff-password-file F] [--out DIR] [--only 605,604,438]. Unknown: ${options.unknown.join(" ") || options.command}`); process.exit(3); }
if (!readFileSync(join(PORTAL, "wrangler.jsonc"), "utf8").includes(`"database_name": "${STAGING_DB}"`)) { console.error(`Refusing to run: wrangler.jsonc has no ${STAGING_DB}.`); process.exit(3); }

// ---------- staging D1: reads always, writes only with --yes ----------
const WRANGLER = join(PORTAL, "node_modules/.bin/wrangler");
const d1 = extra => spawnSync(WRANGLER, ["d1", "execute", STAGING_DB, "--env", "staging", "--remote", ...extra], { cwd: PORTAL, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
function read(sql) {
  if (!isReadOnlySql(sql)) throw new Error(`read-only query refused: ${sql.slice(0, 60)}`);
  const run = d1(["--json", "--command", sql]);
  if (run.status !== 0) throw new Error(`wrangler d1 execute failed (exit ${run.status}); run \`wrangler login\` with access to ${STAGING_DB}`);
  return JSON.parse(run.stdout)[0]?.results ?? [];
}
function write(sql) {
  if (!options.yes) throw new Error("a write was attempted without --yes");
  const dir = mkdtempSync(join(tmpdir(), "fxp-e606-")), file = join(dir, "write.sql");
  try {
    writeFileSync(file, sql, { mode: 0o600 });
    const run = d1(["--yes", "--file", file]);
    if (run.status !== 0) throw new Error(`staging write failed (exit ${run.status}): ${(run.stderr || run.stdout).split("\n").find(line => /ERROR|error/.test(line))?.slice(0, 200) ?? ""}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const quote = value => `'${String(value).replace(/'/g, "''")}'`;
const secret = path => (path ? readFileSync(path, "utf8").trim() : "");

if (options.command === "cleanup") process.exit(cleanup());

// ---------- report ----------
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const OUT = resolve(options.out ?? join(tmpdir(), "fxp-e606-verify", stamp)), SHOTS = join(OUT, "shots");
mkdirSync(SHOTS, { recursive: true });
const RUN = `${PREFIX} ${stamp.slice(0, 19)}`;
const rows = new Map();
const checkOf = id => CHECKS.find(check => check.id === id);
const record = (id, outcome) => { rows.set(id, { ...checkOf(id), ...outcome, shots: outcome.shots ?? [] }); };
let shotCount = 0;
async function shot(page, id, label, mask = []) {
  const file = join(SHOTS, `${String(++shotCount).padStart(2, "0")}-${id}-${label}.png`);
  await page.screenshot({ path: file, fullPage: true, mask }).catch(() => undefined);
  return file;
}
/** Staging holds a copy of production: on staff pages every list row that is not test data is masked. */
const others = page => [page.locator(".ds-thread-list li, tbody tr, [role='row'], .activity-log li").filter({ hasNotText: /E606 Verify/ })];

// ---------- browser ----------
const { chromium } = createRequire(join(PORTAL, "package.json"))("@playwright/test");
const browser = await chromium.launch({ headless: !options.headed });
const desk = () => browser.newContext({ baseURL: STAGING_URL, viewport: { width: 1280, height: 900 }, colorScheme: "dark" });
const phone = () => browser.newContext({ baseURL: STAGING_URL, viewport: { width: 390, height: 844 }, colorScheme: "dark", isMobile: true, hasTouch: true });
async function api(context, method, path, body, headers = {}) {
  const res = await context.request.fetch(path, { method, data: body === undefined ? undefined : body, headers: { origin: STAGING_URL, ...headers }, failOnStatusCode: false, maxRedirects: 0 });
  let json = null;
  try { json = await res.json(); } catch { /* not JSON */ }
  return { status: res.status(), json };
}
async function signIn(context, email, password) {
  const res = await api(context, "POST", "/api/auth/sign-in/email", { email, password });
  if (res.status !== 200) throw new Error(`sign-in answered ${res.status}`);
  return context;
}
const visit = async (page, path) => { const res = await page.goto(path, { waitUntil: "networkidle" }).catch(error => ({ status: () => 0, error })); return res; };
const textOf = page => page.locator("body").innerText().catch(() => "");
const short = error => String(error?.message ?? error).split("\n")[0].slice(0, 180);

const started = new Date().toISOString();
const deployed = {};
const env = { deployed, yes: options.yes, staff: !!(options.staffEmailFile && options.staffPasswordFile) };
const wanted = id => { const check = checkOf(id); return !options.only || check.issue === "harness" || options.only.has(check.issue); };

try {
  await readChecks();
  await staffReadChecks();
  await scenario();
} catch (error) {
  console.error(`Stopped: ${short(error)}`);
} finally {
  await browser.close().catch(() => undefined);
}
for (const check of CHECKS) if (!rows.has(check.id) && wanted(check.id)) record(check.id, { result: "SKIP", detail: "did not run (an earlier step stopped the run)" });
const ordered = CHECKS.filter(check => rows.has(check.id)).map(check => rows.get(check.id));
const title = `Epic #606 on staging (${STAGING_URL}), ${new Date().toISOString().slice(0, 16)}Z`;
const md = markdown(title, ordered, { shotsBase: "shots/" });
writeFileSync(join(OUT, "report.md"), `${md}\n`);
writeFileSync(join(OUT, "report.json"), JSON.stringify({ title, checkedAt: new Date().toISOString(), staging: STAGING_URL, verdict: verdictOf(ordered), checks: ordered }, null, 2));
console.log(md);
console.log(`\nReport: ${join(OUT, "report.md")}\nJSON: ${join(OUT, "report.json")}\nScreenshots: ${SHOTS}`);
process.exit(exitCodeOf(verdictOf(ordered)));

// ---------- read-only checks ----------
async function readChecks() {
  const context = await desk(), page = await context.newPage();
  const login = await visit(page, "/login");
  record("smoke", { result: login.status() === 200 ? "PASS" : "FAIL", detail: `HTTP ${login.status()}`, shots: [await shot(page, "smoke", "login")] });

  const self = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "https://portal.futxperform.com", "--yes"], { encoding: "utf8", timeout: 30000 });
  record("refuse-production", { result: self.status === 3 && /Refusing to run/.test(self.stderr) ? "PASS" : "FAIL", detail: `exit ${self.status}: ${self.stderr.trim().slice(0, 80)}` });

  const probe = await api(context, "POST", "/api/parent/active-child", { childId: "x" });
  let applied = null, detail = "";
  try { applied = new Set(read("SELECT name FROM d1_migrations WHERE name >= '0120'").map(row => row.name.slice(0, 4))); }
  catch (error) { detail = short(error); }
  const migration = number => applied ? applied.has(number) : null;
  const route = probe.status === 404 ? false : [401, 403].includes(probe.status) ? true : null;
  const state = (ok, text) => ({ ok, detail: text });
  deployed["605"] = state(route === false || migration("0120") === false ? false : route,
    `POST /api/parent/active-child answered ${probe.status}; migration 0120 ${migration("0120") === null ? `unknown (${detail})` : migration("0120") ? "applied" : "missing"}`);
  deployed["604"] = state(migration("0121"), `migration 0121 ${migration("0121") === null ? `unknown (${detail})` : migration("0121") ? "applied" : "missing"}`);
  deployed["438"] = state(migration("0122"), `migration 0122 ${migration("0122") === null ? `unknown (${detail})` : migration("0122") ? "applied" : "missing"}`);
  for (const issue of ["605", "604", "438"]) {
    const found = deployed[issue];
    record(`deployed-${issue}`, { result: found.ok === true ? "PASS" : found.ok === false ? "FAIL" : "SKIP", detail: found.detail });
  }
  await context.close();
}

async function staffReadChecks() {
  if (!wanted("604-ac5")) return;
  const blocked = gate(checkOf("604-ac5"), env);
  if (blocked) return record("604-ac5", blocked);
  try {
    const staff = await signIn(await desk(), secret(options.staffEmailFile), secret(options.staffPasswordFile));
    const old = read("SELECT player_account_id p, count(*) n FROM messages WHERE sender_side = 'player' AND sender_role IS NULL GROUP BY player_account_id ORDER BY n DESC LIMIT 1")[0];
    if (!old) return record("604-ac5", { result: "SKIP", detail: "no message without sender_role on staging" });
    const thread = await api(staff, "GET", `/api/messages/${encodeURIComponent(old.p)}`);
    const sides = (thread.json?.messages ?? []).filter(message => message.side === "player");
    const players = sides.filter(message => message.role === "player").length;
    // A real player's thread: counts only, no screenshot.
    record("604-ac5", { result: thread.status === 200 && players >= old.n ? "PASS" : "FAIL", detail: `HTTP ${thread.status}; ${players} of ${sides.length} player-side messages read as Player (${old.n} have no sender_role); counts only, a real thread is not shown` });
    await staff.close();
  } catch (error) { record("604-ac5", { result: "FAIL", detail: short(error) }); }
}

// ---------- scenario (writes test data with --yes) ----------
async function scenario() {
  const scenarioChecks = CHECKS.filter(check => check.phase === "scenario" && wanted(check.id));
  const open = scenarioChecks.filter(check => !gate(check, env));
  for (const check of scenarioChecks) { const blocked = gate(check, env); if (blocked) record(check.id, blocked); }
  if (!open.some(check => check.issue !== "harness")) {
    if (open.length) for (const check of open) record(check.id, { result: "SKIP", detail: "no deployed issue to verify: no test data written" });
    return;
  }
  const can = id => open.some(check => check.id === id);
  const password = randomBytes(18).toString("base64url");
  const t = {};

  // Fixtures: the three players, created once and reused; a fresh password every run (players and an active guardian).
  try {
    const existing = read(`SELECT id, status FROM account WHERE id LIKE '${PREFIX}-%' OR email = ${quote(GUARDIAN.email)}`);
    const guardianRow = read(`SELECT id, status FROM account WHERE email = ${quote(GUARDIAN.email)}`)[0];
    const fixture = spawnSync(join(PORTAL, "node_modules/.bin/tsx"), [join(HERE, "fixtures.mts")], { cwd: PORTAL, encoding: "utf8",
      env: { ...process.env, E606_PASSWORD: password, E606_PASSWORD_ACCOUNTS: guardianRow?.status === "active" ? guardianRow.id : "" } });
    if (fixture.status !== 0) throw new Error(`fixtures.mts failed: ${fixture.stderr.split("\n").find(Boolean)}`);
    const plan = JSON.parse(fixture.stdout), have = new Set(existing.map(row => row.id));
    const sql = [...plan.slots.map(slot => (have.has(slot.accountId) ? plan.passwordFor[slot.accountId] : plan.create[slot.slot])),
      ...(guardianRow?.status === "active" ? [plan.passwordFor[guardianRow.id]] : [])].join("\n");
    write(sql);
    t.slots = Object.fromEntries(plan.slots.map(slot => [slot.slot, slot]));
    t.guardianBefore = guardianRow ?? null;
    record("fixtures", { result: "PASS", detail: `${plan.slots.filter(slot => !have.has(slot.accountId)).length} created, ${plan.slots.filter(slot => have.has(slot.accountId)).length} reused${guardianRow ? `; guardian ${guardianRow.status}` : ""}` });
  } catch (error) { record("fixtures", { result: "FAIL", detail: short(error) }); return; }

  const staff = await signIn(await desk(), secret(options.staffEmailFile), secret(options.staffPasswordFile)).catch(error => { record("guardian", { result: "FAIL", detail: `staff ${short(error)}` }); return null; });
  if (!staff) return;
  const staffPage = await staff.newPage();
  const { alex, blair, casey } = t.slots;
  const linkedParent = slot => read(`SELECT parent_account_id p FROM payment_plans WHERE submission_id = ${quote(slot.submissionId)}`)[0]?.p ?? null;
  const staffLogin = (slot, body) => api(staff, "POST", `/api/approvals/${slot.submissionId}/login`, body);
  const link = async slot => { if (linkedParent(slot)) return { status: 200, json: { message: "already linked" } }; return staffLogin(slot, { action: "invite_parent", email: GUARDIAN.email, name: GUARDIAN.name }); };
  const unlink = async slot => (linkedParent(slot) ? staffLogin(slot, { action: "remove_parent" }) : { status: 200, json: { message: "not linked" } });
  const thread = async slot => (await api(staff, "GET", `/api/messages/${slot.accountId}`)).json?.messages ?? [];
  const inboxRow = async slot => ((await api(staff, "GET", "/api/messages")).json?.threads ?? []).find(row => row.accountId === slot.accountId);

  // ---- #605 and #604: the guardian ----
  const guardianChecks = ["guardian", "605-ac1", "605-ac2", "605-ac4", "604-ac2", "604-ac3", "604-ac4", "605-ac5", "605-ac7", "604-ac6", "605-ac6", "605-stale-tab", "605-ac3", "604-ac7"];
  if (guardianChecks.some(can)) await guardianScenario().catch(error => console.error(`Guardian scenario stopped: ${short(error)}`));
  if (["438-trouble", "438-gated-thread", "438-sent-from", "438-payment-pending", "438-setting-off"].some(can)) await supportScenario().catch(error => console.error(`Support scenario stopped: ${short(error)}`));
  await staff.close();

  async function guardianScenario() {
    const g = await phone(), gPage = await g.newPage();
    const childHeader = slot => ({ "x-fxp-child": slot.accountId });
    try {
      await unlink(blair);
      const invited = await link(alex);
      if (invited.status !== 200) throw new Error(`Invite parent on Alex answered ${invited.status}: ${invited.json?.error ?? ""}`);
      const account = read(`SELECT id, status FROM account WHERE email = ${quote(GUARDIAN.email)}`)[0];
      if (!account) throw new Error("no guardian account after Invite parent");
      t.guardianId = account.id;
      if (account.status === "active") await signIn(g, GUARDIAN.email, password);
      else {
        const stored = read(`SELECT parent_invite_link l FROM payment_plans WHERE submission_id = ${quote(alex.submissionId)}`)[0]?.l;
        if (!stored) throw new Error(`no set-password link stored for the guardian (Invite parent said: ${invited.json?.message ?? invited.json?.error ?? "nothing"})`);
        const url = new URL(stored);
        if (url.origin !== STAGING_URL) throw new Error(`the stored link points at ${url.origin}, not staging`);
        await visit(gPage, `${url.pathname}${url.search}`);
        await gPage.getByLabel("New password").fill(password);
        await gPage.getByLabel("Confirm password").fill(password);
        await gPage.getByRole("button", { name: "Set password" }).click();
        await gPage.waitForURL(/\/(player\/home|parent)/, { timeout: 30000 });
      }
      record("guardian", { result: "PASS", detail: account.status === "active" ? "reused the active guardian (fresh password)" : "made by Invite parent; password set on its own set-password page" });
    } catch (error) { record("guardian", { result: "FAIL", detail: short(error) }); await g.close(); return; }

    // AC1: one child.
    if (can("605-ac1")) try {
      await g.clearCookies({ name: "fxp_active_child" });
      await visit(gPage, "/parent");
      const banner = await gPage.getByRole("region", { name: "Guardian" }).innerText().catch(() => "");
      const ok = new URL(gPage.url()).pathname === "/player/home" && banner.includes(`Acting as Guardian for ${alex.name}`);
      record("605-ac1", { result: ok ? "PASS" : "FAIL", detail: `landed on ${new URL(gPage.url()).pathname}; banner "${banner.trim().slice(0, 60)}"`, shots: [await shot(gPage, "605-ac1", "home-banner")] });
    } catch (error) { record("605-ac1", { result: "FAIL", detail: short(error) }); }

    // AC2: two children, picker, cookie, switcher.
    const linkedB = await link(blair);
    if (can("605-ac2")) try {
      if (linkedB.status !== 200) throw new Error(`Invite parent on Blair answered ${linkedB.status}: ${linkedB.json?.error ?? ""}`);
      await g.clearCookies({ name: "fxp_active_child" });
      await visit(gPage, "/parent");
      const picker = await textOf(gPage), shots = [await shot(gPage, "605-ac2", "picker")];
      const pickerOk = new URL(gPage.url()).pathname === "/parent" && picker.includes(alex.name) && picker.includes(blair.name);
      await gPage.getByRole("button", { name: new RegExp(alex.name) }).first().click();
      await gPage.waitForURL(/\/player\/home/, { timeout: 20000 });
      const cookie = (await g.cookies(STAGING_URL)).find(item => item.name === "fxp_active_child");
      const switcher = gPage.getByRole("region", { name: "Guardian" }).getByRole("button").or(gPage.getByRole("region", { name: "Guardian" }).getByRole("combobox")).first();
      await switcher.click();
      await gPage.getByRole("option", { name: blair.name }).click();
      await gPage.waitForLoadState("networkidle");
      await gPage.waitForFunction(name => document.body.innerText.includes(`Acting as Guardian for ${name}`), blair.name, { timeout: 20000 }).catch(() => undefined);
      await visit(gPage, "/player/profile");
      const banner = await gPage.getByRole("region", { name: "Guardian" }).innerText().catch(() => "");
      shots.push(await shot(gPage, "605-ac2", "switched-profile"));
      record("605-ac2", { ...combine([
        { label: "picker shows both children", ok: pickerOk },
        { label: "cookie HttpOnly", ok: cookie ? cookie.httpOnly && cookie.value === alex.accountId : false, note: cookie ? undefined : "no fxp_active_child cookie" },
        { label: "switcher moved /player/profile to Blair", ok: banner.includes(`Acting as Guardian for ${blair.name}`) },
      ]), shots });
    } catch (error) { record("605-ac2", { result: "FAIL", detail: short(error), shots: [await shot(gPage, "605-ac2", "error")] }); }
    const act = async slot => api(g, "POST", "/api/parent/active-child", { childId: slot.accountId });
    await act(alex);

    // AC4 and #604 AC2: the guardian writes to Alex's team thread from the page.
    const guardianText = `${RUN}: guardian message`;
    if (can("605-ac4")) try {
      await visit(gPage, "/player/messages/team");
      await gPage.getByRole("textbox").last().fill(guardianText);
      await gPage.getByRole("button", { name: /^Send/ }).click();
      await gPage.getByText(guardianText).first().waitFor({ timeout: 20000 });
      const shots = [await shot(gPage, "605-ac4", "guardian-sent")];
      const player = await signIn(await phone(), alex.email, password);
      const seen = ((await api(player, "GET", "/api/player/messages")).json?.messages ?? []).some(message => message.body === guardianText);
      // Only the 15-minute cron opens a cycle (live profile, 14 days apart), so the run opens today's cycle for Alex the way the cron's insert does.
      const today = new Date().toISOString().slice(0, 10), sentAt = new Date().toISOString(), dueAt = new Date(Date.now() + 3 * 86_400_000).toISOString();
      write(`INSERT INTO checkins (id, account_id, cycle_on, sent_at, due_at, outcome) VALUES (${quote(`${PREFIX}-ck-${today}`)}, ${quote(alex.accountId)}, ${quote(today)}, ${quote(sentAt)}, ${quote(dueAt)}, 'open')
        ON CONFLICT(account_id, cycle_on) DO UPDATE SET sent_at = excluded.sent_at, due_at = excluded.due_at, answered_at = NULL, outcome = 'open';`);
      const checkin = await api(g, "POST", "/api/player/check-in", { games: 1, minutes: 90, news: `${RUN}: check-in by the guardian`, needs: "" }, childHeader(alex));
      const answered = read(`SELECT actor_id a FROM checkin_events WHERE account_id = ${quote(alex.accountId)} AND kind = 'answered' AND checkin_id = ${quote(`${PREFIX}-ck-${today}`)} ORDER BY at DESC LIMIT 1`)[0];
      t.player = player;
      record("605-ac4", { ...combine([
        { label: "team message sent and seen by Alex", ok: seen },
        { label: "check-in answered for Alex by the guardian", ok: checkin.status === 200 && answered?.a === t.guardianId, note: `HTTP ${checkin.status}${checkin.json?.error ? `: ${checkin.json.error}` : ""}; answered by ${answered?.a === t.guardianId ? "the guardian" : answered?.a ?? "nobody"}` },
        { label: "uploads, CV and video approvals, opportunities, payment", ok: null, note: "not driven: they need files or staff steps; check by hand" },
      ]), shots });
    } catch (error) { record("605-ac4", { result: "FAIL", detail: short(error), shots: [await shot(gPage, "605-ac4", "error")] }); }

    if (can("604-ac2")) try {
      const mine = (await thread(alex)).find(message => message.body === guardianText);
      const notices = (await api(staff, "GET", "/api/notifications")).json?.items ?? [];
      const bell = notices.some(item => item.createdAt >= started && item.title.includes(GUARDIAN.name) && item.title.includes(alex.name));
      await visit(staffPage, `/messages/${alex.accountId}`);
      const from = staffPage.locator(".ds-message__from").filter({ hasText: GUARDIAN.name }).last();
      const badge = await from.innerText().catch(() => "");
      record("604-ac2", { ...combine([
        { label: "stored as guardian", ok: mine ? mine.role === "guardian" && mine.sender === GUARDIAN.name : false, note: mine ? `role ${mine.role}` : "message not in staff thread" },
        { label: "Guardian badge by the name", ok: /Guardian/.test(badge.replace(GUARDIAN.name, "")) },
        { label: "staff bell notice", ok: bell },
      ]), shots: [await shot(staffPage, "604-ac2", "staff-thread", others(staffPage))] });
      t.inboxGuardian = (await inboxRow(alex))?.lastRole;
      await visit(staffPage, "/messages");
      t.inboxGuardianShot = await shot(staffPage, "604-ac4", "inbox-guardian", others(staffPage));
      t.inboxGuardianBadge = await staffPage.locator(".ds-thread-list li").filter({ hasText: alex.name }).first().innerText().catch(() => "");
    } catch (error) { record("604-ac2", { result: "FAIL", detail: short(error) }); }

    // #604 AC3 and AC4: a player message, then a staff reply.
    const playerText = `${RUN}: player message`, staffText = `${RUN}: staff reply`;
    if ((can("604-ac3") || can("604-ac4")) && t.player) try {
      await api(t.player, "POST", "/api/player/messages", { body: playerText });
      t.inboxPlayer = (await inboxRow(alex))?.lastRole;
      await visit(staffPage, "/messages");
      const playerRow = await staffPage.locator(".ds-thread-list li").filter({ hasText: alex.name }).first().innerText().catch(() => "");
      const playerShot = await shot(staffPage, "604-ac4", "inbox-player", others(staffPage));
      await api(staff, "POST", `/api/messages/${alex.accountId}`, { body: staffText });
      t.inboxStaff = (await inboxRow(alex))?.lastRole;
      await visit(staffPage, "/messages");
      const staffRow = await staffPage.locator(".ds-thread-list li").filter({ hasText: alex.name }).first().innerText().catch(() => "");
      const staffShot = await shot(staffPage, "604-ac4", "inbox-staff", others(staffPage));
      const messages = await thread(alex);
      await visit(staffPage, `/messages/${alex.accountId}`);
      const playerFrom = await staffPage.locator(".ds-message__from").filter({ hasText: alex.name }).last().innerText().catch(() => "");
      const staffBubble = await staffPage.locator(".ds-message").filter({ hasText: staffText }).last().innerText().catch(() => "");
      const threadShot = await shot(staffPage, "604-ac3", "staff-thread", others(staffPage));
      record("604-ac3", { ...combine([
        { label: "player message stored as player", ok: messages.find(message => message.body === playerText)?.role === "player" },
        { label: "Player badge by the player's name", ok: /Player/.test(playerFrom.replace(alex.name, "")) },
        { label: "staff message has no badge", ok: !!staffBubble && !/\b(Player|Guardian)\b/.test(staffBubble.replace(staffText, "")) },
      ]), shots: [threadShot] });
      record("604-ac4", { ...combine([
        { label: "row after guardian: Guardian", ok: t.inboxGuardian === "guardian" && /Guardian/.test(t.inboxGuardianBadge ?? "") },
        { label: "row after player: Player", ok: t.inboxPlayer === "player" && /Player/.test(playerRow) },
        { label: "row after staff: no badge", ok: t.inboxStaff === "staff" && !/\b(Player|Guardian)\b/.test(staffRow.replace(alex.name, "")) },
      ]), shots: [t.inboxGuardianShot, playerShot, staffShot].filter(Boolean) });
    } catch (error) { record(can("604-ac3") ? "604-ac3" : "604-ac4", { result: "FAIL", detail: short(error) }); }

    // #605 AC5: the activity log.
    if (can("605-ac5")) try {
      await visit(staffPage, t.guardianId ? `/activity?actor=${encodeURIComponent(t.guardianId)}` : "/activity");
      const text = await textOf(staffPage);
      record("605-ac5", { result: text.includes(`${GUARDIAN.name} (Guardian)`) ? "PASS" : "FAIL", detail: text.includes(`${GUARDIAN.name} (Guardian)`) ? "activity log shows the guardian label" : "no \"E606 Verify Guardian (Guardian)\" on /activity", shots: [await shot(staffPage, "605-ac5", "activity", others(staffPage))] });
    } catch (error) { record("605-ac5", { result: "FAIL", detail: short(error) }); }

    // #605 AC7 and #604 AC6: separate unread (messages and bell).
    if ((can("605-ac7") || can("604-ac6")) && t.player) try {
      const unread = async (context, path = "/api/player/messages") => (await api(context, "GET", path)).json?.unread ?? null;
      // The guardian's page has been on the team thread since AC4, and an open thread marks each new staff message read (messages.tsx usePoll). Leave it first.
      await gPage.goto("about:blank");
      await api(staff, "POST", `/api/messages/${alex.accountId}`, { body: `${RUN}: staff reply 2` });
      const before = { guardian: await unread(g), player: await unread(t.player) };
      await api(g, "POST", "/api/player/messages/read", {}, childHeader(alex));
      const afterGuardianRead = { guardian: await unread(g), player: await unread(t.player) };
      await api(staff, "POST", `/api/messages/${alex.accountId}`, { body: `${RUN}: staff reply 3` });
      await api(t.player, "POST", "/api/player/messages/read", {});
      const afterPlayerRead = { guardian: await unread(g), player: await unread(t.player) };
      // The player's read just cleared their message notices: a new staff reply gives both bells an unread notice, so the guardian's read-all has something to leave alone.
      await api(staff, "POST", `/api/messages/${alex.accountId}`, { body: `${RUN}: staff reply 4` });
      const bellBefore = { guardian: await unread(g, "/api/notifications"), player: await unread(t.player, "/api/notifications") };
      await api(g, "POST", "/api/notifications/read", { all: true }, childHeader(alex));
      const bellAfter = { guardian: await unread(g, "/api/notifications"), player: await unread(t.player, "/api/notifications") };
      await visit(gPage, "/player/messages/team");
      const shots = [await shot(gPage, "605-ac7", "guardian-thread")];
      const messages = combine([
        { label: "staff reply unread for both", ok: before.guardian >= 1 && before.player >= 1, note: `guardian ${before.guardian}, player ${before.player}` },
        { label: "guardian read leaves the player unread", ok: afterGuardianRead.guardian === 0 && afterGuardianRead.player >= 1, note: `guardian ${afterGuardianRead.guardian}, player ${afterGuardianRead.player}` },
        { label: "player read leaves the guardian unread", ok: afterPlayerRead.guardian >= 1 && afterPlayerRead.player === 0, note: `guardian ${afterPlayerRead.guardian}, player ${afterPlayerRead.player}` },
      ]);
      record("604-ac6", { ...messages, detail: `${messages.detail}; unread email to the guardian: not checked (mail log)`, shots });
      record("605-ac7", { ...combine([
        { label: "messages", ok: messages.result === "PASS" },
        { label: "bell: guardian read-all keeps the player's unread", ok: bellBefore.player === null ? null : bellBefore.guardian >= 1 && bellBefore.player >= 1 && bellAfter.guardian === 0 && bellAfter.player === bellBefore.player, note: `before g ${bellBefore.guardian} p ${bellBefore.player}, after g ${bellAfter.guardian} p ${bellAfter.player}` },
      ]), shots });
    } catch (error) { record("605-ac7", { result: "FAIL", detail: short(error) }); }

    // #605 AC6: player-only surfaces.
    if (can("605-ac6")) try {
      const groups = await api(g, "GET", "/api/player/messages/conversations");
      const deletion = await api(g, "POST", "/api/player/privacy/deletion", {}, childHeader(alex));
      const exported = await api(g, "GET", "/api/player/privacy/export");
      const groupsPage = await visit(gPage, "/player/messages/groups");
      const groupsShot = await shot(gPage, "605-ac6", "groups-page");
      await visit(gPage, "/settings");
      const settings = await textOf(gPage);
      record("605-ac6", { ...combine([
        { label: "group chats API 403", ok: groups.status === 403, note: `HTTP ${groups.status}` },
        { label: "privacy deletion 403", ok: deletion.status === 403, note: `HTTP ${deletion.status}` },
        { label: "privacy export 403", ok: exported.status === 403, note: `HTTP ${exported.status}` },
        { label: "group chats page not shown", ok: groupsPage.status() >= 400 || !/\/player\/messages\/groups/.test(new URL(gPage.url()).pathname) || /only available to the player/i.test(await textOf(gPage)), note: `HTTP ${groupsPage.status()}` },
        { label: "settings: own login note, Sign out, no Your data", ok: settings.includes("These settings are for your own guardian login") && /Sign out/.test(settings) && !/Your data/.test(settings) },
      ]), shots: [groupsShot, await shot(gPage, "605-ac6", "settings")] });
    } catch (error) { record("605-ac6", { result: "FAIL", detail: short(error) }); }

    // Stale tab: the cookie says Blair, the page said Alex. Then a guardian message in Blair's thread for #604 AC7.
    const blairText = `${RUN}: guardian message to Blair`;
    if (can("605-stale-tab")) try {
      await act(blair);
      const staleText = `${RUN}: stale tab write`;
      const stale = await api(g, "POST", "/api/player/messages", { body: staleText }, childHeader(alex));
      const stored = [...await thread(alex), ...await thread(blair)].some(message => message.body === staleText);
      record("605-stale-tab", { result: stale.status === 409 && !stored ? "PASS" : "FAIL", detail: `HTTP ${stale.status}${stale.json?.error ? ` "${stale.json.error}"` : ""}; stored ${stored}` });
    } catch (error) { record("605-stale-tab", { result: "FAIL", detail: short(error) }); }
    await act(blair);
    const toBlair = await api(g, "POST", "/api/player/messages", { body: blairText }, childHeader(blair));

    // AC3 and #604 AC7: staff unlink Blair, then Alex.
    if (can("605-ac3") || can("604-ac7")) try {
      const removed = await unlink(blair);
      const reselect = await act(blair);
      const stillBlair = await api(g, "GET", "/api/player/messages");
      const blairThread = await thread(blair);
      const kept = blairThread.find(message => message.body === blairText);
      await visit(staffPage, `/messages/${blair.accountId}`);
      const from = await staffPage.locator(".ds-message__from").filter({ hasText: GUARDIAN.name }).last().innerText().catch(() => "");
      if (can("604-ac7")) record("604-ac7", { ...combine([
        { label: "guardian message sent before unlink", ok: toBlair.status === 200, note: `HTTP ${toBlair.status}` },
        { label: "still stored as guardian", ok: kept ? kept.role === "guardian" && kept.sender === GUARDIAN.name : false },
        { label: "Guardian badge after unlink", ok: /Guardian/.test(from.replace(GUARDIAN.name, "")) },
      ]), shots: [await shot(staffPage, "604-ac7", "staff-thread-after-unlink", others(staffPage))] });
      await unlink(alex);
      const alexApi = await api(g, "GET", "/api/player/messages");
      await visit(gPage, "/parent");
      const empty = await textOf(gPage);
      if (can("605-ac3")) record("605-ac3", { ...combine([
        { label: "staff Remove parent", ok: removed.status === 200, note: `HTTP ${removed.status}` },
        { label: "active-child for unlinked child 404", ok: reselect.status === 404, note: `HTTP ${reselect.status}` },
        { label: "API with the unlinked child's cookie refused", ok: [403, 404].includes(stillBlair.status), note: `HTTP ${stillBlair.status}` },
        { label: "no child: API refused", ok: [403, 404].includes(alexApi.status), note: `HTTP ${alexApi.status}` },
        { label: "no child: /parent empty state with Sign out", ok: empty.includes("No player is linked to your login yet") && /Sign out/.test(empty) },
      ]), shots: [await shot(gPage, "605-ac3", "empty-state")] });
    } catch (error) { record(can("605-ac3") ? "605-ac3" : "604-ac7", { result: "FAIL", detail: short(error) }); }
    await t.player?.close();
    await g.close();
  }

  // ---- #438: support through the team thread (setting on, then off, then restored) ----
  async function supportScenario() {
    const prior = read("SELECT value FROM portal_settings WHERE key = 'support_messaging'")[0]?.value ?? null;
    const setSetting = value => write(value === null ? "DELETE FROM portal_settings WHERE key = 'support_messaging';"
      : `INSERT INTO portal_settings (key, value, updated_at) VALUES ('support_messaging', ${quote(value)}, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`);
    const p = await signIn(await phone(), casey.email, password), page = await p.newPage();
    const supportText = `${RUN}: support message`;
    try {
      setSetting("on");
      const troubleLink = async () => {
        await visit(page, "/player/home?step=onboarding");
        // The wizard opens on "Your plan"; "Having trouble paying?" is on the next step, with the bank details.
        await page.getByRole("button", { name: "Continue" }).click();
        await page.getByRole("button", { name: "Having trouble paying?" }).click();
        return page.locator("#pay-trouble-panel a").last();
      };
      if (can("438-trouble")) try {
        const anchor = await troubleLink(), label = await anchor.innerText(), href = await anchor.getAttribute("href");
        record("438-trouble", { result: /Message the team/.test(label) && href === "/player/messages/team?from=payment-trouble" ? "PASS" : "FAIL", detail: `"${label.trim()}" -> ${href}`, shots: [await shot(page, "438-trouble", "panel")] });
      } catch (error) { record("438-trouble", { result: "FAIL", detail: short(error), shots: [await shot(page, "438-trouble", "error")] }); }

      if (can("438-gated-thread")) try {
        await visit(page, "/player/messages/team?from=payment-trouble");
        const box = page.getByRole("textbox").last(), prefill = await box.inputValue();
        const back = await page.getByRole("link", { name: "Back to payment" }).count();
        const threadShot = await shot(page, "438-gated-thread", "thread");
        await box.fill(`${prefill} ${supportText}`);
        await page.getByRole("button", { name: /^Send/ }).click();
        await page.getByText(supportText).first().waitFor({ timeout: 20000 });
        const sentShot = await shot(page, "438-gated-thread", "sent");
        // The gate replaces any other page with the unpaid Home (UnpaidGate: router.replace("/player/home")), whose one action is "Secure my spot".
        // A group chat is /player/messages/groups/<id> (the bare /player/messages/groups has no page: a 404 for everyone, outside the gate).
        const heldShots = [];
        const held = async (path, label) => {
          await visit(page, path);
          const home = await page.waitForURL(url => new URL(url).pathname === "/player/home", { timeout: 15000 }).then(() => true, () => false);
          const ok = home && await page.getByText("Secure my spot").first().isVisible() && (await page.getByRole("link", { name: "Back to payment" }).count()) === 0;
          heldShots.push(await shot(page, "438-gated-thread", label));
          return ok;
        };
        const groupsHeld = await held(`/player/messages/groups/${PREFIX}-probe`, "group-held"), opportunitiesHeld = await held("/player/opportunities", "opportunities-held");
        record("438-gated-thread", { ...combine([
          { label: "prefilled line", ok: prefill.trim() === "I'm having trouble paying and need help.", note: `"${prefill.trim().slice(0, 50)}"` },
          { label: "Back to payment link", ok: back > 0 },
          { label: "message sent from the gate", ok: true },
          { label: "group chat page held", ok: groupsHeld },
          { label: "opportunities page held", ok: opportunitiesHeld },
        ]), shots: [threadShot, sentShot, ...heldShots] });
      } catch (error) { record("438-gated-thread", { result: "FAIL", detail: short(error), shots: [await shot(page, "438-gated-thread", "error")] }); }

      if (can("438-sent-from")) try {
        const sent = (await thread(casey)).find(message => message.body.includes(supportText));
        await visit(staffPage, `/messages/${casey.accountId}`);
        const text = await textOf(staffPage);
        record("438-sent-from", { result: sent && text.includes("Sent from: payment screen") ? "PASS" : "FAIL", detail: sent ? `staff thread ${text.includes("Sent from: payment screen") ? "shows" : "lacks"} "Sent from: payment screen"` : "message not in the staff thread", shots: [await shot(staffPage, "438-sent-from", "staff-thread", others(staffPage))] });
      } catch (error) { record("438-sent-from", { result: "FAIL", detail: short(error) }); }

      if (can("438-payment-pending")) try {
        await visit(staffPage, "/messages");
        const row = await staffPage.locator(".ds-thread-list li").filter({ hasText: casey.name }).first().innerText().catch(() => "");
        record("438-payment-pending", { result: row.includes("Payment pending") ? "PASS" : "FAIL", detail: row ? `row ${row.includes("Payment pending") ? "has" : "lacks"} "Payment pending"` : "no inbox row for Casey", shots: [await shot(staffPage, "438-payment-pending", "inbox", others(staffPage))] });
      } catch (error) { record("438-payment-pending", { result: "FAIL", detail: short(error) }); }

      if (can("438-setting-off")) try {
        setSetting("off");
        const anchor = await troubleLink(), label = await anchor.innerText(), href = await anchor.getAttribute("href");
        const panelShot = await shot(page, "438-setting-off", "panel");
        await visit(page, "/player/messages/team");
        const composer = await page.getByRole("button", { name: /^Send/ }).count();
        record("438-setting-off", { ...combine([
          { label: "trouble panel emails onboarding", ok: /^mailto:/.test(href ?? "") && !/Message the team/.test(label), note: `"${label.trim()}"` },
          { label: "team thread held by the gate", ok: composer === 0 },
        ]), shots: [panelShot, await shot(page, "438-setting-off", "thread-held")] });
      } catch (error) { record("438-setting-off", { result: "FAIL", detail: short(error) }); }
    } finally {
      try {
        setSetting(prior);
        const now = read("SELECT value FROM portal_settings WHERE key = 'support_messaging'")[0]?.value ?? null;
        record("setting-restored", { result: now === prior ? "PASS" : "FAIL", detail: `before ${JSON.stringify(prior)}, now ${JSON.stringify(now)}` });
      } catch (error) { record("setting-restored", { result: "FAIL", detail: `RESTORE BY HAND to ${JSON.stringify(prior)}: ${short(error)}` }); }
      await p.close();
    }
  }
}

// ---------- cleanup ----------
function cleanup() {
  const guardians = read(`SELECT id FROM account WHERE email LIKE 'delivered+${PREFIX}-%@resend.dev' AND id NOT LIKE '${PREFIX}-%'`).map(row => row.id);
  const targets = cleanupTargets(guardians);
  const found = read(`SELECT count(*) n FROM account WHERE id IN (${targets.accounts.map(quote).join(",")})`)[0]?.n ?? 0;
  const columns = read("SELECT m.name t, p.name c FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%' AND m.name NOT LIKE '_cf_%' AND (p.name LIKE '%id' OR p.name LIKE '%_by')");
  console.log(`Test data: ${found} accounts (${targets.accounts.length - guardians.length} players, ${guardians.length} guardian), ${columns.length} id columns to clear.`);
  if (!options.yes) { console.log("Dry run: nothing deleted. Add --yes to delete the e606verify test data."); return 0; }
  write(cleanupSql(columns, targets));
  const left = read(`SELECT count(*) n FROM account WHERE id IN (${targets.accounts.map(quote).join(",")})`)[0]?.n ?? 0;
  console.log(left ? `Cleanup left ${left} accounts.` : "Cleanup done: no e606verify account left.");
  return left ? 1 : 0;
}
