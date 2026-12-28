#!/usr/bin/env node
// "I don't have enough clips yet" on the video step (#822), on the local server: players and a guardian at 390 px, staff at 1280 px.
//   mise exec node@22.13.0 -- node .agent/skills/verify/scripts/launch.mjs --port 3122
//   mise exec node@22.13.0 -- node .agent/skills/verify/walks/too-few-clips.mjs
// Local only. Needs ffmpeg: it makes a guide video in apps/portal/public (removed at the end), two photos and a 2:05 clip. By SQL it sets the guide link, `shortlist_v1`, the Players list's import marker, the CV that waits on the team, one
// guardian account (verify822-guardian) and, for the send, the guide as watched. It anonymises the seed player `overdue`: run launch.mjs again before the next walk.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PORTAL, adminPassword, capture, evidenceDir, open, readState, settle, stateDir } from "../scripts/lib.mjs";

const out = evidenceDir("too-few-clips-822"), results = [], NAME = "verify822.webm", FILE = join(PORTAL, "public", NAME), made = mkdtempSync(join(tmpdir(), "verify822-"));
const expect = (name, ok, detail = "") => { results.push(Boolean(ok)); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`); };
const sql = text => JSON.parse(execFileSync(join(PORTAL, "node_modules/.bin/wrangler"), ["d1", "execute", "portal-db-local", "--local", "--json", "--command", text], { cwd: PORTAL, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })).flatMap(part => part.results ?? []);
// `proof-uploaded` waits for funds and marks themselves, then their funds land; the guardian marks `funds-received`; `overdue` owes a second payment, marks themselves, submits the form and is anonymised.
const SELF = "proof-uploaded", CHILD = "funds-received", GONE = "overdue", WHO = [SELF, CHILD, GONE], PARENT = "verify822-guardian", BUTTON = "I don't have enough clips yet";
const contact = who => `skipped-seed-${who}`, account = who => `seed-pay-${who.replaceAll("-", "_")}`;
const CONTACTS = WHO.map(who => `'${contact(who)}'`).join(","), ACCOUNTS = WHO.map(who => `'${account(who)}'`).join(",");
const CLEAN = `DELETE FROM player_video_files WHERE video_id IN (SELECT id FROM player_videos WHERE ghl_contact_id IN (${CONTACTS})); DELETE FROM player_video_events WHERE video_id IN (SELECT id FROM player_videos WHERE ghl_contact_id IN (${CONTACTS}));
  DELETE FROM player_videos WHERE ghl_contact_id IN (${CONTACTS}); DELETE FROM player_few_clips WHERE contact_id IN (${CONTACTS}); DELETE FROM notifications WHERE kind IN ('too_few_clips','video_submitted'); DELETE FROM player_filming_guide WHERE account_id IN (${ACCOUNTS});
  DELETE FROM player_cvs WHERE contact_id IN (${CONTACTS}); DELETE FROM shortlist_form_events WHERE contact_id IN (${CONTACTS}); DELETE FROM shortlist_forms WHERE contact_id IN (${CONTACTS}); DELETE FROM shortlist_drafts WHERE contact_id IN (${CONTACTS}); DELETE FROM deletion_request_events WHERE request_id IN (SELECT id FROM deletion_requests WHERE account_id IN (${ACCOUNTS})); DELETE FROM deletion_requests WHERE account_id IN (${ACCOUNTS});
  DELETE FROM audit_events WHERE affected_user_id = '${account(GONE)}'; DELETE FROM parent_links WHERE parent_account_id = '${PARENT}'; DELETE FROM session WHERE userId = '${PARENT}'; DELETE FROM credential WHERE userId = '${PARENT}'; DELETE FROM account WHERE id = '${PARENT}'; DELETE FROM portal_settings WHERE key IN ('filming_guide_video_url','shortlist_v1'); DELETE FROM player_seed WHERE applied_by = '${PARENT}'`;
const marks = () => sql("SELECT contact_id, account_id, marked_at, marked_by FROM player_few_clips WHERE cleared_at IS NULL ORDER BY marked_at");
const notices = () => sql("SELECT n.kind, n.title, n.href, a.role FROM notifications n JOIN account a ON a.id = n.account_id WHERE n.kind = 'too_few_clips' ORDER BY n.created_at");

const password = adminPassword();
if (existsSync(FILE)) throw new Error(`${FILE} is there already: remove it first.`);
const ffmpeg = (source, ...rest) => execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", source, ...rest]);
ffmpeg("testsrc=size=640x360:rate=24:duration=6", "-c:v", "libvpx", "-b:v", "600k", FILE);
const photos = [1, 2].map(n => join(made, `photo-${n}.jpg`)), clip = join(made, "clip.webm");
photos.forEach((path, index) => ffmpeg(`testsrc2=size=900x${900 + index * 100}`, "-frames:v", "1", path));
ffmpeg("testsrc=size=160x90:rate=5:duration=125", "-c:v", "libvpx", "-b:v", "40k", clip);
writeFileSync(join(made, "guardian.email"), `${PARENT}@example.test`); writeFileSync(join(made, "guardian.password"), password, { mode: 0o600 });
const now = new Date().toISOString();
sql(`${CLEAN}; INSERT INTO portal_settings(key, value, updated_at) VALUES ('filming_guide_video_url', '/${NAME}', '${now}'), ('shortlist_v1', 'on', '${now}');
  INSERT INTO player_seed(id, apply_id, applied_by, applied_at) VALUES (1, '${PARENT}', '${PARENT}', '${now}') ON CONFLICT DO NOTHING;
  INSERT INTO account(id, name, email, role, status, emailVerified, password_reset_required, must_change_password) VALUES ('${PARENT}', 'Pat Guardian', '${PARENT}@example.test', 'parent', 'active', 1, 0, 0);
  INSERT INTO credential(id, accountId, providerId, userId, password, createdAt, updatedAt) SELECT '${PARENT}', '${PARENT}', 'credential', '${PARENT}', password, createdAt, updatedAt FROM credential WHERE userId = 'verify-admin';
  INSERT INTO parent_links(parent_account_id, player_account_id) VALUES ('${PARENT}', '${account(CHILD)}');
  INSERT INTO player_cvs(contact_id, player_account_id, player_name, source, status, created_at, updated_at) VALUES ('${contact(CHILD)}', '${account(CHILD)}', 'Pay funds received', 'generated', 'for_review', '${now}', '${now}')`);

const logFile = join(stateDir(), "server.log"), logFrom = existsSync(logFile) ? readFileSync(logFile, "utf8").length : 0;
// The page with the guide video never goes quiet on the network, so `settle` waits 3 s for that at most; a page load has its own limit.
const sessions = [], as = async options => { const session = await open(options); session.page.setDefaultTimeout(15_000); session.page.setDefaultNavigationTimeout(3_000); sessions.push(session); return session; };
const go = async (page, path) => { await page.goto(path, { timeout: 45_000, waitUntil: "domcontentloaded" }); await settle(page); };
// The first Home after the payment shows "You're in" once, whatever step is asked for.
const player = async options => { const session = await as({ width: 390, ...options }); await go(session.page, "/player/home"); return session; };
const video = async page => { await go(page, "/player/home?step=video"); await page.getByRole("button", { name: /Watch the guide first|Next: Clips/ }).waitFor(); };
const button = page => page.getByRole("button", { name: BUTTON }), dialog = page => page.getByRole("dialog", { name: "Skip your footage for now?" }), told = page => page.getByText(/^On \d\d\/\d\d\/\d{4} you told us/);
const narrow = page => page.evaluate(() => document.documentElement.scrollWidth <= 390);
async function confirm(page) {
  await button(page).click(); await dialog(page).waitFor();
  const answer = page.waitForResponse(response => response.url().endsWith("/api/player/video/too-few-clips"));
  await dialog(page).getByRole("button", { name: "Skip for now" }).click();
  const status = (await answer).status(); await told(page).waitFor(); await settle(page); return status;
}

// What reached a player or the parent since the last call: their own notices, and the mail lines of the server log.
let logSeen = logFrom, noticesSeen = 0;
const reached = () => {
  const personal = sql(`SELECT n.kind FROM notifications n WHERE n.account_id IN (${ACCOUNTS}, '${PARENT}') AND n.created_at >= '${now}' ORDER BY n.rowid`).map(item => item.kind), log = existsSync(logFile) ? readFileSync(logFile, "utf8") : "";
  const news = { notices: personal.slice(noticesSeen), mail: log.slice(logSeen).split("\n").filter(line => /local_mail_captured|payment_mail_refused/.test(line)) };
  noticesSeen = personal.length; logSeen = log.length; return news;
};
const nothing = news => news.notices.length === 0 && news.mail.length === 0;
let mark, told1, child;
try {
  const admin = await as({ as: "admin", width: 1280 }), self = await player({ as: "player:proof_uploaded" }), page = self.page;

  // ---------- the player, before their funds are confirmed, with the guide lock on ----------
  const selfMarks = async () => {
    await video(page);
    expect("AC5 the form is locked behind the guide and the button is not", await page.getByRole("button", { name: "Watch the guide first" }).count() === 1 && await button(page).isEnabled());
    expect("AC7 nothing is wider than the phone", await narrow(page));
    await capture(self, join(out, "1-video-step-locked"), { fullPage: true });
    await button(page).click(); await dialog(page).waitFor(); await capture(self, join(out, "2-confirm"));
    await dialog(page).getByRole("button", { name: "Cancel" }).click(); await dialog(page).waitFor({ state: "detached" });
    expect("AC7 Cancel stores nothing", !marks().some(item => item.contact_id === contact(SELF)) && !notices().some(item => item.href.endsWith(contact(SELF))));
    const status = await confirm(page);
    mark = marks().find(item => item.contact_id === contact(SELF)); told1 = notices().filter(item => item.href.endsWith(contact(SELF)));
    expect("AC1 the confirm is taken without footage", status === 200 && mark?.contact_id === contact(SELF) && mark.marked_by === account(SELF), JSON.stringify(mark));
    expect("AC2, #819 no notice before the first funds", told1.length === 0, JSON.stringify(told1));
    expect("AC7 what comes next has the focus and stands in place of the button", await told(page).evaluate(node => document.activeElement?.contains(node)) && await button(page).count() === 0 && await narrow(page));
    await capture(self, join(out, "3-marked"), { fullPage: true });
    await page.getByRole("button", { name: "Continue" }).click(); await page.waitForURL(/step=(details|cv)/); await settle(page);
    expect("AC1 Continue opens another step of theirs", /step=(details|cv)/.test(page.url()), new URL(page.url()).search);
    await capture(self, join(out, "4-next-step"), { fullPage: true });
    await go(page, "/player/home");
    const line = await page.getByRole("listitem").filter({ hasText: "Highlights video" }).innerText();
    expect("AC8 Home does not count the video: it is with the team", /With the team/.test(line) && await page.getByRole("img", { name: "Window ready, 0 of 100" }).count() === 1, line.replace(/\s+/g, " "));
    await capture(self, join(out, "5-home"), { fullPage: true });
    await video(page); await page.getByRole("link", { name: "Open the form" }).click(); await page.waitForURL(/\/player\/shortlist/); await settle(page);
    expect("AC9 the Shortlist form is open", await page.getByRole("button", { name: /Submit|Send|Save/ }).count() > 0 && await page.getByText("Send your footage first").count() === 0);
    await capture(self, join(out, "6-shortlist-form"), { fullPage: true });
  };
  // ---------- the guardian ----------
  const guardianMarks = async () => {
    const guardian = await player({ emailFile: join(made, "guardian.email"), passwordFile: join(made, "guardian.password") });
    await video(guardian.page); await capture(guardian, join(out, "7-guardian-before"), { fullPage: true });
    const byGuardian = await confirm(guardian.page); child = marks().find(row => row.contact_id === contact(CHILD));
    expect("AC6 the guardian marks the child, by their own account", byGuardian === 200 && child?.account_id === account(CHILD) && child.marked_by === PARENT, JSON.stringify(child));
    await capture(guardian, join(out, "8-guardian-marked"), { fullPage: true });
  };
  await Promise.all([selfMarks(), guardianMarks()]);
  const other = await admin.context.request.post(`${admin.base}/api/player/video/too-few-clips`, { data: { tooFewClips: true }, headers: { origin: admin.base } });
  expect("AC6 an admin cannot mark a player", other.status() === 403, `HTTP ${other.status()}`);

  // ---------- staff, before and after the funds of the first player ----------
  const row = who => admin.page.getByRole("row").filter({ hasText: `Pay ${who.replaceAll("-", " ")}` }).filter({ hasNotText: "split" }).first();
  await go(admin.page, "/players?tab=all"); await row(SELF).waitFor();
  expect("AC2, #819 before the funds the Players list shows only the paid player's mark", !(await row(SELF).innerText()).includes("No clips yet") && (await row(CHILD).innerText()).includes("No clips yet"));
  await row(CHILD).getByText("No clips yet").scrollIntoViewIfNeeded(); await capture(admin, join(out, "8a-players-list-before-funds"));
  await go(admin.page, `/players/${contact(SELF)}`);
  expect("AC2, #819 before the funds Player Detail has no mark", await admin.page.getByText("No clips yet").count() === 0); await capture(admin, join(out, "8b-player-detail-before-funds"));
  const byMarks = reached();
  expect("AC3 the player's and the guardian's marks send the player and the parent nothing", nothing(byMarks), JSON.stringify(byMarks));
  // The admin is the funds reviewer: the two calls of the plan page's own buttons.
  const pay = async data => (await admin.context.request.post(`${admin.base}/api/approvals/seed-sub-${SELF}/plan`, { data, headers: { origin: admin.base } })).status();
  const paid = [await pay({ action: "record_payment", seq: 1, method: "bank_transfer", amount: "2500", receivedOn: now.slice(0, 10) }), await pay({ action: "funds_received" })];
  const byFunds = reached();
  told1 = notices().filter(item => item.href.endsWith(contact(SELF)));
  expect("AC2 with the funds, one notice for each active admin", paid.join() === "200,200" && told1.length === sql("SELECT id FROM account WHERE role = 'admin' AND status = 'active'").length && told1.every(item => item.role === "admin"), `HTTP ${paid.join()} ${JSON.stringify(told1)}`);
  await go(admin.page, "/players?tab=all"); await row(SELF).waitFor();
  expect("AC10 the Players list shows both marks with the date", (await Promise.all([SELF, CHILD].map(who => row(who).innerText()))).every(text => /No clips yet\s+since \w+ \d+, \d{4}/.test(text)));
  const ink = await row(SELF).getByText("No clips yet").evaluate(chip => [chip, chip.nextElementSibling].map(node => getComputedStyle(node).color));
  expect("AC10 the mark keeps its warning colour, apart from the date", ink[0] !== ink[1], ink.join(" / "));
  await row(SELF).getByText("No clips yet").scrollIntoViewIfNeeded(); await capture(admin, join(out, "9-players-list"));
  await go(admin.page, "/notifications"); await admin.page.getByText("doesn't have enough clips yet").first().waitFor(); await capture(admin, join(out, "10-notifications"));
  await admin.page.getByText("Pay proof uploaded doesn't have enough clips yet").first().click(); await admin.page.waitForURL(/\/players\/skipped-seed-proof-uploaded/); await settle(admin.page);
  expect("AC2, AC10 the notice opens Player Detail, with the mark and its date", await admin.page.getByText(/No clips yet since \w+ \d+, \d{4}/).count() === 1);
  await capture(admin, join(out, "11-player-detail"));

  // ---------- footage later ----------
  sql(`INSERT INTO player_filming_guide(account_id, watched_at, video_url) VALUES ('${account(SELF)}', '${now}', '/${NAME}')`);
  await go(page, "/player/home"); // "You're in", once, now that the funds are in
  await video(page);
  const part = page.locator(".footage-wizard__part:not([hidden])"), next = page.locator(".footage-form__send button[type=submit]");
  for (const [index, path] of photos.entries()) { await part.locator('.ds-file-slot:not(.ds-file-slot--filled) input[type="file"]').first().setInputFiles(path); await page.getByRole("button", { name: `Remove photo ${index + 1}` }).waitFor(); }
  await next.click(); await page.getByRole("heading", { name: "Clips", exact: true }).waitFor();
  await part.locator('.ds-file-slot input[type="file"]').first().setInputFiles(clip); await page.getByRole("button", { name: "Remove clip 1" }).waitFor();
  await part.getByLabel(/Timestamps/).fill("0:05 - 0:20 Run in behind"); await next.click(); await next.click(); await page.getByRole("heading", { name: "Check and send" }).waitFor();
  const answer = page.waitForResponse(response => response.url().endsWith("/api/player/video") && response.request().method() === "POST"); await next.click();
  const sent = (await answer).status(); await told(page).waitFor({ state: "detached" }); await settle(page);
  expect("AC4 footage removes the mark, and only this player's", sent === 200 && marks().map(item => item.contact_id).join() === contact(CHILD), `HTTP ${sent}`);
  await capture(self, join(out, "12-footage-sent"), { fullPage: true });
  await go(admin.page, "/players?tab=all"); await row(SELF).waitFor();
  expect("AC4 the Players list has no mark for them", !(await row(SELF).innerText()).includes("No clips yet") && (await row(CHILD).innerText()).includes("No clips yet"));
  await capture(admin, join(out, "13-players-list-after"));
  await go(admin.page, `/players/${contact(SELF)}`);
  expect("AC4 Player Detail has no mark", await admin.page.getByText("No clips yet").count() === 0);

  // ---------- anonymise ----------
  const gone = await player({ as: "player:overdue" });
  await video(gone.page); const byFootage = reached(); await confirm(gone.page); const byLast = reached();
  expect("AC3 a paid player's mark, told to the admins at once, sends the player nothing", nothing(byLast), JSON.stringify(byLast));
  // They still owe the second payment: a form sent with no video asks for none of it.
  const api = `${gone.base}/api/player/shortlist`, { view } = await (await gone.context.request.get(api)).json();
  const form = { freeAgent: true, currentClub: "", contractExpiry: "", passports: ["IT"], noVisa: true, visasHeld: "", visaExpiry: "", positions: ["ST"], availableDate: "2027-01-15", countryPreferences: ["ES"], videoHighlight: "", fullMatch: "", transfermarkt: "" };
  const submitted = (await gone.context.request.put(api, { data: { ...form, formKey: view.formKey }, headers: { origin: gone.base } })).status();
  const asked = [];
  for (const [path, name] of [["/player/shortlist", "13a-form-submitted-no-balance"], ["/player/home", "13b-home-no-balance"]]) {
    await go(gone.page, path); asked.push(await gone.page.getByText(/shortlisted once your balance is paid/).count()); await capture(gone, join(out, name), { fullPage: true });
  }
  expect("AC9, #819 a submitted form with no video asks for no balance, on the page and on Home", submitted === 200 && asked.join() === "0,0", `HTTP ${submitted}, ${asked.join()}`);
  const request = await gone.context.request.post(`${gone.base}/api/player/privacy/deletion`, { data: {}, headers: { origin: gone.base } });
  expect("AC11 the mark is there before", request.ok() && marks().some(item => item.contact_id === contact(GONE)) && notices().some(item => item.href.endsWith(contact(GONE))));
  await go(admin.page, "/privacy-requests"); await admin.page.getByRole("button", { name: "Anonymise player" }).first().click();
  const done = admin.page.waitForResponse(response => /\/anonymise$/.test(response.url())); await admin.page.getByRole("dialog").getByRole("button", { name: "Anonymise player" }).click();
  const anonymised = (await done).status(); await settle(admin.page); await capture(admin, join(out, "14-anonymised"));
  expect("AC11 anonymising removes the mark and the notices with their name; another player's stay", anonymised === 200 && marks().map(item => item.contact_id).join() === contact(CHILD) && !notices().some(item => item.href.endsWith(contact(GONE))) && notices().length > 0, `HTTP ${anonymised}`);

  writeFileSync(join(out, "rows.json"), JSON.stringify({ firstMark: mark, guardianMark: child, notices: told1, reachedPlayerOrParent: { byMarks, byFunds, byFootage, byLast } }, null, 2));
  expect("AC3 the funds bring the player only the payment's own notice", byFunds.notices.join() === "payment_funds_received", JSON.stringify(byFunds));
} catch (error) {
  expect("the walk ran", false, String(error.message).split("\n").slice(0, 4).join(" "));
  for (const [index, session] of sessions.entries()) await capture(session, join(out, `failed-${index}`), { fullPage: true }).catch(() => undefined);
} finally { rmSync(FILE, { force: true }); rmSync(made, { recursive: true, force: true }); sql(CLEAN); for (const session of sessions) await session.close(); }
console.log(`Evidence: ${out} (server on port ${readState()?.port})`);
process.exit(results.every(Boolean) ? 0 : 1);
