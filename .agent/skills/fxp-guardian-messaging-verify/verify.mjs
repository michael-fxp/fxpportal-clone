#!/usr/bin/env node
// Epic #606 on staging, driven like a user: #605 (guardian portal), #604 (Player and Guardian badges) and #438 (support through Portal Messages). See SKILL.md.
//   node verify.mjs [--staff-email-file F --staff-password-file F] [--yes] [--out DIR] [--only 605,604,438] [--headed]
//   node verify.mjs cleanup [--yes]
// Without --yes nothing is written: the read-only checks run and every scenario row says why it did not. Production is refused before anything runs.
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CHECKS, CLEANUP_COLUMNS_SQL, FOREIGN_KEYS_SQL, GUARDIAN, PREFIX, STAGING_DB, STAGING_URL, actionResetSql, cleanupSql, cleanupTargets, combine, exitCodeOf, gate, isReadOnlySql, markdown, parseArgs, r2Prefixes, refusal, verdictOf } from "./lib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PORTAL = resolve(HERE, "../../../apps/portal");
const argv = process.argv.slice(2);
const refused = refusal(argv);
if (refused) { console.error(`Refusing to run: ${refused}`); process.exit(3); }
const options = parseArgs(argv);
if (options.unknown.length || !["run", "cleanup"].includes(options.command)) { console.error(`Usage: node verify.mjs [run|cleanup] [--yes] [--staff-email-file F --staff-password-file F] [--out DIR] [--only 605,604,438]. Unknown: ${options.unknown.join(" ") || options.command}`); process.exit(3); }
const STAGING_BUCKET = "portal-files-staging";
const wranglerConfig = readFileSync(join(PORTAL, "wrangler.jsonc"), "utf8");
if (!wranglerConfig.includes(`"database_name": "${STAGING_DB}"`) || !wranglerConfig.includes(`"bucket_name": "${STAGING_BUCKET}"`)) { console.error(`Refusing to run: wrangler.jsonc has no ${STAGING_DB} or ${STAGING_BUCKET}.`); process.exit(3); }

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

