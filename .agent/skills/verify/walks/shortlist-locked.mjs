#!/usr/bin/env node
// The Shortlist form stays locked until the player is paid in full (#897), on the local server: players at 390 px (a Split player's locked screens at 1280 px and with the light setting too), staff at 1280 px.
//   mise exec node@22.13.0 -- node .agent/skills/verify/scripts/launch.mjs --port 3197
//   mise exec node@22.13.0 -- node .agent/skills/verify/walks/shortlist-locked.mjs
// Local only. The last payments are confirmed with the staff plan page's own calls. By SQL it turns shortlist_v1 on, gives five seed players a video (and one a Custom plan, one a draft, one a form sent while owing) and adds
// old-flow and migrated players (prefix verify897). It starts only on fresh seed players and deletes its own rows; the seed players' payments stay changed, so run cleanup.mjs, then launch.mjs, before the next walk.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { PORTAL, adminPassword, capture, evidenceDir, open, settle, signIn } from "../scripts/lib.mjs";

const out = evidenceDir("shortlist-locked-897"), results = [];
const expect = (name, ok, detail = "") => { results.push(Boolean(ok)); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`); };
const sql = text => JSON.parse(execFileSync(join(PORTAL, "node_modules/.bin/wrangler"), ["d1", "execute", "portal-db-local", "--local", "--json", "--command", text], { cwd: PORTAL, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })).flatMap(part => part.results ?? []);
const now = new Date().toISOString(), today = now.slice(0, 10), later = days => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const HOME = "/player/home", STEP = "/player/home?step=video", FORM = "/player/shortlist", LINE = "The Shortlist form opens once your payment is complete.", FIRST = "Send your footage first", CHECKING = "We are checking your payment";
const LINK = "https://www.youtube.com/watch?v=eeeeeeeeeee", SECOND = /\/player\/home\?step=onboarding#second-payment$/;
const ANSWERS = { freeAgent: true, currentClub: "", contractExpiry: "", passports: ["IT"], noVisa: true, visasHeld: "", visaExpiry: "", positions: ["ST"], availableDate: "2027-01-15", countryPreferences: ["ES"], videoHighlight: LINK, fullMatch: "", transfermarkt: "" };
const quoted = value => value === null ? "NULL" : `'${String(value).replaceAll("'", "''")}'`;
const insert = (table, row) => `INSERT INTO ${table}(${Object.keys(row).join(", ")}) VALUES (${Object.values(row).map(quoted).join(", ")})`;

// `split` owes the second half; `upfront` sent the proof of the full price; `custom` gets a plan of three payments; `proof` has the second proof waiting; `paid` is paid in full.
const seed = state => ({ as: `player:${state}`, account: `seed-pay-${state}`, contact: `skipped-seed-${state.replaceAll("_", "-")}`, plan: `seed-sub-${state.replaceAll("_", "-")}` });
const split = seed("funds_received_split"), upfront = seed("proof_uploaded"), custom = seed("overdue"), proof = seed("second_proof_uploaded"), paid = seed("funds_received"), SEEDS = [split, upfront, custom, proof, paid];
const own = name => ({ id: `verify897${name}`, account: `verify897${name}`, contact: `verify897${name}` });
const CONTACTS = `(${SEEDS.map(who => quoted(who.contact)).join(",")})`, mine = column => `(${column} IN ${CONTACTS} OR ${column} LIKE 'verify897%')`;
const MADE = {
  notifications: `kind = 'shortlist_submitted' AND (${SEEDS.map(who => `instr(href, '${who.contact}') > 0`).join(" OR ")} OR instr(href, 'verify897') > 0)`,
  player_video_youtube: "video_id LIKE 'verify897%'", player_video_files: "video_id LIKE 'verify897%'", player_video_events: "video_id LIKE 'verify897%'", player_videos: mine("ghl_contact_id"), player_few_clips: "account_id LIKE 'verify897%'",
  shortlist_form_events: mine("contact_id"), shortlist_forms: mine("contact_id"), shortlist_drafts: mine("contact_id"), shortlist_payment_checks: "account_id LIKE 'verify897%'",
};
const OWN = { plan_events: "submission_id LIKE 'verify897%'", payments: "submission_id LIKE 'verify897%'", balance_settle_dates: "submission_id LIKE 'verify897%'", player_account_contacts: "account_id LIKE 'verify897%'", player_contacts: "contact_id LIKE 'verify897%'", onboarding_submissions: "id LIKE 'verify897%'",
  session: "userId LIKE 'verify897%'", credential: "userId LIKE 'verify897%'", account: "id LIKE 'verify897%'", ghl_fields: "id = 'verify897-video'" };
const found = Object.entries(MADE).filter(([table, where]) => sql(`SELECT 1 AS found FROM ${table} WHERE ${where} LIMIT 1`).length).map(([table]) => table);
const fresh = sql(`SELECT 1 AS paid FROM payment_plan_extras WHERE club_outreach_started_at IS NOT NULL AND submission_id IN (${SEEDS.filter(who => who !== paid).map(who => quoted(who.plan)).join(",")})`).length === 0;
if (found.length || !fresh) throw new Error(`The seed players are not fresh${found.length ? ` (rows in ${found.join(", ")})` : ""}. Nothing was changed. Run cleanup.mjs, then launch.mjs. Rows that stay are not this walk's: look at them before you remove them.`);
const setting = sql("SELECT value FROM portal_settings WHERE key = 'shortlist_v1'")[0]?.value;
const turn = value => sql(value === undefined ? "DELETE FROM portal_settings WHERE key = 'shortlist_v1'" : `INSERT INTO portal_settings(key, value, updated_at) VALUES ('shortlist_v1','${value}','${now}') ON CONFLICT(key) DO UPDATE SET value = excluded.value`);

const video = (contact, status) => [insert("player_videos", { id: `verify897-${contact}`, ghl_contact_id: contact, player_name: "Verify Player", status, on_screen_label: "Header goal", created_at: now, updated_at: now }),
  ...status === "admin_review" ? [] : [insert("player_video_files", { id: `verify897-${contact}-f`, video_id: `verify897-${contact}`, kind: "final", url: "https://example.com/seed/final.mp4", created_at: now })]].join("; ");
const login = (who, name = "Verify Player") => `${insert("account", { id: who.id, name, email: `${who.id}@example.test`, role: "player", status: "active", emailVerified: 1, password_reset_required: 0, must_change_password: 0 })};
  INSERT INTO credential(id, accountId, providerId, userId, password) SELECT '${who.id}','${who.id}','credential','${who.id}', password FROM credential WHERE userId = (SELECT id FROM account WHERE email = 'verify-admin@example.test') AND providerId = 'credential'`;
const contact = (who, { status = "active", balance, migrated = false } = {}) => insert("player_contacts", { contact_id: who.id, first_name: "Verify", last_name: "Player", email: `${who.id}@example.test`, status, added_by: "sync", created_at: now, updated_at: now, contact_copied_at: now, migrated_live_at: migrated ? now : null,
  list_json: JSON.stringify({ name: "Verify Player", email: `${who.id}@example.test`, ...(balance ? { balance } : {}) }), contact_json: JSON.stringify({ id: who.id, firstName: "Verify", lastName: "Player", email: `${who.id}@example.test`, custom: {} }) });
/** An old-flow player; `verified`: how much of a 1,200.00 price is in the ledger (none: no price on record). */
const older = (who, verified) => {
  const entry = (name, type, amount, debit, credit, related) => ["debit", "credit"].map(side => insert("payments", { id: `${who.id}-${name}-${side}`, entry_id: `${who.id}-${name}`, side, account: side === "debit" ? debit : credit, amount_minor: amount, currency: "USD",
    submission_id: who.id, ghl_contact_id: who.id, entry_type: type, related_entry_id: related ?? null, paid_on: type === "price" ? null : today, note: null, actor_user_id: "verify-admin", entry_key: null, created_at: now }));
  return [login(who), contact(who), insert("onboarding_submissions", { id: who.id, created_at: now, submitted_at: now, updated_at: now, player_email: `${who.id}@example.test`, ghl_contact_id: who.id, answers_json: "{}", files_json: "[]", status: "approved", submitted_by_email: "seed", player_account_id: who.id }),
    ...(verified ? [...entry("price", "price", 120000, "receivable", "sales"), ...entry("pay", "payment_reported", verified, "unverified_receipts", "receivable"), ...entry("ver", "payment_verified", verified, "bank", "unverified_receipts", `${who.id}-pay`)] : [])].join("; ");
};
/** A migrated player with the balance GHL holds: 2,000.00, of which `paidMinor` is paid, due on a day next year. */
const migrated = (who, paidMinor, status = "active") => [login(who), contact(who, { status, migrated: true, balance: { totalMinor: 200000, paidMinor, dueOn: "2027-02-10" } }), insert("player_account_contacts", { account_id: who.id, contact_id: who.id, created_by: "verify897" })].join("; ");
const stored = (who, more) => insert("shortlist_forms", { contact_id: who.contact, account_id: who.account, answers_json: JSON.stringify({ ...ANSWERS, currentClub: "Free agent" }), updated_at: now, updated_by: who.account, ...more });

const sessions = []; let staff; // One admin for every group; only one of them at a time uses the page.
const go = async (page, path) => { await page.goto(path, { timeout: 60_000 }); await settle(page); };
const as = async (who, options = {}) => {
  const session = await open({ width: 390, ...(who.as ? { as: who.as } : {}), ...options }); sessions.push(session); session.page.setDefaultTimeout(20_000);
  session.page.setDefaultNavigationTimeout(3_000); // The footage form never goes quiet on the network: `settle` waits 3 s at most; page loads have their own limit.
  if (!who.as) await signIn(session.context, session.base, { email: `${who.id}@example.test`, password: adminPassword() });
  if (who.as !== "admin") await go(session.page, HOME); // "You're in" shows once, on the first Home after the funds.
  return session;
};
/** The page's text as written: `innerText` would give the headings in the capitals their style shows. */
const words = async page => (await page.locator("body").evaluate(node => { const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT), parts = []; while (walk.nextNode()) { const at = walk.currentNode.parentElement; if (at?.checkVisibility() && !at.closest("script,style")) parts.push(walk.currentNode.data); } return parts.join(" "); })).replace(/\s+/g, " ");
const noForm = async page => await page.locator(`a[href="${FORM}"]`).count() === 0 && await page.getByRole("button", { name: /^(Submit|Edit answers|Save changes)$/ }).count() === 0 && await page.getByLabel(/^Video highlight/).count() === 0;
/** The locked card on Home, the video step and the form's own page: the line, `has` and no way into the form. `pays`: how many pay buttons each has. */
async function locked(session, label, shot, { has = [], hasNot = [], pays = 0, paths = [HOME, STEP, FORM] }) {
  for (const path of paths) {
    await go(session.page, path);
    const name = { [HOME]: "Home", [STEP]: "video step", [FORM]: "page" }[path], line = session.page.getByText(LINE); await line.first().waitFor().catch(() => undefined);
    const text = await words(session.page), buttons = await session.page.getByRole("button", { name: /^Pay / }).count() + await session.page.getByRole("link", { name: /^Pay / }).count();
    expect(`${label}, ${name}: the locked card and what is left, no way into the form`, await line.count() === 1 && text.includes("Shortlist form") && has.every(item => text.includes(item)) && !hasNot.some(item => text.includes(item)) && await noForm(session.page), has.join(" | "));
    if (path !== HOME || pays) expect(`${label}, ${name}: ${pays} pay button${pays === 1 ? "" : "s"}`, buttons === pays, `${buttons}`);
    expect(`${label}, ${name}: nothing is wider than the screen`, await session.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await line.first().scrollIntoViewIfNeeded().catch(() => undefined); await capture(session, join(out, `${shot}-${name.replace(" ", "-").toLowerCase()}`));
  }
}
const api = async (session, method, path, data) => { const response = await session.context.request.fetch(`${session.base}${path}`, { method, headers: { origin: session.base }, ...(data ? { data } : {}) }); return { status: response.status(), body: await response.json().catch(() => ({})) }; };
/** A staff button on the plan page (the admin is the funds reviewer). */
const plan = async (staff, who, body) => { const { status } = await api(staff, "POST", `/api/approvals/${who.plan}/plan`, body); if (status !== 200) throw new Error(`${who.plan} ${body.action}: HTTP ${status}`); };
const money = (seq, amount) => ({ action: "record_payment", seq, method: "bank_transfer", amount, receivedOn: today });
/** Approves the video with its button. The page may leave at once, so it keeps the answer it got in its session storage. */
const approve = async page => {
  await go(page, STEP);
  await page.evaluate(() => { const real = window.fetch; window.fetch = async (...call) => { const response = await real(...call); if (String(call[0]).endsWith("/video/decision")) sessionStorage.setItem("verify897", await response.clone().text()); return response; }; });
  await page.getByRole("button", { name: "Approve video" }).click();
  for (let tries = 0; tries < 100; tries++) { const answer = await page.evaluate(() => sessionStorage.getItem("verify897")).catch(() => null); if (answer) return JSON.parse(answer); await new Promise(done => setTimeout(done, 200)); }
  throw new Error("Approve video got no answer");
};
/** The approved video, drawn after the answer: a page that leaves for another screen never shows it. */
const approved = async page => { await page.getByText("You approved this video.").waitFor(); await page.waitForTimeout(1_000); await settle(page); await page.getByText(LINE).scrollIntoViewIfNeeded(); };
const rowsOf = who => sql(`SELECT (SELECT COUNT(*) FROM shortlist_forms WHERE contact_id = '${who.contact}') + (SELECT COUNT(*) FROM shortlist_drafts WHERE contact_id = '${who.contact}') + (SELECT COUNT(*) FROM shortlist_form_events WHERE contact_id = '${who.contact}') + (SELECT COUNT(*) FROM notifications WHERE kind = 'shortlist_submitted' AND instr(href, '${who.contact}') > 0) AS n`)[0].n;
const notices = who => sql(`SELECT a.role FROM notifications n JOIN account a ON a.id = n.account_id WHERE n.kind = 'shortlist_submitted' AND instr(n.href, '${who.contact}') > 0`);
/** The card on Home opens the form, by a click. */
const opens = async (session, label, shot, button = "Open Shortlist form") => {
  await go(session.page, HOME); await session.page.getByRole("link", { name: button, exact: true }).first().click(); await session.page.waitForURL(/\/player\/shortlist$/, { timeout: 60_000 }); await settle(session.page);
  expect(`${label}: "${button}" opens the form`, !(await words(session.page)).includes(LINE) && await session.page.getByRole("button", { name: /^(Submit|Edit answers)$/ }).count() === 1); await capture(session, join(out, shot));
};
/** Fills in the form in the browser and submits it. */
async function submit(page, filled = false) {
  if (!filled) {
    const tick = async name => { const box = page.getByRole("checkbox", { name }); if (!await box.isChecked()) await box.click(); };
    const pick = async (id, country) => { await page.locator(id).click(); await page.locator(`${id}-menu`).getByRole("searchbox").fill(country); await page.locator(`${id}-menu`).getByText(country, { exact: true }).click(); await page.keyboard.press("Escape"); };
    await tick("I'm a free agent"); await pick("#shortlist-passports", "Italy"); await tick("I don't hold a visa"); await page.getByRole("button", { name: "ST (Striker)" }).click();
    await page.getByRole("button", { name: /^Available date/ }).click(); await page.getByRole("dialog").getByRole("button", { name: /15th/ }).first().click(); await pick("#shortlist-countries", "Spain");
  }
  const answer = page.waitForResponse(response => response.url().endsWith("/api/player/shortlist") && response.request().method() === "PUT");
  await page.getByRole("button", { name: "Submit", exact: true }).click(); const status = (await answer).status(); await page.getByRole("button", { name: "Edit answers" }).waitFor(); return status;
}
const refused = async (session, who, label) => {
  const before = rowsOf(who), get = await api(session, "GET", "/api/player/shortlist"), put = await api(session, "PUT", "/api/player/shortlist", { ...ANSWERS, formKey: "none" }), draft = await api(session, "PUT", "/api/player/shortlist/draft", { formKey: "none", writer: "walk", seq: 1, answers: ANSWERS });
  expect(`${label}: GET is not open and has the balance; both saves are refused and store and tell nothing`, get.body.open === false && !!get.body.balance && [put, draft].every(item => item.status === 409 && item.body.error === LINE) && rowsOf(who) === before, `${get.status}, ${put.status}, ${draft.status}`);
};

const splitPlayer = async () => {
  const [session, desk, light] = await Promise.all([as(split), as(split, { width: 1280 }), as(split, { theme: "light" })]), { page } = session;
  await go(page, FORM); expect("AC6 an owing player with no footage is asked for it, not for the payment", await page.getByText(FIRST).count() === 1 && !(await words(page)).includes(LINE)); await capture(session, join(out, "01-owing-no-footage"));
  // First payment today and no stored date: the second half is due in 6 weeks (#908), so the payment step does not show its card yet.
  sql(`${video(split.contact, "player_review")}; INSERT INTO payment_plan_extras(submission_id, second_due_after_video) VALUES ('${split.plan}', 1) ON CONFLICT(submission_id) DO UPDATE SET second_due_after_video = 1; UPDATE payment_plans SET split_due_date = NULL, first_funds_on = '${today}' WHERE submission_id = '${split.plan}'`);
  const owes = { has: ["€1,250 left to pay"], pays: 1 };
  await Promise.all([locked(session, "AC1 AC2 AC22 Split", "02-split", owes), locked(desk, "AC1 AC2 at 1280 px", "03-split-1280", owes), locked(light, "AC1 AC2 with the light setting", "04-split-light", owes)]);
  await refused(session, split, "AC3 AC18 Split");
  sql(`INSERT INTO payment_plan_extras(submission_id, profile_live_at) VALUES ('${split.plan}','${now}') ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at`);
  await locked(session, "AC1 AC22 the live Home", "05-split-live", { ...owes, paths: [HOME] });
  const secondCard = page.locator("#second-payment"); await go(page, "/player/home?step=onboarding"); const hidden = await secondCard.count() === 0;
  await go(page, FORM); await page.getByRole("button", { name: "Pay now", exact: true }).click(); await page.waitForURL(SECOND, { timeout: 60_000 }); await secondCard.waitFor(); await settle(page);
  expect("AC22 Pay now, before the video is approved, opens the second payment, which the payment step hid", hidden && /1,250/.test(await secondCard.innerText())); await capture(session, join(out, "06-pay-now"));
  const answer = await approve(page); await page.waitForURL(SECOND, { timeout: 60_000 }); await settle(page);
  expect("AC11 approving the video opens the second payment, not the form", answer.payment === true && !answer.form && await secondCard.count() === 1, new URL(page.url()).search); await capture(session, join(out, "07-approved-owing"));

  // The same player as one who sent the form before this rule.
  // A save on an approved video keeps that video's link too.
  sql(`${stored(split, { submitted_at: now })}; ${insert("player_video_youtube", { video_id: `verify897-${split.contact}`, url: LINK, set_at: now, set_by: split.account })}`); const before = JSON.stringify(sql(`SELECT * FROM shortlist_forms WHERE contact_id = '${split.contact}'`));
  await locked(session, "AC12 sent while owing", "08-sent-while-owing", { has: ["€1,250 left to pay"], pays: 1 }); await refused(session, split, "AC12 sent while owing");
  expect("AC12 the stored answers and the date are as they were", JSON.stringify(sql(`SELECT * FROM shortlist_forms WHERE contact_id = '${split.contact}'`)) === before);
  const card = staff.page.locator("#shortlist"); await go(staff.page, `/players/${split.contact}?open=shortlist#shortlist`); await card.waitFor();
  expect("AC17 Player Detail shows the form as submitted, with the balance as the reason", /Not shortlisted: balance outstanding/.test(await card.innerText()) && /Submitted/.test(await card.innerText())); await card.scrollIntoViewIfNeeded(); await capture(staff, join(out, "09-player-detail-owing"));
  await card.getByRole("button", { name: "Edit answers" }).click(); const dialog = staff.page.getByRole("dialog"); await dialog.getByLabel(/^Full match/i).fill("https://example.com/match");
  const saved = staff.page.waitForResponse(response => /\/api\/players\/[^/]+\/shortlist$/.test(response.url()) && response.request().method() === "PUT"); await dialog.getByRole("button", { name: /^Save/ }).click();
  expect("AC17 an admin's Edit answers saves while the player owes", (await saved).status() === 200 && sql(`SELECT json_extract(answers_json, '$.fullMatch') AS link FROM shortlist_forms WHERE contact_id = '${split.contact}'`)[0].link === "https://example.com/match"); await settle(staff.page);
  await plan(staff, split, money(2, "1250"));
  await go(page, HOME); expect('AC13 with the last payment the card says "Submitted"', /Submitted/.test(await words(page)) && !(await words(page)).includes(LINE)); await capture(session, join(out, "10-paid-home"));
  await opens(session, "AC13", "11-paid-form", "View Shortlist form"); expect("AC13 with their answers", /Italy/.test(await words(page)) && /Spain/.test(await words(page)));
  await staff.page.reload({ timeout: 60_000 }); await settle(staff.page); await card.waitFor(); const text = await card.innerText();
  expect("AC13 Player Detail says Shortlisted, with no new submit", /Shortlisted/.test(text) && !/Not shortlisted/.test(text) && sql(`SELECT submitted_at FROM shortlist_forms WHERE contact_id = '${split.contact}'`)[0].submitted_at === now); await card.scrollIntoViewIfNeeded(); await capture(staff, join(out, "12-player-detail-paid"));
};
const upfrontPlayer = async () => {
  sql(video(upfront.contact, "admin_review")); const session = await as(upfront);
  await locked(session, "AC5 paid upfront, funds not confirmed", "13-upfront", { has: [CHECKING], hasNot: ["left to pay", "Pay now"] }); await refused(session, upfront, "AC5 paid upfront");
  await plan(staff, upfront, money(1, "2500")); await plan(staff, upfront, { action: "funds_received" });
  await go(session.page, HOME); await opens(session, "AC5 after Funds received", "14-upfront-open");
  const status = await submit(session.page), admins = sql("SELECT id FROM account WHERE role = 'admin' AND status = 'active'").length, told = notices(upfront);
  expect("AC18 a paid player's first submit: one notice for each active admin", status === 200 && told.length === admins && told.every(item => item.role === "admin"), `HTTP ${status}, ${told.length} of ${admins}`);
};
const customPlan = async () => {
  const schedule = [125000, 75000, 50000].map((amountMinor, index) => ({ amountMinor, dueOn: later(index * 60 - 30) }));
  sql(`UPDATE payment_plans SET split_custom = 1, split_approved_at = activated_at, schedule_json = '${JSON.stringify(schedule)}', next_due_minor = 75000, split_due_date = '${schedule[1].dueOn}' WHERE submission_id = '${custom.plan}'; ${video(custom.contact, "player_review")}`);
  const session = await as(custom);
  const answer = await approve(session.page); await approved(session.page);
  expect("AC23 a plan of three payments: approving the video stays on the video step, with the locked card", !answer.form && !answer.payment && /step=video/.test(session.page.url()) && (await words(session.page)).includes(LINE)); await capture(session, join(out, "15-custom-approved"));
  await plan(staff, custom, money(2, "750")); await locked(session, "AC7 two of three payments confirmed", "16-custom", { has: ["€500 left to pay"], paths: [STEP, FORM] });
  await plan(staff, custom, money(3, "500")); await opens(session, "AC7 all three confirmed", "17-custom-open");
};
const proofWaiting = async () => {
  // A draft typed while owing, before this rule.
  sql(`${video(proof.contact, "player_review")}; ${insert("shortlist_drafts", { contact_id: proof.contact, account_id: proof.account, video_id: `verify897-${proof.contact}`, answers_json: JSON.stringify(ANSWERS), updated_at: now, updated_by: proof.account, writers: '{"old":1}' })}`);
  const session = await as(proof);
  await locked(session, "AC22 the second proof is being checked", "18-proof", { has: [CHECKING, "€1,250 left to pay"], hasNot: ["Pay now"] });
  const answer = await approve(session.page); await approved(session.page);
  expect("AC23 a proof being checked: approving the video stays on the video step, with the locked card", !answer.form && !answer.payment && /step=video/.test(session.page.url()) && (await words(session.page)).includes(LINE)); await capture(session, join(out, "19-proof-approved"));
  await plan(staff, proof, money(2, "1250")); await opens(session, "AC4 the 2nd half confirmed", "20-second-half-open");
  expect("AC14 the draft saved while owing is in the form", /Italy/.test(await words(session.page)) && await session.page.getByLabel(/^Video highlight/).inputValue() === LINK);
  const status = await submit(session.page, true); await go(session.page, FORM);
  expect("AC4 the submit is saved, and there after a reload", status === 200 && /Italy/.test(await words(session.page)) && !!sql(`SELECT submitted_at FROM shortlist_forms WHERE contact_id = '${proof.contact}'`)[0]?.submitted_at); await capture(session, join(out, "21-submitted"));
};
const paidPlayer = async () => {
  // The seed player paid the full price and has no `club_outreach_started_at`, like a plan paid before #186: the amount decides.
  const session = await as(paid), { page } = session;
  await go(page, FORM); expect("AC6 a paid player with no footage is asked for it", await page.getByText(FIRST).count() === 1); await capture(session, join(out, "22-paid-no-footage"));
  sql(video(paid.contact, "player_review")); const answer = await approve(page); await page.waitForURL(/\/player\/shortlist$/, { timeout: 60_000 }); await settle(page);
  expect("AC11 a paid player who approves the video goes to the form", answer.form === true && await page.getByRole("button", { name: "Submit", exact: true }).count() === 1); await capture(session, join(out, "23-paid-approved"));
};
const olderPlayers = async () => {
  const [owing, marked, plain, full, unknown] = await Promise.all(["owing", "marked", "plain", "full", "unknown"].map(name => as(own(name)))), settleCard = "When can you settle the remaining";
  await locked(owing, "AC8 an older player with a balance and a video", "24-older-video", { has: [settleCard], paths: [STEP, FORM] }); await refused(owing, own("owing"), "AC8 older");
  const answer = await approve(owing.page); await approved(owing.page); expect("AC23 an older player who owes: approving the video stays on the video step", !answer.form && !answer.payment && /step=video/.test(owing.page.url()) && (await words(owing.page)).includes(LINE));
  await locked(marked, "AC8 an older player with a balance and too few clips", "25-older-mark", { has: [settleCard], paths: [STEP, FORM] });
  await go(plain.page, FORM); expect("AC9 an older player with a balance, no video and no mark: the settle-date card, as before", (await words(plain.page)).includes(settleCard) && !(await words(plain.page)).includes(LINE) && await noForm(plain.page)); await capture(plain, join(out, "26-older-plain"));
  await go(full.page, FORM); expect("AC9 AC16 paid in full, no video, grandfathered: the form, as before", await full.page.getByRole("button", { name: /^(Submit|Edit answers)$/ }).count() === 1); await capture(full, join(out, "27-older-paid"));
  await locked(unknown, "AC10 no price on record, not checked", "28-unknown", { hasNot: ["left to pay"], paths: [STEP, FORM] });
  const checked = await api(staff, "POST", "/api/players/verify897unknown/payment-check", { submissionId: "verify897unknown" }); await go(unknown.page, STEP);
  expect("AC10 an admin marked the payment as checked: open", checked.status === 200 && await unknown.page.getByRole("link", { name: "Open Shortlist form" }).count() === 1, `HTTP ${checked.status}`); await capture(unknown, join(out, "29-unknown-checked"));
};
const migratedPlayers = async () => {
  const [ghl, paused, done] = await Promise.all(["ghl", "paused", "done"].map(name => as(own(name))));
  await locked(ghl, "AC8 a balance from GHL", "30-ghl-balance", { has: ["€1,500 left to pay", "Agreed due date: Wed 10 Feb"], hasNot: ["When can you settle"], paths: [STEP, FORM] });
  // The live Home names this balance once, in the list of what unlocks Apply.
  await locked(ghl, "AC8 a balance from GHL", "30-ghl-balance", { has: ["Balance of €1,500 due by 10 Feb 2027"], hasNot: ["€1,500 left to pay"], paths: [HOME] });
  const save = await api(paused, "PUT", "/api/player/shortlist", { ...ANSWERS, formKey: "none" }); expect("AC15 a paused migrated player's save is refused as read only", save.status === 409 && save.body.readOnly === "paused", `HTTP ${save.status}`);
  await go(done.page, FORM); expect("AC15 a completed player has the read-only notice", !(await words(done.page)).includes(LINE) && await noForm(done.page) && /read.only|completed/i.test(await words(done.page))); await capture(done, join(out, "31-completed"));
};
const manual = async () => {
  await go(staff.page, "/manual/shortlist"); const text = await words(staff.page);
  expect("AC20 the manual: paid in full and footage sent; no line opens it with money owing", /The form opens when the player is paid in full and has sent the footage/.test(text) && !/whatever (is|they) owe|still owes?[^.]*(opens|open the form)/i.test(text)); await capture(staff, join(out, "32-manual"), { fullPage: true });
};

try {
  // With a GHL field list the D1 copy of a contact is enough; without one the portal asks live GHL, which has no key here.
  sql([insert("ghl_fields", { id: "verify897-video", field_key: "contact.video_highlight", name: "Video Highlight", data_type: "TEXT", updated_at: now }), older(own("owing"), 40000), video("verify897owing", "player_review"), older(own("marked"), 40000), insert("player_few_clips", { id: "verify897marked", account_id: "verify897marked", marked_at: now, marked_by: "verify897marked" }), older(own("plain"), 40000),
    older(own("full"), 120000), stored(own("full"), { grandfathered_at: now }), older(own("unknown")), video("verify897unknown", "player_review"), migrated(own("ghl"), 50000), video("verify897ghl", "player_review"), migrated(own("paused"), 200000, "paused"), video("verify897paused", "done"),
    migrated(own("done"), 50000, "completed"), video("verify897done", "done")].join("; "));
  turn("on");
  // Groups of players that share no row, a few browsers at a time.
  // The sign-in limit counts per address, and all of them come from this one.
  const together = async (...groups) => { sql("DELETE FROM auth_rate_limits"); await Promise.all(groups.map(group => group())); };
  staff = await as({ as: "admin" }, { width: 1280 });
  await together(splitPlayer, upfrontPlayer); await together(customPlan, proofWaiting, paidPlayer, manual); await together(olderPlayers, migratedPlayers);
  turn("off");
  const off = await as(paid), answers = await Promise.all([api(off, "GET", "/api/player/shortlist"), api(off, "PUT", "/api/player/shortlist", ANSWERS), api(off, "PUT", "/api/player/shortlist/draft", {}), api(off, "GET", FORM)]);
  await go(off.page, FORM); expect("AC19 shortlist_v1 off: the routes answer 404 and the page is not there", answers.slice(0, 3).every(item => item.status === 404) && await noForm(off.page) && /not found|404|can.t find/i.test(await words(off.page)), answers.map(item => item.status).join()); await capture(off, join(out, "33-off"));
} catch (error) {
  expect("the walk ran", false, String(error.stack).split("\n").slice(0, 6).join(" "));
  for (const [index, session] of sessions.entries()) await capture(session, join(out, `failed-${index}`), { fullPage: true }).catch(() => undefined);
} finally {
  for (const session of sessions) await session.close().catch(() => undefined);
  turn(setting); sql([...Object.entries(MADE), ...Object.entries(OWN)].map(([table, where]) => `DELETE FROM ${table} WHERE ${where}`).concat("DELETE FROM auth_rate_limits").join("; "));
}
console.log(`${results.filter(Boolean).length}/${results.length} checks passed. Evidence: ${out}`);
process.exit(results.every(Boolean) ? 0 : 1);
