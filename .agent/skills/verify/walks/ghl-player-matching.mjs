#!/usr/bin/env node
// Opportunity matching and Apply for active players migrated from GHL (#876), on the local server with GHL as a stub in this process (made-up people only).
//   GHL_STUB_BASE=http://127.0.0.1:4987 mise exec node@22.13.0 -- node .agent/skills/verify/scripts/launch.mjs --port 3176
//   mise exec node@22.13.0 -- node .agent/skills/verify/walks/ghl-player-matching.mjs
// Local only. By SQL it adds accounts, empty contact rows, CV answers and opportunities (prefix verify876) and makes pay-funds-received@example.test live; the contact copies come from the stub through
// "Sync with GHL". Every level, position and refresh after that goes through the app. It removes its rows at the end (`--keep` leaves them). The next launch writes the seed player's plan back.
import { execFile } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { ADMIN_EMAIL, PORTAL, adminPassword, baseOf, capture, evidenceDir, open, settle, signIn, stateDir } from "../scripts/lib.mjs";

const out = evidenceDir("ghl-player-matching-876"), results = [], base = baseOf(), PORT = 4987, LEVEL = "QLlLDsofbMdl5ZRlrfq0", LIVE = "seed-pay-funds_received";
const expect = (name, ok, detail = "") => { results.push({ name, ok: Boolean(ok), detail: String(detail) }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ---------- GHL ---------- */
const FIELDS = [["pp", "Primary Position", "primary_position"], ["sp", "Secondary Position", "secondary_position"], ["po", "Position/s", "positions"], ["ph", "Passports Held", "passports_held"], ["pc", "Countries Preferred", "countries_preferred"],
  ["cv", "Approved CV Link", "approved_cv_link"], ["vh", "Video Highlights Link", "video_highlights_link"], ["tp", "FXP Total Price", "fxp_total_price"], ["ap", "Total Amount Paid", "total_amount_paid"], ["cc", "Current Club", "current_club"],
  [LEVEL, "What level are you currently playing?", "application_playing_level"]].map(([id, name, key]) => ({ id: id === LEVEL ? id : `verify876-${id}`, name, fieldKey: `contact.${key}`, dataType: "TEXT" }));
const born = years => `${new Date().getUTCFullYear() - years}-01-01`;
const FULL = { po: "Striker", ph: "Germany", pc: "Germany", cv: "https://files.example.test/cv.pdf", vh: "https://youtu.be/dQw4w9WgXcQ", [LEVEL]: "Semi Pro" };
const omit = (...keys) => Object.fromEntries(Object.entries(FULL).filter(([key]) => !keys.includes(key)));
const PEOPLE = {
  full: { name: "Fay Full", dob: born(21), values: FULL }, answers: { name: "Cal Answers", values: omit("po") }, old: { name: "Ola Older", dob: born(35), values: FULL }, http: { name: "Hal Http", dob: born(21), values: { ...FULL, cv: "http://files.example.test/cv.pdf" } },
  nocv: { name: "Nia Nocv", dob: born(21), values: omit("cv") }, paused: { name: "Pam Paused", dob: born(21), values: FULL, status: "paused" }, done: { name: "Dov Done", dob: born(21), values: FULL, status: "completed" },
  owing: { name: "Otis Owing", dob: born(21), values: { ...FULL, tp: "2500", ap: "1000" } }, nolevel: { name: "Lev Nolevel", dob: born(21), values: omit(LEVEL) }, novideo: { name: "Vic Novideo", dob: born(21), values: omit("vh") },
  gaps: { name: "Gus Gaps", values: {} }, range: { name: "Ria Range", dob: born(21), values: FULL }, plain: { name: "Pia Plain", dob: born(21), values: { ...FULL, po: "Goalkeeper", [LEVEL]: "Amateur" } },
  sibling: { name: "Sia Sibling", dob: born(21), values: FULL }, own: { name: "Oto Own", values: { [LEVEL]: "Semi Pro" } },
  bare: { name: "Bea Bare", dob: born(21), values: { ...FULL, cv: "files.example.test/cv.pdf", cc: "https://files.example.test/cv.pdf" } }, draft: { name: "Dee Draft", dob: born(21), values: omit("po") },
  second: { name: "Sam Second", dob: born(21), values: { ...omit("po"), pp: "ST", sp: "RW" } }, nocopy: { name: "Nora Nocopy", dob: born(21), values: omit("po") },
};
const idOf = key => `verify876-${key}`, asFields = values => Object.entries(values).map(([id, value]) => ({ id: id === LEVEL ? id : `verify876-${id}`, value }));
const contacts = new Map(Object.entries(PEOPLE).map(([key, person]) => [idOf(key), { id: idOf(key), type: "player", firstName: person.name.split(" ")[0], lastName: person.name.split(" ")[1], email: `${idOf(key)}@example.test`,
  tags: ["pro_pathway", person.status === "completed" ? "program_completed" : "shortlist_completed"], ...(person.dob ? { dateOfBirth: person.dob } : {}), customFields: asFields(person.values) }]));
const inGhl = (key, changes) => { const contact = contacts.get(idOf(key)), rest = contact.customFields.filter(field => !asFields(changes).some(changed => changed.id === field.id)); contact.customFields = [...rest, ...asFields(changes)]; };
/** While set, a contact search is answered with what GHL had when it was asked, but only after this resolves: a slow read. */
let slowRead = null;
const stub = createServer((request, response) => {
  let body = ""; request.on("data", part => { body += part; }); request.on("end", () => {
    const answer = (value, status = 200) => { response.writeHead(status, { "content-type": "application/json" }); response.end(JSON.stringify(value)); }, path = request.url.split("?")[0];
    if (path.startsWith("/locations/")) return answer({ customFields: FIELDS });
    if (path === "/contacts/search") { const { page = 1, pageLimit = 100 } = JSON.parse(body || "{}"), all = [...contacts.values()]; const found = { contacts: structuredClone(all.slice((page - 1) * pageLimit, page * pageLimit)), total: all.length };
      if (slowRead) { const { asked, release } = slowRead; slowRead = null; asked(); return release.then(() => answer(found)); } return answer(found); }
    const found = request.method === "GET" && contacts.get(decodeURIComponent(path.replace("/contacts/", "")));
    return found ? answer({ contact: found }) : answer({ message: "unknown" }, 400);
  });
});
await new Promise((ready, failed) => stub.once("error", failed).listen(PORT, "127.0.0.1", ready));

/* ---------- The local database ---------- */
const WRANGLER = join(PORTAL, "node_modules/.bin/wrangler"), D1_FILES = join(PORTAL, ".wrangler/state/v3/d1/miniflare-D1DatabaseObject"), d1File = join(D1_FILES, readdirSync(D1_FILES).find(name => /^[0-9a-f]+\.sqlite$/.test(name)));
const sql = async text => { try { await promisify(execFile)(WRANGLER, ["d1", "execute", "portal-db-local", "--local", "--json", "--command", text], { cwd: PORTAL, encoding: "utf8", maxBuffer: 1e8 }); } catch (error) { throw new Error(`wrangler failed: ${String(error.stdout).slice(0, 400)}`); } };
const read = text => { const database = new DatabaseSync(d1File, { readOnly: true }); try { return database.prepare(text).all(); } finally { database.close(); } };
const AT = "2026-11-01T00:00:00.000Z", today = new Date().toISOString().slice(0, 10), seeded = read("SELECT 1 FROM player_seed").length > 0;
const CLEAN = `DELETE FROM opportunity_requests WHERE opportunity_id LIKE 'verify876%'; DELETE FROM opportunities WHERE id LIKE 'verify876%'; DELETE FROM notifications WHERE account_id LIKE 'verify876%' OR href LIKE '%verify876%' OR kind = 'opportunity_request_new';
  DELETE FROM player_cv_answers WHERE contact_id LIKE 'verify876%'; DELETE FROM player_level_ranges WHERE contact_id LIKE 'verify876%'; DELETE FROM onboarding_submissions WHERE id LIKE 'verify876%'; DELETE FROM player_pause WHERE contact_id LIKE 'verify876%';
  DELETE FROM player_account_contacts WHERE contact_id LIKE 'verify876%'; DELETE FROM player_contacts WHERE contact_id LIKE 'verify876%'; DELETE FROM audit_events WHERE metadata_json LIKE '%verify876%' OR affected_user_id LIKE 'verify876%';
  DELETE FROM session WHERE userId LIKE 'verify876%'; DELETE FROM credential WHERE userId LIKE 'verify876%'; DELETE FROM account WHERE id LIKE 'verify876%'; DELETE FROM ghl_fields WHERE id LIKE 'verify876%'`;
const player = ([key, { name, status = "active" }]) => `INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('${idOf(key)}','${name}','${idOf(key)}@example.test','player','active',1,0,0);
  INSERT INTO credential(id, accountId, providerId, userId, password) SELECT '${idOf(key)}','${idOf(key)}','credential','${idOf(key)}', password FROM credential WHERE userId = (SELECT id FROM account WHERE email = '${ADMIN_EMAIL}') AND providerId = 'credential';
  INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at,migrated_live_at,ghl_status) VALUES ('${idOf(key)}','${name.split(" ")[0]}','${name.split(" ")[1]}','${idOf(key)}@example.test','${status}','import','${AT}','${AT}','${AT}','${status}');
  INSERT INTO player_account_contacts(account_id,contact_id,created_by) VALUES ('${idOf(key)}','${idOf(key)}','verify876')`;
const role = (id, country, division, position, passport, min, max, on = today) => `INSERT INTO opportunities(id,country,level_tier,position,kind,opportunity_on,passport,age_min,age_max,created_at,updated_at,division,positions_json,status,timing)
  VALUES ('verify876-${id}','${country}','Semi Pro','${position}','trial','${on}','${passport}',${min},${max},'${AT}','${AT}','${division}','["${position}"]','open','January 2027')`;
await sql(`${CLEAN}; INSERT OR IGNORE INTO player_seed(id, apply_id, applied_by, applied_at) VALUES (1,'verify876','verify876','${AT}'); ${Object.entries(PEOPLE).map(player).join("; ")};
  INSERT INTO player_cv_answers(contact_id,answers,submitted_answers,updated_at) VALUES ('verify876-answers','{}','{"position":"ST, RW","personal":{"dob":"${born(20)}"}}','${AT}'), ('verify876-draft','{"position":"ST, DOB 2005-07-03"}',NULL,'${AT}');
  INSERT INTO onboarding_submissions(id,status,files_json,answers_json,player_email,submitted_at,ghl_contact_id,player_account_id,flow_version) VALUES ('verify876-own','approved','[]','{}','guardian876@example.test','${AT}','verify876-sibling','verify876-own',1);
  ${role("de", "DE", "Verify Regional", "ST", "eu", 18, 24, "2026-12-01")}; ${role("th", "TH", "Verify Thai", "ST", "any", null, null)}; ${role("old", "SE", "Verify Veterans", "ST", "any", 30, null)}; ${role("gk", "SE", "Verify Keepers", "GK", "any", 18, 24)};
  UPDATE payment_plans SET playing_level = 'Semi Pro', profile_json = '{"dateOfBirth":"${born(21)}","passports":"Germany","positions":["ST"]}' WHERE submission_id = 'seed-sub-funds-received';
  INSERT INTO payment_plan_extras(submission_id, profile_live_at, club_outreach_started_at) VALUES ('seed-sub-funds-received','${AT}','${AT}') ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at, club_outreach_started_at = excluded.club_outreach_started_at`);

/* ---------- The pages ---------- */
const sessions = [];
const as = async (email, width) => { const session = await open({ width }); sessions.push(session); await signIn(session.context, session.base, { email, password: adminPassword() }); return session; };
const visit = async (session, path) => { await session.page.goto(path); await settle(session.page); };
const post = (session, path, data, method = "post") => session.page.request[method](`${base}${path}`, { data, headers: { origin: base } });
const until = async check => { for (const end = Date.now() + 15_000; Date.now() < end;) { if (await Promise.resolve().then(check).catch(() => false)) return true; await new Promise(done => setTimeout(done, 200)); } return false; };
const ROLES = { de: "Germany · Verify Regional", th: "Thailand · Verify Thai", old: "Sweden · Verify Veterans", gk: "Sweden · Verify Keepers" };
/** Home's count, the roles on Fits me in their order, and what the page says is locked. The page shows titles in capitals, and `innerText` gives them so. */
const seen = async session => {
  const { page } = session;
  await visit(session, "/player/home"); await page.getByText("New opportunities that fit you").waitFor({ timeout: 10_000 }).catch(() => undefined);
  const home = await page.locator("main").innerText(), tile = Number(/(\d+)\s+New opportunities that fit you/i.exec(home.replace(/\n+/g, " "))?.[1] ?? NaN);
  await visit(session, "/player/opportunities"); const text = await page.locator("main").innerText();
  const fits = Object.entries(ROLES).map(([id, title]) => [id, text.toLowerCase().indexOf(title.toLowerCase())]).filter(([, at]) => at >= 0).sort((a, b) => a[1] - b[1]).map(([id]) => id);
  return { tile, fits, homeCv: /To unlock Apply/i.test(home) && home.includes("Approved CV"), pageCv: text.includes("Apply opens once your CV is approved."), strong: (text.match(/Strong fit/gi) ?? []).length, text };
};
const copy = key => { const row = read(`SELECT list_json, contact_json FROM player_contacts WHERE contact_id = '${idOf(key)}'`)[0]; return { list: JSON.parse(row.list_json), custom: JSON.parse(row.contact_json).custom ?? {} }; };
const listRow = async key => { await visit(admin, `/players?tab=all&q=${encodeURIComponent(PEOPLE[key].name)}`); return (await admin.page.locator("tbody tr", { hasText: PEOPLE[key].name }).first().innerText()).replace(/\s+/g, " "); };
const syncAll = async () => { const answer = await admin.page.request.post(`${base}/api/players/sync/cron`, { headers: { "x-fxp-cron": readFileSync(join(stateDir(), "cron.secret"), "utf8").trim() } }); return answer.status(); };

let admin, /** Puts the seeded flow-2 player's contact row back. */ restore = "";
try {
  admin = await as(ADMIN_EMAIL, 1280);
  // The first copy of each player: the staff refresh, as "Sync with GHL" sends it.
  for (const key of Object.keys(PEOPLE)) { const answer = await post(admin, `/api/players/${idOf(key)}/refresh`, {}); if (answer.status() !== 200) throw new Error(`refresh ${key} answered ${answer.status()}`); }

  const full = await as(`${idOf("full")}@example.test`, 390);
  await visit(full, "/player/home"); await capture(full, `${out}/1-home-full`, { fullPage: true });
  let view = await seen(full);
  expect("AC1, AC2 a contact with a date of birth and only Position/s sees the roles for its age and position under Fits me", same([...view.fits].sort(), ["de", "th"]), view.fits.join(", "));
  expect("AC3 the role in the preferred region leads and is the one Strong fit, though the other is newer", view.fits[0] === "de" && view.strong === 1, `${view.fits.join(" before ")}; strong ${view.strong}`);
  expect("AC10 Home's count is the number of roles on Fits me", view.tile === view.fits.length, `${view.tile}`);
  expect("AC8 an https CV link: no CV lock on Home or Opportunities", !view.homeCv && !view.pageCv);
  await capture(full, `${out}/2-fits-me-full`, { fullPage: true });
  await full.page.getByRole("button", { name: "Request this opportunity" }).first().click();
  await full.page.getByRole("checkbox", { name: /I believe I meet the requirements/ }).check({ force: true });
  const sent = full.page.waitForResponse(answer => answer.url().endsWith("/api/player/opportunities/requests"));
  await full.page.getByRole("button", { name: "Send request" }).click();
  const status = (await sent).status(); await settle(full.page);
  expect("AC4 Request this opportunity answers 200 and saves one row", status === 200 && same(read("SELECT opportunity_id, account_id, status FROM opportunity_requests WHERE account_id = 'verify876-full'"), [{ opportunity_id: "verify876-de", account_id: "verify876-full", status: "requested" }]), status);
  await visit(full, "/player/opportunities"); await full.page.getByRole("tab", { name: "Requested" }).click(); await capture(full, `${out}/3-requested-full`, { fullPage: true });
  expect("AC4 the request is on Requested after a reload", await full.page.getByRole("article", { name: ROLES.de }).count() === 1);

  await visit(admin, `/players/${idOf("full")}?open=requests`); expect("AC8 Fay Full: her page has no lock line", await admin.page.getByRole("heading", { name: "Opportunity requests" }).count() === 1 && await admin.page.getByText("Requests locked").count() === 0);
  await visit(admin, "/opportunities?tab=requests"); const row = admin.page.locator("tr.ds-table-row--action", { hasText: "Fay Full" }).first(), rowText = (await row.innerText()).replace(/\s+/g, " ");
  await capture(admin, `${out}/4-staff-requests`);
  expect("AC8, AC10 the staff row has the level and passport and no lock", rowText.includes("Semi Pro") && !/below|not known|locked/i.test(rowText), rowText);
  await row.getByText("Fay Full").first().click(); await admin.page.getByRole("dialog").waitFor(); await settle(admin.page); const preview = (await admin.page.getByRole("dialog").innerText()).replace(/\s+/g, " ");
  await capture(admin, `${out}/5-staff-preview`);
  expect("AC10 the staff preview reads the position from Position/s", preview.includes("Striker") && !preview.includes("Requests locked"));

  const answers = await as(`${idOf("answers")}@example.test`, 390); view = await seen(answers);
  expect("AC2, AC7 position and age from the CV answers alone", same([...view.fits].sort(), ["de", "th"]) && view.tile === 2, `${view.fits.join(", ")}; Home ${view.tile}`);
  const old = await as(`${idOf("old")}@example.test`, 390); view = await seen(old);
  expect("AC1 aged 35: the 18 to 24 role is out and the 30 up role is in", same([...view.fits].sort(), ["old", "th"]) && view.tile === 2, view.fits.join(", "));
  const own = await as(`${idOf("own")}@example.test`, 390); view = await seen(own);
  expect("AC14 a sibling's contact on the player's registration supplies nothing", view.fits.length === 0 && !(view.tile > 0), `${view.fits.length} roles; Home ${view.tile}`);

  for (const [key, reason] of [["bare", "cv_missing"], ["http", "cv_missing"], ["nocv", "cv_missing"], ["paused", "membership_paused"], ["done", "membership_completed"], ["owing", "balance_outstanding"], ["nolevel", "level_missing"], ["novideo", "video_missing"]]) {
    const session = await as(`${idOf(key)}@example.test`, 390), answer = await post(session, "/api/player/opportunities/requests", { opportunityId: "verify876-th", confirmed: true }), body = await answer.json();
    expect(`${reason === "cv_missing" ? "AC8" : "AC9"} ${PEOPLE[key].name}: the API answers 409 with ${reason} alone`, answer.status() === 409 && same(body.reasons?.map(item => item.reason), [reason]), `${answer.status()} ${body.reasons?.map(item => item.reason)}`);
    if (reason !== "cv_missing") continue;
    view = await seen(session); expect(`AC8 ${PEOPLE[key].name}: the lock is on Home and on Opportunities`, view.homeCv && view.pageCv);
    await capture(session, `${out}/6-locked-${key}`, { fullPage: true });
    await visit(admin, `/players/${idOf(key)}?open=requests`); const line = admin.page.getByText("Requests locked: no approved CV"); expect(`AC8 ${PEOPLE[key].name}: the staff lock line is on the player's page`, await line.count() === 1);
    await line.scrollIntoViewIfNeeded(); await capture(admin, `${out}/6-staff-lock-${key}`);
  }
  expect("AC9 no refused player has a request", read("SELECT 1 FROM opportunity_requests WHERE account_id LIKE 'verify876%'").length === 1);

  const flow2 = await as("pay-funds-received@example.test", 390); await visit(flow2, "/player/home"); // The first Home of a fresh seed opens the onboarding step.
  view = await seen(flow2);
  expect("AC5 a flow-2 player still matches by the plan: Home and Fits me", same([...view.fits].sort(), ["de", "th"]) && view.tile === 2, `${view.fits.join(", ")}; Home ${view.tile}`);
  await capture(flow2, `${out}/7-flow-2-fits-me`, { fullPage: true });
  expect("AC5 and still requests", (await post(flow2, "/api/player/opportunities/requests", { opportunityId: "verify876-th", confirmed: true })).status() === 200 && read(`SELECT 1 FROM opportunity_requests WHERE account_id = '${LIVE}' AND opportunity_id = 'verify876-th'`).length === 1);

  // A request from before the match changed, by a player whose only position is in a CV draft.
  await sql(`INSERT INTO opportunity_requests(id,opportunity_id,account_id,status,created_at,status_at) VALUES ('verify876-draft','verify876-th','verify876-draft','requested','${AT}','${AT}')`);
  const drafted = await admin.page.request.get(`${base}/api/opportunity-requests/verify876-draft`), draftBody = await drafted.text();
  expect("AC2 a CV draft gives staff no position and none of its text", drafted.status() === 200 && draftBody.includes('"positions":[]') && !draftBody.includes("2005-07-03"), drafted.status());

  await visit(admin, `/players/${idOf("gaps")}`); await capture(admin, `${out}/8-detail-gaps`);
  const LABELS = ["Passport not recorded", "No positions", "Date of birth missing", "Level not set"], alert = admin.page.locator(".fxp-alert", { hasText: "Missing for opportunity matching" });
  expect("AC13 Player Detail names the four missing fields as links", same(await alert.getByRole("link").allInnerTexts(), LABELS));
  await alert.getByRole("link", { name: "Level not set" }).click(); await admin.page.getByRole("dialog").waitFor(); await capture(admin, `${out}/9-detail-gaps-edit`);
  const form = await admin.page.getByRole("dialog").innerText(); expect("AC13 a link opens Edit player with those fields", ["Date of Birth", "Primary Position", "Level", "Passport"].every(label => form.includes(label)));
  await visit(admin, `/players/${idOf("full")}`); expect("AC13 a player with all four has no alert", await alert.count() === 0);

  // The level and Position/s change in GHL, with other fields that must not follow.
  let line = await listRow("plain"); expect("before: Pia is an Amateur goalkeeper", line.includes("Amateur") && line.includes("GK"), line);
  const before = copy("plain"); inGhl("plain", { po: "Striker, Winger", [LEVEL]: "Entry Pro", ph: "Brazil", cc: "New FC", cv: "" });
  expect("the regular sync answers 200", await syncAll() === 200);
  line = await listRow("plain"); await capture(admin, `${out}/10-players-after-sync`);
  expect("AC11 the sync shows the new level and positions in the Players list", line.includes("Entry Pro") && line.includes("ST") && !line.includes("GK"), line);
  const after = copy("plain"); expect("AC11 and changes nothing else of the copy", same({ ...after.list, level: before.list.level, listedPositions: before.list.listedPositions }, before.list) && same({ ...after.custom, "contact.positions": before.custom["contact.positions"], "contact.application_playing_level": before.custom["contact.application_playing_level"] }, before.custom));
  const plain = await as(`${idOf("plain")}@example.test`, 390); view = await seen(plain); expect("AC11 and matching follows", same([...view.fits].sort(), ["de", "th"]) && view.tile === 2, view.fits.join(", "));

  // What the regular sync must leave alone: a field GHL no longer has, a player with no contact copy, and the level and positions of a new-flow player.
  const liveContact = read(`SELECT ghl_contact_id AS id FROM onboarding_submissions WHERE id = 'seed-sub-funds-received'`)[0].id, quoted = value => (value === null ? "NULL" : `'${String(value).replaceAll("'", "''")}'`);
  const seedRow = read(`SELECT first_name, last_name, email, list_json, contact_json, contact_copied_at FROM player_contacts WHERE contact_id = '${liveContact}'`)[0];
  if (!seedRow) throw new Error("The seeded flow-2 player has no contact row; launch again without --no-seed.");
  restore = `UPDATE player_contacts SET ${Object.entries(seedRow).map(([column, value]) => `${column} = ${quoted(value)}`).join(", ")} WHERE contact_id = '${liveContact}'`;
  await sql(`UPDATE player_contacts SET contact_json = '{}' WHERE contact_id = '${idOf("nocopy")}';
    UPDATE player_contacts SET (list_json, contact_json, contact_copied_at) = (SELECT list_json, contact_json, contact_copied_at FROM player_contacts WHERE contact_id = '${idOf("full")}') WHERE contact_id = '${liveContact}'`);
  const flowCopy = () => read(`SELECT list_json, contact_json FROM player_contacts WHERE contact_id = '${liveContact}'`)[0], flowBefore = flowCopy();
  contacts.set(liveContact, { ...contacts.get(idOf("full")), id: liveContact, customFields: asFields({ ...FULL, po: "Goalkeeper", [LEVEL]: "Amateur" }) });
  contacts.get(idOf("second")).customFields = asFields({ pp: "ST" }); inGhl("nocopy", { po: "Striker" });
  expect("the next regular sync answers 200", await syncAll() === 200);
  expect("AC5 the sync leaves a flow-2 player's level and positions, though GHL has others", same(flowCopy(), flowBefore));
  view = await seen(flow2); expect("AC5 and they match as before it", same([...view.fits].sort(), ["de", "th"]), view.fits.join(", "));
  const kept2 = copy("second"); line = await listRow("second");
  expect("a Secondary Position and a level GHL no longer has stay in both copies", line.includes("ST") && line.includes("RW") && line.includes("Semi Pro") && same([kept2.custom["contact.secondary_position"], kept2.custom["contact.application_playing_level"]], ["RW", "Semi Pro"]), line);
  line = await listRow("nocopy"); const nocopy = await as(`${idOf("nocopy")}@example.test`, 390); view = await seen(nocopy);
  expect("AC10, AC11 with no contact copy, Players and matching both have the synced Position/s", line.includes("ST") && same([...view.fits].sort(), ["de", "th"]) && view.tile === 2, `${line}; ${view.fits.join(", ")}; Home ${view.tile}`);

  // A sync that read GHL before a later one, and writes after it.
  let release, asked; const read1 = new Promise(done => { asked = done; }); slowRead = { asked, release: new Promise(done => { release = done; }) };
  inGhl("plain", { po: "Goalkeeper", [LEVEL]: "Amateur" }); const slowSync = syncAll(); await read1;
  inGhl("plain", { po: "Striker, Left Winger", [LEVEL]: "Mid-Level Pro" }); const quick = await syncAll(), newer = copy("plain"); release();
  expect("an earlier read that writes last does not bring back its level and positions", quick === 200 && await slowSync === 200 && same(copy("plain"), newer) && newer.custom["contact.application_playing_level"] === "Mid-Level Pro", JSON.stringify([newer.list.level, newer.list.listedPositions]));

  // A range set in the portal (GHL is read-only here, so GHL keeps its own level) through the three refreshes and an unrelated save.
  const RANGE = "Entry Semi Pro to High Semi Pro", saved = () => read(`SELECT * FROM player_level_ranges WHERE contact_id = '${idOf("range")}'`);
  expect("staff set the range", (await post(admin, `/api/players/${idOf("range")}/level`, { from: "Entry Semi Pro", to: "High Semi Pro" }, "put")).status() === 200);
  const kept = saved(); inGhl("range", { [LEVEL]: "Amateur", po: "Striker, Right Winger" });
  const holds = async when => { const text = await listRow("range"), { list, custom } = copy("range");
    expect(`${when}: the range shows, with its upper end in both copies`, text.includes(RANGE) && list.level === "High Semi Pro" && !list.levelFrom && custom["contact.application_playing_level"] === "High Semi Pro" && same(saved(), kept), `${list.level} / ${custom["contact.application_playing_level"]}`);
    expect(`${when}: the new positions are there`, text.includes("RW"), text); };
  await syncAll(); await holds("AC15 after the regular sync"); await capture(admin, `${out}/11-range-after-sync`);
  await visit(admin, `/players/${idOf("range")}`); await admin.page.getByRole("button", { name: "Sync with GHL" }).click(); await admin.page.getByText("Synced with GHL.").waitFor(); await capture(admin, `${out}/12-range-after-staff-refresh`);
  await holds("AC16 after Sync with GHL");
  await sql(`UPDATE player_contacts SET contact_copied_at = '${AT}' WHERE contact_id = '${idOf("range")}'`);
  const range = await as(`${idOf("range")}@example.test`, 390); view = await seen(range);
  expect("AC16 the player's page refreshed the stale copy in the background", await until(() => read(`SELECT contact_copied_at AS at FROM player_contacts WHERE contact_id = '${idOf("range")}'`)[0].at !== AT));
  await holds("AC16 after the background refresh");
  await visit(admin, `/players/${idOf("range")}?tab=ghl&edit=1`); const edit = admin.page.getByRole("dialog"); await edit.waitFor(); await edit.getByLabel("Instagram Handle").or(edit.getByLabel("Last Name")).first().fill("Ranger"); await edit.getByRole("button", { name: /^Save/ }).click(); await edit.waitFor({ state: "detached" }); await settle(admin.page);
  PEOPLE.range.name = read(`SELECT first_name || ' ' || last_name AS name FROM player_contacts WHERE contact_id = '${idOf("range")}'`)[0].name;
  await capture(admin, `${out}/13-range-after-edit`); await holds("AC15, AC16 after an unrelated save in Edit player");
  view = await seen(range); expect("the player still matches at the range's upper end", same([...view.fits].sort(), ["de", "th"]), view.fits.join(", "));
} finally {
  const noise = sessions.flatMap(({ log }) => [...log.network.map(line => `${log.width}: ${line}`), ...log.pageErrors.map(line => `${log.width}: ${line}`)]);
  writeFileSync(join(out, "results.json"), JSON.stringify({ results, network: noise }, null, 2));
  await Promise.all(sessions.map(session => session.close())); stub.close();
  if (!process.argv.includes("--keep")) await sql(`${restore && `${restore}; `}${CLEAN}; DELETE FROM ghl_fields WHERE id = '${LEVEL}'${seeded ? "" : "; DELETE FROM player_seed WHERE apply_id = 'verify876'"}`);
}
const failed = results.filter(result => !result.ok).length;
console.log(`${results.length - failed} of ${results.length} passed. Evidence: ${out}`);
process.exit(failed ? 1 : 0);