// ---------- staging R2: the files the portal stores for the test players (CV, photos, footage, proofs) ----------
// Wrangler has no object list, so the Cloudflare API lists them with wrangler's own login (the token is held in memory, never printed). Only keys that hold a test id are deleted.
let cloudflare;
async function r2(method, path) {
  cloudflare ??= await (async () => {
    const auth = spawnSync(WRANGLER, ["auth", "token", "--json"], { cwd: PORTAL, encoding: "utf8" });
    if (auth.status !== 0) throw new Error("wrangler auth token failed; run `wrangler login`");
    const headers = { authorization: `Bearer ${JSON.parse(auth.stdout).token}` };
    const accounts = await (await fetch("https://api.cloudflare.com/client/v4/accounts", { headers })).json();
    if (!accounts.success || accounts.result.length !== 1) throw new Error("cannot tell the Cloudflare account");
    return { headers, base: `https://api.cloudflare.com/client/v4/accounts/${accounts.result[0].id}/r2/buckets/${STAGING_BUCKET}/objects` };
  })();
  const res = await fetch(`${cloudflare.base}${path}`, { method, headers: cloudflare.headers });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.success === false) throw new Error(`R2 ${method} answered ${res.status}: ${body?.errors?.[0]?.message ?? ""}`);
  return body;
}
async function r2List(prefix) {
  const keys = [];
  let cursor;
  do {
    const page = await r2("GET", `?prefix=${encodeURIComponent(prefix)}&per_page=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    keys.push(...(page.result ?? []).map(item => item.key));
    cursor = page.result_info?.is_truncated ? page.result_info.cursor : undefined;
  } while (cursor);
  return keys;
}
/** Deletes every object under the test folders of `targets`; answers the keys it deleted. Refuses a key without a test id. */
async function r2Clear(targets) {
  if (!options.yes) throw new Error("an R2 delete was attempted without --yes");
  const deleted = [];
  for (const prefix of r2Prefixes(targets)) for (const key of await r2List(prefix)) {
    if (!key.includes(PREFIX)) throw new Error(`refusing to delete ${key}: no test id`);
    await r2("DELETE", `/${key.split("/").map(encodeURIComponent).join("/")}`);
    deleted.push(key);
  }
  return deleted;
}
const secret = path => (path ? readFileSync(path, "utf8").trim() : "");

if (options.command === "cleanup") process.exit(await cleanup());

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
/** `body`: JSON, `{ multipart }` (a form, as the upload forms send it) or `{ raw, type }` (a raw file body, as the footage and photo uploads send it). */
async function api(context, method, path, body, headers = {}) {
  const data = body?.multipart ? { multipart: body.multipart } : body?.raw ? { data: body.raw, headers: { "content-type": body.type } } : { data: body };
  const res = await context.request.fetch(path, { method, failOnStatusCode: false, maxRedirects: 0, ...data, headers: { origin: STAGING_URL, ...data.headers, ...headers } });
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

// ---------- the files the guardian uploads (#605 AC4): tiny and generated, nothing real ----------
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
/** An MP4 head (the `ftyp` box the upload checks) and nothing more: the run never plays it. */
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom"), Buffer.from([0, 0, 2, 0]), Buffer.from("isomiso2"), Buffer.from([0, 0, 0, 8]), Buffer.from("free")]);
/** A one-page PDF with a text layer (the CV upload refuses a scan), built with its cross-reference table. */
function textPdf(lines) {
  const text = `BT /F1 12 Tf 72 720 Td 16 TL ${lines.map(line => `(${line.replace(/[\\()]/g, char => `\\${char}`)}) Tj T*`).join(" ")} ET`;
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => { const at = pdf.length; pdf += `${index + 1} 0 obj\n${object}\nendobj\n`; return at; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(at => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}
/** What the CV page sends with a decision: the first 8 bytes of the SHA-256 of the PDF's key, in hex (`cvPdfRef` in src/server/cv.ts). */
const pdfRef = key => createHash("sha256").update(key).digest().subarray(0, 8).toString("hex");
/** About me: 200 to 400 characters to send (issue #365). */
const CV_ABOUT = "Test player of the e606verify staging run. Striker who presses high, attacks the near post and links play with quick one-twos. Strong in the air for his height and calm in front of goal. Looking for regular senior minutes abroad.";
/** The current Terms version, read from the portal so the tick matches what the payment page sends. */
const TERMS_VERSION = readFileSync(join(PORTAL, "src/lib/payment-plan.ts"), "utf8").match(/export const TERMS_VERSION = "([^"]+)"/)?.[1];
const AC4_ACTIONS = ["605-ac4-cv", "605-ac4-cv-approve", "605-ac4-footage", "605-ac4-video-approve", "605-ac4-opportunity", "605-ac4-payment"];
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
    // Dana's Terms and proof are sent by the guardian (#605 AC4): she starts again from Terms open on every run, files included.
    const fresh = new Set(["dana"]), danaTargets = cleanupTargets([], ["dana"]);
    if (have.has(danaTargets.accounts[0])) write(cleanupSql(read(CLEANUP_COLUMNS_SQL), danaTargets, read(FOREIGN_KEYS_SQL)));
    t.danaFilesCleared = (await r2Clear(danaTargets)).length;
    have.delete(danaTargets.accounts[0]);
    const sql = [...plan.slots.map(slot => (have.has(slot.accountId) && !fresh.has(slot.slot) ? plan.passwordFor[slot.accountId] : plan.create[slot.slot])),
      ...(guardianRow?.status === "active" ? [plan.passwordFor[guardianRow.id]] : [])].join("\n");
    write(sql);
    t.slots = Object.fromEntries(plan.slots.map(slot => [slot.slot, slot]));
    t.guardianBefore = guardianRow ?? null;
    record("fixtures", { result: "PASS", detail: `${plan.slots.filter(slot => !have.has(slot.accountId)).length} created, ${plan.slots.filter(slot => have.has(slot.accountId)).length} reused${t.danaFilesCleared === undefined ? "" : `; dana made again (${t.danaFilesCleared} files removed)`}${guardianRow ? `; guardian ${guardianRow.status}` : ""}` });
  } catch (error) { record("fixtures", { result: "FAIL", detail: short(error) }); return; }

  const staff = await signIn(await desk(), secret(options.staffEmailFile), secret(options.staffPasswordFile)).catch(error => { record("guardian", { result: "FAIL", detail: `staff ${short(error)}` }); return null; });
  if (!staff) return;
  const staffPage = await staff.newPage();
  const { alex, blair, casey, dana } = t.slots;
  const linkedParent = slot => read(`SELECT parent_account_id p FROM payment_plans WHERE submission_id = ${quote(slot.submissionId)}`)[0]?.p ?? null;
  const staffLogin = (slot, body) => api(staff, "POST", `/api/approvals/${slot.submissionId}/login`, body);
  const link = async slot => { if (linkedParent(slot)) return { status: 200, json: { message: "already linked" } }; return staffLogin(slot, { action: "invite_parent", email: GUARDIAN.email, name: GUARDIAN.name }); };
  const unlink = async slot => (linkedParent(slot) ? staffLogin(slot, { action: "remove_parent" }) : { status: 200, json: { message: "not linked" } });
  const thread = async slot => (await api(staff, "GET", `/api/messages/${slot.accountId}`)).json?.messages ?? [];
  const inboxRow = async slot => ((await api(staff, "GET", "/api/messages")).json?.threads ?? []).find(row => row.accountId === slot.accountId);

  // ---- #605 and #604: the guardian ----
  const guardianChecks = ["guardian", "605-ac1", "605-ac2", "605-ac4-message", "605-ac4-checkin", ...AC4_ACTIONS, "604-ac2", "604-ac3", "604-ac4", "605-ac5", "605-ac7", "604-ac6", "605-ac6", "605-stale-tab", "605-ac3", "604-ac7"];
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
        const tick = gPage.locator("input[name=privacyTick]"); // issue #791: shown when a linked child is under 18 or has no date of birth
        if (await tick.count()) await tick.check();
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
    if (can("605-ac4-message")) try {
      await visit(gPage, "/player/messages/team");
      await gPage.getByRole("textbox").last().fill(guardianText);
      await gPage.getByRole("button", { name: /^Send/ }).click();
      await gPage.getByText(guardianText).first().waitFor({ timeout: 20000 });
      const shots = [await shot(gPage, "605-ac4-message", "guardian-sent")];
      const player = await signIn(await phone(), alex.email, password);
      t.player = player;
      const seen = ((await api(player, "GET", "/api/player/messages")).json?.messages ?? []).some(message => message.body === guardianText);
      const stored = read(`SELECT player_account_id p, sender_account_id s FROM messages WHERE body = ${quote(guardianText)}`)[0];
      record("605-ac4-message", { ...combine([
        { label: "sent from the page and seen by Alex", ok: seen },
        { label: "stored in Alex's thread, sender the guardian", ok: stored?.p === alex.accountId && stored?.s === t.guardianId, note: stored ? `thread ${stored.p}, sender ${stored.s === t.guardianId ? "the guardian" : stored.s}` : "no row" },
      ]), shots });
    } catch (error) { record("605-ac4-message", { result: "FAIL", detail: short(error), shots: [await shot(gPage, "605-ac4-message", "error")] }); }

    if (can("605-ac4-checkin")) try {
      // Only the 15-minute cron opens a cycle (live profile, 14 days apart), so the run opens today's cycle for Alex the way the cron's insert does.
      const today = new Date().toISOString().slice(0, 10), sentAt = new Date().toISOString(), dueAt = new Date(Date.now() + 3 * 86_400_000).toISOString();
      write(`INSERT INTO checkins (id, account_id, cycle_on, sent_at, due_at, outcome) VALUES (${quote(`${PREFIX}-ck-${today}`)}, ${quote(alex.accountId)}, ${quote(today)}, ${quote(sentAt)}, ${quote(dueAt)}, 'open')
        ON CONFLICT(account_id, cycle_on) DO UPDATE SET sent_at = excluded.sent_at, due_at = excluded.due_at, answered_at = NULL, outcome = 'open';`);
      const checkin = await api(g, "POST", "/api/player/check-in", { games: 1, minutes: 90, news: `${RUN}: check-in by the guardian`, needs: "" }, childHeader(alex));
      const answered = read(`SELECT e.actor_id a, c.account_id p, c.outcome o FROM checkin_events e JOIN checkins c ON c.id = e.checkin_id WHERE e.account_id = ${quote(alex.accountId)} AND e.kind = 'answered' AND e.checkin_id = ${quote(`${PREFIX}-ck-${today}`)} ORDER BY e.at DESC LIMIT 1`)[0];
      await visit(gPage, "/player/check-in");
      record("605-ac4-checkin", { ...combine([
        { label: "answered", ok: checkin.status === 200 && answered?.o === "answered", note: `HTTP ${checkin.status}${checkin.json?.error ? `: ${checkin.json.error}` : ""}` },
        { label: "Alex's check-in, actor the guardian", ok: answered?.p === alex.accountId && answered?.a === t.guardianId, note: `answered by ${answered?.a === t.guardianId ? "the guardian" : answered?.a ?? "nobody"}` },
      ]), shots: [await shot(gPage, "605-ac4-checkin", "check-in")] });
    } catch (error) { record("605-ac4-checkin", { result: "FAIL", detail: short(error) }); }
    t.player ??= await signIn(await phone(), alex.email, password).catch(() => undefined);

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

    // #605 AC4 and AC5: the other guardian actions, each its own row. Each goes through the API its page calls, with the x-fxp-child header the shell adds to every write.
    if (AC4_ACTIONS.some(can)) await guardianActions().catch(error => console.error(`Guardian actions stopped: ${short(error)}`));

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

    async function guardianActions() {
      const contactOf = slot => `skipped-${PREFIX}-${slot.slot}`;
      const ofGuardian = actor => (actor === t.guardianId ? "the guardian" : actor ?? "nobody");
      await act(alex);
      // A rerun starts each action from the state it needs: no CV, no video, no request for Alex (Alex's rows and files only).
      write(actionResetSql(read(CLEANUP_COLUMNS_SQL), read(FOREIGN_KEYS_SQL)));
      const cleared = await r2Clear({ accounts: [], submissions: [], contacts: [contactOf(alex)] });
      console.log(`Alex reset for the AC4 actions (${cleared.length} files removed).`);

      // CV: Create CV with us, the PDF upload that prefills the form, the photo, the answers (edit), Send to team.
      let cvSubmission;
      if (can("605-ac4-cv") || can("605-ac4-cv-approve")) try {
        const choice = await api(g, "POST", "/api/player/cv/choice", {}, childHeader(alex));
        const upload = await api(g, "POST", "/api/player/cv/upload", { multipart: { file: { name: `${PREFIX}-cv.pdf`, mimeType: "application/pdf", buffer: textPdf([alex.name, "Position: Striker", "Date of birth: 2004-05-01", "Current club: E606 Verify FC"]) } } }, childHeader(alex));
        const uploadedKeys = await r2List(`cv-upload/${contactOf(alex)}/`);
        const photo = await api(g, "POST", "/api/player/cv/photo", { raw: PNG, type: "image/png" }, childHeader(alex));
        const loaded = await api(g, "GET", "/api/player/cv/answers");
        const answers = { ...loaded.json?.answers, name: alex.name, position: "ST", aboutMe: CV_ABOUT, photoFileId: photo.json?.id ?? null,
          personal: { ...loaded.json?.answers?.personal, dob: "2004-05-01", pob: "Testville", passport: "Spain", currentClub: "E606 Verify FC", height: "180 cm", weight: "75 kg", foot: "Right" },
          contact: { phone: "+12025550100", email: alex.email }, clubs: [{ name: "E606 Verify FC", country: "Testland", years: "2022 to 2026" }], languages: [{ name: "English", level: "Native" }] };
        const saved = await api(g, "PUT", "/api/player/cv/answers", { answers, revision: loaded.json?.revision ?? 0 }, childHeader(alex));
        const submitted = await api(g, "POST", "/api/player/cv/answers/submit", { revision: saved.json?.revision }, childHeader(alex));
        cvSubmission = submitted.json?.submissionId;
        const events = read(`SELECT to_status s, actor_account_id a FROM player_cv_events WHERE contact_id = ${quote(contactOf(alex))} ORDER BY created_at, rowid`);
        const cv = read(`SELECT player_account_id p, status s FROM player_cvs WHERE contact_id = ${quote(contactOf(alex))}`)[0];
        const by = status => events.filter(event => event.s === status).at(-1)?.a;
        await visit(gPage, "/player/home?step=cv");
        if (can("605-ac4-cv")) record("605-ac4-cv", { ...combine([
          { label: "Create CV", ok: choice.status === 200, note: `HTTP ${choice.status}${choice.json?.error ? `: ${choice.json.error}` : ""}` },
          { label: "PDF upload read and kept in Alex's folder", ok: upload.status === 200 && uploadedKeys.length > 0, note: `HTTP ${upload.status}${upload.json?.error ? `: ${upload.json.error}` : ""}; ${uploadedKeys.length} file in cv-upload/${contactOf(alex)}/; the product stores no actor for this prefill file` },
          { label: "photo", ok: photo.status === 200 && !!photo.json?.id, note: `HTTP ${photo.status}` },
          { label: "answers saved (edit)", ok: saved.status === 200, note: `HTTP ${saved.status}${saved.json?.error ? `: ${saved.json.error} ${JSON.stringify(saved.json.errors ?? {})}` : ""}` },
          { label: "Send to team", ok: submitted.status === 200 && cv?.s === "for_review", note: `HTTP ${submitted.status}${submitted.json?.error ? `: ${submitted.json.error} ${JSON.stringify(submitted.json.errors ?? {})}` : ""}; status ${cv?.s ?? "none"}` },
          { label: "Alex's CV, moves by the guardian", ok: cv?.p === alex.accountId && by("form_sent") === t.guardianId && by("for_review") === t.guardianId, note: `form_sent by ${ofGuardian(by("form_sent"))}, for_review by ${ofGuardian(by("for_review"))}` },
        ]), shots: [await shot(gPage, "605-ac4-cv", "cv-step")] });
      } catch (error) { record("605-ac4-cv", { result: "FAIL", detail: short(error), shots: [await shot(gPage, "605-ac4-cv", "error")] }); }

      // CV approval: staff upload the prepared PDF (Sent to Player), then the guardian approves the PDF the page shows (its pdfRef, the SHA-256 of the file key).
      if (can("605-ac4-cv-approve")) try {
        if (!cvSubmission) throw new Error("no CV was sent to the team (see the CV row)");
        const sent = await api(staff, "POST", `/api/cv-review/${contactOf(alex)}/file?submission=${encodeURIComponent(cvSubmission)}`, { multipart: { file: { name: `${PREFIX}-cv-final.pdf`, mimeType: "application/pdf", buffer: textPdf([`${alex.name} CV`, "Prepared by staff for the e606verify run"]) } } });
        const fileKey = read(`SELECT file_key k FROM player_cvs WHERE contact_id = ${quote(contactOf(alex))} AND status = 'ready_for_player'`)[0]?.k;
        await visit(gPage, "/player/home?step=cv");
        const shots = [await shot(gPage, "605-ac4-cv-approve", "sent-to-player")];
        const decided = await api(g, "POST", "/api/player/cv/decision", { action: "approve", pdfRef: fileKey ? pdfRef(fileKey) : "" }, childHeader(alex));
        const cv = read(`SELECT player_account_id p, status s FROM player_cvs WHERE contact_id = ${quote(contactOf(alex))}`)[0];
        const approvedBy = read(`SELECT actor_account_id a FROM player_cv_events WHERE contact_id = ${quote(contactOf(alex))} AND to_status = 'approved' ORDER BY created_at DESC, rowid DESC LIMIT 1`)[0]?.a;
        await visit(gPage, "/player/home?step=cv");
        shots.push(await shot(gPage, "605-ac4-cv-approve", "approved"));
        record("605-ac4-cv-approve", { ...combine([
          { label: "staff sent the PDF to Alex", ok: sent.status === 200 && !!fileKey, note: `HTTP ${sent.status}${sent.json?.error ? `: ${sent.json.error}` : ""}` },
          { label: "guardian approved", ok: decided.status === 200 && cv?.s === "approved", note: `HTTP ${decided.status}${decided.json?.error ? `: ${decided.json.error}` : ""}; status ${cv?.s ?? "none"}` },
          { label: "Alex's CV, approved by the guardian", ok: cv?.p === alex.accountId && approvedBy === t.guardianId, note: `by ${ofGuardian(approvedBy)}` },
        ]), shots });
      } catch (error) { record("605-ac4-cv-approve", { result: "FAIL", detail: short(error), shots: [await shot(gPage, "605-ac4-cv-approve", "error")] }); }

      // Footage: the filming guide tick when the gate is on, two photos and one clip uploaded as files, then the footage form.
      if (can("605-ac4-footage") || can("605-ac4-video-approve")) try {
        const card = await api(g, "GET", "/api/player/video");
        const guide = card.json?.guide && !card.json.guide.watchedAt ? await api(g, "POST", "/api/player/video/filming-guide", { watched: true }, childHeader(alex)) : null;
        const files = [];
        for (const [raw, type] of [[PNG, "image/png"], [PNG, "image/png"], [MP4, "video/mp4"]]) files.push(await api(g, "POST", "/api/player/video/upload", { raw, type }, childHeader(alex)));
        const [photoA, photoB, clip] = files.map(file => file.json?.url);
        const sent = await api(g, "POST", "/api/player/video", { photos: [photoA, photoB], clips: [{ url: clip, title: "E606 Verify highlights", timestamps: "0:05 - 0:10 Goal", durationSeconds: 130 }], clipNote: `${RUN}: footage sent by the guardian` }, childHeader(alex));
        const video = read(`SELECT id, status FROM player_videos WHERE ghl_contact_id = ${quote(contactOf(alex))} ORDER BY created_at DESC LIMIT 1`)[0];
        const actors = video ? read(`SELECT DISTINCT actor_id a FROM player_video_events WHERE video_id = ${quote(video.id)}`).map(row => row.a) : [];
        const stored = video ? read(`SELECT count(*) n FROM player_video_files WHERE video_id = ${quote(video.id)} AND file_key LIKE ${quote(`videos/${contactOf(alex)}/%`)}`)[0]?.n : 0;
        t.video = video;
        await visit(gPage, "/player/home?step=video");
        if (can("605-ac4-footage")) record("605-ac4-footage", { ...combine([
          ...(guide ? [{ label: "filming guide ticked", ok: guide.status === 200, note: `HTTP ${guide.status}` }] : []),
          { label: "3 files uploaded", ok: files.every(file => file.status === 200 && file.json?.url), note: files.map(file => `HTTP ${file.status}${file.json?.error ? ` ${file.json.error}` : ""}`).join(", ") },
          { label: "footage sent", ok: sent.status === 200 && !!video, note: `HTTP ${sent.status}${sent.json?.error ? `: ${sent.json.error}` : ""}; video ${video?.status ?? "none"}` },
          { label: "Alex's video, files in Alex's folder, events by the guardian", ok: stored === 3 && actors.length > 0 && actors.every(actor => actor === t.guardianId), note: `${stored} stored files; event actors ${actors.map(ofGuardian).join(", ") || "none"}` },
        ]), shots: [await shot(gPage, "605-ac4-footage", "video-step")] });
      } catch (error) { record("605-ac4-footage", { result: "FAIL", detail: short(error), shots: [await shot(gPage, "605-ac4-footage", "error")] }); }

      // Video approval: the editor's work is staff-only (an editor uploads a final cut). The run moves Alex's video to Player review the way the admin's check leaves it, then the guardian approves.
      if (can("605-ac4-video-approve")) try {
        if (!t.video) throw new Error("no video was sent (see the footage row)");
        write(`UPDATE player_videos SET status = 'player_review', assigned_editor_id = NULL, review_sent_at = ${quote(new Date().toISOString())} WHERE id = ${quote(t.video.id)} AND ghl_contact_id = ${quote(contactOf(alex))};`);
        await visit(gPage, "/player/home?step=video");
        const shots = [await shot(gPage, "605-ac4-video-approve", "player-review")];
        const decided = await api(g, "POST", "/api/player/video/decision", { decision: "approve" }, childHeader(alex));
        const video = read(`SELECT ghl_contact_id c, status s FROM player_videos WHERE id = ${quote(t.video.id)}`)[0];
        const approvedBy = read(`SELECT actor_id a FROM player_video_events WHERE video_id = ${quote(t.video.id)} AND to_status = 'done' ORDER BY created_at DESC LIMIT 1`)[0]?.a;
        await visit(gPage, "/player/home?step=video");
        shots.push(await shot(gPage, "605-ac4-video-approve", "approved"));
        record("605-ac4-video-approve", { ...combine([
          { label: "guardian approved", ok: decided.status === 200 && video?.s === "done", note: `HTTP ${decided.status}${decided.json?.error ? `: ${decided.json.error}` : ""}; status ${video?.s ?? "none"}` },
          { label: "Alex's video, approved by the guardian", ok: video?.c === contactOf(alex) && approvedBy === t.guardianId, note: `by ${ofGuardian(approvedBy)}` },
        ]), shots });
      } catch (error) { record("605-ac4-video-approve", { result: "FAIL", detail: short(error), shots: [await shot(gPage, "605-ac4-video-approve", "error")] }); }

      // Opportunity: a live staging opportunity (read only); Alex's level, position, passport and age are set to fit it, and Alex is live. Staff send the request to the club and mark
      // the club's response, then the guardian answers Not interested (the decline).
      if (can("605-ac4-opportunity")) try {
        const opportunity = read("SELECT id, level_tier, positions_json, passport, age_min, age_max FROM opportunities WHERE status = 'open' AND archived_at IS NULL AND level_tier IS NOT NULL ORDER BY opportunity_on DESC, id LIMIT 1")[0];
        if (!opportunity) throw new Error("no open opportunity on staging");
        const position = JSON.parse(opportunity.positions_json || "[]")[0] ?? opportunity.position;
        const age = Math.min(Math.max(22, opportunity.age_min ?? 0), opportunity.age_max ?? 99), born = new Date(Date.now() - 30 * 86_400_000);
        born.setUTCFullYear(born.getUTCFullYear() - age);
        const profile = JSON.stringify({ dateOfBirth: born.toISOString().slice(0, 10), passports: "Spain", positions: [position] }), now = new Date().toISOString();
        write(`UPDATE payment_plans SET playing_level = ${quote(opportunity.level_tier)}, profile_json = ${quote(profile)} WHERE submission_id = ${quote(alex.submissionId)};
          INSERT INTO payment_plan_extras (submission_id, profile_live_at) VALUES (${quote(alex.submissionId)}, ${quote(now)}) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = COALESCE(payment_plan_extras.profile_live_at, excluded.profile_live_at);`);
        const asked = await api(g, "POST", "/api/player/opportunities/requests", { opportunityId: opportunity.id, confirmed: true }, childHeader(alex));
        const id = asked.json?.id;
        const request = id ? read(`SELECT account_id p, requested_by r, status s FROM opportunity_requests WHERE id = ${quote(id)}`)[0] : undefined;
        const requestedBy = id ? read(`SELECT actor_user_id a FROM plan_events WHERE kind = 'opportunity_requested' AND submission_id = ${quote(alex.submissionId)} AND detail_json LIKE ${quote(`%${id}%`)} LIMIT 1`)[0]?.a : undefined;
        await visit(gPage, "/player/opportunities");
        const shots = [await shot(gPage, "605-ac4-opportunity", "requested")];
        const toClub = id ? await api(staff, "PATCH", `/api/opportunity-requests/${id}`, { status: "sent_to_club" }) : { status: 0 };
        const responded = id ? await api(staff, "PATCH", `/api/opportunity-requests/${id}`, { status: "club_responded" }) : { status: 0 };
        const declined = id ? await api(g, "POST", `/api/player/opportunities/requests/${id}/response`, { answer: "not_interested" }, childHeader(alex)) : { status: 0 };
        const answer = id ? read(`SELECT answer a FROM opportunity_responses WHERE request_id = ${quote(id)}`)[0]?.a : undefined;
        const answeredBy = id ? read(`SELECT actor_user_id a FROM plan_events WHERE kind = 'opportunity_response_answered' AND submission_id = ${quote(alex.submissionId)} AND detail_json LIKE ${quote(`%${id}%`)} LIMIT 1`)[0]?.a : undefined;
        await visit(gPage, "/player/opportunities");
        shots.push(await shot(gPage, "605-ac4-opportunity", "declined"));
        record("605-ac4-opportunity", { ...combine([
          { label: "requested", ok: asked.status === 200 && request?.p === alex.accountId, note: `HTTP ${asked.status}${asked.json?.error ? `: ${asked.json.error}` : ""}; opportunity ${opportunity.id}` },
          { label: "requested by the guardian", ok: request?.r === t.guardianId && requestedBy === t.guardianId, note: `requested_by ${ofGuardian(request?.r)}, event ${ofGuardian(requestedBy)}` },
          { label: "staff: sent to club, club responded", ok: toClub.status === 200 && responded.status === 200, note: `HTTP ${toClub.status}, ${responded.status}${responded.json?.error ? `: ${responded.json.error}` : ""}` },
          { label: "guardian declined", ok: declined.status === 200 && answer === "not_interested", note: `HTTP ${declined.status}${declined.json?.error ? `: ${declined.json.error}` : ""}; answer ${answer ?? "none"}` },
          { label: "decline by the guardian", ok: answeredBy === t.guardianId, note: `event ${ofGuardian(answeredBy)}` },
        ]), shots });
      } catch (error) { record("605-ac4-opportunity", { result: "FAIL", detail: short(error), shots: [await shot(gPage, "605-ac4-opportunity", "error")] }); }

      // Payment and Terms: Dana (Terms open, nothing paid). Staff Invite parent links her; the guardian sends the proof with the "I sent it" tick, which accepts the Terms (issue #180).
      if (can("605-ac4-payment")) try {
        const linked = await link(dana);
        if (linked.status !== 200) throw new Error(`Invite parent on Dana answered ${linked.status}: ${linked.json?.error ?? ""}`);
        const chose = await act(dana);
        await visit(gPage, "/player/home");
        const shots = [await shot(gPage, "605-ac4-payment", "before")];
        const sent = await api(g, "POST", "/api/player/payment/proof", { multipart: { proof: { name: `${PREFIX}-proof.png`, mimeType: "image/png", buffer: PNG }, terms: TERMS_VERSION } }, childHeader(dana));
        const plan = read(`SELECT s.status st, p.terms_accepted_at ta, x.terms_accepted_by tb, pp.uploaded_by ub, pp.file_key k FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id
          LEFT JOIN payment_plan_extras x ON x.submission_id = s.id LEFT JOIN plan_payments pp ON pp.submission_id = s.id AND pp.seq = 1 WHERE s.id = ${quote(dana.submissionId)} AND s.player_account_id = ${quote(dana.accountId)}`)[0];
        const events = read(`SELECT kind k, actor_user_id a FROM plan_events WHERE submission_id = ${quote(dana.submissionId)} AND kind IN ('proof_uploaded', 'terms_accepted')`);
        await visit(gPage, "/player/home");
        shots.push(await shot(gPage, "605-ac4-payment", "after"));
        record("605-ac4-payment", { ...combine([
          { label: "Dana chosen", ok: chose.status === 200, note: `HTTP ${chose.status}` },
          { label: "proof sent with the Terms tick", ok: sent.status === 200 && plan?.st === "proof_uploaded" && !!plan?.ta, note: `HTTP ${sent.status}${sent.json?.error ? `: ${sent.json.error}` : ""}; status ${plan?.st ?? "none"}; Terms ${plan?.ta ? "accepted" : "open"}` },
          { label: "Dana's plan, proof and Terms by the guardian", ok: plan?.ub === t.guardianId && plan?.tb === t.guardianId && events.length >= 2 && events.every(event => event.a === t.guardianId) && /^plans\//.test(plan?.k ?? ""),
            note: `proof by ${ofGuardian(plan?.ub)}, Terms by ${ofGuardian(plan?.tb)}, events ${events.map(event => `${event.k} ${ofGuardian(event.a)}`).join(", ") || "none"}` },
        ]), shots });
      } catch (error) { record("605-ac4-payment", { result: "FAIL", detail: short(error), shots: [await shot(gPage, "605-ac4-payment", "error")] }); }
      finally { await unlink(dana).catch(() => undefined); }
      await act(alex);
    }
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
async function cleanup() {
  const guardians = read(`SELECT id FROM account WHERE email LIKE 'delivered+${PREFIX}-%@resend.dev' AND id NOT LIKE '${PREFIX}-%'`).map(row => row.id);
  const targets = cleanupTargets(guardians);
  const found = read(`SELECT count(*) n FROM account WHERE id IN (${targets.accounts.map(quote).join(",")})`)[0]?.n ?? 0;
  const columns = read(CLEANUP_COLUMNS_SQL), fks = read(FOREIGN_KEYS_SQL);
  const prefixes = r2Prefixes(targets), files = [];
  for (const prefix of prefixes) files.push(...await r2List(prefix));
  console.log(`Test data: ${found} accounts (${targets.accounts.length - guardians.length} players, ${guardians.length} guardian), ${columns.length} id and key columns to clear, ${files.length} files in ${STAGING_BUCKET}.`);
  if (!options.yes) { console.log("Dry run: nothing deleted. Add --yes to delete the e606verify test data."); return 0; }
  // Files first: a failed delete leaves the rows, so a rerun still finds the files' folders.
  const deleted = await r2Clear(targets);
  write(cleanupSql(columns, targets, fks));
  const left = read(`SELECT count(*) n FROM account WHERE id IN (${targets.accounts.map(quote).join(",")})`)[0]?.n ?? 0;
  let filesLeft = 0;
  for (const prefix of prefixes) filesLeft += (await r2List(prefix)).length;
  console.log(left || filesLeft ? `Cleanup left ${left} accounts and ${filesLeft} files.` : `Cleanup done: no e606verify account left; ${deleted.length} files deleted.`);
  return left || filesLeft ? 1 : 0;
}
