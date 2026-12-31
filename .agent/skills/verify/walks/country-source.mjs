#!/usr/bin/env node
// Where the Country of a picked lead comes from (#907): the residence answer, else the phone's country code, else blank; never GHL's standard Country. Driven as a closer at 1280 px, then the Shortlist form as a player at 390 px.
//   echo 'GHL_API_BASE=http://127.0.0.1:3193' > apps/portal/.dev.vars     (git-ignored; only when there is none; remove it after)
//   mise exec node@22.13.0 -- node .agent/skills/verify/scripts/launch.mjs --port 3192
//   mise exec node@22.13.0 -- node .agent/skills/verify/walks/country-source.mjs [--stub-port 3193]
// Local only. GHL is a read-only stub in this file with made-up leads; it refuses and counts every write. By SQL it seeds verify-closer@example.test, saves pay-funds-received@example.test's registration with country CY,
// and links that player to a contact with GHL Country CY; the player's rows are put back at the end. Prints the evidence folder and one PASS/FAIL line per expectation. Exit 0 all PASS, 1 a FAIL.
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { join } from "node:path";
import { PORTAL, adminPassword, capture, evidenceDir, open, paidInFull, parseArgs, settle, signIn } from "../scripts/lib.mjs";

const stubPort = Number(parseArgs(process.argv.slice(2))["stub-port"] ?? 3193), out = evidenceDir("country-source-907"), results = [];
const expect = (name, ok, detail = "") => { results.push(Boolean(ok)); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`); };
const sql = text => JSON.parse(execFileSync(join(PORTAL, "node_modules/.bin/wrangler"), ["d1", "execute", "portal-db-local", "--local", "--json", "--command", text], { cwd: PORTAL, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })).flatMap(part => part.results);
const q = value => (value === null || value === undefined ? "NULL" : `'${String(value).replaceAll("'", "''")}'`);

// ---------- the leads and the GHL stub ----------
const RESIDENCE = { id: "S9fh7lrzRjSccpj0lcie", name: "Current Country of Residence", fieldKey: "contact.current_country_of_residence", dataType: "TEXT" };
const PHONE = "from phone", ANSWER = "from application";
const CASES = [
  { ac: "AC1 AC2 AC3 AC5", name: "Ada", country: "CY", residence: "United States", phone: "+12025550147", shows: "United States", tag: ANSWER, currency: "USD", zone: "America/New York" },
  { ac: "AC4", name: "Ben", country: "IE", residence: "United States", shows: "United States", tag: ANSWER, currency: "USD", zone: "America/New York" },
  { ac: "AC6", name: "Cal", country: "CY", phone: "+12025550147", shows: "United States", tag: PHONE, currency: "USD" },
  { ac: "AC7", name: "Dee", country: "CY", phone: "+353871234567", shows: "Ireland", tag: PHONE, currency: "EUR" },
  { ac: "AC8", name: "Eli", country: "CY", phone: "+447700900123", shows: "United Kingdom", tag: PHONE, currency: "GBP" },
  { ac: "AC9", name: "Fay", country: "CY", phone: "+14165550147", shows: "Canada", tag: PHONE },
  { ac: "+7 7xx", name: "Kai", country: "KZ", phone: "+77172555010", shows: "Kazakhstan", tag: PHONE, zone: "Asia/Almaty" },
  { ac: "+7 otherwise", name: "Lev", country: "CY", phone: "+74955550147", shows: "Russia", tag: PHONE },
  { ac: "AC10", name: "Gus", country: "CY", residence: "N/A", phone: "+353871234567", shows: "Ireland", tag: PHONE },
  { ac: "AC11", name: "Hal", country: "CY", shows: "", tag: "" },
  { ac: "AC12 no country code", name: "Ivy", country: "CY", phone: "07700900123", shows: "", tag: "" },
  { ac: "AC12 +1 876", name: "Jon", country: "CY", phone: "+18765550147", shows: "", tag: "" },
].map((item, index) => ({ ...item, id: `lead-${item.name.toLowerCase()}`, digits: `77009002${String(index + 10)}` }));
const contactOf = item => ({ id: item.id, type: "player", firstName: item.name, lastName: "Verify", email: `${item.name.toLowerCase()}@example.test`, country: item.country, ...(item.phone ? { phone: item.phone } : {}), customFields: item.residence ? [{ id: RESIDENCE.id, value: item.residence }] : [] });
const writes = [], reads = new Set(), held = {};
const stub = createServer((request, response) => {
  request.resume().on("end", async () => {
    const path = new URL(request.url, "http://stub").pathname, json = (body, status = 200) => { response.writeHead(status, { "content-type": "application/json" }); response.end(JSON.stringify(body)); };
    // POST /contacts/search is GHL's search: it reads.
    if (request.method !== "GET" && path !== "/contacts/search") { writes.push(`${request.method} ${path}`); return json({ error: "read only" }, 405); }
    if (path.startsWith("/locations/")) return json({ customFields: [RESIDENCE] });
    // The closer finds each lead by a number of its own; the contact itself holds the phone of its case (or none).
    if (path === "/contacts/search") return json({ contacts: CASES.map(item => ({ ...contactOf(item), phone: `+44${item.digits}` })), total: CASES.length });
    const lead = CASES.find(item => `/contacts/${item.id}` === path);
    if (lead) { reads.add(lead.id); await held[lead.id]; }
    return lead ? json({ contact: contactOf(lead) }) : json({}, 404);
  });
});
await new Promise((done, fail) => { stub.once("error", fail); stub.listen(stubPort, "127.0.0.1", done); });

// ---------- the closer, and the player saved with Cyprus ----------
const SAVED = "seed-sub-funds-received", SEEDED = "skipped-seed-funds-received", CONTACT = "verify907-contact", at = new Date().toISOString(), plans = paidInFull(sql, [SAVED]);
const [plan] = sql(`SELECT country FROM payment_plans WHERE submission_id = '${SAVED}'`);
const [setting] = sql("SELECT value FROM portal_settings WHERE key = 'shortlist_v1'");
// A `skipped-` contact is never read from its GHL copy, so the player gets a contact of its own for the walk.
const contactCopy = residence => sql(`UPDATE player_contacts SET contact_copied_at = '${at}', contact_json = ${q(JSON.stringify({ id: CONTACT, firstName: "Pay", lastName: "Verify", email: "pay-funds-received@example.test", country: "CY", custom: residence ? { [RESIDENCE.fieldKey]: residence } : {} }))} WHERE contact_id = '${CONTACT}'`);
const savedCountry = () => sql(`SELECT country FROM payment_plans WHERE submission_id = '${SAVED}'`)[0]?.country;
sql(`INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('verify-closer','Verify Closer','verify-closer@example.test','closer','active',1,0,0) ON CONFLICT(id) DO UPDATE SET role='closer',status='active';
INSERT INTO credential(id,accountId,providerId,userId,password,createdAt,updatedAt) SELECT 'verify-closer-credential','verify-closer','credential','verify-closer',password,createdAt,updatedAt FROM credential WHERE userId='verify-admin' ON CONFLICT(userId,providerId) DO UPDATE SET password=excluded.password;
INSERT INTO price_list_closers(account_id,list_id,assigned_at,assigned_by) SELECT 'verify-closer',id,'${at}','verify-admin' FROM price_lists ORDER BY name LIMIT 1 ON CONFLICT(account_id) DO NOTHING;
UPDATE payment_plans SET country = 'CY' WHERE submission_id = '${SAVED}'; ${plans.pay};
INSERT INTO player_contacts(contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at) SELECT '${CONTACT}', first_name, last_name, email, status, list_json, added_by, created_at, updated_at FROM player_contacts WHERE contact_id = '${SEEDED}' ON CONFLICT(contact_id) DO NOTHING;
UPDATE onboarding_submissions SET ghl_contact_id = '${CONTACT}' WHERE id = '${SAVED}';
DELETE FROM player_videos WHERE id = 'verify907-v1'; INSERT INTO player_videos(id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES ('verify907-v1','${CONTACT}','Pay Verify','admin_review','${at}','${at}');
INSERT INTO ghl_fields(id, field_key, name, data_type, updated_at) VALUES ('${RESIDENCE.id}','${RESIDENCE.fieldKey}','${RESIDENCE.name}','TEXT','${at}') ON CONFLICT(id) DO NOTHING;
INSERT INTO portal_settings(key, value, updated_at) VALUES ('shortlist_v1','on','${at}') ON CONFLICT(key) DO UPDATE SET value = 'on'`);

const sessions = [], as = async (email, width) => { const s = await open({ width }); sessions.push(s); s.page.setDefaultTimeout(20_000); await signIn(s.context, s.base, { email, password: adminPassword() }); return s; };
try {
  const closer = await as("verify-closer@example.test", 1280), { page } = closer, posts = [];
  page.on("request", request => { if (request.method() !== "GET" && /\/api\/onboarding$/.test(request.url())) posts.push(request.url()); });
  await page.goto("/onboarding"); await settle(page);
  await page.getByRole("form", { name: "Player Onboarding" }).waitFor();
  const section = page.getByRole("region", { name: "Player", exact: true }), country = section.getByLabel("Player details", { exact: true }).locator("dt", { hasText: /^Country/ }).locator("..");
  const shown = async () => ({ value: (await country.locator("dd").innerText()).trim(), tag: await country.locator(".ds-source-tag").count() ? (await country.locator(".ds-source-tag").innerText()).trim() : "" });
  const pick = async item => {
    const answered = page.waitForResponse(res => res.url().includes(`id=${item.id}`));
    await page.locator('input[name="leadSearch"]').fill(item.digits);
    await page.getByRole("option", { name: new RegExp(`${item.name} Verify`) }).click();
    const body = await (await answered).json();
    await section.getByText(new RegExp(`Filled from ${item.name} Verify`)).waitFor();
    return body.lead;
  };
  const nameOf = code => (code ? new Intl.DisplayNames("en", { type: "region" }).of(code) : "");
  const blank = value => value.replace(/^(—|Not set|Missing|Required)$/i, "");
  for (const item of CASES) {
    const lead = await pick(item), seen = await shown();
    expect(`${item.ac}: GHL ${item.country}, residence ${item.residence ?? "none"}, phone ${item.phone ?? "none"}`, blank(seen.value) === item.shows && seen.tag === item.tag, `${seen.value || "blank"}, ${seen.tag || "no tag"}`);
    expect(`AC16 ${item.name}: the endpoint answers the country the form shows`, nameOf(lead.country) === blank(seen.value), lead.country || "blank");
    if (item.currency) { const currency = (await page.getByRole("combobox", { name: /^Currency/ }).innerText()).trim(); expect(`${item.ac}: the currency is ${item.currency}`, currency.startsWith(item.currency), currency); }
    if (item.zone) expect(`${item.ac}: the deadline is in ${item.zone}`, await page.getByText(`in the player's time zone (${item.zone})`).first().isVisible());
    await capture(closer, join(out, `lead-${item.name.toLowerCase()}`));
  }

  // The last lead's Country is blank. AC13: the save is refused at the field.
  await page.getByRole("button", { name: "Save registration" }).click();
  const dialog = page.getByRole("dialog"); await dialog.waitFor();
  expect("AC13 a blank Country refuses the save", await dialog.getByText("Choose the player's country.").isVisible() && posts.length === 0, `${posts.length} saves sent`);
  await capture(closer, join(out, "save-refused"));
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // AC14: another country drops the tag.
  await pick(CASES[3]);
  const before = await shown();
  await section.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByRole("combobox", { name: /^Country/ }).click();
  await page.getByRole("option", { name: "Spain", exact: true }).click();
  await dialog.getByRole("button", { name: "Save changes" }).click(); await dialog.waitFor({ state: "hidden" });
  const after = await shown();
  expect("AC14 another country drops the tag", before.tag === PHONE && after.value === "Spain" && after.tag === "", `${before.value}, ${before.tag}, then ${after.value}, ${after.tag || "no tag"}`);
  await capture(closer, join(out, "closer-changed-the-country"));
  // PR #911, fix round 1: the closer saves another phone while the lead still loads, then corrects the phone again after it loaded.
  const late = Promise.withResolvers(), dee = CASES[3], state = async () => { const { value, tag } = await shown(); return [value, tag, (await page.getByRole("combobox", { name: /^Currency/ }).innerText()).trim().slice(0, 3)].join(", "); };
  const typePhone = async national => {
    await section.getByRole("button", { name: "Edit", exact: true }).click();
    await dialog.getByRole("textbox", { name: /^WhatsApp number/ }).fill(national);
    await dialog.getByRole("button", { name: "Save changes" }).click(); await dialog.waitFor({ state: "hidden" });
  };
  held[dee.id] = late.promise;
  await page.locator('input[name="leadSearch"]').fill(dee.digits);
  await page.getByRole("option", { name: /Dee Verify/ }).click();
  await typePhone("202 555 0147");
  late.resolve();
  await section.getByText(/Filled from Dee Verify/).waitFor();
  const afterLate = await state();
  expect("a late answer keeps the closer's phone, and the country follows it", afterLate === `United States, ${PHONE}, USD` && await section.getByText("202 555 0147").isVisible() && await page.getByText("in the player's time zone (America/New York)").first().isVisible(), afterLate);
  await capture(closer, join(out, "late-answer-after-a-phone-edit"));
  await typePhone("416 555 0147");
  const corrected = await state();
  expect("a phone corrected later moves the country read from it", corrected.startsWith(`Canada, ${PHONE}`), corrected);
  await capture(closer, join(out, "phone-corrected-after-loading"));
  expect("AC17 no write reached GHL, and every lead was read", writes.length === 0 && reads.size === CASES.length, `${writes.length} writes, ${reads.size} leads read`);

  // AC15: the Shortlist form of a player whose GHL Country is CY, without and with a residence answer.
  const player = await as("pay-funds-received@example.test", 390);
  for (const [residence, shot] of [["", "shortlist-no-answer"], ["Italy", "shortlist-answered"]]) {
    contactCopy(residence);
    await player.page.goto("/player/shortlist"); await settle(player.page);
    await player.page.getByText("More profile fields (DOB, Residence)").click();
    const row = player.page.locator("dt", { hasText: "Country of residence" }).locator(".."), text = (await row.locator("dd").innerText()).trim();
    expect(`AC15 the Shortlist form, residence ${residence || "not answered"}`, residence ? text === residence : !/cyprus|^CY$/i.test(await player.page.locator("body").innerText()) && !blank(text), text || "blank");
    await row.scrollIntoViewIfNeeded(); await capture(player, join(out, shot));
  }

  // AC18: a registration saved with Cyprus stays so, in D1 and on its page.
  const admin = await as("verify-admin@example.test", 1280);
  await admin.page.goto(`/approvals/${SAVED}`); await settle(admin.page);
  expect("AC18 the saved registration still has country CY", savedCountry() === "CY", savedCountry());
  await capture(admin, join(out, "saved-registration"), { fullPage: true });
} catch (error) { expect("the walk ran", false, String(error.message).split("\n").slice(0, 4).join(" ")); if (sessions.length) await capture(sessions.at(-1), join(out, "failed"), { fullPage: true }).catch(() => undefined); }
finally {
  for (const session of sessions) await session.close();
  stub.close(); stub.closeAllConnections();
  sql(`DELETE FROM player_videos WHERE id = 'verify907-v1'; DELETE FROM shortlist_drafts WHERE contact_id = '${CONTACT}'; UPDATE payment_plans SET country = ${q(plan.country)} WHERE submission_id = '${SAVED}'; ${plans.undo};
    UPDATE onboarding_submissions SET ghl_contact_id = '${SEEDED}' WHERE id = '${SAVED}'; DELETE FROM player_contacts WHERE contact_id = '${CONTACT}';
    ${setting ? `UPDATE portal_settings SET value = ${q(setting.value)} WHERE key = 'shortlist_v1'` : "DELETE FROM portal_settings WHERE key = 'shortlist_v1'"}`);
}
console.log(`Evidence: ${out}`);
process.exit(results.every(Boolean) ? 0 : 1);
