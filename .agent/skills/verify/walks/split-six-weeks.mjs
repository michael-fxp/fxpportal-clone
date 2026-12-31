#!/usr/bin/env node
// A plain Split's second payment is due 6 weeks (42 days) after the first one (#908), on the local server: players at 390 px, staff at 1280 px.
//   FX_FAKE_RATES=on mise exec node@22.13.0 -- node .agent/skills/verify/scripts/launch.mjs --port 3194
//   mise exec node@22.13.0 -- node .agent/skills/verify/walks/split-six-weeks.mjs
// Local only. It saves one made-up `verify-908-*@example.test` Split registration and changes the dates of the split seed players by SQL, so run cleanup.mjs, then launch.mjs, before the next walk.
// Mail to @example.test is refused by the guard: this walk makes the letter and its email from the saved snapshot, and reads which reminder was claimed for which date (the tests check the words of the reminders).
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PORTAL, REPO, adminPassword, capture, evidenceDir, open, settle, signIn, stateDir } from "../scripts/lib.mjs";

const out = evidenceDir("split-six-weeks-908"), results = [];
const expect = (name, ok, detail = "") => { results.push(Boolean(ok)); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`); };
const query = text => JSON.parse(execFileSync(join(PORTAL, "node_modules/.bin/wrangler"), ["d1", "execute", "portal-db-local", "--local", "--json", "--command", text], { cwd: PORTAL, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })).flatMap(part => part.results ?? []);
/** The server and the other lane can hold the local database for a moment: try again. Every statement here can run twice. */
const sql = text => { for (let tries = 1; ; tries++) try { return query(text); } catch (error) { if (tries === 4) throw error; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500); } };
const now = new Date().toISOString(), day = days => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10), shown = iso => iso.split("-").reverse().join("/");
const RULE = "due within 6 weeks of your first payment", OLD = /after you approve your highlight video|7 days after the video is approved|28 days after/i, OLD_TERMS = "terms-of-service-2.0-2026-11-23", CLAUSE = "The second payment of a split is due within 6 weeks of your first payment. If your Acceptance Letter or your payment screen gives another date, that date applies.";
const words = async page => (await page.locator("body").evaluate(node => { const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT), parts = []; while (walk.nextNode()) { const at = walk.currentNode.parentElement; if (at?.checkVisibility() && !at.closest("script,style")) parts.push(walk.currentNode.data); } return parts.join(" "); })).replace(/\s+/g, " ");
const sessions = [];
const enter = async options => { const session = await open(options); sessions.push(session); session.page.setDefaultTimeout(20_000); return session; };
const go = async (session, path) => { await session.page.goto(path, { timeout: 60_000 }); await settle(session.page, 5_000).catch(() => undefined); return words(session.page); };
/** Opens `path`, checks its words and keeps a screenshot of the line. */
async function shows(session, name, path, has, shot, { not = [], at, old = false } = {}) {
  const text = await go(session, path), missing = has.filter(item => !text.includes(item)), extra = not.filter(item => text.includes(item));
  expect(name, !missing.length && !extra.length && (old || !OLD.test(text)) && (!at || await session.page.getByText(at).filter({ visible: true }).count() > 0), missing.length ? `missing: ${missing.join(" | ")}` : extra.length ? `not expected: ${extra.join(" | ")}` : has.join(" | "));
  if (at) await session.page.getByText(at).filter({ visible: true }).first().evaluate(node => node.scrollIntoView({ block: "center" })).catch(() => undefined);
  await capture(session, join(out, shot)); return text;
}
const plans = { waiting: "seed-sub-awaiting-payment-split", split: "seed-sub-funds-received-split", overdue: "seed-sub-overdue" };
/** A plain Split registered under #908 (`rule: "six"`) or with a letter from before it (`"video"`), its first payment received and recorded on `funds`, a stored date or none, the video approved at a time or not. */
const dates = (id, funds, { stored = null, approvedAt = null, rule = "six" } = {}) => sql(`UPDATE payment_plans SET first_funds_on = '${funds}', funds_received_at = '${funds}T09:00:00.000Z', split_due_date = ${stored ? `'${stored}'` : "NULL"}, second_reminder_7d_at = NULL, second_reminder_2d_at = NULL, second_reminder_due_at = NULL, overdue_flag_at = NULL WHERE submission_id = '${id}';
  INSERT INTO payment_plan_extras(submission_id, second_due_after_video, second_due_six_weeks, video_approved_at) VALUES ('${id}', 1, ${rule === "six" ? 1 : "NULL"}, ${approvedAt ? `'${approvedAt}'` : "NULL"}) ON CONFLICT(submission_id) DO UPDATE SET second_due_after_video = 1, second_due_six_weeks = excluded.second_due_six_weeks, second_due_pick_required = 0, video_approved_at = excluded.video_approved_at`);
const cron = async () => (await staff.context.request.post(`${staff.base}/api/payment-flow/cron`, { headers: { "x-fxp-cron": readFileSync(join(stateDir(), "cron.secret"), "utf8").trim() } })).status();
const claims = id => sql(`SELECT key FROM scheduled_sends WHERE key LIKE 'reminder:second%:${id}:%' OR key LIKE 'flag:overdue:${id}:%' ORDER BY key`).map(row => row.key);
const section = async (name, run) => { try { await run(); } catch (error) { expect(`${name} ran`, false, String(error.message).split("\n").slice(0, 3).join(" ")); await capture(name === "onboard" || name === "letter" ? closer : staff, join(out, `failed-${name}`), { fullPage: true }).catch(() => undefined); } };

const [closer, staff] = await Promise.all([enter({ width: 1280, as: "admin" }), enter({ width: 1280, as: "admin" })]);
let made;
const PLAN_COLUMNS = ["letter_snapshot_json", "country", "package", "windows", "offer_expires_on", "reference", "payment_option", "bt_price_minor", "standard_price_minor", "saving_minor", "split_first_minor", "split_second_minor", "split_due_date", "first_funds_on"].map(name => `p.${name}`).join(", ");
/** A new Split from the closer's form to the player's screens. */
const newSplit = async () => {
await section("onboard", async () => {
  const { page } = closer, email = `verify-908-${Date.now()}@example.test`;
  const radio = (group, name) => page.getByRole("radiogroup", { name: group }).getByRole("radio", { name, exact: true }).click();
  const pick = async (combobox, option) => { await page.getByRole("combobox", { name: combobox }).click(); await page.getByRole("option", { name: option }).first().click(); };
  await page.goto("/onboarding", { waitUntil: "networkidle" }); await page.getByRole("form", { name: "Player Onboarding" }).waitFor();
  await page.getByRole("button", { name: "Add player details" }).click();
  await page.getByRole("textbox", { name: "First name *" }).fill("Vera"); await page.getByRole("textbox", { name: "Last name *" }).fill("Verify");
  await page.getByRole("textbox", { name: "Player's email address *" }).fill(email); await page.getByRole("textbox", { name: "WhatsApp number *" }).fill("202 555 0147");
  await pick(/^Country \*/, "Ireland"); await page.getByRole("button", { name: /^Date of birth/ }).click();
  await page.getByRole("combobox", { name: "Choose the Year" }).selectOption("2001"); await page.getByRole("combobox", { name: "Choose the Month" }).selectOption("April"); await page.getByRole("button", { name: /April 9(th)?, 2001/ }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("button", { name: /Choose the countries/ }).click(); await page.getByRole("checkbox", { name: "Ireland EU" }).check(); await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "ST (Striker)" }).click(); await radio(/^Program/, "Two Window");
  await pick(/^Price/, /in full/); await page.getByRole("radio", { name: "Split", exact: true }).click();
  const note = page.getByText("The second payment is due within 6 weeks of the first payment."); await note.waitFor(); await note.scrollIntoViewIfNeeded();
  expect("AC4 the split option: the note under the price says 6 weeks", await note.count() === 1 && !OLD.test(await words(page))); await capture(closer, join(out, "ac04-onboard-player-split"));
  await radio(/permanent home address/, "Yes"); await pick(/^Currency/, "EUR"); await radio(/^Verbal commitment/, "Undecided");
  await radio(/^Window 1 \(/, "Early 2027 (Jan to Mar)"); await radio(/^Window 1 level/, "Semi Pro"); await radio(/^Current level/, "Semi Pro"); await radio(/^The move/, "Move abroad for the first time");
  await page.getByRole("checkbox", { name: "Get regular men's minutes", exact: true }).check(); await page.getByRole("checkbox", { name: "Nordics", exact: true }).check();
  await page.getByRole("button", { name: "Edit copy & route" }).click(); const letter = page.getByRole("dialog"); await pick(/^Route/, /\S/); await page.waitForTimeout(1500);
  const study = letter.getByRole("combobox", { name: /^Case study/ }); if (/Choose a case study/.test(await study.innerText())) { await study.click(); await page.getByRole("option").last().click(); }
  await letter.getByRole("button", { name: "Save changes" }).click();
  const saved = page.waitForResponse(res => /\/api\/onboarding$/.test(res.url()) && res.request().method() === "POST", { timeout: 90_000 });
  await page.getByRole("button", { name: "Save registration" }).click(); const status = (await saved).status(); await page.waitForURL(url => !url.pathname.endsWith("/onboarding"), { timeout: 60_000 });
  made = sql(`SELECT s.id, s.player_account_id AS account, p.payment_option, p.split_due_date, p.first_funds_on, p.letter_snapshot_json AS snapshot, e.second_due_six_weeks AS six FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id JOIN payment_plan_extras e ON e.submission_id = s.id WHERE s.player_email = '${email}'`)[0];
  expect("the new registration is a Split under the 6-week rule, with no stored date and no first payment", status < 300 && made?.payment_option === "split" && made.six === 1 && !made.split_due_date && !made.first_funds_on, `HTTP ${status}, ${made?.id}`);
});
if (made) await section("letter", async () => {
  await shows(closer, "AC5 the registration page: the second amount and the 6-week rule", `/approvals/${made.id}`, [RULE], "ac05-registration-new-split", { at: RULE });
  // The guard refuses mail to @example.test, so no PDF is stored: both are made here from this registration's saved snapshot, with the app's own builders.
  const planFile = join(out, "new-split-plan.json"); writeFileSync(planFile, JSON.stringify(sql(`SELECT ${PLAN_COLUMNS}, e.second_due_pick_required, CASE WHEN e.second_due_six_weeks = 1 THEN 'six_weeks' WHEN e.second_due_after_video = 1 THEN 'video' ELSE 'older' END AS second_due_rule FROM payment_plans p LEFT JOIN payment_plan_extras e ON e.submission_id = p.submission_id WHERE p.submission_id = '${made.id}'`)[0]));
  execFileSync(join(PORTAL, "node_modules/.bin/tsx"), [join(REPO, ".agent/skills/verify/scripts/render-letter.mts"), planFile, out], { cwd: PORTAL });
  const pdf = join(out, "letter.pdf"), text = execFileSync("pdftotext", ["-layout", pdf, "-"], { encoding: "utf8" }).replace(/\s+/g, " "), mail = readFileSync(join(out, "letter-email.txt"), "utf8");
  expect("AC1 the Acceptance Letter PDF says it", text.includes(RULE) && !OLD.test(text), text.match(/.{40}due within 6 weeks of your first payment/)?.[0]);
  expect("AC3 the letter email's Second payment row says it", new RegExp(`Second payment.{0,20}${RULE}`, "s").test(mail) && !OLD.test(mail), mail.match(/Second payment.{0,80}/s)?.[0].replace(/\s+/g, " "));
  execFileSync("pdftoppm", ["-r", "110", "-png", pdf, join(out, "ac01-letter")]);
  const inbox = await enter({ width: 1280 }); await inbox.page.setContent(readFileSync(join(out, "letter-email.html"), "utf8")); await inbox.page.getByText(RULE).first().scrollIntoViewIfNeeded(); await capture(inbox, join(out, "ac03-letter-email"));
  // The new player's own screens: the account gets the seed admin's password.
  sql(`UPDATE account SET status = 'active', emailVerified = 1, password_reset_required = 0, must_change_password = 0 WHERE id = '${made.account}'; DELETE FROM credential WHERE userId = '${made.account}';
    INSERT INTO credential(id, accountId, providerId, userId, password) SELECT 'verify908-${made.account}','${made.account}','credential','${made.account}', password FROM credential WHERE userId = (SELECT id FROM account WHERE email = 'verify-admin@example.test') AND providerId = 'credential'`);
  const player = await enter({ width: 390 }); await signIn(player.context, player.base, { email: sql(`SELECT email FROM account WHERE id = '${made.account}'`)[0].email, password: adminPassword() });
  await shows(player, "AC2 the new player's payment screen (Secure my spot)", "/player/home?step=onboarding", [RULE], "ac02-payment-screen-new-split", { at: RULE });
  const version = (await go(player, "/terms")).match(/Version (terms-of-service-\S+)/)?.[1];
  await shows(player, "AC12 the Payment clause", "/terms", [CLAUSE], "ac12-terms-payment-clause", { at: CLAUSE });
  await go(player, "/terms"); await capture(player, join(out, "ac13-terms-version"));
  expect("AC13 the Terms page has a new version", version && version !== OLD_TERMS, version);
  await shows(player, "AC15 a letter issued now: the new Terms version", "/player/agreement", [`Version ${version}`], "ac15-agreement-new-letter", { not: [OLD_TERMS] });
});
};
/** The dates, reminders and pages of the seed players. */
const seeded = async () => {
await section("dates", async () => {
  const who = { width: 390, as: "player:funds_received_split" }, player = await enter(who), page = `/approvals/${plans.split}`;
  dates(plans.split, "2026-12-01"); await go(player, "/player/home");
  await shows(player, "AC7 AC9 first payment 1 Dec 2026, video not approved: the payment screen", "/player/home?step=onboarding", ["12/01/2027"], "ac09-payment-screen-before-approval", { at: "12/01/2027" });
  await shows(staff, "AC7 AC10 the same on the registration page", page, ["January 12, 2027"], "ac10-registration-before-approval", { at: "January 12, 2027" });
  dates(plans.split, "2026-12-01", { approvedAt: "2026-12-10T10:00:00.000Z" });
  await shows(player, "AC8 AC9 video approved 10 Dec 2026: the payment screen", "/player/home?step=onboarding", ["12/01/2027"], "ac08-payment-screen-after-approval", { not: ["17/12/2026"], at: "12/01/2027" });
  await shows(staff, "AC8 AC10 the same on the registration page", page, ["January 12, 2027"], "ac08-registration-after-approval", { not: ["December 17, 2026"], at: "January 12, 2027" });
  dates(plans.split, "2026-12-01", { stored: "2027-02-10", approvedAt: "2026-12-10T10:00:00.000Z" });
  await shows(player, "AC11 a stored date wins on the payment screen", "/player/home?step=onboarding", ["10/02/2027"], "ac11-payment-screen-stored-date", { not: ["12/01/2027"], at: "10/02/2027" });
  await shows(staff, "AC11 a stored date wins on the registration page", page, ["February 10, 2027"], "ac11-registration-stored-date", { not: ["January 12, 2027"], at: "February 10, 2027" });
  dates(plans.split, "2026-12-01", { rule: "video" });
  await shows(staff, "a letter from before #908 keeps its rule on the registration page", page, ["7 days after the video is approved"], "old-letter-registration", { not: ["January 12, 2027"], at: "7 days after the video is approved", old: true });
  sql(`UPDATE payment_plans SET terms_version = '${OLD_TERMS}', terms_accepted_at = '2026-12-01T09:00:00.000Z' WHERE submission_id = '${plans.split}'`);
  await shows(player, "AC14 the version accepted before stays", "/player/agreement", [`(version ${OLD_TERMS})`], "ac14-agreement-old-acceptance");
});
await section("reminders", async () => {
  const id = plans.split, run = async (name, funds, options, want) => { sql(`DELETE FROM scheduled_sends WHERE key LIKE '%${id}:%'`); dates(id, funds, options); const status = await cron(), got = claims(id); expect(name, status === 200 && JSON.stringify(got) === JSON.stringify(want), got.join(", ") || "nothing claimed"); };
  await run("AC16 7 days before the due date: the 7-day reminder, for that date", day(-35), {}, [`reminder:second_7d:${id}:${day(7)}`]);
  await run("AC16 1 day before: the 1-day reminder, for that date", day(-41), {}, [`reminder:second_1d:${id}:${day(1)}`]);
  for (const ago of [3, 6, 9]) await run(`AC17 the video approved ${ago} days ago, 20 days to the due date: no reminder`, day(-22), { approvedAt: `${day(-ago)}T00:30:00.000Z` }, []);
  await run("AC11 a stored date gives the reminder its date, not the 6 weeks", day(-20), { stored: day(7) }, [`reminder:second_7d:${id}:${day(7)}`]);
  await run("AC18 1 day after the due date: overdue", day(-43), {}, [`flag:overdue:${id}:2:${day(-1)}`]);
  const mail = sql(`SELECT kind, detail_json AS detail FROM plan_events WHERE submission_id = '${id}' AND detail_json LIKE '%second_payment_overdue%'`), flag = sql(`SELECT kind FROM admin_flags WHERE submission_id = '${id}' AND kind = 'second_payment_overdue' AND resolved_at IS NULL`);
  expect("AC18 the overdue email is asked for (the local guard skips it) and the team flag is up", mail.some(row => /^email_/.test(row.kind)) && flag.length === 1, mail.map(row => row.kind).join(", "));
  await shows(staff, "AC18 the registration page has the flag", `/approvals/${id}`, ["Second payment overdue"], "ac18-registration-overdue", { at: "Second payment overdue" });
});
await section("tasks", async () => {
  const id = plans.waiting, first = sql(`SELECT split_first_minor AS minor FROM payment_plans WHERE submission_id = '${id}'`)[0].minor, settled = `${day(-4)}T09:00:00.000Z`;
  sql(`INSERT INTO airwallex_deposits(deposit_id, event_id, state, amount_minor, currency, settled_at, submission_id, seq, task_id, received_at, updated_at) VALUES ('verify-908-gbp', 'verify-908-event', 'task', 107500, 'GBP', '${settled}', '${id}', 1, 'verify-908-convert', '${now}', '${now}') ON CONFLICT DO NOTHING;
    INSERT INTO payment_tasks(id, kind, submission_id, seq, deposit_id, currency, amount_minor, due_minor, status, created_at) VALUES ('verify-908-convert', 'convert', '${id}', 1, 'verify-908-gbp', 'GBP', 107500, ${first}, 'open', '${now}') ON CONFLICT DO NOTHING`);
  await go(staff, "/payment-tasks");
  const form = staff.page.getByRole("form", { name: "Enter the EUR amount" }).first(); await form.getByRole("textbox").fill((first / 100).toFixed(2)); await capture(staff, join(out, "ac07-convert-task"));
  const [saved] = await Promise.all([staff.page.waitForResponse(/\/api\/payment-tasks\//), form.getByRole("button", { name: "Record EUR amount" }).click()]);
  expect("AC7 the convert task is saved and the first payment accepted", saved.ok() && /accepted as paid in full/.test((await saved.json()).message)); await capture(staff, join(out, "ac07-convert-task-done"));
  const plan = sql(`SELECT first_funds_on AS funds FROM payment_plans WHERE submission_id = '${id}'`)[0], due = new Date(`${day(38)}T00:00:00Z`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
  expect("AC7 a deposit settled 4 days ago and converted by hand today counts from the day it settled", plan.funds === day(-4), plan.funds);
  await shows(staff, "AC7 the registration page has 6 weeks from that day", `/approvals/${id}`, [due], "ac07-registration-converted", { at: due });
  dates(plans.split, day(-60), { rule: "video", approvedAt: `${day(-35)}T09:00:00.000Z` });
  sql(`INSERT INTO payment_tasks(id, kind, submission_id, seq, due_minor, status, created_at) VALUES ('verify-908-call', 'call_payer', '${plans.split}', 2, 100000, 'open', '${now}') ON CONFLICT DO NOTHING`);
  const status = await cron(), call = sql("SELECT status, outcome FROM payment_tasks WHERE id = 'verify-908-call'")[0], flag = sql(`SELECT details_json AS details FROM admin_flags WHERE submission_id = '${plans.split}' AND kind = 'payment_28_days_overdue' AND resolved_at IS NULL`);
  expect("AC17 28 days overdue: an old plan's open Call the payer task joins the flag", status === 200 && call.outcome === "flagged" && flag.length === 1 && flag[0].details.includes("Call the payer"), `${call.status}, ${call.outcome}, ${flag[0]?.details}`);
  await shows(staff, "AC17 the registration page has that flag", `/approvals/${plans.split}`, ["Call the payer"], "ac17-registration-28-days", { at: /Call the payer/, old: true });
});
await section("custom", async () => {
  const id = plans.overdue, schedule = sql("SELECT split_first_minor AS first, split_second_minor AS second FROM payment_plans WHERE submission_id = 'seed-sub-overdue'")[0];
  dates(id, day(-10)); sql(`UPDATE payment_plan_extras SET second_due_after_video = 0 WHERE submission_id = '${id}'; UPDATE payment_plans SET split_due_date = '2027-03-01', schedule_json = '${JSON.stringify([{ amountMinor: schedule.first, dueOn: day(-10) }, { amountMinor: 50000, dueOn: "2027-03-01" }, { amountMinor: schedule.second - 50000, dueOn: "2027-04-01" }])}' WHERE submission_id = '${id}'`);
  await shows(staff, "AC20 a Custom instalment plan keeps its own dates", `/approvals/${id}`, ["March 1, 2027", "April 1, 2027"], "ac20-registration-custom-plan", { not: [RULE], at: "April 1, 2027" });
});
await section("manual", async () => {
  await shows(staff, "AC19 the manual's Onboard Player section", "/manual/onboarding", ["due within 6 weeks of the first payment"], "ac19-manual", { not: ["7 days after", "every 3 days"], at: /due within 6 weeks of the first payment/ });
});
};
await Promise.all([newSplit(), seeded()]);
await Promise.all(sessions.map(session => session.close()));
console.log(`Evidence: ${out}`);
process.exit(results.every(Boolean) ? 0 : 1);
