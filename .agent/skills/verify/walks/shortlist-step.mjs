#!/usr/bin/env node
// The Shortlist form says what it is and why (#824), on the local server: every card, the form's header and the old-flow step at 390 px; the staff pathway and the manual at 1280 px.
//   mise exec node@22.13.0 -- node .agent/skills/verify/scripts/launch.mjs --port 3124
//   mise exec node@22.13.0 -- node .agent/skills/verify/walks/shortlist-step.mjs
// Local only. By SQL it turns shortlist_v1 on, gives pay-proof-uploaded@ and pay-funds-received@example.test a sent footage and adds two old-flow players (prefix verify824: footage sent, and none yet) and a newer unpaid registration, then puts everything back.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { PORTAL, adminPassword, capture, evidenceDir, open, settle, signIn } from "../scripts/lib.mjs";

const out = evidenceDir("shortlist-step-824"), results = [];
const NAME = "Shortlist form", WHY = "We use these answers when we put you forward to clubs, so they can say yes faster. It takes about 5 minutes. You fill it in once and can update it later.";
const CLUBS_READ = /clubs (see|read) these/i, SOON = /shortlist( form)?\W+(is )?coming soon/i, SCREEN = 844;
const expect = (name, ok, detail = "") => { results.push(Boolean(ok)); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`); };
const sql = text => JSON.parse(execFileSync(join(PORTAL, "node_modules/.bin/wrangler"), ["d1", "execute", "portal-db-local", "--local", "--json", "--command", text], { cwd: PORTAL, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })).flatMap(part => part.results);
const now = new Date().toISOString(), SEED = "skipped-seed-proof-uploaded", LIVE = "seed-sub-funds-received";
const ANSWERS = JSON.stringify({ freeAgent: true, currentClub: "Free agent", contractExpiry: "", passports: ["IT"], noVisa: true, visasHeld: "", visaExpiry: "", positions: ["ST"], availableDate: "2027-01-15", countryPreferences: ["ES"], videoHighlight: "", fullMatch: "", transfermarkt: "" });
const CLEAN = `DELETE FROM shortlist_form_events WHERE contact_id IN ('${SEED}','skipped-seed-funds-received','skipped-verify824-sent','skipped-verify824-new'); DELETE FROM shortlist_forms WHERE contact_id IN ('${SEED}','skipped-seed-funds-received','skipped-verify824-sent','skipped-verify824-new');
  DELETE FROM shortlist_drafts WHERE contact_id IN ('${SEED}','skipped-seed-funds-received','skipped-verify824-sent','skipped-verify824-new'); DELETE FROM player_videos WHERE id LIKE 'verify824%'; DELETE FROM invoice_details WHERE submission_id LIKE 'verify824%'; DELETE FROM onboarding_submissions WHERE id LIKE 'verify824%';
  DELETE FROM session WHERE userId LIKE 'verify824%'; DELETE FROM credential WHERE userId LIKE 'verify824%'; DELETE FROM account WHERE id LIKE 'verify824%'; DELETE FROM auth_rate_limits`;
const video = (id, contact, status) => `INSERT INTO player_videos(id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES ('${id}','${contact}','Verify Player','${status}','${now}','${now}')`;
const oldFlow = id => `INSERT INTO account(id, name, email, role, status, emailVerified, password_reset_required, must_change_password) VALUES ('${id}','Verify Player','${id}@example.test','player','active',1,0,0);
  INSERT INTO credential(id, accountId, providerId, userId, password) SELECT '${id}','${id}','credential','${id}', password FROM credential WHERE userId = (SELECT id FROM account WHERE email = 'verify-admin@example.test') AND providerId = 'credential';
  INSERT INTO onboarding_submissions(id, created_at, submitted_at, updated_at, player_email, ghl_contact_id, answers_json, files_json, status, submitted_by_email, player_account_id)
    VALUES ('${id}','${now}','${now}','${now}','${id}@example.test','skipped-${id}','{"firstName":"Verify","lastName":"Player","playerEmail":"${id}@example.test"}','[]','approved','seed','${id}')`;
const setting = sql("SELECT value FROM portal_settings WHERE key = 'shortlist_v1'")[0]?.value;
const turn = value => sql(value === undefined ? "DELETE FROM portal_settings WHERE key = 'shortlist_v1'" : `INSERT INTO portal_settings(key, value, updated_at) VALUES ('shortlist_v1','${value}','${now}') ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
const store = (contact, account, submitted, grandfathered = null) => sql(`DELETE FROM shortlist_drafts WHERE contact_id = '${contact}'; INSERT INTO shortlist_forms(contact_id, account_id, answers_json, submitted_at, grandfathered_at, updated_at, updated_by)
  VALUES ('${contact}','${account}','${ANSWERS}',${submitted ? `'${now}'` : "NULL"},${grandfathered ? `'${now}'` : "NULL"},'${now}','${account}') ON CONFLICT(contact_id) DO UPDATE SET submitted_at = excluded.submitted_at, grandfathered_at = excluded.grandfathered_at`);

sql(`${CLEAN}; ${video("verify824-v1", SEED, "admin_review")}; ${video("verify824-v3", "skipped-seed-funds-received", "admin_review")}; ${oldFlow("verify824-sent")}; ${video("verify824-v2", "skipped-verify824-sent", "admin_review")}; ${oldFlow("verify824-new")}`);
turn("on");
const sessions = [];
const as = async (options, id) => { const session = await open(options); sessions.push(session); session.page.setDefaultTimeout(30_000); if (id) await signIn(session.context, session.base, { email: `${id}@example.test`, password: adminPassword() }); return session; };

const SAVED = {
  "before the first funds land": "Saved. The team can see your answers once your payment is confirmed.",
  "after the first funds land": "Saved. The team can see your answers.",
  "under a newer registration that waits for funds": "Saved. The team can see your answers. Video links may stay hidden until your payment is confirmed.",
};
/** Presses Save changes on the open form and checks what the player is told `when`. */
async function saveSays(session, shot, when) {
  await session.page.getByRole("button", { name: "Save changes" }).click();
  const line = session.page.getByText(/^Saved\./); await line.waitFor();
  const text = await line.innerText();
  expect(`A save ${when} says who can see the answers`, text === SAVED[when], text);
  await line.scrollIntoViewIfNeeded(); await capture(session, join(out, shot));
}
/** One player screen: the name and the reason are there, no old copy, and `button` (when given) is on the first screen, measured before any scroll. */
async function screen(session, path, shot, label, { button, name = NAME, why = true, fullPage = false } = {}) {
  const { page } = session;
  await page.goto(path); await settle(page);
  const main = page.locator("body"), control = button && page.getByRole("link", { name: button, exact: true });
  if (control) await control.first().waitFor().catch(() => undefined);
  const text = (await main.innerText()).replace(/\s+/g, " ");
  expect(`AC1 AC4 ${label}: the name and the reason`, text.includes(name) && text.includes(WHY) === why);
  expect(`AC2 AC5 ${label}: no "coming soon", no "clubs see or read these"`, !SOON.test(text) && !CLUBS_READ.test(text));
  if (control) {
    const box = await control.count() ? await control.first().boundingBox() : null, top = await page.evaluate(() => scrollY), bar = await page.getByRole("navigation", { name: "Pages" }).first().boundingBox().catch(() => null);
    const floor = bar && bar.y > SCREEN / 2 ? bar.y : SCREEN;
    expect(`AC3 ${label}: "${button}" is on the first screen`, box && top === 0 && box.y >= 0 && box.y + box.height <= floor, box ? `button ends at ${Math.round(box.y + box.height)} of ${Math.round(floor)} px` : "no button");
    expect(`AC3 ${label}: nothing is wider than the phone`, await page.evaluate(() => document.documentElement.scrollWidth) === 390);
  }
  await capture(session, join(out, shot), { fullPage });
  return text;
}

try {
  const newFlow = async () => {
    const player = await as({ as: "player:proof_uploaded", width: 390 }), account = "seed-pay-proof_uploaded";
    await screen(player, "/player/home", "1-home-open", "Home", { button: "Open Shortlist form" });
    await screen(player, "/player/home?step=video", "2-video-step", "Video step", { button: "Open Shortlist form" });
    await player.page.goto("/player/home"); await settle(player.page);
    await player.page.getByRole("link", { name: "Open Shortlist form" }).click(); await player.page.waitForURL(/\/player\/shortlist$/); await settle(player.page);
    const form = (await player.page.locator("body").innerText()).replace(/\s+/g, " ");
    expect("AC1 AC4 the form's header: the name and the reason", await player.page.getByRole("heading", { level: 1, name: NAME }).count() > 0 && form.includes(WHY));
    expect("AC5 the form: no claim that clubs see or read the answers", !CLUBS_READ.test(form));
    await capture(player, join(out, "3-form"));
    store(SEED, account, false, true);
    await screen(player, "/player/home", "4-home-review", "Home, copied answers", { button: "View / Edit" });
    store(SEED, account, true);
    await screen(player, "/player/home", "5-home-submitted", "Home, submitted", { button: "View Shortlist form" });
    await screen(player, "/player/shortlist", "6-form-submitted", "the submitted form");
    await player.page.getByRole("button", { name: "Edit answers" }).click();
    await player.page.getByRole("heading", { level: 1, name: "Edit Shortlist form" }).waitFor();
    expect("AC1 the edit view: the name and the reason", (await player.page.locator("body").innerText()).includes(WHY));
    await capture(player, join(out, "7-form-edit"));
    await saveSays(player, "7b-saved-before-funds", "before the first funds land");

  };
  const oldFlowPlayers = async () => {
    sent = await as({ width: 390 }, "verify824-sent"); const fresh = await as({ width: 390 }, "verify824-new");
    await screen(sent, "/player/home?step=shortlist", "8-old-step-open", "Old-flow step, form open", { button: "Open Shortlist form" });
    await screen(sent, "/player/home", "9-old-home", "Old-flow Home", { button: "Open Shortlist form" });
    await screen(fresh, "/player/home?step=shortlist", "10-old-step-not-open", "Old-flow step, form not open yet");

  };
  const staff = async () => {
    const admin = await as({ as: "admin", width: 1280 });
    await admin.page.goto("/approvals/seed-sub-proof-uploaded"); await settle(admin.page);
    await admin.page.getByRole("button", { name: /onboarding progress step/i }).first().click();
    const pathway = (await admin.page.locator("body").innerText()).replace(/\s+/g, " ");
    expect("AC2 staff pathway: the Shortlist stop is not coming soon", /Shortlist/.test(pathway) && !SOON.test(pathway));
    await capture(admin, join(out, "11-staff-pathway"));
    await admin.page.goto("/manual/shortlist"); await settle(admin.page);
    const manual = (await admin.page.locator("body").innerText()).replace(/\s+/g, " ");
    expect("AC7 the manual: the name and the reason", manual.includes(NAME) && manual.includes(WHY));
    await capture(admin, join(out, "12-manual"));

  };
  let sent;
  // Three people, three browsers: they share no row.
  await Promise.all([newFlow(), oldFlowPlayers(), staff()]);

  // The fullest Homes: the welcome video open above the card, first on the getting-ready Home and then on the live one (new flow, funds received, form not filled in).
  const welcome = sql("SELECT value FROM portal_settings WHERE key = 'welcome_video_url'")[0]?.value;
  const setWelcome = value => sql(value === undefined ? "DELETE FROM portal_settings WHERE key = 'welcome_video_url'" : `INSERT INTO portal_settings(key, value, updated_at) VALUES ('welcome_video_url','${value}','${now}') ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
  setWelcome("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  try {
    const full = await as({ as: "player:funds_received", width: 390 });
    await full.page.goto("/player/home"); await settle(full.page); // The first Home after the funds is "You're in", once.
    await screen(full, "/player/home", "13-home-welcome-video", "Home with the welcome video", { button: "Open Shortlist form" });
    sql(`INSERT INTO payment_plan_extras(submission_id, profile_live_at) VALUES ('${LIVE}','${now}') ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at`);
    // With the video open the button was below the first screen before #824 too: the same page with the card's old one-line text in place of the reason.
    await screen(full, "/player/home", "14-home-live-video", "Live Home with the welcome video");
    const link = full.page.getByRole("link", { name: "Open Shortlist form" }), end = async () => { const box = await link.boundingBox(); return Math.round(box.y + box.height); }, now824 = await end();
    await full.page.getByText(WHY).evaluate(node => { node.textContent = "Clubs see these answers. It takes about 5 minutes."; });
    const before = await end();
    expect("AC3 Live Home with the welcome video: the text is not what puts the button below the first screen", before > SCREEN - 76, `${before} px with the old text, ${now824} px now`);
    setWelcome(undefined);
    await screen(full, "/player/home", "15-home-live", "Live Home", { button: "Open Shortlist form" });
    store("skipped-seed-funds-received", "seed-pay-funds_received", true);
    await full.page.goto("/player/shortlist"); await settle(full.page); await full.page.getByRole("button", { name: "Edit answers" }).click();
    await saveSays(full, "15b-saved-after-funds", "after the first funds land");
    // The same player registers again, and the new payment is not confirmed: staff keep the form sent before, with each edit.
    const again = new Date().toISOString();
    sql(`INSERT INTO onboarding_submissions(id, created_at, submitted_at, updated_at, player_email, ghl_contact_id, answers_json, files_json, status, submitted_by_email, player_account_id, flow_version)
      VALUES ('verify824-again','${again}','${again}','${again}','pay-funds-received@example.test','skipped-seed-funds-received','{}','[]','proof_uploaded','seed','seed-pay-funds_received',2);
      INSERT INTO invoice_details(submission_id, account_id, legal_name, street, city, postcode, country, email, confirm_text, submitted_at, zoho_contact_id) SELECT 'verify824-again', account_id, legal_name, street, city, postcode, country, email, confirm_text, submitted_at, zoho_contact_id FROM invoice_details WHERE submission_id = '${LIVE}'`);
    await full.page.goto("/player/shortlist"); await settle(full.page); await full.page.getByRole("button", { name: "Edit answers" }).click();
    await saveSays(full, "15c-saved-registered-again", "under a newer registration that waits for funds");
  } finally { setWelcome(welcome); sql(`UPDATE payment_plan_extras SET profile_live_at = NULL WHERE submission_id = '${LIVE}'`); }

  turn("off");
  await sent.page.goto("/player/home?step=shortlist"); await settle(sent.page);
  expect("AC6 with the form switched off, the step still says coming soon", /Shortlist form is coming soon\./.test(await sent.page.locator("body").innerText()));
  await capture(sent, join(out, "16-old-step-off"));
} finally {
  for (const session of sessions) await session.close().catch(() => undefined);
  turn(setting); sql(CLEAN);
}
console.log(`${results.filter(Boolean).length}/${results.length} checks passed. Evidence: ${out}`);
process.exit(results.every(Boolean) ? 0 : 1);
