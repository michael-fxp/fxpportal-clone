#!/usr/bin/env node
// R3.1 checks on staging only. `read` runs SELECTs against staging D1 and writes nothing. `scenario <name>` drives the portal (staff API calls, Playwright for player
// screens) and writes test data, so it needs --yes; without it, it checks the preconditions (read-only) and prints the steps. Production is refused before anything runs.
// Usage: node check-staging.mjs read [--since <ISO time>] [--json <file>]
//        node check-staging.mjs scenario <all|smoke|tolerance|card|split-outreach|decline|link-expiry> [--fixtures] [options] [--yes] [--out <dir>] [--shots <dir>]   (options: SKILL.md)
//        node check-staging.mjs cleanup [--yes]   (removes the r3verify-* test players and test opportunities)
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CLEANUP_COLUMNS_SQL, FOREIGN_KEYS_SQL, cleanupSql } from "../fxp-guardian-messaging-verify/lib.mjs";

const STAGING_URL = "https://portal-staging.futxperform1.workers.dev";
const STAGING_DB = "portal-db-staging";
const HERE = dirname(fileURLToPath(import.meta.url));
const PORTAL = resolve(HERE, "../../../apps/portal");
const args = process.argv.slice(2);

// ---------- guards: staging or nothing ----------
function refuse(message) { console.error(`Refusing to run: ${message}`); process.exit(3); }
if (args.some(arg => /production/i.test(arg))) refuse("an argument names production.");
if (args.some(arg => /^https?:\/\//i.test(arg) && new URL(arg).origin !== STAGING_URL)) refuse(`only ${STAGING_URL} is allowed.`);
const config = readFileSync(join(PORTAL, "wrangler.jsonc"), "utf8");
if (!config.includes(`"database_name": "${STAGING_DB}"`)) refuse(`wrangler.jsonc has no ${STAGING_DB}.`);

/** Per-scenario values (the fixtures' submission ids, a scenario's JSON path) win over the command line, so `scenario all` can run each scenario with its own. */
let OVERRIDES = {};
const option = name => { if (name in OVERRIDES) return OVERRIDES[name]; const at = args.indexOf(name); return at >= 0 ? args[at + 1] : undefined; };
const flag = name => args.includes(name);
const secret = name => { const path = option(name); if (!path) return null; return readFileSync(path, "utf8").trim(); };
const quote = value => `'${String(value).replace(/'/g, "''")}'`;

const WRANGLER = join(PORTAL, "node_modules/.bin/wrangler");
const d1 = extra => spawnSync(WRANGLER, ["d1", "execute", STAGING_DB, "--env", "staging", "--remote", ...extra], { cwd: PORTAL, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
/** One read-only statement against staging D1 (SELECT, WITH or PRAGMA only). */
function query(sql) {
  if (!/^\s*(SELECT|WITH|PRAGMA)\b/i.test(sql) || /;\s*\S/.test(sql)) throw new Error(`read-only query refused: ${sql.slice(0, 60)}`);
  const run = d1(["--json", "--command", sql]);
  if (run.status !== 0) throw new Error(`wrangler d1 execute failed (exit ${run.status}). Run \`wrangler login\` with access to ${STAGING_DB}.`);
  return JSON.parse(run.stdout)[0]?.results ?? [];
}
/** Writes test data (fixtures, cleanup) only with --yes. The SQL names r3verify ids only (fixtures.mts and cleanupSql build it). */
function write(sql) {
  if (!flag("--yes")) throw new Error("a write was attempted without --yes");
  const dir = mkdtempSync(join(tmpdir(), "fxp-r3-")), file = join(dir, "write.sql");
  try {
    writeFileSync(file, sql, { mode: 0o600 });
    const run = d1(["--yes", "--file", file]);
    if (run.status !== 0) throw new Error(`staging write failed (exit ${run.status}): ${(run.stderr || run.stdout).split("\n").find(line => /ERROR|error/.test(line))?.slice(0, 200) ?? ""}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const tables = () => query("SELECT name FROM sqlite_master WHERE type='table'").map(row => row.name);
const columns = table => query(`PRAGMA table_info(${table})`).map(row => row.name);

// ---------- read-only checks ----------
const since = option("--since") ?? new Date(Date.now() - 7 * 86400000).toISOString();
const sinceSec = Math.floor(Date.parse(since) / 1000);
if (Number.isNaN(sinceSec)) refuse("--since is not a date.");
const row = (id, ref, rule, result, detail) => ({ id, ref, rule, result, detail });
/** The R3.1 migrations as merged (#608, #609, #624): settings and admin flags, opportunity rules, the written-off amount. */
const R3_MIGRATIONS = ["0111_r3_settings_flags", "0112_opportunity_rules", "0113_payment_written_off"];
/** What `fullPriceMinor` (src/lib/payment-plan.ts) charges: the card price since issue #596. */
const fullPrice = plan => (plan.saving > 0 || plan.standard <= 0 ? plan.full_price : plan.standard);

const READ_CHECKS = [
  () => {
    const applied = new Set(query("SELECT name FROM d1_migrations WHERE name LIKE '011%'").map(item => item.name.replace(/\.sql$/, "")));
    const missing = R3_MIGRATIONS.filter(name => !applied.has(name));
    return row("migrations", "plan", "R3 migrations 0111, 0112 and 0113 applied on staging", missing.length ? "FAIL" : "PASS", missing.length ? `missing ${missing.join(", ")}` : R3_MIGRATIONS.join(", "));
  },
  () => {
    // src/lib/r3-settings.ts: a boolean stored as "on" or "off"; no row (or a value that does not parse) is the default, false.
    const found = query("SELECT value FROM portal_settings WHERE key = 'checkin_guarantee_line'")[0];
    const rule = "checkin_guarantee_line is off by default";
    if (!found) return row("guarantee-line", "4.6, 7.4", rule, "PASS", "no row: the default (off) applies");
    return row("guarantee-line", "4.6, 7.4", rule, found.value === "on" ? "FAIL" : "PASS", `value ${JSON.stringify(found.value)}${found.value === "on" ? "" : " reads as off"}`);
  },
  () => {
    const field = columns("plan_payments").find(name => /written_off/.test(name));
    const keys = query("SELECT key, value FROM portal_settings WHERE key IN ('short_payment_tolerance_percent', 'short_payment_tolerance_cap_minor', 'fx_tolerance_minor')");
    const settings = keys.map(item => `${item.key}=${item.value}`).join(", ") || "none stored (defaults 1% and cap 1500)";
    if (!field) return row("tolerance-field", "4.3", "Payment record keeps the written-off amount", "FAIL", `no written_off column on plan_payments; tolerance settings: ${settings}`);
    // A write-off is never more than the cap (`eurTolerance` also keeps it within the percent of the amount due, which this check cannot see without the due).
    const cap = Number(keys.find(item => item.key === "short_payment_tolerance_cap_minor")?.value ?? keys.find(item => item.key === "fx_tolerance_minor")?.value ?? 1500);
    const written = query(`SELECT written_off_minor w, written_off_currency c FROM plan_payments WHERE written_off_minor IS NOT NULL AND recorded_at >= ${quote(since)}`);
    const over = written.filter(item => item.w > cap || item.c !== "EUR");
    if (!written.length) return row("tolerance-field", "4.3", "Payment record keeps the written-off amount", "SKIP", `column ${field} exists; no write-off since ${since}; settings ${settings}; scenario tolerance`);
    return row("tolerance-field", "4.3", "Payment record keeps the written-off amount", over.length ? "FAIL" : "PASS", `${written.length} write-offs since ${since} (${written.map(item => item.w).join(", ")} minor EUR), ${over.length} over the cap ${cap} or not EUR`);
  },
  () => {
    const links = query(`SELECT cl.price_minor price, p.bt_price_minor full_price, p.standard_price_minor standard, p.saving_minor saving, p.split_first_minor first, p.split_second_minor second, p.next_due_minor next
      FROM card_links cl JOIN payment_plans p ON p.submission_id = cl.submission_id WHERE cl.issued_at >= ${quote(since)}`);
    const bad = links.filter(link => ![fullPrice(link), link.full_price, link.first, link.second, link.next].includes(link.price));
    const rule = "Card links cost the program amount for that payment (no 5%)";
    if (!links.length) return row("card-price", "4.5, 9", rule, "SKIP", `no card link issued since ${since}; scenario card`);
    return row("card-price", "4.5, 9", rule, bad.length ? "FAIL" : "PASS", `${bad.length} of ${links.length} card links off the payment amount${bad[0] ? ` (e.g. ${bad[0].price} vs ${fullPrice(bad[0])} minor)` : ""}`);
  },
  () => {
    // Spec 4.4 governs the links in the R3 emails: set-password invites (auth_tokens kind 'invite' and invitations) and the payer's payment link. A staff or player "Forgot
    // password" reset (kind 'reset', 1 hour, src/lib/staff-auth-mail.ts) is not one of them.
    const rule = "Every emailed invite and payment link lives at least 72 hours";
    const lives = [
      ...query(`SELECT 'auth_tokens' t, (expires_at - created_at) / 3600.0 h FROM auth_tokens WHERE kind = 'invite' AND created_at >= ${sinceSec}`),
      ...query(`SELECT 'invitations' t, (julianday(expires_at) - julianday(created_at)) * 24 h FROM invitations WHERE created_at >= ${quote(since.replace("T", " ").slice(0, 19))}`),
      ...query(`SELECT 'payment_links' t, (julianday(expires_at) - julianday(created_at)) * 24 h FROM payment_links WHERE created_at >= ${quote(since)}`),
    ];
    if (!lives.length) return row("link-floor", "4.4, 9", rule, "SKIP", `no link minted since ${since}; scenario link-expiry`);
    const short = lives.filter(life => life.h < 72 - 0.01);
    return row("link-floor", "4.4, 9", rule, short.length ? "FAIL" : "PASS", `${short.length} of ${lives.length} links under 72 h${short[0] ? ` (shortest ${Math.min(...short.map(life => life.h)).toFixed(1)} h in ${short[0].t})` : ` (shortest ${Math.min(...lives.map(life => life.h)).toFixed(1)} h)`}`);
  },
  () => {
    // The pack rides on 16 (`youre_in`), 17 (`youre_in_parent`, and `welcome_pack_parent`: the parent's 17 when already active) and the parent set-password email. The stand-alone
    // Welcome Pack email (`welcomePackMail`, subject "Your FUTXPERFORM Welcome Pack") is switched off by issue #602. Staff resends (`welcome_pack_resend*`) are allowed.
    const rule = "Welcome Pack sent once (16, 17, x-parent-set-password), x-welcome-pack not sent";
    const sent = query(`SELECT submission_id s, json_extract(detail_json, '$.recipient') r, json_extract(detail_json, '$.template') t, json_extract(detail_json, '$.attachments') a, json_extract(detail_json, '$.subject') subject
      FROM plan_events WHERE kind = 'email_sent' AND at >= ${quote(since)}`);
    const automatic = sent.filter(item => !/resend/.test(item.t ?? ""));
    const separate = automatic.filter(item => /Your FUTXPERFORM Welcome Pack$/.test(item.subject ?? ""));
    const counts = {};
    for (const item of automatic) if (/Welcome-Pack/i.test(item.a ?? "")) counts[`${item.s}/${item.r}`] = (counts[`${item.s}/${item.r}`] ?? 0) + 1;
    const doubles = Object.values(counts).filter(count => count > 1).length, carriers = Object.keys(counts).length;
    if (separate.length || doubles) return row("welcome-pack", "6.3", rule, "FAIL", `${separate.length} x-welcome-pack sends, ${doubles} recipients with the pack twice since ${since}`);
    return row("welcome-pack", "6.3", rule, carriers ? "PASS" : "SKIP", carriers ? `${carriers} recipients got the pack attached once, none twice, no x-welcome-pack` : `no pack-carrying send since ${since}`);
  },
  () => {
    const rule = "Unpaid split or custom players make no opportunity requests";
    const made = query(`SELECT count(*) n FROM opportunity_requests r JOIN onboarding_submissions s ON s.player_account_id = r.account_id JOIN payment_plans p ON p.submission_id = s.id
      WHERE r.created_at >= ${quote(since)} AND (p.payment_option = 'split' OR p.schedule_json IS NOT NULL) AND p.paid_in_full_at IS NULL`)[0]?.n ?? 0;
    return row("split-requests", "4.7, 9", rule, made ? "FAIL" : "SKIP", made ? `${made} requests since ${since}` : "none seen; absence proves nothing, scenario split-outreach");
  },
  () => {
    // Migration 0112: player_guarantee (the status), opportunity_presentations (the log) and opportunity_declines.
    const all = new Set(tables()), rule = "Guarantee status and presentation log exist";
    const missing = ["player_guarantee", "opportunity_presentations", "opportunity_declines"].filter(name => !all.has(name));
    if (missing.length) return row("decline-storage", "7.1, 7.2", rule, "FAIL", `missing ${missing.join(", ")}`);
    const counts = query(`SELECT (SELECT count(*) FROM opportunity_presentations WHERE first_presented_at >= ${quote(since)}) presented, (SELECT count(*) FROM opportunity_declines WHERE created_at >= ${quote(since)}) declined,
      (SELECT count(*) FROM player_guarantee WHERE changed_at >= ${quote(since)} AND status <> 'active') ended`)[0];
    return row("decline-storage", "7.1, 7.2", rule, "PASS", `player_guarantee, opportunity_presentations and opportunity_declines exist; since ${since}: ${counts.presented} presentations, ${counts.declined} declines, ${counts.ended} guarantees ended (behaviour: scenario decline)`);
  },
];

function readChecks() {
  const rows = READ_CHECKS.map((check, index) => { try { return check(); } catch (error) { return row(`read-${index + 1}`, "", `read check ${index + 1} could not run`, "SKIP", error.message); } });
  process.exit(report(`R3.1 staging read-only checks (${STAGING_DB}, since ${since})`, rows));
}

function report(title, rows) {
  const verdict = rows.some(item => item.result === "FAIL") ? "FAIL" : rows.some(item => item.result === "SKIP") ? "INCOMPLETE" : "PASS";
  console.log(`${title}\n\n| Check | Spec | Result | Detail |\n|---|---|---|---|`);
  for (const item of rows) console.log(`| ${item.rule} | ${item.ref} | ${item.result} | ${String(item.detail).replace(/\|/g, "/")} |`);
  console.log(`\nVerdict: ${verdict}`);
  const jsonPath = option("--json") ?? join(tmpdir(), "fxp-r3-staging-report.json");
  mkdirSync(dirname(jsonPath), { recursive: true });
  writeFileSync(jsonPath, JSON.stringify({ title, checkedAt: new Date().toISOString(), verdict, checks: rows }, null, 2));
  console.log(`JSON: ${jsonPath}`);
  return verdict === "PASS" ? 0 : verdict === "FAIL" ? 1 : 2;
}

// ---------- test data (r3verify-*): fixtures.mts makes the players, these make the opportunities ----------
const PREFIX = "r3verify";
const SLOT_NAMES = ["tola", "tolb", "card", "other", "split", "decline", "link"];
const OPPORTUNITIES = [`${PREFIX}-opp-1`, `${PREFIX}-opp-2`];
const contactOf = slot => `skipped-${PREFIX}-${slot}`;
/** The ids cleanupSql removes (with every row that points at them). `opportunities`: the test opportunities too, and with them every request, presentation and decline on them. */
const targetsOf = (slots, opportunities = true) => ({ accounts: slots.map(slot => `${PREFIX}-${slot}`), submissions: slots.map(slot => `${PREFIX}-sub-${slot}`), contacts: [...slots.map(contactOf), ...(opportunities ? OPPORTUNITIES : [])],
  names: slots.map(slot => `R3 Verify ${slot[0].toUpperCase()}${slot.slice(1)}`) });
/**
 * Two open test opportunities, inserted by SQL so no new-opportunity alert goes out (opened again if they exist). Open rows show on every live player's All tab: `cleanup`
 * removes them, with every request, presentation and decline on them. A fixture run keeps them: the player's own cleanup already clears that player's rows on them.
 */
const opportunitySql = now => OPPORTUNITIES.map((id, index) => `INSERT INTO opportunities (id, country, level_tier, position, kind, opportunity_on, passport, created_at, created_by, updated_at, status, positions_json, timing)
  VALUES (${quote(id)}, 'SE', 'Semi Pro', 'ST', 'trial', ${quote(new Date(Date.parse(now) + (30 + index) * 86400000).toISOString().slice(0, 10))}, 'any', ${quote(now)}, '${PREFIX}', ${quote(now)}, 'open', '["ST"]', 'R3 verification test opportunity')
  ON CONFLICT(id) DO UPDATE SET status = 'open', archived_at = NULL, opportunity_on = excluded.opportunity_on, updated_at = excluded.updated_at`).join(";\n") + ";";
/**
 * The player is live (Opportunities opens) and the test opportunities fit them (Semi Pro striker: `fitsOpportunity`, src/lib/opportunities.ts), so only a lock can hide the request
 * button. `paid`: club outreach started (a fully paid plan).
 */
const liveSql = (slot, now, paid) => `INSERT INTO payment_plan_extras (submission_id, profile_live_at, club_outreach_started_at) VALUES (${quote(`${PREFIX}-sub-${slot}`)}, ${quote(now)}, ${paid ? quote(now) : "NULL"})
  ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at, club_outreach_started_at = excluded.club_outreach_started_at;
UPDATE payment_plans SET playing_level = 'Semi Pro', profile_json = '{"positions":["ST"]}' WHERE submission_id = ${quote(`${PREFIX}-sub-${slot}`)};`;

/**
 * Makes the scenario's test players again from nothing (their old rows removed first, so a rerun converges), with one fresh random password held in memory only.
 * Answers { slot: { accountId, submissionId, email, password } }.
 */
function makeFixtures(slots, extraSql = () => "") {
  const password = randomBytes(18).toString("base64url"), now = new Date().toISOString();
  const run = spawnSync(join(PORTAL, "node_modules/.bin/tsx"), [join(HERE, "fixtures.mts")], { cwd: PORTAL, encoding: "utf8", env: { ...process.env, R3_PASSWORD: password, R3_SLOTS: slots.join(",") } });
  if (run.status !== 0) throw new Error(`fixtures.mts failed: ${run.stderr.split("\n").find(Boolean)}`);
  const plan = JSON.parse(run.stdout);
  write(cleanupSql(query(CLEANUP_COLUMNS_SQL), targetsOf(slots, false), query(FOREIGN_KEYS_SQL)));
  write([...slots.map(slot => plan.create[slot]), extraSql(now)].join("\n"));
  console.log(`Fixtures: ${slots.map(slot => `${PREFIX}-${slot}`).join(", ")} made again with a fresh password (not printed).`);
  return Object.fromEntries(plan.slots.map(item => [item.slot, { ...item, password }]));
}

async function cleanup() {
  const targets = targetsOf(SLOT_NAMES), ids = [...targets.accounts, ...OPPORTUNITIES];
  const count = () => query(`SELECT (SELECT count(*) FROM account WHERE id IN (${targets.accounts.map(quote).join(",")})) accounts, (SELECT count(*) FROM opportunities WHERE id IN (${OPPORTUNITIES.map(quote).join(",")})) opportunities`)[0];
  const before = count();
  console.log(`Test data: ${before.accounts} r3verify accounts, ${before.opportunities} test opportunities (${ids.length} ids).`);
  if (!flag("--yes")) { console.log("Dry run: nothing deleted. Add --yes to delete the r3verify test data."); return 0; }
  // One slot per file, then the opportunities: all nine ids in one statement nest past SQLite's expression depth limit (100).
  const columns = query(CLEANUP_COLUMNS_SQL), fks = query(FOREIGN_KEYS_SQL);
  for (const slot of SLOT_NAMES) write(cleanupSql(columns, targetsOf([slot], false), fks));
  write(cleanupSql(columns, { accounts: [], submissions: [], contacts: OPPORTUNITIES, names: [] }, fks));
  const after = count();
  console.log(after.accounts || after.opportunities ? `Cleanup left ${after.accounts} accounts and ${after.opportunities} opportunities.` : "Cleanup done: no r3verify account or test opportunity left.");
  return after.accounts || after.opportunities ? 1 : 0;
}

// ---------- scenarios ----------
const loadPlaywright = () => createRequire(join(PORTAL, "package.json"))("@playwright/test");

/** Credentials: from the fixtures (memory) or from files (the secret prompt). Never printed. */
let FIXTURES = null;
function credentials(who) {
  if (who === "staff") return { email: secret("--staff-email-file"), password: secret("--staff-password-file") };
  const slot = FIXTURES?.[SCENARIO_SLOTS[who]];
  if (slot) return { email: slot.email, password: slot.password };
  return { email: secret(`--${who}-email-file`), password: secret(`--${who}-password-file`) };
}
let SCENARIO_SLOTS = {};

/**
 * A browser context signed in through the portal's own sign-in route, one per account and password for the whole run: the portal allows 10 sign-ins per account per 15 minutes
 * (`login-email` in src/server/better-auth.ts), so `scenario all` signs staff in once.
 */
const CONTEXTS = new Map();
async function signedIn(browser, who) {
  const { email, password } = credentials(who);
  if (!email || !password) throw new Error(`no ${who} credentials: pass --${who}-email-file and --${who}-password-file, or --fixtures`);
  const key = `${email}\n${password}`;
  if (CONTEXTS.has(key)) return CONTEXTS.get(key);
  const context = await browser.newContext({ baseURL: STAGING_URL });
  const res = await context.request.post("/api/auth/sign-in/email", { data: { email, password }, headers: { origin: STAGING_URL } });
  if (res.status() === 429) throw new Error(`${who} sign-in throttled (429: 10 sign-ins per account per 15 minutes); wait and rerun, or use scenario all`);
  if (res.status() !== 200) throw new Error(`${who} sign-in answered ${res.status()}`);
  CONTEXTS.set(key, context);
  return context;
}
const post = async (context, path, body) => {
  const res = await context.request.post(path, { data: body, headers: { origin: STAGING_URL } });
  return { status: res.status(), body: await res.text() };
};
const plan = submission => query(`SELECT p.submission_id, p.payment_option, p.bt_price_minor, p.paid_in_full_at, p.offer_expires_on, p.offer_deadline_at, p.offer_zone, s.status, s.player_account_id, s.ghl_contact_id
  FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id WHERE p.submission_id = ${quote(submission)}`)[0];
const eventsSince = (submission, at) => query(`SELECT kind, json_extract(detail_json, '$.template') template, json_extract(detail_json, '$.recipient') recipient, json_extract(detail_json, '$.text') text
  FROM plan_events WHERE submission_id = ${quote(submission)} AND at >= ${quote(at)}`);
const poll = async (read, test, seconds = 60) => { for (let i = 0; i < seconds / 5; i++) { const value = read(); if (test(value)) return value; await new Promise(done => setTimeout(done, 5000)); } return read(); };
const pageText = async (context, path) => { const page = await context.newPage(); await page.goto(path, { waitUntil: "networkidle" }); const text = await page.locator("body").innerText(); return { page, text }; };
const today = () => new Date().toISOString().slice(0, 10);
/** The staff player page's card "Guarantee and opportunities shown": Overview, in the section "Market & Opportunities" (src/components/player-detail.tsx), opened if it is closed. */
const staffCard = async (context, path) => {
  const page = await context.newPage();
  await page.goto(path, { waitUntil: "networkidle" });
  const title = page.getByText("Guarantee and opportunities shown").first();
  if (!(await title.isVisible())) await page.getByRole("button", { name: /Market & Opportunities/ }).first().click();
  await page.getByText("Guarantee and opportunities shown").first().waitFor({ timeout: 15000 });
  return { page, text: await page.locator("body").innerText() };
};
const SHOTS = option("--shots");
const shot = async (page, name) => { if (!SHOTS) return; mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true }); };
/** When the place held date ends (src/lib/link-expiry.ts heldEndMs): the deadline in the offer's zone, else 23:59 on offer_expires_on in the business zone (Asia/Manila, UTC+8). */
const heldEndSec = found => Math.floor((found.offer_zone && found.offer_deadline_at ? Date.parse(found.offer_deadline_at) : Date.parse(`${found.offer_expires_on}T23:59:00+08:00`)) / 1000);

const SCENARIOS = {
  smoke: {
    ref: "harness", needs: [], writes: false,
    steps: ["open /login in headless Chromium and read the page"],
    run: async ({ browser }) => {
      const context = await browser.newContext({ baseURL: STAGING_URL });
      const res = await (await context.newPage()).goto("/login");
      return [row("smoke", "harness", "Playwright reaches staging /login", res?.status() === 200 ? "PASS" : "FAIL", `HTTP ${res?.status()}`)];
    },
  },
  tolerance: {
    ref: "4.3, 9", needs: ["--submission-a", "--submission-b", "--staff-email-file", "--staff-password-file"], writes: true,
    fixtures: { slots: ["tola", "tolb"], options: f => ({ "--submission-a": f.tola.submissionId, "--submission-b": f.tolb.submissionId }) },
    precondition: () => ["--submission-a", "--submission-b"].map(name => { const found = plan(option(name)); return found && found.bt_price_minor === 250000 && found.status === "proof_uploaded" ? null : `${name}: want a €2,500.00 plan at proof_uploaded, got ${found ? `${found.bt_price_minor} at ${found.status}` : "no plan"}`; }).filter(Boolean),
    steps: ["staff records €2,486.00 by bank transfer on A, then Funds received", "staff records €2,480.00 by bank transfer on B", "A: written-off 1400 on the payment, payment received email (youre_in), no 28", "B: 28 small balance to player and payer, admin flag short_payment_over_tolerance"],
    run: async ({ browser, started }) => {
      const staff = await signedIn(browser, "staff"), a = option("--submission-a"), b = option("--submission-b");
      for (const [id, amount] of [[a, "2486.00"], [b, "2480.00"]]) {
        const res = await post(staff, `/api/approvals/${id}/plan`, { action: "record_payment", seq: 1, method: "bank_transfer", amount, receivedOn: today(), receivedIn: "airwallex" });
        if (res.status !== 200) return [row("tolerance", "4.3, 9", `record ${amount}`, "FAIL", `HTTP ${res.status}: ${res.body.slice(0, 120)}`)];
      }
      // Recording the first payment within the tolerance makes Funds received possible; "You're in" (16, "payment received") goes after it (payment-flow.ts planAction).
      const funds = await post(staff, `/api/approvals/${a}/plan`, { action: "funds_received" });
      const written = query(`SELECT written_off_minor w, written_off_currency c FROM plan_payments WHERE submission_id = ${quote(a)} AND recorded_at >= ${quote(started)}`)[0];
      const aEvents = await poll(() => eventsSince(a, started), events => events.some(event => event.template === "youre_in"));
      const bEvents = await poll(() => eventsSince(b, started), events => events.filter(event => event.template === "small_balance").length >= 2);
      const flags = query(`SELECT count(*) n FROM admin_flags WHERE submission_id = ${quote(b)} AND kind = 'short_payment_over_tolerance' AND created_at >= ${quote(started)}`)[0]?.n ?? 0;
      const bWritten = query(`SELECT count(*) n FROM plan_payments WHERE submission_id = ${quote(b)} AND written_off_minor IS NOT NULL`)[0]?.n ?? 0;
      const youreIn = aEvents.some(event => event.template === "youre_in"), aSmall = aEvents.some(event => event.template === "small_balance");
      const smallTo = bEvents.filter(event => event.template === "small_balance").map(event => event.recipient).sort();
      return [
        row("tolerance-under", "4.3, 9", "€2,486.00 on €2,500.00: paid, payment received sent, €14.00 written off", funds.status === 200 && youreIn && !aSmall && written?.w === 1400 && written?.c === "EUR" ? "PASS" : "FAIL",
          `funds_received HTTP ${funds.status}, youre_in ${youreIn}, 28 ${aSmall}, written off ${written?.w ?? "none"} ${written?.c ?? ""}`),
        row("tolerance-over", "4.3, 9", "€2,480.00 on €2,500.00: 28 to player and payer, team flag", smallTo.join("+") === "payer+player" && flags > 0 && bWritten === 0 ? "PASS" : "FAIL",
          `28 sends ${smallTo.join("+") || "none"}, flag ${flags}, written off rows ${bWritten}`),
      ];
    },
  },
  card: {
    ref: "4.5, 9", needs: ["--submission", "--staff-email-file", "--staff-password-file", "--player-email-file", "--player-password-file", "--other-player-email-file", "--other-player-password-file"], writes: true,
    fixtures: { slots: ["card", "other"], who: { player: "card", "other-player": "other" }, options: f => ({ "--submission": f.card.submissionId }) },
    precondition: () => { const found = plan(option("--submission")); return found && found.bt_price_minor === 250000 && found.status === "awaiting_payment" ? [] : [`--submission: want a €2,500.00 plan awaiting payment, got ${found ? `${found.bt_price_minor} at ${found.status}` : "no plan"}`]; },
    steps: ["staff issues a card link on the plan", "card_links.price_minor is 250000 and the 13 card link issued email says €2,500.00", "the player's payment screen shows €2,500.00, never €2,625.00", "another awaiting-payment player sees no card option"],
    run: async ({ browser, started }) => {
      const staff = await signedIn(browser, "staff"), id = option("--submission");
      const res = await post(staff, `/api/approvals/${id}/plan`, { action: "issue_card_link", invoiceUrl: "https://example.com/r3-verify-card-invoice", reason: "R3.1 verification" });
      if (res.status !== 200) return [row("card", "4.5, 9", "issue card link", "FAIL", `HTTP ${res.status}: ${res.body.slice(0, 120)}`)];
      const price = query(`SELECT price_minor p FROM card_links WHERE submission_id = ${quote(id)} AND issued_at >= ${quote(started)}`)[0]?.p;
      const mail = (await poll(() => eventsSince(id, started), events => events.some(event => event.template === "card_link"))).find(event => event.template === "card_link");
      const mailText = mail?.text ?? "";
      // /player/payment redirects to /player/home?step=onboarding, where step 1 is the payment.
      const player = await signedIn(browser, "player"), { page: own, text } = await pageText(player, "/player/payment");
      await shot(own, "card-player-payment");
      const other = await signedIn(browser, "other-player"), { page } = await pageText(other, "/player/payment");
      await shot(page, "card-other-payment");
      const cardControls = await page.getByRole("button", { name: /card/i }).or(page.getByRole("link", { name: /card/i })).count();
      const otherSeesPayment = /€2,500\.00/.test(await page.locator("body").innerText());
      return [
        row("card-link", "4.5, 9", "Card link and its email are €2,500.00", price === 250000 && /€2,500\.00/.test(mailText) && !/€2,625\.00|5%|fee/i.test(mailText) ? "PASS" : "FAIL",
          `price_minor ${price}, email ${mail ? `€2,500.00 ${/€2,500\.00/.test(mailText)}, €2,625.00/5%/fee ${/€2,625\.00|5%|fee/i.test(mailText)}` : "not sent"}`),
        row("card-screen", "4.5, 9", "Payment screen shows €2,500.00, not €2,625.00", /€2,500\.00/.test(text) && !/€2,625\.00/.test(text) ? "PASS" : "FAIL", `€2,500.00 ${/€2,500\.00/.test(text)}, €2,625.00 ${/€2,625\.00/.test(text)}, Pay by card ${/Pay by card/i.test(text)}`),
        row("card-option", "4.5, 9", "No card option on a player's payment screen", cardControls === 0 && otherSeesPayment ? "PASS" : "FAIL", `${cardControls} card buttons or links; payment step shown ${otherSeesPayment}`),
      ];
    },
  },
  "split-outreach": {
    ref: "4.7, 9", needs: ["--player-email-file", "--player-password-file", "--submission"], writes: true,
    fixtures: { slots: ["split"], who: { player: "split" }, options: f => ({ "--submission": f.split.submissionId, "--opportunity": OPPORTUNITIES[0] }), sql: now => `${opportunitySql(now)}\n${liveSql("split", now, false)}` },
    precondition: () => { const found = plan(option("--submission")); return found && found.payment_option === "split" && !found.paid_in_full_at && found.status === "funds_received" ? [] : [`--submission: want a split plan with only payment 1 in (funds_received, not paid in full), got ${found ? `${found.payment_option} at ${found.status}, paid_in_full_at ${found.paid_in_full_at}` : "no plan"}`]; },
    steps: ["player opens /player/opportunities?tab=all: the Plan not fully paid lock shows and no request button is enabled", "player POSTs a request for an open opportunity: refused with 409 plan not fully paid, no row written"],
    run: async ({ browser, started }) => {
      const player = await signedIn(browser, "player"), { page, text } = await pageText(player, "/player/opportunities?tab=all");
      await shot(page, "split-opportunities");
      const onPage = new URL(page.url()).pathname === "/player/opportunities", locked = /Plan not fully paid|Apply is locked/.test(text);
      // Only the open card (the newest: a test opportunity, which fits this player) shows its request step: a disabled button under the lock, never "View only".
      const misfit = /does not match your profile/.test(text);
      const buttons = page.getByRole("button", { name: /Request this opportunity/i }), shown = await buttons.count();
      let enabled = 0;
      for (let i = 0; i < shown; i++) if (await buttons.nth(i).isEnabled()) enabled++;
      const opportunity = option("--opportunity") ?? query("SELECT id FROM opportunities WHERE status = 'open' AND archived_at IS NULL ORDER BY rowid DESC LIMIT 1")[0]?.id;
      const res = opportunity ? await post(player, "/api/player/opportunities/requests", { opportunityId: opportunity, confirmed: true }) : null;
      const account = plan(option("--submission")).player_account_id;
      const written = query(`SELECT count(*) n FROM opportunity_requests WHERE account_id = ${quote(account)} AND created_at >= ${quote(started)}`)[0]?.n ?? 0;
      return [
        row("split-ui", "4.7, 9", "No request button for a split player with payment 1 only", onPage && locked && !misfit && shown > 0 && enabled === 0 ? "PASS" : "FAIL",
          `on Opportunities ${onPage}, lock shown ${locked}, open card fits ${!misfit}, ${shown} request buttons, ${enabled} enabled`),
        row("split-api", "4.7, 9", "Request API refuses a split player with payment 1 only", res && res.status === 409 && /not fully paid/.test(res.body) && written === 0 ? "PASS" : opportunity ? "FAIL" : "SKIP",
          opportunity ? `HTTP ${res.status} ${/not fully paid/.test(res.body) ? "plan not fully paid" : res.body.slice(0, 80)}, ${written} rows written` : "no open opportunity on staging"),
      ];
    },
  },
  decline: {
    ref: "7.2, 9", needs: ["--player-email-file", "--player-password-file", "--staff-email-file", "--staff-password-file", "--player-contact"], writes: true,
    fixtures: { slots: ["decline"], who: { player: "decline" }, options: () => ({ "--player-contact": contactOf("decline") }), sql: now => `${opportunitySql(now)}\n${liveSql("decline", now, true)}` },
    precondition: () => [],
    steps: ["staff matches two open opportunities to the player (Match to player; --opportunities a,b, or the fixtures' two)", "Not interested on the first, then Tell us why: Injury and a note",
      "staff player page: the reason waits for a decision, guarantee not ended; admin flag decline_reason_review", "Not interested on the second, then Decline anyway",
      "staff player page: \"Ended: declined matched opportunity\"; player_guarantee ended_declined_matched; flag matched_opportunity_declined; both declines recorded (opportunity_declines, plan event opportunity_response_answered)"],
    run: async ({ browser, started }) => {
      const contact = option("--player-contact"), staffPage = `/players/${encodeURIComponent(contact)}`;
      const staff = await signedIn(browser, "staff"), player = await signedIn(browser, "player");
      const ids = (option("--opportunities") ?? OPPORTUNITIES.join(",")).split(",");
      for (const opportunityId of ids) {
        const res = await post(staff, `/api/players/${encodeURIComponent(contact)}/opportunity-match`, { opportunityId });
        if (res.status !== 200) return [row("decline", "7.2, 9", "staff matches the opportunities", "FAIL", `match HTTP ${res.status}: ${res.body.slice(0, 140)}`)];
      }
      const account = query(`SELECT player_account_id a, id s FROM onboarding_submissions WHERE ghl_contact_id = ${quote(contact)} ORDER BY submitted_at DESC LIMIT 1`)[0];
      const decline = async (choice, name) => {
        const page = await player.newPage();
        await page.goto("/player/opportunities?tab=requested", { waitUntil: "networkidle" });
        await page.getByRole("button", { name: "Not interested" }).first().click();
        const step = page.getByRole("region", { name: "Decline a matched opportunity" });
        await step.getByText("You're free to say no.").waitFor({ timeout: 10000 });
        await step.getByRole("button", { name: choice }).click();
        if (choice === "Tell us why") {
          await step.getByRole("radio", { name: "Injury" }).click();
          await step.getByRole("textbox").fill("R3.1 verification: injury");
          await shot(page, `${name}-form`);
          await step.getByRole("button", { name: "Send to the team" }).click();
        }
        await step.waitFor({ state: "detached", timeout: 15000 });
        await page.waitForLoadState("networkidle");
        await shot(page, `${name}-done`);
      };
      const results = [];
      try {
        await decline("Tell us why", "decline-why");
        const { page, text } = await staffCard(staff, staffPage);
        await shot(page, "decline-why-staff");
        const flag = query(`SELECT count(*) n FROM admin_flags WHERE account_id = ${quote(account.a)} AND kind = 'decline_reason_review' AND created_at >= ${quote(started)}`)[0]?.n ?? 0;
        const status = query(`SELECT status FROM player_guarantee WHERE account_id = ${quote(account.a)}`)[0]?.status ?? "none (active)";
        // The review item: the reason on the card, and the decision waiting (a badge, or for an admin with flags.manage the Reason accepted and Guarantee ended buttons).
        const review = /Reason: Injury/.test(text) && (/Waiting for your decision/.test(text) || /Reason accepted keeps the guarantee as it is/.test(text));
        results.push(row("decline-why", "7.2, 9", "Tell us why: review item, guarantee unchanged", review && !/Ended: declined matched opportunity/.test(text) && flag > 0 && !/^ended/.test(status) ? "PASS" : "FAIL",
          `review item on the staff card ${review}, ended shown ${/Ended: declined matched opportunity/.test(text)}, flag ${flag}, guarantee ${status}`));
        await decline("Decline anyway", "decline-anyway");
        const { page: after, text: afterText } = await staffCard(staff, staffPage);
        await shot(after, "decline-anyway-staff");
        const flagged = query(`SELECT count(*) n FROM admin_flags WHERE account_id = ${quote(account.a)} AND kind = 'matched_opportunity_declined' AND created_at >= ${quote(started)}`)[0]?.n ?? 0;
        const status2 = query(`SELECT status FROM player_guarantee WHERE account_id = ${quote(account.a)}`)[0]?.status ?? "none";
        // The record (src/server/opportunity-declines.ts): one opportunity_declines row per decline, and the plan event `opportunity_response_answered` with its action.
        const logged = query(`SELECT action FROM opportunity_declines WHERE account_id = ${quote(account.a)} AND created_at >= ${quote(started)}`).map(item => item.action).sort();
        const events = query(`SELECT json_extract(detail_json, '$.action') action FROM plan_events WHERE submission_id = ${quote(account.s)} AND kind = 'opportunity_response_answered' AND at >= ${quote(started)}`).map(item => item.action).sort();
        results.push(row("decline-anyway", "7.2, 9", "Decline anyway: status ended, logged", /Ended: declined matched opportunity/.test(afterText) && status2 === "ended_declined_matched" && flagged > 0 && logged.join(",") === "decline_anyway,tell_us_why" && events.join(",") === logged.join(",") && /Declined anyway/.test(afterText) ? "PASS" : "FAIL",
          `ended shown ${/Ended: declined matched opportunity/.test(afterText)}, guarantee ${status2}, flag ${flagged}, declines ${logged.join("+") || "none"}, events ${events.join("+") || "none"}, both on the staff card ${/Reason: Injury/.test(afterText) && /Declined anyway/.test(afterText)}`));
      } catch (error) { results.push(row("decline", "7.2, 9", "Decline step runs", "FAIL", error.message.split("\n")[0].slice(0, 160))); }
      return results;
    },
  },
  "link-expiry": {
    ref: "4.4, 9", needs: ["--submission", "--staff-email-file", "--staff-password-file"], writes: true,
    fixtures: { slots: ["link"], options: f => ({ "--submission": f.link.submissionId }) },
    precondition: () => {
      const found = plan(option("--submission")), days = found ? (Date.parse(found.offer_expires_on) - Date.parse(today())) / 86400000 : NaN;
      const invited = found ? query(`SELECT status FROM account WHERE id = ${quote(found.player_account_id)}`)[0]?.status : null;
      return found && days === 2 && invited === "invited" ? [] : [`--submission: want an invited player whose place is held 2 days from today, got ${found ? `${found.offer_expires_on} (${days} days), account ${invited}` : "no plan"}`];
    },
    steps: ["staff resends the player's login link", "the new token's stored expiry is at least 72 hours after it was sent and not before the held date's end"],
    run: async ({ browser, started }) => {
      const staff = await signedIn(browser, "staff"), found = plan(option("--submission"));
      const res = await post(staff, `/api/approvals/${found.submission_id}/login`, { action: "resend_player" });
      if (res.status !== 200) return [row("link-expiry", "4.4, 9", "resend login link", "FAIL", `HTTP ${res.status}: ${res.body.slice(0, 120)}`)];
      const startedSec = Math.floor(Date.parse(started) / 1000);
      const token = query(`SELECT created_at c, expires_at e FROM auth_tokens WHERE account_id = ${quote(found.player_account_id)} AND kind = 'invite' AND created_at >= ${startedSec} ORDER BY created_at DESC LIMIT 1`)[0];
      const invitation = query(`SELECT strftime('%s', created_at) c, strftime('%s', expires_at) e FROM invitations WHERE user_id = ${quote(found.player_account_id)} AND revoked_at IS NULL AND created_at >= ${quote(started.replace("T", " ").slice(0, 19))} ORDER BY created_at DESC LIMIT 1`)[0];
      if (!token) return [row("link-expiry", "4.4, 9", "72 hour floor on a link sent 2 days before the held date", "FAIL", "no new token stored")];
      const hours = (Number(token.e) - Number(token.c)) / 3600, held = heldEndSec(found);
      const agree = invitation ? Math.abs(Number(invitation.e) - Number(token.e)) <= 1 : false;
      return [row("link-expiry", "4.4, 9", "72 hour floor on a link sent 2 days before the held date", hours >= 72 - 0.01 && Number(token.e) >= held && agree ? "PASS" : "FAIL",
        `lifetime ${hours.toFixed(1)} h; held date ends ${((held - Number(token.c)) / 3600).toFixed(1)} h after sending, link ${Number(token.e) >= held ? "covers" : "ends before"} it; invitation row ${invitation ? (agree ? "agrees" : "differs") : "missing"}`)];
    },
  },
};

/** One scenario on `browser`; answers its exit code (0 PASS, 1 FAIL, 2 INCOMPLETE). A step that throws is a FAIL row, never a crash. */
async function scenario(name, browser, overrides = {}) {
  const spec = SCENARIOS[name];
  OVERRIDES = { ...overrides };
  FIXTURES = null; SCENARIO_SLOTS = {};
  if (flag("--fixtures") && spec.fixtures) {
    // The test players stand in for --submission and the player credential files. Making them is a write, so it needs --yes too.
    if (!flag("--yes")) return report(`Scenario ${name}: dry run (fixtures and writes to staging need --yes)`, [row(name, spec.ref, `would make ${spec.fixtures.slots.map(slot => `${PREFIX}-${slot}`).join(", ")}`, "SKIP", "rerun with --yes")]);
    FIXTURES = makeFixtures(spec.fixtures.slots, spec.fixtures.sql);
    SCENARIO_SLOTS = spec.fixtures.who ?? {};
    Object.assign(OVERRIDES, spec.fixtures.options(FIXTURES));
    for (const who of Object.keys(SCENARIO_SLOTS)) Object.assign(OVERRIDES, { [`--${who}-email-file`]: "(fixtures)", [`--${who}-password-file`]: "(fixtures)" });
  }
  const missing = spec.needs.filter(need => !option(need));
  if (missing.length) { console.error(`Scenario ${name} needs ${missing.join(", ")}${spec.fixtures ? " (or --fixtures)" : ""}.`); return 3; }
  const blocked = spec.precondition?.() ?? [];
  console.log(`Scenario ${name} (${spec.ref}) on ${STAGING_URL}\nSteps:\n${spec.steps.map((step, index) => `  ${index + 1}. ${step}`).join("\n")}`);
  if (blocked.length) return report(`Scenario ${name}: preconditions not met`, blocked.map(detail => row(name, spec.ref, "precondition", "SKIP", detail)));
  if (spec.writes && !flag("--yes")) return report(`Scenario ${name}: dry run (writes to staging need --yes)`, [row(name, spec.ref, "preconditions met, not run", "SKIP", "rerun with --yes")]);
  const started = new Date().toISOString();
  const rows = await spec.run({ browser, started }).catch(error => [row(name, spec.ref, "scenario runs", "FAIL", error.message.split("\n")[0].slice(0, 200))]);
  return report(`Scenario ${name} (${spec.ref})`, rows);
}

/** `scenario <name>`, or `scenario all`: every scenario in one browser (one staff sign-in), each JSON as scenario-<name>.json under --out. Exit code: the worst. */
async function scenarios(name) {
  const names = name === "all" ? Object.keys(SCENARIOS) : [name];
  for (const item of names) if (!SCENARIOS[item]) refuse(`unknown scenario ${item}; one of all, ${Object.keys(SCENARIOS).join(", ")}.`);
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch({ headless: true });
  const codes = [];
  try {
    for (const item of names) codes.push(await scenario(item, browser, name === "all" ? { "--json": join(option("--out") ?? tmpdir(), `scenario-${item}.json`) } : {}));
  } finally { await browser.close(); }
  return codes.includes(3) ? 3 : codes.includes(1) ? 1 : codes.includes(2) ? 2 : 0;
}

const [command, name] = args;
if (command === "read") readChecks();
else if (command === "scenario") process.exit(await scenarios(name));
else if (command === "cleanup") process.exit(await cleanup());
else { console.error("Usage: node check-staging.mjs read [--since <ISO>] | scenario <name> [--fixtures] [options] [--yes] | cleanup [--yes]"); process.exit(3); }
