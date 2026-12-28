#!/usr/bin/env node
// Player requests on Opportunities (#862), on the local server: the tabs, the table, the preview, Not a fit with its internal note, the refusals, the bells, the Dashboard and the sidebar count.
//   mise exec node@22.13.0 -- node .agent/skills/verify/scripts/launch.mjs --port 3147
//   mise exec node@22.13.0 -- node .agent/skills/verify/walks/player-requests.mjs [--only=start,previews]
// Local only. By SQL it adds staff, players, a guardian, a partner, opportunities and requests (all made up, prefix verify862), puts one small PDF in the local file store, makes
// pay-funds-received@example.test live and pay-funds-received-split@example.test ask for a role, and removes its rows again. The next launch writes the seed players' plans back.
import { execFile } from "node:child_process";
import { readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { ADMIN_EMAIL, PORTAL, adminPassword, capture, evidenceDir, open, settle, signIn } from "../scripts/lib.mjs";

const out = evidenceDir("player-requests-862"), results = [], began = Date.now(), HOUR = 3_600_000, WRANGLER = join(PORTAL, "node_modules/.bin/wrangler"), NOTE = "Too slow for this club, try a lower level";
const expect = (name, ok, detail = "") => { results.push(Boolean(ok)); console.log(`${String(Math.round((Date.now() - began) / 1000)).padStart(3)}s ${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`); };
const wrangler = async args => { try { return (await promisify(execFile)(WRANGLER, args, { cwd: PORTAL, encoding: "utf8", maxBuffer: 1e8 })).stdout; } catch (error) { throw new Error(`wrangler ${args[0]} failed: ${String(error.stdout).slice(0, 300)}`); } };
const sql = async text => JSON.parse(await wrangler(["d1", "execute", "portal-db-local", "--local", "--json", "--command", text])).flatMap(part => part.results ?? []);
const D1_FILES = join(PORTAL, ".wrangler/state/v3/d1/miniflare-D1DatabaseObject"), d1File = join(D1_FILES, readdirSync(D1_FILES).find(name => /^[0-9a-f]+\.sqlite$/.test(name)));
/** A SELECT while the pages work. Read only and in this process: a second `wrangler d1 execute` beside the server can make the server's own write fail ("Failed to get session commit token"). */
const read = text => { const database = new DatabaseSync(d1File, { readOnly: true }); try { return database.prepare(text).all(); } finally { database.close(); } };
const ago = hours => new Date(Date.now() - hours * HOUR).toISOString(), today = ago(0).slice(0, 10);
const LIVE = "seed-pay-funds_received", UNPAID = "seed-pay-funds_received_split", CV_KEY = "cv/verify862-late/cv.pdf";
const CLEAN = `DELETE FROM opportunity_responses WHERE request_id IN (SELECT id FROM opportunity_requests WHERE opportunity_id LIKE 'verify862%');
  DELETE FROM opportunity_requests WHERE opportunity_id LIKE 'verify862%'; DELETE FROM opportunity_presentations WHERE opportunity_id LIKE 'verify862%'; DELETE FROM opportunities WHERE id LIKE 'verify862%';
  DELETE FROM opportunity_request_pauses WHERE account_id LIKE 'verify862%'; DELETE FROM partner_opportunities WHERE partner_id LIKE 'verify862%'; DELETE FROM partners WHERE id LIKE 'verify862%';
  DELETE FROM notifications WHERE account_id LIKE 'verify862%' OR href LIKE '%verify862%' OR kind IN ('opportunity_request_new', 'opportunity_answer', 'partner_opportunity');
  DELETE FROM player_video_youtube WHERE video_id LIKE 'verify862%'; DELETE FROM player_videos WHERE id LIKE 'verify862%'; DELETE FROM player_cvs WHERE contact_id LIKE '%verify862%'; DELETE FROM player_cv_answers WHERE contact_id LIKE '%verify862%'; DELETE FROM player_level_ranges WHERE contact_id LIKE '%verify862%'; DELETE FROM player_account_contacts WHERE account_id LIKE 'verify862%'; DELETE FROM player_contacts WHERE contact_id LIKE '%verify862%';
  DELETE FROM plan_events WHERE submission_id LIKE 'verify862%'; DELETE FROM onboarding_submissions WHERE id LIKE 'verify862%'; DELETE FROM user_hub_access WHERE user_id LIKE 'verify862%'; DELETE FROM session WHERE userId LIKE 'verify862%'; DELETE FROM credential WHERE userId LIKE 'verify862%';
  DELETE FROM audit_events WHERE actor_user_id LIKE 'verify862%' OR affected_user_id LIKE 'verify862%'; DELETE FROM account WHERE id LIKE 'verify862%'`;
const account = (id, name, kind, status = "active") => `INSERT INTO account(id, name, email, role, status, emailVerified, password_reset_required, must_change_password) VALUES ('${id}','${name}','${id}@example.test','${kind}','${status}',1,0,0)`;
const login = id => `INSERT INTO credential(id, accountId, providerId, userId, password) SELECT '${id}','${id}','credential','${id}', password FROM credential WHERE userId = (SELECT id FROM account WHERE email = 'verify-admin@example.test') AND providerId = 'credential'`;
const migrated = (id, name, status = "active", copy = {}, contact = id) => `${account(id, name, "player")}; INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at,migrated_live_at,ghl_status,list_json)
  VALUES ('${contact}','${name.split(" ")[0]}','${name.split(" ")[1]}','${id}@example.test','${status}','import','${ago(900)}','${ago(900)}','${ago(900)}','${status}','${JSON.stringify({ level: "Semi Pro", ...copy })}');
  INSERT INTO player_account_contacts(account_id,contact_id,created_by) VALUES ('${id}','${contact}','verify862')`;
const role = (id, country, division, status = "open", archived = false, position = "GK") => `INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, created_at, updated_at, division, positions_json, status, archived_at, age_min, age_max, timing)
  VALUES ('${id}','${country}','Semi Pro','${position}','trial','${today}','any','${ago(400)}','${ago(400)}','${division}','["${position}"]','${status}',${archived ? `'${ago(5)}'` : "NULL"},18,26,'January 2027')`;
const ask = (id, opportunity, who, hours, status = "requested", by = who) => `INSERT INTO opportunity_requests(id, opportunity_id, account_id, status, created_at, status_at, status_by, requested_by) VALUES ('verify862-${id}','verify862-${opportunity}','${who}','${status}','${ago(hours)}','${ago(hours)}','${who}','${by}')`;

const pdf = join(tmpdir(), "verify862.pdf");
writeFileSync(pdf, "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
await wrangler(["r2", "object", "put", `portal-files/${CV_KEY}`, "--local", "--file", pdf]); rmSync(pdf);
await sql(`${CLEAN}; UPDATE payment_plans SET playing_level = 'Semi Pro', profile_json = '{"dateOfBirth":"2005-03-01","passports":"Brazil","positions":["ST"]}' WHERE submission_id IN ('seed-sub-funds-received','seed-sub-funds-received-split');
  INSERT INTO payment_plan_extras(submission_id, profile_live_at, club_outreach_started_at) VALUES ('seed-sub-funds-received','${ago(100)}','${ago(100)}') ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at, club_outreach_started_at = excluded.club_outreach_started_at;
  ${account("verify862-recruit", "Rae Recruit", "staff")}; ${login("verify862-recruit")}; ${account("verify862-creative", "Cleo Creative", "staff")}; ${login("verify862-creative")}; ${account("verify862-off", "Gone Admin", "admin", "disabled")};
  INSERT INTO user_hub_access(user_id, hub) VALUES ('verify862-recruit','recruitment'), ('verify862-creative','creatives');
  ${account("verify862-guardian", "Gwen Guardian", "parent")}; ${account("verify862-partner", "Pat Partner", "partner")}; ${login("verify862-partner")};
  INSERT INTO partners(id, name, account_id, created_at, created_by, updated_at, updated_by) VALUES ('verify862-partner','Verify Placement','verify862-partner','${ago(90)}','x','${ago(90)}','x');
  ${migrated("verify862-late", "Vera Late", "active")}; ${migrated("verify862-child", "Gil Child", "active", { cvUrl: "https://files.example.test/gil.pdf", level: "Entry Semi Pro", levelFrom: "Amateur" }, "skipped-verify862-child")};
  INSERT INTO onboarding_submissions(id, status, files_json, answers_json, player_email, submitted_at, ghl_contact_id, player_account_id, flow_version) VALUES ('verify862-child','approved','[]','{"firstName":"Gil","lastName":"Child"}','verify862-child@example.test','${ago(900)}','skipped-verify862-child','verify862-child',1);
  INSERT INTO player_level_ranges(contact_id, level_from, level_to, updated_at, updated_by) VALUES ('verify862-late','Entry Semi Pro','Semi Pro','${ago(200)}','x');
  ${migrated("verify862-done", "Dan Done", "completed")}; ${migrated("verify862-strike", "Sid Strikes")}; ${migrated("verify862-match", "Mia Matched")};
  INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES ('verify862-late','verify862-late','Vera Late','own','approved','${CV_KEY}','cv.pdf','${ago(200)}','${ago(200)}');
  INSERT INTO player_cv_answers(contact_id,answers,portal_flow,updated_at) VALUES ('verify862-late','{}',1,'${ago(200)}');
  INSERT INTO player_videos(id,ghl_contact_id,player_name,status,created_at,updated_at) VALUES ('verify862-late','verify862-late','Vera Late','done','${ago(200)}','${ago(200)}'); INSERT INTO player_video_youtube(video_id,url,set_at,set_by) VALUES ('verify862-late','https://youtu.be/verify862','${ago(200)}','x');
  ${role("verify862-open", "SE", "Division 2")}; ${role("verify862-second", "SE", "Division 1")}; ${role("verify862-third", "IS", "First League")}; ${role("verify862-off", "NO", "Second League", "closed")}; ${role("verify862-arch", "DK", "Third Tier", "closed", true)}; ${role("verify862-live", "FI", "Premier Trial League", "open", false, "ST")};
  ${ask("late", "open", "verify862-late", 75)}; ${ask("guardian", "open", "verify862-child", 5, "requested", "verify862-guardian")}; ${ask("child", "second", "verify862-child", 60, "sent_to_club")}; ${ask("unpaid", "open", UNPAID, 30)}; ${ask("done", "open", "verify862-done", 20)};
  ${ask("arch", "arch", "verify862-late", 19)}; ${ask("off", "off", "verify862-late", 18)}; ${ask("strike", "open", "verify862-strike", 17)}; ${ask("closed", "second", "verify862-late", 200, "closed")};
  ${ask("strike-1", "second", "verify862-strike", 300, "not_a_fit")}; ${ask("strike-2", "third", "verify862-strike", 290, "not_a_fit")}; ${ask("match", "open", "verify862-match", 10, "sent_to_club")};
  INSERT INTO opportunity_presentations(id, opportunity_id, account_id, kind, first_presented_at, channel, created_by, shown, matched_at, matched_by) VALUES ('verify862-match','verify862-open','verify862-match','matched','${ago(10)}','portal','verify862-recruit','Sweden: GK','${ago(10)}','verify862-recruit');
  INSERT INTO opportunity_responses(request_id, responded_at, responded_by, deadline_at) VALUES ('verify862-match','${ago(10)}','verify862-recruit','${ago(-38)}');
  INSERT INTO account(id,name,email,role,status,emailVerified) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 210) SELECT 'verify862-bulk-' || i, 'Bulk Player ' || i, 'verify862-bulk-' || i || '@example.test', 'player', 'active', 1 FROM n;
  INSERT INTO opportunity_requests(id, opportunity_id, account_id, status, created_at, status_at) SELECT id, 'verify862-third', id, 'not_a_fit', '${ago(600)}', '${ago(600)}' FROM account WHERE id LIKE 'verify862-bulk-%'`);

const sessions = [], TIMEOUT = 15_000;
const jars = {}, mail = who => who === "admin" ? ADMIN_EMAIL : who === "player" ? "pay-funds-received@example.test" : `${who}@example.test`;
/** A page signed in as this account. Each account signs in once, for the sign-in limit; its other pages share the cookies. */
const as = async (who, width = 1280) => {
  const session = await open({ width }); sessions.push(session); session.open = new Set(); session.page.on("request", item => session.open.add(item)); for (const end of ["requestfinished", "requestfailed"]) session.page.on(end, item => session.open.delete(item)); session.page.setDefaultTimeout(TIMEOUT); session.log.as = who;
  jars[who] ??= signIn(session.context, session.base, { email: mail(who), password: adminPassword() }).then(() => session.context.cookies());
  await session.context.addCookies(await jars[who]); return session;
};
const statusOf = async id => (read(`SELECT status FROM opportunity_requests WHERE id = 'verify862-${id}'`))[0]?.status;
const waiting = async () => (read("SELECT (SELECT COUNT(*) FROM opportunity_requests WHERE status = 'requested') AS requests, (SELECT COUNT(*) FROM partner_opportunities WHERE status = 'submitted') AS partners"))[0];
/** True as soon as the check holds, false after 10 s: the page may still be loading its answer. */
const until = async check => { for (const end = Date.now() + 10_000; Date.now() < end;) { if (await Promise.resolve().then(check).catch(() => false)) return true; await new Promise(done => setTimeout(done, 150)); } return false; };
/** What the walk does on one page. A dialog hides the page behind it from roles, so the tabs are found hidden or not. */
const on = session => {
  const { page } = session, dialog = page.getByRole("dialog"), row = (name, more = "") => page.locator("tr.ds-table-row--action", { hasText: name }).filter({ hasText: more }).first();
  return {
    page, dialog, row, confirmBox: page.getByRole("alertdialog").or(dialog).last(), tabs: page.getByRole("tablist", { name: "Opportunities sections", includeHidden: true }).getByRole("tab", { includeHidden: true }),
    query: () => new URL(page.url()).searchParams, names: () => page.locator("tr.ds-table-row--action td:first-child strong").allInnerTexts(),
    visit: async path => { const from = Date.now(); await page.goto(path); await settle(page); if (Date.now() - from > 8000) console.log(`     slow ${((Date.now() - from) / 1000).toFixed(1)}s ${path}; open requests: ${[...(session.open ?? [])].map(item => new URL(item.url()).pathname).join(", ") || "none"}`); }, shot: (name, options) => capture(session, join(out, name), options),
    choose: async (name, item, more) => { await row(name, more).getByRole("button", { name: /^More actions for/ }).click(); await page.getByRole("menuitem", { name: item }).click(); },
    close: async () => { await dialog.last().getByRole("button", { name: "Close", exact: true }).click(); await dialog.waitFor({ state: "detached" }); },
    badge: async () => (await page.locator("nav a[href='/opportunities']").first().innerText()).replace(/\D+/g, ""),
    bell: async title => { await page.getByRole("button", { name: /^Notifications/ }).click(); await page.getByRole("link", { name: title }).first().click(); },
    chosen: async index => await page.locator("[role=tab]").nth(index).getAttribute("aria-selected") === "true",
  };
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const unpaidName = (read(`SELECT name FROM account WHERE id = '${UNPAID}'`))[0].name, liveName = (read(`SELECT name FROM account WHERE id = '${LIVE}'`))[0].name;

/** The tabs, the counts and the first list, before any other part changes a request. */
async function start(session, admin) {
  const { page, tabs, visit, shot, query, names, row, badge, chosen } = on(session), counts = await waiting(), total = String(counts.requests + counts.partners);
  await Promise.all([visit("/opportunities"), on(admin).visit("/opportunities")]);
  const labels = await tabs.evaluateAll(all => all.map(tab => tab.getAttribute("aria-label")));
  expect("AC1 three tabs with live counts", labels.length === 3 && /^Opportunities log, \d+ open$/.test(labels[0]) && labels[1] === `Player requests, ${counts.requests} unanswered` && labels[2] === `From partners, ${counts.partners} to decide`, labels.join(" | "));
  expect("AC8 the sidebar count is the requests plus the partner submissions, for both roles", await until(async () => await badge() === total && await on(admin).badge() === total), await badge());
  await shot("1-log"); await tabs.nth(1).click(); await until(async () => (await names()).length > 0);
  expect("AC1 the tab is in the address", query().get("tab") === "requests");
  await page.reload(); await settle(page); expect("AC1 a reload keeps the tab", await chosen(1));
  const first = await names();
  expect("AC22 it opens on Needs action, the longest wait first", first[0] === "Vera Late" && first.at(-1) === "Gil Child" && first.length === counts.requests, first.join(", "));
  await shot("2-requests");
  const cell = name => row(name).locator("td").nth(4), late = name => cell(name).locator("[class*=danger]").count();
  expect("AC24 waiting 48 hours or more is highlighted, a newer one is not", await late("Vera Late") === 1 && await late("Gil Child") === 0, `${await cell("Vera Late").innerText()} / ${await cell("Gil Child").innerText()}`);
  expect("AC19 the Guardian tag is in the table", await row("Gil Child").getByText("Guardian", { exact: true }).count() === 1);
  expect("AC18 the Unpaid mark shows before any click", await row(unpaidName).getByText("Unpaid", { exact: true }).count() === 1);
  const level = async name => (await row(name).locator("td").nth(2).locator(".ds-tone-chip").first().innerText()).trim(), levels = [await level("Vera Late"), await level("Gil Child"), await level("Sid Strikes")];
  expect("AC2, #844 the Fit column shows a saved range, a range from GHL and a single level, judged by the upper end", same(levels, ["Entry Semi Pro to Semi Pro", "Amateur to Entry Semi Pro, below minimum", "Semi Pro"]), levels.join(" | "));
  const cut = await page.locator(".ds-table-scroll").first().evaluate(box => box.scrollWidth - box.clientWidth);
  expect("AC2, #844 the table fits its frame beside a range, so no row action is cut off", cut <= 0, `${cut} px outside`);
  expect("AC2 one primary action and a menu on each row", await row("Vera Late").getByRole("button").count() === 2);
}

async function table(session) {
  const { page, visit, shot, query, names, row } = on(session), shows = wanted => until(async () => same(await names(), wanted));
  await visit("/opportunities?tab=requests"); await page.getByRole("radio", { name: "All" }).or(page.getByRole("button", { name: "All", exact: true })).first().click(); const range = page.getByText(/^Showing .* of 2\d\d/); await range.waitFor();
  expect("AC2 All, past 200 rows", query().get("view") === "all", await range.innerText());
  await page.getByRole("button", { name: /next/i }).first().click();
  expect("AC2 the next page", await until(async () => /26/.test(await range.innerText())) && query().get("page") === "2", await range.innerText());
  await visit("/opportunities?tab=requests&view=all&size=100&page=3"); expect("AC22, AC2 the third page of 100 opens from the address", (await names()).length > 0, `${await range.innerText()}`);
  await visit("/opportunities?tab=requests"); await page.getByPlaceholder("Search player, league or country").fill("third tier");
  expect("AC2 search finds the league; AC23 an archived opportunity has its badge", await shows(["Vera Late"]) && query().get("q") === "third tier" && await row("Vera Late").getByText("Archived", { exact: true }).count() === 1);
  await visit("/opportunities?tab=requests"); await page.getByRole("group", { name: "Stage" }).getByRole("button", { name: "Club responded" }).click();
  expect("AC2 the stage chips filter; AC23 a matched request keeps its Matched tag", await shows(["Mia Matched"]) && await row("Mia Matched").getByText("Matched", { exact: true }).count() === 1 && query().get("stage") === "club_responded");
  const review = await row("Mia Matched").getByRole("button", { name: "Review" }).boundingBox(); expect("AC2 its actions are in view", review.x + review.width < 1280);
  await page.waitForTimeout(400); await shot("3-stage-filter");
  await visit("/opportunities?tab=requests&view=all"); await page.getByRole("combobox", { name: "Source" }).or(page.getByRole("button", { name: /^Source/ })).first().click(); await page.getByRole("option", { name: "Guardian" }).click();
  expect("AC2 the source filter", await shows(["Gil Child"]) && query().get("source") === "guardian");
  await visit("/opportunities?tab=requests&view=all&country=NO"); expect("AC2 the country filter; AC23 a closed opportunity has its badge", await shows(["Vera Late"]) && await row("Vera Late").getByText("Closed", { exact: true }).count() === 1);
}

async function previews(session) {
  const { page, dialog, visit, shot, query, names, row, close, chosen } = on(session);
  await visit("/opportunities?tab=requests"); await row("Vera Late", "Division 2").locator("td").nth(1).click(); await dialog.getByRole("heading", { name: "History" }).waitFor(); await settle(page);
  expect("AC3 a click on the row opens the preview, with the actions in view", query().get("request") === "verify862-late" && await dialog.getByText("Level vs minimum").count() === 1 && (await dialog.getByRole("button", { name: "Not a fit" }).boundingBox()).y < 900); await shot("4-preview");
  const fact = dialog.getByLabel("Player fit"); expect("AC3, #844 the preview shows the range against the minimum", await fact.getByText("Entry Semi Pro to Semi Pro", { exact: true }).count() === 1 && await fact.getByText("At or above", { exact: true }).count() === 1 && await fact.getByText("Minimum: Semi Pro", { exact: true }).count() === 1);
  const cv = dialog.getByRole("link", { name: "Open CV" }); expect("AC20 the CV link is the hosted page", await cv.getAttribute("href") === "/cv/verify862-late");
  await dialog.getByRole("heading", { name: "History" }).scrollIntoViewIfNeeded(); await shot("4b-preview-below");
  const [opened] = await Promise.all([page.waitForEvent("popup"), cv.click()]); await opened.waitForLoadState("domcontentloaded"); const answer = await session.context.request.get(opened.url());
  expect("AC20 it opens for Recruitment staff", answer.status() === 200 && new URL(opened.url()).pathname === "/cv/verify862-late", `HTTP ${answer.status()} ${new URL(opened.url()).pathname}`); await opened.close();
  expect("AC3 the video link", await dialog.getByRole("link", { name: "Highlight video" }).getAttribute("href") === "https://youtu.be/verify862");
  await close(); expect("AC21 closing removes the request and keeps the tab", !query().has("request") && query().get("tab") === "requests");
  await visit("/opportunities?tab=requests&request=verify862-closed"); await dialog.getByText("This request is closed. Its status cannot change.").waitFor();
  expect("AC21 a link opens a request outside the filter; AC13 a closed request has no action", await dialog.getByRole("group", { name: "Request actions" }).count() === 0 && !(await names()).includes("nobody")); await shot("5-preview-closed"); await close();
  const refused = await session.context.request.patch(`${session.base}/api/opportunity-requests/verify862-closed`, { data: { status: "not_a_fit" }, headers: { origin: session.base } });
  expect("AC13 the server refuses a closed request", refused.status() === 409 && await statusOf("closed") === "closed", `HTTP ${refused.status()}`);
  await visit("/opportunities?request=verify862-guardian"); await dialog.getByText("Sent by guardian: Gwen Guardian").waitFor();
  expect("AC1, AC19 an older link without a tab opens Player requests and the preview, which names the guardian, also in its history", await dialog.getByText(/^Gwen Guardian \(guardian\)/).count() === 1 && await chosen(1));
  expect("AC20 a CV address saved on the player is linked as it is", await dialog.getByRole("link", { name: "Open CV" }).getAttribute("href") === "https://files.example.test/gil.pdf"); await shot("6-preview-guardian");
}

async function decide(session, admin) {
  const { page, dialog, confirmBox, visit, shot, choose, names, badge } = on(session), note = confirmBox.getByLabel("Internal note"), focused = () => page.evaluate(() => document.activeElement?.textContent);
  await visit("/opportunities?tab=requests"); await choose("Gil Child", "Not a fit"); await note.waitFor(); await page.waitForTimeout(400);
  expect("AC25 Cancel has the first focus", await focused() === "Cancel", await focused()); expect("AC4 the strike count is on the question", await confirmBox.getByText("Strike 1 of 3").count() === 1);
  await note.fill(NOTE); await shot("7-not-a-fit"); await confirmBox.getByRole("button", { name: "Cancel" }).click(); await dialog.waitFor({ state: "detached" });
  expect("AC25 Cancel changes nothing", await statusOf("guardian") === "requested" && (read("SELECT COUNT(*) n FROM opportunity_request_decisions WHERE request_id = 'verify862-guardian'"))[0].n === 0);
  await choose("Gil Child", "Not a fit"); await note.waitFor(); expect("the note of a cancelled question is gone", await note.inputValue() === ""); await note.fill(NOTE);
  await confirmBox.getByRole("button", { name: "Mark Not a fit" }).click(); await page.getByText("Marked Not a fit. The player was notified.").first().waitFor(); await page.screenshot({ path: join(out, "8-saved.png") });
  expect("AC4 the decision and its note are stored for a migrated player", (read("SELECT note FROM opportunity_request_decisions WHERE request_id = 'verify862-guardian'"))[0]?.note === NOTE && await statusOf("guardian") === "not_a_fit");
  expect("AC2 the row leaves Needs action", await until(async () => { const all = await names(); return all.length > 0 && !all.includes("Gil Child"); }));
  expect("AC8 the sidebar count follows without a reload", await until(async () => { const now = await waiting(); return await badge() === String(now.requests + now.partners); }), await badge()); compared();
  await visit("/opportunities?tab=requests&request=verify862-strike"); await dialog.getByRole("button", { name: "Not a fit" }).click(); await confirmBox.getByText("Strike 3 of 3: requests will pause").waitFor(); await page.waitForTimeout(300); await shot("9-strike-3"); expect("AC4, AC25 Not a fit in the preview asks first; strike 3 is the stronger warning", await confirmBox.locator("[role=alert]").count() >= 1 && await focused() === "Cancel");
  await confirmBox.getByRole("button", { name: "Cancel" }).click(); expect("AC25 Cancel goes back to the preview", await until(async () => await dialog.count() === 1 && await dialog.getByText("Level vs minimum").count() === 1) && await statusOf("strike") === "requested");
  for (const [who, one] of [["Recruitment", session], ["Admin", admin]]) {
    const view = on(one); await view.visit("/opportunities?tab=requests&request=verify862-guardian"); await view.dialog.getByText(NOTE).waitFor();
    expect(`AC14 ${who} staff read the note in the preview`, await view.dialog.getByText(/^Rae Recruit/).count() >= 1);
    if (one === session) { await view.dialog.getByText(NOTE).scrollIntoViewIfNeeded(); await shot("10-preview-note"); }
    await view.dialog.getByRole("link", { name: "Open full player profile" }).click(); await one.page.waitForURL(/\/players\//); await settle(one.page);
    expect(`AC14 ${who} staff read the note on the player's page`, await until(async () => await one.page.getByText(NOTE).count() === 1 && await one.page.getByText(NOTE).isVisible()));
  }
  await admin.page.getByText(NOTE).scrollIntoViewIfNeeded(); await on(admin).shot("11-player-page");
  await page.getByRole("list", { name: "Opportunity requests" }).getByRole("button", { name: "Not a fit" }).click(); await note.waitFor(); await page.waitForTimeout(400);
  expect("AC4, AC25 Not a fit on the player's page asks first, with the strike and Cancel in focus", await confirmBox.getByText("Strike 2 of 3").count() === 1 && await focused() === "Cancel" && await statusOf("child") === "sent_to_club"); await shot("11b-player-page-confirm");
  await note.fill(`${NOTE}, again`); await confirmBox.getByRole("button", { name: "Mark Not a fit" }).click();
  expect("AC4 and its note is stored and shown there", await until(async () => await statusOf("child") === "not_a_fit" && await page.getByText(`${NOTE}, again`).count() === 1));
  const creative = await as("verify862-creative"), theirs = on(creative), doors = []; await theirs.visit("/players/skipped-verify862-child");
  expect("AC15 Creatives do not get the note on the player's page", (await creative.page.content()).includes("Gil") && !(await creative.page.content()).includes(NOTE));
  for (const [method, path] of [["get", ""], ["get", "/verify862-guardian"], ["patch", "/verify862-late"]]) doors.push((await creative.context.request[method](`${creative.base}/api/opportunity-requests${path}`, { headers: { origin: creative.base }, ...(method === "patch" ? { data: { status: "closed" } } : {}) })).status());
  await theirs.visit("/opportunities");
  expect("AC28 staff without the Recruitment hub are refused the list, the preview, the change and the page", doors.every(status => status === 403) && await statusOf("late") === "requested" && await theirs.tabs.count() === 0, doors.join(", "));
}

async function refusals(session) {
  const { page, dialog, confirmBox, visit, shot, choose } = on(session), under = page.locator("tr.ds-table-subrow [role=alert]");
  await visit("/opportunities?tab=requests");
  for (const [id, name, more, words, criterion] of [["unpaid", unpaidName, "", /not fully paid/, "AC18 an unpaid player"], ["done", "Dan Done", "", /membership is completed/, "AC10 a completed player"], ["arch", "Vera Late", "Third Tier", /opportunity is archived/, "AC11 an archived opportunity"]]) {
    await choose(name, "Send to club", more); await under.filter({ hasText: words }).waitFor();
    expect(`${criterion}: refused in words under its row, the request is unchanged`, await statusOf(id) === "requested", await under.innerText()); await shot(`12-refused-${id}`);
  }
  await visit("/opportunities?tab=requests&request=verify862-unpaid"); await dialog.getByRole("button", { name: "Send to club" }).click(); await dialog.getByText(/not fully paid\. Try again/).waitFor();
  expect("AC18 the refusal shows in the preview too, in view", await statusOf("unpaid") === "requested" && (await dialog.getByText(/not fully paid\. Try again/).boundingBox()).y < 900); await shot("14-refused-preview");
  await visit("/opportunities?tab=requests&request=verify862-off"); await dialog.getByRole("button", { name: "Send to club" }).click(); await confirmBox.getByText("Check that the club still takes players for it.", { exact: false }).waitFor(); await page.waitForTimeout(300);
  await shot("15-closed-opportunity"); await counted; const asked = await statusOf("off"); await confirmBox.getByRole("button", { name: "Send to club" }).click(); await dialog.getByText("Marked Sent to club. The player was notified.").waitFor();
  expect("AC12 a closed opportunity warns first and can still be sent", asked === "requested" && await statusOf("off") === "sent_to_club");
}

async function bells(session) {
  const { page, dialog, visit, shot, query, close, chosen, bell } = on(session), [player, admin, partner] = await Promise.all([as("player", 390), as("admin"), as("verify862-partner")]), theirs = on(player), boss = on(admin);
  await Promise.all([visit("/opportunities"), theirs.visit("/player/opportunities")]);
  await counted; await player.page.getByRole("button", { name: "Request this opportunity" }).first().click(); await player.page.getByRole("checkbox", { name: /I believe I meet the requirements/ }).check();
  const sentOff = player.page.waitForResponse(response => response.url().endsWith("/api/player/opportunities/requests")); await player.page.getByRole("button", { name: "Send request" }).click(); await sentOff;
  const made = (read("SELECT id FROM opportunity_requests WHERE opportunity_id = 'verify862-live'"))[0].id;
  const told = async kind => (read(`SELECT a.email FROM notifications n JOIN account a ON a.id = n.account_id WHERE n.kind = '${kind}' AND n.href LIKE '%${made}' ORDER BY a.email`)).map(item => item.email.split("@")[0]), both = ["verify-admin", "verify862-recruit"];
  expect("AC5, AC28 a new request rings for the active admin and Recruitment staff only", same(await told("opportunity_request_new"), both), (await told("opportunity_request_new")).join(", "));
  await bell(new RegExp(`New opportunity request from ${liveName}`)); await dialog.getByText("Premier Trial League").first().waitFor();
  expect("AC1, AC5 its link, followed on the log tab, switches the tab and opens the preview", query().get("request") === made && await chosen(1)); await shot("16-bell-request");
  await dialog.getByRole("button", { name: "Send to club" }).click(); await dialog.getByRole("button", { name: "Club responded" }).click(); await dialog.getByText(/^Marked Club responded/).waitFor(); await close();
  await theirs.visit("/player/opportunities"); await player.page.getByRole("tab", { name: /Requested/ }).click();
  const answered = player.page.waitForResponse(response => response.request().method() !== "GET" && response.url().includes("/api/player/opportunities/")); await player.page.getByRole("button", { name: "Interested", exact: true }).click(); await answered;
  expect("AC9 an answer rings for the active admin and Recruitment staff only", same(await told("opportunity_answer"), both), (await told("opportunity_answer")).join(", "));
  await boss.visit("/opportunities"); await boss.bell(/answered the club: Interested/); await boss.dialog.getByText("Answered Interested").waitFor();
  expect("AC9 its link opens that request", new URL(admin.page.url()).search === `?tab=requests&request=${made}`, new URL(admin.page.url()).search); await boss.shot("17-bell-answer");
  const sent = await partner.context.request.post(`${partner.base}/api/partner/opportunities`, { headers: { origin: partner.base }, data: { country: "SE", team: "Verify Town", positions: ["GK"], passport: "any", kind: "trial", levelTier: "Semi Pro", offer: null, notes: null } });
  await visit("/opportunities?tab=requests"); await bell(/New opportunity from Verify Placement/); await page.getByText("Verify Town").first().waitFor();
  expect("AC26 the partner alert opens From partners", sent.status() === 201 && query().get("tab") === "partners" && await chosen(2)); await shot("18-bell-partner");
  await visit("/opportunities#from-partners"); expect("AC26 an alert sent before the tabs opens it too", await until(async () => query().get("tab") === "partners" && await chosen(2)));
  const partnerSees = await (await partner.context.request.get(`${partner.base}/api/partner/opportunities`)).text(), playerSees = await (await player.context.request.get(`${player.base}/player/opportunities`)).text();
  expect("AC15 neither the partner nor a player gets a note", partnerSees.includes("Verify Town") && !partnerSees.includes(NOTE) && !playerSees.includes(NOTE));
}

async function dashboard(session) {
  const { page, dialog, visit, shot, query, names } = on(session), link = page.locator("a[href='/opportunities?tab=requests&stage=requested']").first(), attention = page.locator("a[href='/opportunities?tab=requests&request=verify862-late']").first();
  await visit("/"); await shot("19-dashboard", { fullPage: true }); expect("AC6 the Requests card links to the filtered tab", await link.count() === 1);
  const line = await attention.evaluate(node => (node.closest("tr") ?? node.closest("li") ?? node.parentElement).innerText + " " + [...(node.closest("tr") ?? node).querySelectorAll("[aria-label],[title]")].map(item => item.getAttribute("aria-label") ?? item.title).join(" ")); expect("AC6 a request past 48 hours is High priority in Needs Attention", /High/.test(line) && /Vera Late/.test(line), line.replace(/\s+/g, " "));
  await attention.click(); await dialog.getByText("Level vs minimum").waitFor(); expect("AC27 Review opens that request", query().get("request") === "verify862-late"); await shot("20-dashboard-review");
  await visit("/"); await link.click(); await page.waitForURL(/stage=requested/);
  expect("AC6 the card's link lists the unanswered requests", await until(async () => { const all = await names(); return all.length > 0 && await page.locator("tr.ds-table-row--action", { hasText: "Requested" }).count() === all.length; }), `${(await names()).length} rows`);
}

async function phone(session) {
  const { page, dialog, visit, shot } = on(session); await visit("/opportunities?tab=requests"); await shot("21-phone", { fullPage: true }); const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect("nothing is wider than the phone", width === 390, `${width}`);
  await page.getByRole("button", { name: "Review" }).first().click(); await dialog.getByText("Level vs minimum").waitFor(); await page.waitForTimeout(400); await shot("22-phone-preview"); expect("AC3 Review opens the preview on a phone", true);
}

/** Opens once the sidebar count was compared: until then no other part changes a request. */
let compared; const counted = new Promise(done => { compared = done; });
/** One part of the walk. A part that stops fails, and the others go on. */
const only = process.argv.find(arg => arg.startsWith("--only="))?.slice(7).split(",");
const part = async (name, work, session) => { if (only && !only.includes(name)) return; try { await work(); } catch (error) { expect(`${name} ran to its end`, false, String(error.message).slice(0, 400)); await capture(session, join(out, `x-${name}`)).catch(() => undefined); } };
try {
  const [first, admin] = await Promise.all([as("verify862-recruit"), as("admin")]); await part("start", () => start(first, admin), first);
  const [two, three, four, five, desk, hand] = await Promise.all([...Array.from({ length: 4 }, () => as("verify862-recruit")), as("admin"), as("verify862-recruit", 390)]);
  // The local server compiles each page once: two halves keep it from being swamped.
  await Promise.all([part("table", () => table(first), first), part("previews", () => previews(two), two), part("dashboard", () => dashboard(desk), desk), part("phone", () => phone(hand), hand)]);
  await Promise.all([part("decide", () => decide(three, admin), three).finally(() => compared()), part("refusals", () => refusals(four), four), part("bells", () => bells(five), five)]);
  const errors = sessions.flatMap(session => session.log.pageErrors); expect("no page errors", !errors.length, errors.join(" | "));
} finally { await Promise.all(sessions.map(session => session.close())); await sql(CLEAN); await wrangler(["r2", "object", "delete", `portal-files/${CV_KEY}`, "--local"]).catch(() => undefined); }
console.log(`${results.filter(Boolean).length} of ${results.length} passed. Evidence: ${out}`);
process.exit(results.every(Boolean) ? 0 : 1);
