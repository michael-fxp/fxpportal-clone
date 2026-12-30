#!/usr/bin/env node
// The Shortlist form's button right after the video highlights (#875, #857), on the local server: players at 390 px, and the same button at 1280 px.
//   mise exec node@22.13.0 -- node .agent/skills/verify/scripts/launch.mjs --port 3175
//   mise exec node@22.13.0 -- node .agent/skills/verify/walks/shortlist-after-video.mjs
// Local only. Needs ffmpeg (two photos and a 2:05 clip). One player sends footage in the browser. By SQL it confirms the last payment of the three seed players who use the form (#897: it is locked until then), turns shortlist_v1 on, turns the filming guide off, gives the seed player `funds_received_split` a made-up GHL
// contact with a highlight link, and adds two old-flow players (prefix verify875: paid, and with a balance) with the same link. It starts only on fresh seed players, and puts everything back.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PORTAL, adminPassword, capture, evidenceDir, open, paidInFull, settle, signIn } from "../scripts/lib.mjs";

const out = evidenceDir("shortlist-after-video-875"), made = mkdtempSync(join(tmpdir(), "verify875-")), results = [];
const expect = (name, ok, detail = "") => { results.push(Boolean(ok)); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`); };
const sql = text => JSON.parse(execFileSync(join(PORTAL, "node_modules/.bin/wrangler"), ["d1", "execute", "portal-db-local", "--local", "--json", "--command", text], { cwd: PORTAL, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })).flatMap(part => part.results ?? []);
const now = new Date().toISOString(), LINK = "https://www.youtube.com/watch?v=eeeeeeeeeee", STEP = "/player/home?step=video", FORM = "/player/shortlist";
const OPEN = "Open Shortlist form", VIEW = "View Shortlist form", FIRST = "Send your footage first";
// The new-flow players: `sender` sends footage, `linked` has only a GHL link, `nothing` has no video, `few` has too few clips.
const seed = state => ({ as: `player:${state}`, account: `seed-pay-${state}`, contact: `skipped-seed-${state.replaceAll("_", "-")}` });
const sender = seed("proof_uploaded"), linked = seed("funds_received_split"), nothing = seed("funds_received"), few = seed("overdue"), GHL = "verify875linked";
const CONTACTS = [sender, linked, nothing, few].map(who => `'${who.contact}'`).concat(`'${GHL}'`, "'verify875paid'", "'verify875owing'").join(","), ACCOUNTS = [sender, linked, nothing, few].map(who => `'${who.account}'`).join(",");
const VIDEOS = `(SELECT id FROM player_videos WHERE ghl_contact_id IN (${CONTACTS}))`;
const MADE = {
  notifications: `(kind = 'too_few_clips' AND href LIKE '/players/${few.contact}?clips=%') OR (kind = 'video_submitted' AND EXISTS (SELECT 1 FROM player_videos v WHERE v.ghl_contact_id IN (${CONTACTS}) AND instr(href, v.id) > 0)) OR EXISTS (SELECT 1 FROM shortlist_forms f WHERE f.contact_id IN (${CONTACTS}) AND instr(href, f.contact_id) > 0)`,
  player_video_files: `video_id IN ${VIDEOS}`, player_video_events: `video_id IN ${VIDEOS}`, player_videos: `ghl_contact_id IN (${CONTACTS})`, player_few_clips: `account_id IN (${ACCOUNTS})`,
  shortlist_form_events: `contact_id IN (${CONTACTS})`, shortlist_forms: `contact_id IN (${CONTACTS})`, shortlist_drafts: `contact_id IN (${CONTACTS})`,
};
const OWN = { payments: "submission_id LIKE 'verify875%'", balance_settle_dates: "submission_id LIKE 'verify875%'", player_contacts: "contact_id LIKE 'verify875%'", onboarding_submissions: "id LIKE 'verify875%'", session: "userId LIKE 'verify875%'",
  credential: "userId LIKE 'verify875%'", account: "id LIKE 'verify875%'", ghl_fields: "id = 'verify875-video'" };
const move = (from, to) => [["onboarding_submissions", "ghl_contact_id"], ["player_account_contacts", "contact_id"], ["player_contacts", "contact_id"]].map(([table, column]) => `UPDATE ${table} SET ${column} = '${to}' WHERE ${column} = '${from}'`).join("; ");
const SETTINGS = "'filming_guide_video_url','shortlist_v1'", quoted = value => value === null ? "NULL" : `'${String(value).replaceAll("'", "''")}'`;
const found = Object.entries(MADE).filter(([table, where]) => sql(`SELECT 1 AS found FROM ${table} WHERE ${where} LIMIT 1`).length).map(([table]) => table);
if (found.length) throw new Error(`The seed players are not fresh (rows in ${found.join(", ")}). Nothing was changed. Look at the rows, then run cleanup.mjs and launch.mjs.`);
const settings = sql(`SELECT * FROM portal_settings WHERE key IN (${SETTINGS})`), before = sql(`SELECT * FROM player_contacts WHERE contact_id = '${linked.contact}'`);
const plans = paidInFull(sql, [sender, linked, few].map(who => who.contact.replace("skipped-seed-", "seed-sub-")));
const insert = (table, row) => `INSERT INTO ${table}(${Object.keys(row).join(", ")}) VALUES (${Object.values(row).map(quoted).join(", ")})`;
const drop = rows => Object.entries(rows).map(([table, where]) => `DELETE FROM ${table} WHERE ${where}`);
// The seed player's contact goes back under its own ID, with the row it had, before the made-up contacts are deleted.
const CLEAN = [...drop(MADE), plans.undo, move(GHL, linked.contact), `DELETE FROM player_contacts WHERE contact_id = '${linked.contact}'`, ...before.map(row => insert("player_contacts", row)), ...drop(OWN),
  `DELETE FROM portal_settings WHERE key IN (${SETTINGS})`, ...settings.map(row => insert("portal_settings", row))].join("; ");
const turn = value => sql(`INSERT INTO portal_settings(key, value, updated_at) VALUES ('shortlist_v1','${value}','${now}') ON CONFLICT(key) DO UPDATE SET value = excluded.value`);

/** A contact as the GHL sync writes it: the D1 copy, with the highlight link. */
const contact = (id, email) => `INSERT INTO player_contacts(contact_id, first_name, last_name, email, status, list_json, contact_json, contact_copied_at, added_by, created_at, updated_at)
  VALUES ('${id}','Verify','Player','${email}','onboarding','${JSON.stringify({ name: "Verify Player", email, videoUrl: LINK })}','${JSON.stringify({ id, firstName: "Verify", lastName: "Player", email, custom: { "contact.video_highlight": LINK } })}','${now}','sync','${now}','${now}')
  ON CONFLICT(contact_id) DO UPDATE SET email = excluded.email, list_json = excluded.list_json, contact_json = excluded.contact_json, contact_copied_at = excluded.contact_copied_at`;
/** An old-flow player with a price of 1,200.00 in the ledger, of which `paid` (minor units) is in and checked. */
const older = (id, paid) => {
  const entry = (name, type, amount, debit, credit, related) => ["debit", "credit"].map(side => insert("payments", { id: `${id}-${name}-${side}`, entry_id: `${id}-${name}`, side, account: side === "debit" ? debit : credit, amount_minor: amount, currency: "USD",
    submission_id: id, ghl_contact_id: id, entry_type: type, related_entry_id: related ?? null, paid_on: type === "price" ? null : now.slice(0, 10), note: null, actor_user_id: "verify-admin", entry_key: null, created_at: now }));
  return [`INSERT INTO account(id, name, email, role, status, emailVerified, password_reset_required, must_change_password) VALUES ('${id}','Verify Player','${id}@example.test','player','active',1,0,0)`,
    `INSERT INTO credential(id, accountId, providerId, userId, password) SELECT '${id}','${id}','credential','${id}', password FROM credential WHERE userId = (SELECT id FROM account WHERE email = 'verify-admin@example.test') AND providerId = 'credential'`,
    insert("onboarding_submissions", { id, created_at: now, submitted_at: now, updated_at: now, player_email: `${id}@example.test`, ghl_contact_id: id, answers_json: "{}", files_json: "[]", status: "approved", submitted_by_email: "seed", player_account_id: id }),
    contact(id, `${id}@example.test`), ...entry("price", "price", 120000, "receivable", "sales"), ...entry("pay", "payment_reported", paid, "unverified_receipts", "receivable"),
    ...entry("ver", "payment_verified", paid, "bank", "unverified_receipts", `${id}-pay`)].join("; ");
};

const sessions = [];
const as = async (who, width = 390) => {
  const session = await open({ width, ...(who.as ? { as: who.as } : {}) }); sessions.push(session); session.page.setDefaultTimeout(20_000);
  session.page.setDefaultNavigationTimeout(3_000); // The footage form never goes quiet on the network, so `settle` waits 3 s for that at most; page loads have their own limit.
  if (!who.as) await signIn(session.context, session.base, { email: `${who.id}@example.test`, password: adminPassword() });
  await go(session.page, "/player/home"); // The first Home after the funds shows "You're in" once, whatever step is asked for.
  return session;
};
const go = async (page, path) => { await page.goto(path, { timeout: 60_000 }); await settle(page); };
const link = (page, name) => page.getByRole("link", { name, exact: true });
const step = async page => { await go(page, STEP); await page.locator(".player-video-step").getByText(/^(We have your footage\.|You approved this video\.|Your highlight video is complete\.|Ready for your review|No CV on file yet\..*)$/).first().waitFor(); };
/** The button's look and place: filled gold or outlined, its height, and whether all of it is on the screen, above the bar of tabs. */
const look = (page, name) => link(page, name).evaluate(node => {
  const box = node.getBoundingClientRect(), bar = document.querySelector("nav[aria-label='Pages']")?.getBoundingClientRect(), floor = bar && bar.top > innerHeight / 2 ? bar.top : innerHeight;
  return { primary: node.classList.contains("btn-primary"), secondary: node.classList.contains("btn-secondary"), height: Math.round(box.height), seen: box.top >= 0 && box.bottom <= floor, wide: document.documentElement.scrollWidth > innerWidth };
});
const prominent = async (label, page) => { const at = await look(page, OPEN); expect(`${label}: one prominent primary button, on the screen`, await link(page, OPEN).count() === 1 && at.primary && at.height >= 40 && at.seen && !at.wide, JSON.stringify(at)); };
const opens = async (label, page) => {
  await link(page, OPEN).click(); await page.waitForURL(/\/player\/shortlist$/, { timeout: 60_000 }); await settle(page);
  expect(`${label}: the button opens the form`, await page.getByRole("button", { name: "Submit", exact: true }).count() === 1 && await page.getByText(FIRST).count() === 0 && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
};
/** Fills in the form in the browser and submits it. */
async function submit(page) {
  const tick = async name => { const box = page.getByRole("checkbox", { name }); if (!await box.isChecked()) await box.click(); };
  const pick = async (id, country) => { await page.locator(id).click(); await page.locator(`${id}-menu`).getByRole("searchbox").fill(country); await page.locator(`${id}-menu`).getByText(country, { exact: true }).click(); await page.keyboard.press("Escape"); };
  await tick("I'm a free agent"); await pick("#shortlist-passports", "Italy"); await tick("I don't hold a visa");
  await page.getByRole("button", { name: "ST (Striker)" }).click();
  await page.getByRole("button", { name: /^Available date/ }).click(); await page.getByRole("dialog").getByRole("button", { name: /15th/ }).first().click();
  await pick("#shortlist-countries", "Spain");
  const answer = page.waitForResponse(response => response.url().endsWith("/api/player/shortlist") && response.request().method() === "PUT");
  await page.getByRole("button", { name: "Submit", exact: true }).click();
  const status = (await answer).status(); await page.getByRole("button", { name: "Edit answers" }).waitFor(); return status;
}
const submitted = async (label, session, shot) => {
  await step(session.page); const at = await look(session.page, VIEW);
  expect(`${label}: "Submitted" and a secondary button`, await session.page.getByText(/^Submitted/).count() === 1 && at.secondary && !at.primary && await link(session.page, OPEN).count() === 0, JSON.stringify(at));
  await capture(session, join(out, shot));
  await link(session.page, VIEW).click(); await session.page.waitForURL(/\/player\/shortlist$/, { timeout: 60_000 }); await settle(session.page);
};

const footage = async () => {
  const session = await as(sender), { page } = session;
  await step(page); expect("AC1 before the send there is no button", await link(page, OPEN).count() === 0);
  const part = page.locator(".footage-wizard__part:not([hidden])"), next = page.locator(".footage-form__send button[type=submit]");
  for (const [index, path] of photos.entries()) { await part.locator('.ds-file-slot:not(.ds-file-slot--filled) input[type="file"]').first().setInputFiles(path); await page.getByRole("button", { name: `Remove photo ${index + 1}` }).waitFor(); }
  await next.click(); await page.getByRole("heading", { name: "Clips", exact: true }).waitFor();
  await part.locator('.ds-file-slot input[type="file"]').first().setInputFiles(clip); await page.getByRole("button", { name: "Remove clip 1" }).waitFor();
  await part.getByLabel(/Timestamps/).fill("0:05 - 0:20 Run in behind"); await next.click(); await next.click(); await page.getByRole("heading", { name: "Check and send" }).waitFor();
  // A mark on the window goes with any full reload.
  let loads = 0; page.on("load", () => { loads += 1; }); await page.evaluate(() => { window.verify875 = true; });
  const sent = page.waitForResponse(response => response.url().endsWith("/api/player/video") && response.request().method() === "POST");
  await next.click(); const status = (await sent).status(), from = Date.now(); await link(page, OPEN).waitFor(); const ms = Date.now() - from;
  expect("AC1 the button comes after the send with no reload", status === 200 && loads === 0 && await page.evaluate(() => window.verify875 === true), `HTTP ${status}, ${loads} reloads, ${ms} ms after the answer`);
  await page.waitForTimeout(600); // The page's own refresh adds the line above the card.
  expect("AC1 the card's name is on the screen too, and the step has the focus", await page.getByText("Shortlist form", { exact: true }).evaluate(node => { const { top, bottom } = node.getBoundingClientRect(); return top >= 0 && bottom <= innerHeight; })
    && await page.locator(".player-video-step").evaluate(node => node === document.activeElement));
  await prominent("AC1 right after the send, with no scroll", page); await page.screenshot({ path: join(out, "1-right-after-send.png") });
  const desk = await as(sender, 1280);
  for (const [video, shot] of [["admin_review", "2-in-review"], ["player_review", "3-player-review"], ["done", "4-approved"]]) {
    sql(`UPDATE player_videos SET status = '${video}' WHERE ghl_contact_id = '${sender.contact}'`);
    await Promise.all([session, desk].map(async (each, index) => { const size = index ? "1280" : "390", label = `AC2 AC5 ${video} at ${size} px`; await step(each.page); await prominent(label, each.page); await capture(each, join(out, `${shot}-${size}`)); if (video !== "player_review") await opens(label, each.page); }));
  }
  sql(`UPDATE player_videos SET status = 'admin_review' WHERE ghl_contact_id = '${sender.contact}'`);
  await go(page, FORM); expect("AC10 the form is sent with the video in review", await submit(page) === 200);
  await submitted("AC10 a portal video", session, "5-video-submitted");
  return session;
};
const ghlLink = async () => {
  const session = await as(linked), { page } = session, desk = await as(linked, 1280);
  await Promise.all([session, desk].map(async (each, index) => { const label = `AC3 AC5 a GHL link at ${index ? 1280 : 390} px`; await step(each.page); await prominent(label, each.page);
    expect(`${label}: the video is still there`, await each.page.getByText("Your highlight video is complete.").count() === 1 && await each.page.getByRole("link", { name: /Open video/ }).count() === 1); await capture(each, join(out, `6-ghl-link-${index ? 1280 : 390}`)); await opens(label, each.page); }));
  expect("AC8 the GHL link is filled in", await page.getByLabel(/^Video highlight/).inputValue() === LINK); await capture(session, join(out, "7-ghl-link-form"), { fullPage: true });
  expect("AC8 the form is saved", await submit(page) === 200);
  await go(page, FORM); const text = await page.locator("main").first().innerText();
  const row = sql(`SELECT submitted_at, json_extract(answers_json, '$.videoHighlight') AS link FROM shortlist_forms WHERE contact_id = '${GHL}'`)[0];
  expect("AC8 after a reload the answers are there, and in the database", /Italy/.test(text) && /Spain/.test(text) && row?.submitted_at && row.link === LINK, JSON.stringify(row));
  await capture(session, join(out, "8-ghl-link-saved"), { fullPage: true });
  await submitted("AC10 a GHL link", session, "9-ghl-link-submitted");
  return session;
};
const noVideo = async () => {
  const session = await as(nothing), { page } = session;
  await step(page); expect("AC11 with no video at all there is no button", await link(page, OPEN).count() === 0);
  await go(page, FORM); expect("AC11 the form's page says to send the footage first", await page.getByText(FIRST).count() === 1 && await page.getByRole("button", { name: "Submit", exact: true }).count() === 0);
  await capture(session, join(out, "10-no-video"));
  const marked = await as(few);
  await step(marked.page); await marked.page.getByRole("button", { name: "I don't have enough clips yet" }).click(); await marked.page.getByRole("button", { name: "Skip for now" }).click(); await link(marked.page, OPEN).waitFor();
  expect("AC4 too few clips: the button comes, primary, and the footage form stays", (await look(marked.page, OPEN)).primary && await marked.page.locator(".footage-form__send").count() === 1);
  await link(marked.page, OPEN).scrollIntoViewIfNeeded(); await capture(marked, join(out, "11-too-few-clips")); await opens("AC4 too few clips", marked.page);
};
const olderPlayers = async () => {
  const [owing, paid] = await Promise.all([as({ id: "verify875owing" }), as({ id: "verify875paid" })]);
  await step(owing.page); expect("AC9 an older player with a balance: the video is complete, and no button", await owing.page.getByText("Your highlight video is complete.").count() === 1 && await owing.page.locator(`main a[href="${FORM}"]`).count() === 0);
  await capture(owing, join(out, "12-older-owing-step")); await go(owing.page, FORM);
  expect("AC9 with a balance the page is the settle-date screen", /settle|balance|remaining/i.test(await owing.page.locator("main").first().innerText()) && await owing.page.getByRole("button", { name: "Submit", exact: true }).count() === 0);
  await capture(owing, join(out, "13-older-owing-form"));
  await step(paid.page); await prominent("AC9 a paid older player", paid.page); await capture(paid, join(out, "14-older-paid-step")); await opens("AC9 a paid older player", paid.page); await capture(paid, join(out, "15-older-paid-form"));
  return paid;
};

const photos = [1, 2].map(n => join(made, `photo-${n}.jpg`)), clip = join(made, "clip.webm");
try {
  const ffmpeg = (source, ...rest) => execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", source, ...rest]);
  photos.forEach((path, index) => ffmpeg(`testsrc2=size=900x${900 + index * 100}`, "-frames:v", "1", path));
  ffmpeg("testsrc=size=160x90:rate=5:duration=125", "-c:v", "libvpx", "-b:v", "40k", clip);
  sql([plans.pay, `DELETE FROM portal_settings WHERE key = 'filming_guide_video_url'`, move(linked.contact, GHL), contact(GHL, "pay-funds-received-split@example.test"),
    `INSERT INTO ghl_fields(id, field_key, name, data_type, updated_at) VALUES ('verify875-video','contact.video_highlight','Video Highlight','TEXT','${now}')`, older("verify875paid", 120000), older("verify875owing", 40000)].join("; "));
  turn("on");
  // Four sets of players that share no row.
  const [sent, complete, , paid] = await Promise.all([footage(), ghlLink(), noVideo(), olderPlayers()]);
  turn("off");
  await Promise.all([["a portal video", sent, "16-off-video", "We have your footage."], ["a GHL link", complete, "17-off-ghl-link", "Your highlight video is complete."], ["a paid older player", paid, "18-off-older", "Your highlight video is complete."]].map(async ([label, session, shot, line]) => {
    await step(session.page); expect(`AC6 shortlist_v1 off, ${label}: no link to the form`, await session.page.getByText(line, { exact: true }).count() === 1 && await session.page.locator(`main a[href="${FORM}"]`).count() === 0); await capture(session, join(out, shot));
  }));
} finally {
  for (const session of sessions) await session.close().catch(() => undefined);
  sql(CLEAN); rmSync(made, { recursive: true, force: true });
}
console.log(`${results.filter(Boolean).length}/${results.length} checks passed. Evidence: ${out}`);
process.exit(results.every(Boolean) ? 0 : 1);
