#!/usr/bin/env node
// What to check before requesting an opportunity, and its optional video (#825), on the local server: a live player at 390 px, the admin-only link in Settings at 1280 px.
//   mise exec node@22.13.0 -- node .agent/skills/verify/scripts/launch.mjs --port 3125
//   mise exec node@22.13.0 -- node .agent/skills/verify/walks/opportunity-guide.mjs
// Local only. Needs ffmpeg: it makes a 6 s WebM test picture in apps/portal/public (Playwright's Chromium has no H.264) and removes it at the end. By SQL it makes pay-funds-received@example.test live, adds
// two open roles, a closer and an admin who is not a funds reviewer (prefix verify825), and removes them again. The next launch writes the seed player's plan back.
import { execFileSync } from "node:child_process";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PORTAL, adminPassword, capture, evidenceDir, open, readState, settle, signIn } from "../scripts/lib.mjs";

const out = evidenceDir("opportunity-guide-825"), results = [], FILE = join(PORTAL, "public/verify825.webm"), LINK = "/verify825.webm";
const expect = (name, ok, detail = "") => { results.push(Boolean(ok)); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`); };
const sql = text => JSON.parse(execFileSync(join(PORTAL, "node_modules/.bin/wrangler"), ["d1", "execute", "portal-db-local", "--local", "--json", "--command", text], { cwd: PORTAL, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })).flatMap(part => part.results);
const SUB = "seed-sub-funds-received", PLAYER = "(SELECT id FROM account WHERE email = 'pay-funds-received@example.test')";
const CLEAN = `DELETE FROM opportunity_requests WHERE opportunity_id LIKE 'verify825%'; DELETE FROM opportunities WHERE id LIKE 'verify825%'; DELETE FROM portal_settings WHERE key = 'opportunity_video_url';
  DELETE FROM session WHERE userId LIKE 'verify825%'; DELETE FROM credential WHERE userId LIKE 'verify825%'; DELETE FROM audit_events WHERE actor_user_id LIKE 'verify825%' OR action LIKE 'opportunity_video.%'; DELETE FROM account WHERE id LIKE 'verify825%'; DELETE FROM auth_rate_limits`;
const now = new Date().toISOString(), today = now.slice(0, 10);
const role = (id, country, timing) => `INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, created_at, updated_at, division, positions_json, status, timing, requirements)
  VALUES ('${id}','${country}','Semi pro','ST','trial','${today}','any','${now}','${now}','Division 2','["ST"]','open','${timing}','Work visa for players from outside the EU')`;
const staff = (id, kind) => `INSERT INTO account(id, name, email, role, status, emailVerified, password_reset_required, must_change_password) VALUES ('${id}','Verify ${kind}','${id}@example.test','${kind}','active',1,0,0);
  INSERT INTO credential(id, accountId, providerId, userId, password) SELECT '${id}','${id}','credential','${id}', password FROM credential WHERE userId = (SELECT id FROM account WHERE email = 'verify-admin@example.test') AND providerId = 'credential'`;

if (existsSync(FILE)) throw new Error(`${FILE} is there already: remove it first.`);
execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=640x360:rate=24:duration=6", "-c:v", "libvpx", "-b:v", "600k", FILE]);
sql(`${CLEAN}; UPDATE payment_plans SET playing_level = 'Semi pro', profile_json = '{"dateOfBirth":"2005-03-01","passports":"Brazil","positions":["ST"]}' WHERE submission_id = '${SUB}';
  INSERT INTO payment_plan_extras(submission_id, profile_live_at, club_outreach_started_at) VALUES ('${SUB}','${now}','${now}') ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at, club_outreach_started_at = excluded.club_outreach_started_at;
  ${role("verify825-se", "SE", "January 2027")}; ${role("verify825-dk", "DK", "February 2027")}; ${staff("verify825-closer", "closer")}; ${staff("verify825-admin", "admin")}`);

const player = await open({ as: "player:funds_received", width: 390 }), anonymous = await open({ width: 1280 }), sessions = [player, anonymous];
const as = async id => { const session = await open({ width: 1280 }); sessions.push(session); await signIn(session.context, session.base, { email: `${id}@example.test`, password: adminPassword() }); return session; };
const admin = await as("verify825-admin"), closer = await as("verify825-closer");
for (const session of sessions) session.page.setDefaultTimeout(20_000);
const { page } = player, guide = page.getByRole("region", { name: "Check before you request" }), video = page.locator("video"), field = admin.page.getByLabel("Opportunity video link");
const visit = async () => { await page.goto("/player/opportunities"); await settle(page); await guide.waitFor(); };
const settings = async session => { await session.page.goto("/settings"); await settle(session.page); };
const openCard = async () => { await settings(admin); await admin.page.getByRole("button", { name: /Opportunity video/ }).click(); await field.waitFor(); };
const save = async () => { await admin.page.getByRole("button", { name: "Save video link" }).click(); await admin.page.getByText(/^Video link (saved|removed)\.$/).waitFor(); };
const put = (session, url) => session.context.request.put(`${session.base}/api/settings/opportunity-video`, { data: { url }, headers: { origin: session.base } });
const stored = () => sql("SELECT value FROM portal_settings WHERE key = 'opportunity_video_url'")[0]?.value;
const requests = () => sql(`SELECT opportunity_id, status FROM opportunity_requests WHERE account_id = ${PLAYER} AND opportunity_id LIKE 'verify825%' ORDER BY created_at`);
try {
  // ---------- no link ----------
  await visit();
  const text = await guide.innerText(), box = await guide.boundingBox(), first = await page.getByRole("article").first().boundingBox();
  expect("AC1 the guidance is above the opportunities at 390 px", box && first && box.y + box.height <= first.y, `guide ends ${Math.round(box.y + box.height)}, first card starts ${Math.round(first.y)}`);
  expect("AC1 nothing is wider than the phone", await page.evaluate(() => document.documentElement.scrollWidth) === 390);
  expect("AC5 level, position, country, passport or visa, dates, and the pause line", ["Level", "Position", "Country", "Passport or visa", "Dates", "Repeated mismatches pause your requests"].every(word => text.includes(word)));
  expect("AC2 no link: no player", await video.count() === 0);
  await capture(player, join(out, "1-player-no-video"), { fullPage: true });

  // ---------- the link in Settings ----------
  await openCard();
  await field.fill("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  const message = admin.page.getByText(/This link cannot play on the page/);
  expect("AC6 a YouTube page is refused with a message, and cannot be saved", await message.isVisible() && await admin.page.getByRole("button", { name: "Save video link" }).isDisabled());
  await message.scrollIntoViewIfNeeded(); await capture(admin, join(out, "2-settings-refused"));
  const refused = [];
  for (const url of ["https://www.youtube.com/watch?v=abc", "http://media.example.test/a.mp4", "https://media.example.test/page.html", "/media/guide.pdf", "//media.example.test/a.mp4"]) { const answer = await put(admin, url); refused.push(answer.status() === 400 && /cannot play on the page/.test((await answer.json()).error)); }
  expect("AC6 the server refuses each such link with the message, and stores nothing", refused.every(Boolean) && stored() === undefined);
  await field.fill(LINK); await admin.page.locator("video").waitFor(); await save();
  expect("AC4 an admin who is not a funds reviewer sets the link", stored() === LINK);
  await capture(admin, join(out, "3-settings-saved"));
  await openCard(); expect("AC4 the link is there after a reload", await field.inputValue() === LINK);

  // ---------- nobody else ----------
  const statuses = { "signed out": (await put(anonymous, "")).status(), player: (await put(player, "")).status(), closer: (await put(closer, "")).status() };
  expect("AC4 the server refuses a signed-out visitor, a player and a closer", statuses["signed out"] === 401 && statuses.player === 403 && statuses.closer === 403 && stored() === LINK, JSON.stringify(statuses));
  await settings(closer);
  expect("AC4 a closer's Settings has no such card", await closer.page.getByRole("heading", { name: "Settings" }).first().isVisible() && await closer.page.getByText("Opportunity video").count() === 0);
  await capture(closer, join(out, "4-closer-settings"));

  // ---------- request without watching ----------
  await visit();
  await page.waitForFunction(() => document.querySelector("video")?.readyState > 0);
  await capture(player, join(out, "5-player-video"), { fullPage: true });
  await page.getByRole("button", { name: "Request this opportunity" }).first().click();
  await page.getByRole("checkbox", { name: /I believe I meet the requirements/ }).check();
  const unwatched = await video.evaluate(node => node.played.length === 0);
  const answer = page.waitForResponse(response => response.url().endsWith("/api/player/opportunities/requests"));
  await page.getByRole("button", { name: "Send request" }).click();
  const sent = (await answer).status(); await settle(page);
  expect("AC3 a request goes through with the video never played", unwatched && sent < 300 && requests().length === 1, `HTTP ${sent}, ${JSON.stringify(requests())}`);
  await page.getByRole("tab", { name: "Requested" }).click();
  expect("AC3 it is in Requested, where the guidance and the video do not show", await page.getByRole("article").count() === 1 && await guide.count() === 0 && await video.count() === 0);
  await capture(player, join(out, "6-player-requested"), { fullPage: true });

  // ---------- it plays ----------
  await visit(); await video.scrollIntoViewIfNeeded(); await video.focus(); await page.keyboard.press("Space");
  await page.waitForFunction(() => document.querySelector("video").currentTime > 1);
  const playing = await video.evaluate(node => ({ paused: node.paused, time: node.currentTime, width: node.videoWidth, url: location.pathname }));
  expect("AC2 with a link the video plays on the page", !playing.paused && playing.width === 640 && playing.url === "/player/opportunities", JSON.stringify(playing));
  await page.screenshot({ path: join(out, "7-player-playing.png") });

  // ---------- a link that stops working, and no link again ----------
  await openCard(); await field.fill("/verify825-missing.webm"); await admin.page.getByText(/The video did not load here/).waitFor(); await save();
  await capture(admin, join(out, "8-settings-missing-file"));
  await visit(); await video.waitFor({ state: "detached" });
  expect("AC2 a file that is not there leaves no empty player", await video.count() === 0 && await guide.isVisible());
  await capture(player, join(out, "9-player-missing-file"));
  await openCard(); await field.fill(""); await save(); await visit();
  expect("AC2 with the link removed there is no player", stored() === "" && await video.count() === 0);
  writeFileSync(join(out, "audit.json"), JSON.stringify(sql("SELECT action, actor_user_id, created_at FROM audit_events WHERE action LIKE 'opportunity_video.%' ORDER BY rowid"), null, 2));
} catch (error) { expect("the walk ran", false, String(error.message).split("\n").slice(0, 4).join(" ")); await capture(player, join(out, "failed"), { fullPage: true }).catch(() => undefined); await capture(admin, join(out, "failed-admin")).catch(() => undefined); }
finally { rmSync(FILE, { force: true }); sql(CLEAN); for (const session of sessions) await session.close(); }
console.log(`Evidence: ${out} (server on port ${readState()?.port})`);
process.exit(results.every(Boolean) ? 0 : 1);
