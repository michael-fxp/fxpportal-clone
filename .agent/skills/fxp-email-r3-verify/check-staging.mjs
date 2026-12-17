#!/usr/bin/env node
// R3.1 checks on staging only. `read` runs SELECTs against staging D1 and writes nothing. `scenario <name>` drives the portal (staff API calls, Playwright for player
// screens) and writes test data, so it needs --yes; without it, it checks the preconditions (read-only) and prints the steps. Production is refused before anything runs.
// Usage: node check-staging.mjs read [--since <ISO time>] [--json <file>]
//        node check-staging.mjs scenario <smoke|tolerance|card|split-outreach|decline|link-expiry> [options] [--yes]   (options: SKILL.md)
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const STAGING_URL = "https://portal-staging.futxperform1.workers.dev";
const STAGING_DB = "portal-db-staging";
const PORTAL = resolve(dirname(fileURLToPath(import.meta.url)), "../../../apps/portal");
const args = process.argv.slice(2);

// ---------- guards: staging or nothing ----------
function refuse(message) { console.error(`Refusing to run: ${message}`); process.exit(3); }
if (args.some(arg => /production/i.test(arg))) refuse("an argument names production.");
if (args.some(arg => /^https?:\/\//i.test(arg) && new URL(arg).origin !== STAGING_URL)) refuse(`only ${STAGING_URL} is allowed.`);
const config = readFileSync(join(PORTAL, "wrangler.jsonc"), "utf8");
if (!config.includes(`"database_name": "${STAGING_DB}"`)) refuse(`wrangler.jsonc has no ${STAGING_DB}.`);

const option = name => { const at = args.indexOf(name); return at >= 0 ? args[at + 1] : undefined; };
const flag = name => args.includes(name);
const secret = name => { const path = option(name); if (!path) return null; return readFileSync(path, "utf8").trim(); };
const quote = value => `'${String(value).replace(/'/g, "''")}'`;

/** One read-only statement against staging D1 (SELECT, WITH or PRAGMA only). */
function query(sql) {
  if (!/^\s*(SELECT|WITH|PRAGMA)\b/i.test(sql) || /;\s*\S/.test(sql)) throw new Error(`read-only query refused: ${sql.slice(0, 60)}`);
  const run = spawnSync(join(PORTAL, "node_modules/.bin/wrangler"), ["d1", "execute", STAGING_DB, "--env", "staging", "--remote", "--json", "--command", sql],
    { cwd: PORTAL, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`wrangler d1 execute failed (exit ${run.status}). Run \`wrangler login\` with access to ${STAGING_DB}.`);
  return JSON.parse(run.stdout)[0]?.results ?? [];
}
const tables = () => query("SELECT name FROM sqlite_master WHERE type='table'").map(row => row.name);
const columns = table => query(`PRAGMA table_info(${table})`).map(row => row.name);

// ---------- read-only checks ----------
const since = option("--since") ?? new Date(Date.now() - 7 * 86400000).toISOString();
const sinceSec = Math.floor(Date.parse(since) / 1000);
if (Number.isNaN(sinceSec)) refuse("--since is not a date.");
const row = (id, ref, rule, result, detail) => ({ id, ref, rule, result, detail });

const READ_CHECKS = [
  () => {
    const applied = new Set(query("SELECT name FROM d1_migrations WHERE name LIKE '011%'").map(item => item.name.slice(0, 4)));
    const missing = ["0111", "0112", "0113", "0114", "0115"].filter(number => !applied.has(number));
    return row("migrations", "plan", "R3 migrations 0111 to 0115 applied on staging", missing.length ? "FAIL" : "PASS", missing.length ? `missing ${missing.join(", ")}` : "all applied");
  },
  () => {
    const found = query("SELECT value FROM portal_settings WHERE key = 'checkin_guarantee_line'")[0];
    if (!found) return row("guarantee-line", "4.6, 7.4", "checkin_guarantee_line is off by default", "FAIL", "no checkin_guarantee_line row in portal_settings");
    const off = ["", "0", "false", "off", "no"].includes(String(found.value).trim().toLowerCase());
    return row("guarantee-line", "4.6, 7.4", "checkin_guarantee_line is off by default", off ? "PASS" : "FAIL", `value ${JSON.stringify(found.value)}`);
  },
  () => {
    const field = columns("plan_payments").find(name => /written_off/.test(name));
    const keys = query("SELECT key FROM portal_settings WHERE key LIKE '%tolerance%'").map(item => item.key);
    if (!field) return row("tolerance-field", "4.3", "Payment record keeps the written-off amount", "FAIL", `no written_off column on plan_payments; tolerance settings: ${keys.join(", ") || "none"}`);
    return row("tolerance-field", "4.3", "Payment record keeps the written-off amount", "SKIP", `column ${field} exists; settings ${keys.join(", ") || "none"}; behaviour: scenario tolerance`);
  },
  () => {
    const links = query(`SELECT cl.price_minor price, p.bt_price_minor full_price, p.split_first_minor first, p.split_second_minor second, p.next_due_minor next
      FROM card_links cl JOIN payment_plans p ON p.submission_id = cl.submission_id WHERE cl.issued_at >= ${quote(since)}`);
    const bad = links.filter(link => ![link.full_price, link.first, link.second, link.next].includes(link.price));
    const rule = "Card links cost the program amount for that payment (no 5%)";
    if (!links.length) return row("card-price", "4.5, 9", rule, "SKIP", `no card link issued since ${since}; scenario card`);
    return row("card-price", "4.5, 9", rule, bad.length ? "FAIL" : "PASS", `${bad.length} of ${links.length} card links off the payment amount${bad[0] ? ` (e.g. ${bad[0].price} vs ${bad[0].full_price} minor)` : ""}`);
  },
  () => {
    const rule = "Every emailed link lives at least 72 hours";
    const lives = [
      ...query(`SELECT 'auth_tokens' t, (expires_at - created_at) / 3600.0 h FROM auth_tokens WHERE created_at >= ${sinceSec}`),
      ...query(`SELECT 'invitations' t, (julianday(expires_at) - julianday(created_at)) * 24 h FROM invitations WHERE created_at >= ${quote(since.replace("T", " ").slice(0, 19))}`),
      ...query(`SELECT 'payment_links' t, (julianday(expires_at) - julianday(created_at)) * 24 h FROM payment_links WHERE created_at >= ${quote(since)}`),
    ];
    if (!lives.length) return row("link-floor", "4.4, 9", rule, "SKIP", `no link minted since ${since}; scenario link-expiry`);
    const short = lives.filter(life => life.h < 72 - 0.01);
    return row("link-floor", "4.4, 9", rule, short.length ? "FAIL" : "PASS", `${short.length} of ${lives.length} links under 72 h${short[0] ? ` (shortest ${Math.min(...short.map(life => life.h)).toFixed(1)} h in ${short[0].t})` : ""}`);
  },
  () => {
    const rule = "Welcome Pack sent once (16, 17, x-parent-set-password), x-welcome-pack not sent";
    const sent = query(`SELECT submission_id s, json_extract(detail_json, '$.recipient') r, json_extract(detail_json, '$.template') t, json_extract(detail_json, '$.attachments') a
      FROM plan_events WHERE kind = 'email_sent' AND at >= ${quote(since)}`);
    const automatic = sent.filter(item => !/resend/.test(item.t ?? ""));
    const separate = automatic.filter(item => /^welcome_pack/.test(item.t ?? ""));
    const counts = {};
    for (const item of automatic) if (/Welcome-Pack/i.test(item.a ?? "")) counts[`${item.s}/${item.r}`] = (counts[`${item.s}/${item.r}`] ?? 0) + 1;
    const doubles = Object.values(counts).filter(count => count > 1).length;
    const carriers = automatic.filter(item => /^(youre_in|youre_in_parent|parent_setup|parent_invite)/.test(item.t ?? "")).length;
    if (separate.length || doubles) return row("welcome-pack", "6.3", rule, "FAIL", `${separate.length} x-welcome-pack sends, ${doubles} recipients with the pack twice since ${since}`);
    return row("welcome-pack", "6.3", rule, carriers ? "PASS" : "SKIP", carriers ? `${carriers} pack-carrying sends, none doubled` : `no 16, 17 or parent invite sent since ${since}`);
  },
  () => {
    const rule = "Unpaid split or custom players make no opportunity requests";
    const made = query(`SELECT count(*) n FROM opportunity_requests r JOIN onboarding_submissions s ON s.player_account_id = r.account_id JOIN payment_plans p ON p.submission_id = s.id
      WHERE r.created_at >= ${quote(since)} AND (p.payment_option = 'split' OR p.schedule_json IS NOT NULL) AND p.paid_in_full_at IS NULL`)[0]?.n ?? 0;
    return row("split-requests", "4.7, 9", rule, made ? "FAIL" : "SKIP", made ? `${made} requests since ${since}` : "none seen; absence proves nothing, scenario split-outreach");
  },
  () => {
    const all = tables(), rule = "Guarantee status and presentation log exist";
    const guarantee = all.filter(name => /guarantee/.test(name)).concat(all.filter(name => /^(account|player_profiles|payment_plans)$/.test(name) && columns(name).some(column => /guarantee/.test(column))).map(name => `${name}.guarantee*`));
    const log = all.filter(name => /present/.test(name));
    if (!guarantee.length || !log.length) return row("decline-storage", "7.1, 7.2", rule, "FAIL", `guarantee: ${guarantee.join(", ") || "none"}; presentation log: ${log.join(", ") || "none"}`);
    return row("decline-storage", "7.1, 7.2", rule, "SKIP", `found ${guarantee.join(", ")} and ${log.join(", ")}; behaviour: scenario decline`);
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
  writeFileSync(jsonPath, JSON.stringify({ title, checkedAt: new Date().toISOString(), verdict, checks: rows }, null, 2));
  console.log(`JSON: ${jsonPath}`);
  return verdict === "PASS" ? 0 : verdict === "FAIL" ? 1 : 2;
}

// ---------- scenarios ----------
const loadPlaywright = () => createRequire(join(PORTAL, "package.json"))("@playwright/test");

/** A browser context signed in through the portal's own sign-in route. The credentials come from files and are never printed. */
async function signedIn(browser, emailFile, passwordFile) {
  const email = secret(emailFile), password = secret(passwordFile);
  if (!email || !password) throw new Error(`pass ${emailFile} and ${passwordFile} (files from the secret prompt)`);
  const context = await browser.newContext({ baseURL: STAGING_URL });
  const res = await context.request.post("/api/auth/sign-in/email", { data: { email, password }, headers: { origin: STAGING_URL } });
  if (res.status() !== 200) throw new Error(`sign-in answered ${res.status()}`);
  return context;
}
const staffAction = async (staff, path, body) => {
  const res = await staff.request.post(path, { data: body, headers: { origin: STAGING_URL } });
  return { status: res.status(), body: await res.text() };
};
const plan = submission => query(`SELECT p.submission_id, p.payment_option, p.bt_price_minor, p.paid_in_full_at, p.offer_expires_on, p.offer_deadline_at, s.status, s.player_account_id
  FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id WHERE p.submission_id = ${quote(submission)}`)[0];
const eventsSince = (submission, at) => query(`SELECT kind, json_extract(detail_json, '$.template') template, json_extract(detail_json, '$.recipient') recipient, json_extract(detail_json, '$.text') text
  FROM plan_events WHERE submission_id = ${quote(submission)} AND at >= ${quote(at)}`);
const poll = async (read, test, seconds = 60) => { for (let i = 0; i < seconds / 5; i++) { const value = read(); if (test(value)) return value; await new Promise(done => setTimeout(done, 5000)); } return read(); };
const pageText = async (context, path) => { const page = await context.newPage(); await page.goto(path, { waitUntil: "networkidle" }); const text = await page.locator("body").innerText(); return { page, text }; };
const today = () => new Date().toISOString().slice(0, 10);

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
    precondition: () => ["--submission-a", "--submission-b"].map(name => { const found = plan(option(name)); return found && found.bt_price_minor === 250000 && found.status === "proof_uploaded" ? null : `${name}: want a €2,500.00 plan at proof_uploaded, got ${found ? `${found.bt_price_minor} at ${found.status}` : "no plan"}`; }).filter(Boolean),
    steps: ["staff records €2,486.00 by bank transfer on A", "staff records €2,480.00 by bank transfer on B", "A: payment received email (youre_in), written-off 1400 on the payment, no 28", "B: 28 small balance to player and payer, a flag for the team"],
    run: async ({ browser, started }) => {
      const staff = await signedIn(browser, "--staff-email-file", "--staff-password-file"), a = option("--submission-a"), b = option("--submission-b");
      for (const [id, amount] of [[a, "2486.00"], [b, "2480.00"]]) {
        const res = await staffAction(staff, `/api/approvals/${id}/plan`, { action: "record_payment", seq: 1, method: "bank_transfer", amount, receivedOn: today(), receivedIn: "airwallex" });
        if (res.status !== 200) return [row("tolerance", "4.3, 9", `record ${amount}`, "FAIL", `HTTP ${res.status}: ${res.body.slice(0, 120)}`)];
      }
      const field = columns("plan_payments").find(name => /written_off/.test(name));
      const aEvents = await poll(() => eventsSince(a, started), events => events.some(event => event.template === "youre_in"));
      const written = field ? query(`SELECT ${field} w FROM plan_payments WHERE submission_id = ${quote(a)} AND recorded_at >= ${quote(started)}`)[0]?.w : undefined;
      const bEvents = await poll(() => eventsSince(b, started), events => events.filter(event => /small_balance/.test(event.template ?? "")).length >= 2);
      const flagged = bEvents.some(event => /flag|tolerance/.test(event.kind)) || query(`SELECT count(*) n FROM payment_tasks WHERE submission_id = ${quote(b)} AND created_at >= ${quote(started)}`)[0]?.n > 0;
      return [
        row("tolerance-under", "4.3, 9", "€2,486.00 on €2,500.00: paid, payment received sent, €14.00 written off", aEvents.some(event => event.template === "youre_in") && !aEvents.some(event => /small_balance/.test(event.template ?? "")) && Number(written) === 1400 ? "PASS" : "FAIL",
          `youre_in ${aEvents.some(event => event.template === "youre_in")}, 28 ${aEvents.some(event => /small_balance/.test(event.template ?? ""))}, written off ${written ?? "no column"}`),
        row("tolerance-over", "4.3, 9", "€2,480.00 on €2,500.00: 28 to player and payer, team flag", bEvents.filter(event => /small_balance/.test(event.template ?? "")).length >= 2 && flagged ? "PASS" : "FAIL",
          `28 sends ${bEvents.filter(event => /small_balance/.test(event.template ?? "")).map(event => event.recipient).join("+") || "none"}, flag ${flagged}`),
      ];
    },
  },
  card: {
    ref: "4.5, 9", needs: ["--submission", "--staff-email-file", "--staff-password-file", "--player-email-file", "--player-password-file", "--other-player-email-file", "--other-player-password-file"], writes: true,
    precondition: () => { const found = plan(option("--submission")); return found && found.bt_price_minor === 250000 && found.status === "awaiting_payment" ? [] : [`--submission: want a €2,500.00 plan awaiting payment, got ${found ? `${found.bt_price_minor} at ${found.status}` : "no plan"}`]; },
    steps: ["staff issues a card link on the plan", "card_links.price_minor is 250000 and the 13 card link issued email says €2,500.00", "the player's payment screen shows €2,500.00, never €2,625.00", "another awaiting-payment player sees no card option"],
    run: async ({ browser, started }) => {
      const staff = await signedIn(browser, "--staff-email-file", "--staff-password-file"), id = option("--submission");
      const res = await staffAction(staff, `/api/approvals/${id}/plan`, { action: "issue_card_link", invoiceUrl: "https://example.com/r3-verify-card-invoice", reason: "R3.1 verification" });
      if (res.status !== 200) return [row("card", "4.5, 9", "issue card link", "FAIL", `HTTP ${res.status}: ${res.body.slice(0, 120)}`)];
      const price = query(`SELECT price_minor p FROM card_links WHERE submission_id = ${quote(id)} AND issued_at >= ${quote(started)}`)[0]?.p;
      const mail = (await poll(() => eventsSince(id, started), events => events.some(event => event.template === "card_link"))).find(event => event.template === "card_link");
      const player = await signedIn(browser, "--player-email-file", "--player-password-file"), { text } = await pageText(player, "/player/payment");
      const other = await signedIn(browser, "--other-player-email-file", "--other-player-password-file"), { page } = await pageText(other, "/player/payment");
      const cardControls = await page.getByRole("button", { name: /card/i }).or(page.getByRole("link", { name: /card/i })).count();
      return [
        row("card-link", "4.5, 9", "Card link and its email are €2,500.00", price === 250000 && /€2,500\.00/.test(mail?.text ?? "") ? "PASS" : "FAIL", `price_minor ${price}, email ${mail ? (/€2,500\.00/.test(mail.text ?? "") ? "€2,500.00" : "no €2,500.00 (or text redacted)") : "not sent"}`),
        row("card-screen", "4.5, 9", "Payment screen shows €2,500.00, not €2,625.00", /€2,500\.00/.test(text) && !/€2,625\.00/.test(text) ? "PASS" : "FAIL", `€2,500.00 ${/€2,500\.00/.test(text)}, €2,625.00 ${/€2,625\.00/.test(text)}`),
        row("card-option", "4.5, 9", "No card option on a player's payment screen", cardControls === 0 ? "PASS" : "FAIL", `${cardControls} card buttons or links`),
      ];
    },
  },
  "split-outreach": {
    ref: "4.7, 9", needs: ["--player-email-file", "--player-password-file", "--submission"], writes: true,
    precondition: () => { const found = plan(option("--submission")); return found && found.payment_option === "split" && !found.paid_in_full_at && found.status === "funds_received" ? [] : [`--submission: want a split plan with only payment 1 in (funds_received, not paid in full), got ${found ? `${found.payment_option} at ${found.status}, paid_in_full_at ${found.paid_in_full_at}` : "no plan"}`]; },
    steps: ["player opens /player/opportunities: no enabled request button", "player POSTs a request for an open opportunity: refused (4xx), no row written"],
    run: async ({ browser, started }) => {
      const player = await signedIn(browser, "--player-email-file", "--player-password-file"), { page } = await pageText(player, "/player/opportunities");
      const enabled = await page.getByRole("button", { name: /request/i }).filter({ hasNot: page.locator("[disabled]") }).count();
      const opportunity = query("SELECT id FROM opportunities ORDER BY rowid DESC LIMIT 1")[0]?.id;
      const res = opportunity ? await player.request.post("/api/player/opportunities/requests", { data: { opportunityId: opportunity, confirmed: true }, headers: { origin: STAGING_URL } }) : null;
      const account = plan(option("--submission")).player_account_id;
      const written = query(`SELECT count(*) n FROM opportunity_requests WHERE account_id = ${quote(account)} AND created_at >= ${quote(started)}`)[0]?.n ?? 0;
      return [
        row("split-ui", "4.7, 9", "No request button for a split player with payment 1 only", enabled === 0 ? "PASS" : "FAIL", `${enabled} enabled request buttons`),
        row("split-api", "4.7, 9", "Request API refuses a split player with payment 1 only", res && res.status() >= 400 && res.status() < 500 && written === 0 ? "PASS" : opportunity ? "FAIL" : "SKIP", opportunity ? `HTTP ${res.status()}, ${written} rows written` : "no opportunity on staging"),
      ];
    },
  },
  decline: {
    ref: "7.2, 9", needs: ["--player-email-file", "--player-password-file", "--staff-email-file", "--staff-password-file", "--staff-player-path"], writes: true,
    precondition: () => [],
    steps: ["player has two Matched for you opportunities (post them from the admin first)", "Not interested on the first, then Tell us why: Injury and a note", "staff player page: review item waiting, status not ended", "Not interested on the second, then Decline anyway", "staff player page: \"Ended: declined matched opportunity\", both actions in the activity log"],
    run: async ({ browser }) => {
      const player = await signedIn(browser, "--player-email-file", "--player-password-file"), staff = await signedIn(browser, "--staff-email-file", "--staff-password-file");
      const decline = async (choice) => {
        const { page } = await pageText(player, "/player/opportunities");
        const card = page.locator("article, li, section").filter({ hasText: "Matched for you" }).first();
        await card.getByRole("button", { name: "Not interested" }).click();
        await page.getByText("You're free to say no.").waitFor({ timeout: 10000 });
        await page.getByRole("button", { name: choice }).click();
        if (choice === "Tell us why") {
          await page.getByLabel("Injury").check();
          await page.getByRole("textbox").last().fill("R3.1 verification: injury");
          await page.getByRole("button", { name: /send|submit/i }).click();
        }
        await page.waitForLoadState("networkidle");
      };
      const results = [];
      try {
        await decline("Tell us why");
        const { text } = await pageText(staff, option("--staff-player-path"));
        results.push(row("decline-why", "7.2, 9", "Tell us why: review item, guarantee unchanged", /Decline reason waiting for review/i.test(text) && !/Ended: declined matched opportunity/.test(text) ? "PASS" : "FAIL", `review item ${/Decline reason waiting for review/i.test(text)}, ended ${/Ended: declined matched opportunity/.test(text)}`));
        await decline("Decline anyway");
        const after = (await pageText(staff, option("--staff-player-path"))).text;
        results.push(row("decline-anyway", "7.2, 9", "Decline anyway: status ended, logged", /Ended: declined matched opportunity/.test(after) && /declin/i.test(after) ? "PASS" : "FAIL", `ended ${/Ended: declined matched opportunity/.test(after)}`));
      } catch (error) { results.push(row("decline", "7.2, 9", "Decline step runs", "FAIL", error.message.split("\n")[0].slice(0, 160))); }
      return results;
    },
  },
  "link-expiry": {
    ref: "4.4, 9", needs: ["--submission", "--staff-email-file", "--staff-password-file"], writes: true,
    precondition: () => {
      const found = plan(option("--submission")), days = found ? (Date.parse(found.offer_expires_on) - Date.parse(today())) / 86400000 : NaN;
      return found && days === 2 ? [] : [`--submission: want a plan whose place is held 2 days from today, got ${found ? `${found.offer_expires_on} (${days} days)` : "no plan"}`];
    },
    steps: ["staff resends the player's login link", "the new token's stored expiry is at least 72 hours after it was sent and not before the held date"],
    run: async ({ browser, started }) => {
      const staff = await signedIn(browser, "--staff-email-file", "--staff-password-file"), found = plan(option("--submission"));
      const res = await staffAction(staff, `/api/approvals/${found.submission_id}/login`, { action: "resend_player" });
      if (res.status !== 200) return [row("link-expiry", "4.4, 9", "resend login link", "FAIL", `HTTP ${res.status}: ${res.body.slice(0, 120)}`)];
      const startedSec = Math.floor(Date.parse(started) / 1000);
      const token = query(`SELECT created_at c, expires_at e FROM auth_tokens WHERE account_id = ${quote(found.player_account_id)} AND created_at >= ${startedSec} ORDER BY created_at DESC LIMIT 1`)[0]
        ?? query(`SELECT strftime('%s', created_at) c, strftime('%s', expires_at) e FROM invitations WHERE user_id = ${quote(found.player_account_id)} AND created_at >= ${quote(started.replace("T", " ").slice(0, 19))} ORDER BY created_at DESC LIMIT 1`)[0];
      if (!token) return [row("link-expiry", "4.4, 9", "72 hour floor on a link sent 2 days before the held date", "FAIL", "no new token stored")];
      const hours = (Number(token.e) - Number(token.c)) / 3600, held = found.offer_deadline_at ? Date.parse(found.offer_deadline_at) / 1000 : null;
      return [row("link-expiry", "4.4, 9", "72 hour floor on a link sent 2 days before the held date", hours >= 72 - 0.01 && (!held || Number(token.e) >= held) ? "PASS" : "FAIL", `lifetime ${hours.toFixed(1)} h${held ? `, ${Number(token.e) >= held ? "covers" : "ends before"} the held deadline` : ""}`)];
    },
  },
};

async function scenario(name) {
  const spec = SCENARIOS[name];
  if (!spec) refuse(`unknown scenario ${name}; one of ${Object.keys(SCENARIOS).join(", ")}.`);
  const missing = spec.needs.filter(need => !option(need));
  if (missing.length) { console.error(`Scenario ${name} needs ${missing.join(", ")}.`); process.exit(3); }
  const blocked = spec.precondition?.() ?? [];
  console.log(`Scenario ${name} (${spec.ref}) on ${STAGING_URL}\nSteps:\n${spec.steps.map((step, index) => `  ${index + 1}. ${step}`).join("\n")}`);
  if (blocked.length) process.exit(report(`Scenario ${name}: preconditions not met`, blocked.map(detail => row(name, spec.ref, "precondition", "SKIP", detail))));
  if (spec.writes && !flag("--yes")) process.exit(report(`Scenario ${name}: dry run (writes to staging need --yes)`, [row(name, spec.ref, "preconditions met, not run", "SKIP", "rerun with --yes")]));
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch({ headless: true });
  const started = new Date().toISOString();
  let code = 1;
  try { code = report(`Scenario ${name} (${spec.ref})`, await spec.run({ browser, started })); } finally { await browser.close(); }
  process.exit(code);
}

const [command, name] = args;
if (command === "read") readChecks();
else if (command === "scenario") await scenario(name);
else { console.error("Usage: node check-staging.mjs read [--since <ISO>] | scenario <name> [options] [--yes]"); process.exit(3); }
