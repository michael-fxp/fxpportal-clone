#!/usr/bin/env node
// The video step shows the instructions and the guide video first (#821), on the local server: players at 390 px, the guide link in Settings at 1280 px.
//   mise exec node@22.13.0 -- node .agent/skills/verify/scripts/launch.mjs --port 3121
//   mise exec node@22.13.0 -- node .agent/skills/verify/walks/filming-guide.mjs
// Local only. Needs ffmpeg: it makes a 6 s WebM guide in apps/portal/public (Playwright's Chromium has no H.264), and two photos and a 2:05 clip to upload. It removes the guide file, the guide link and the
// three players' videos at the start and the end. By SQL it only sets what other people do: a guide watched before (AC4), files marked missing and a video ready for the player (AC6).
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PORTAL, capture, evidenceDir, open, readState, settle } from "../scripts/lib.mjs";

const out = evidenceDir("filming-guide-821"), results = [], NAME = "verify821.webm", FILE = join(PORTAL, "public", NAME), LINK = `/${NAME}`, made = mkdtempSync(join(tmpdir(), "verify821-"));
const expect = (name, ok, detail = "") => { results.push(Boolean(ok)); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`); };
const sql = text => JSON.parse(execFileSync(join(PORTAL, "node_modules/.bin/wrangler"), ["d1", "execute", "portal-db-local", "--local", "--json", "--command", text], { cwd: PORTAL, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })).flatMap(part => part.results ?? []);
// The three players: a new one, one who watched the guide before, and one who has no guide link to watch.
const NEW = "funds-received", BEFORE = "funds-received-split", NOLINK = "overdue", WHO = [NEW, BEFORE, NOLINK];
const contact = who => `skipped-seed-${who}`, account = who => `(SELECT id FROM account WHERE email = 'pay-${who}@example.test')`;
const CONTACTS = WHO.map(who => `'${contact(who)}'`).join(","), ACCOUNTS = WHO.map(account).join(",");
const CLEAN = `DELETE FROM player_video_files WHERE video_id IN (SELECT id FROM player_videos WHERE ghl_contact_id IN (${CONTACTS})); DELETE FROM player_video_events WHERE video_id IN (SELECT id FROM player_videos WHERE ghl_contact_id IN (${CONTACTS}));
  DELETE FROM player_videos WHERE ghl_contact_id IN (${CONTACTS}); DELETE FROM player_filming_guide WHERE account_id IN (${ACCOUNTS}); DELETE FROM portal_settings WHERE key = 'filming_guide_video_url'`;
const videoOf = who => sql(`SELECT status, (SELECT COUNT(*) FROM player_video_files f WHERE f.video_id = v.id) AS files FROM player_videos v WHERE ghl_contact_id = '${contact(who)}'`);
const watched = who => sql(`SELECT watched_at, video_url FROM player_filming_guide WHERE account_id = ${account(who)}`);

if (existsSync(FILE)) throw new Error(`${FILE} is there already: remove it first.`);
const ffmpeg = (source, ...rest) => execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", source, ...rest]);
ffmpeg("testsrc=size=640x360:rate=24:duration=6", "-c:v", "libvpx", "-b:v", "600k", FILE);
const photos = [1, 2].map(n => join(made, `photo-${n}.jpg`)), clip = join(made, "clip.webm");
photos.forEach((path, index) => ffmpeg(`testsrc2=size=900x${900 + index * 100}`, "-frames:v", "1", path));
ffmpeg("testsrc=size=160x90:rate=5:duration=125", "-c:v", "libvpx", "-b:v", "40k", clip);
sql(CLEAN);

// The page with the guide video never goes quiet on the network, so `settle` waits 3 s for that at most; a page load has its own limit.
const sessions = [], as = async (who, width) => { const session = await open({ as: who, width }); session.page.setDefaultTimeout(15_000); session.page.setDefaultNavigationTimeout(3_000); sessions.push(session); return session; };
const go = async (page, path) => { await page.goto(path, { timeout: 45_000, waitUntil: "domcontentloaded" }); await settle(page); };
// The first Home after the payment shows "You're in" once, whatever step is asked for.
const player = async who => { const session = await as(`player:${who.replaceAll("-", "_")}`, 390); await go(session.page, "/player/home"); return session; };
const [admin, fresh, before, nolink] = await Promise.all([as("admin", 1280), player(NEW), player(BEFORE), player(NOLINK)]);
/** The parts of one player's form. */
const on = ({ page }) => {
  const part = page.locator(".footage-wizard__part:not([hidden])");
  return {
    page, part, prep: part.locator(".ds-prep").first(), hide: part.getByRole("button", { name: /(Hide|Show) before you start/ }), video: part.locator("video.ds-guide__video"), tick: part.getByRole("checkbox", { name: /I've watched this/ }),
    next: page.locator(".footage-form__send button[type=submit]"), photoFiles: part.locator('.ds-file-slot input[type="file"]'),
    /** Every photo and clip field, on any part, that would take something. */
    openFields: () => page.locator(".footage-wizard__part").evaluateAll(parts => parts.slice(0, 3).flatMap(node => [...node.querySelectorAll("input,textarea,button")]).filter(field => !field.disabled && !field.readOnly && !field.closest(".ds-prep")).length),
    visit: async (query = "") => { await go(page, `/player/home?step=video${query}`); await part.waitFor(); await part.locator("video").first().evaluate(node => node.readyState >= 1 || new Promise(done => node.addEventListener("loadedmetadata", done, { once: true })), null, { timeout: 1500 }).catch(() => undefined); },
  };
};
const top = async locator => (await locator.boundingBox()).y;
const body = { photos: ["https://example.com/p1.jpg", "https://example.com/p2.jpg"], clips: [{ url: "https://youtu.be/verify821", title: "Goal", timestamps: "0:00 - 2:05", linkKind: "full", durationSeconds: 300 }], labelSuggestion: "", clipNote: "" };
const post = async session => { const answer = await session.context.request.post(`${session.base}/api/player/video`, { data: body, headers: { origin: session.base } }); return { status: answer.status(), text: await answer.text() }; };
/** Fills the form as a player does, with uploaded files, and sends it. */
async function fillAndSend(session, label) {
  const form = on(session), { page, part, next } = form;
  for (const [index, path] of photos.entries()) { await part.locator('.ds-file-slot:not(.ds-file-slot--filled) input[type="file"]').first().setInputFiles(path); await page.getByRole("button", { name: `Remove photo ${index + 1}` }).waitFor(); }
  await capture(session, join(out, `${label}-photos-filled`), { fullPage: true });
  await next.click(); await page.getByRole("heading", { name: "Clips", exact: true }).waitFor();
  await part.locator('.ds-file-slot input[type="file"]').first().setInputFiles(clip); await page.getByRole("button", { name: "Remove clip 1" }).waitFor();
  await part.getByLabel(/Timestamps/).fill("0:05 - 0:20 Run in behind");
  await capture(session, join(out, `${label}-clips-filled`), { fullPage: true });
  await next.click(); await part.getByLabel(/Clip note/).fill("White shirt, number 9"); await next.click();
  await page.getByRole("heading", { name: "Check and send" }).waitFor();
  const answer = page.waitForResponse(response => response.url().endsWith("/api/player/video") && response.request().method() === "POST");
  await next.click();
  return (await answer).status();
}

try {
  // ---------- AC5 and AC3: no link ----------
  const plain = on(nolink); await plain.visit();
  expect("AC5 no link: no video, no tick, and the fields are open", await plain.video.count() === 0 && await plain.tick.count() === 0 && await plain.openFields() > 0 && await plain.next.textContent() === "Next: Clips");
  expect("AC3 no link: the instructions are open above Photos with no Hide button", await plain.hide.count() === 0 && await top(plain.prep) < await top(plain.part.getByRole("heading", { name: "Photos", exact: true })));
  await capture(nolink, join(out, "1-no-link"), { fullPage: true });
  const sentPlain = await fillAndSend(nolink, "2-no-link"); await settle(nolink.page);
  expect("AC5 no link: the footage is sent", sentPlain === 200 && videoOf(NOLINK)[0]?.files === 3, `HTTP ${sentPlain}, ${JSON.stringify(videoOf(NOLINK))}`);

  // ---------- the link, set by staff ----------
  await go(admin.page, "/settings");
  const field = admin.page.locator('input[name="filmingGuideVideoUrl"]'), saved = admin.page.waitForResponse(response => response.url().endsWith("/api/settings/payment") && response.request().method() === "PUT", { timeout: 45_000 });
  if (!(await field.isVisible())) await admin.page.getByRole("button", { name: /Payment/ }).first().click();
  await field.fill(LINK); await admin.page.getByRole("button", { name: "Save payment settings" }).click(); await saved; await admin.page.getByRole("button", { name: "Save payment settings" }).waitFor();
  await field.scrollIntoViewIfNeeded(); await capture(admin, join(out, "3-settings-link"));
  expect("the link is set in Settings", sql("SELECT value FROM portal_settings WHERE key = 'filming_guide_video_url'")[0]?.value === LINK);

  // ---------- the three players at once ----------
  const newPlayer = async () => {
    // ---------- AC1, AC3: a new player ----------
    const form = on(fresh); await form.visit();
    const text = await form.prep.innerText(), order = [await top(form.prep), await top(form.video), await top(form.tick), await top(form.part.getByRole("heading", { name: "Photos", exact: true }))];
    expect("AC1 instructions, then the video, then the tick, then Photos", order.every((y, index) => index === 0 || y > order[index - 1]), order.map(Math.round).join(" < "));
    expect("AC1 nothing is wider than the phone", await fresh.page.evaluate(() => document.documentElement.scrollWidth) === 390);
    expect("AC1 every field of every part is off, and so is the tick", await form.openFields() === 0 && await form.tick.isDisabled() && await form.photoFiles.first().isDisabled());
    expect("AC3 the instructions cover what to include, photo quality and how to add clips", ["What to include", "2 or 3 photos", "Photo quality", "original file, not a screenshot", "What clips work", "How to add clips", "YouTube link set to unlisted"].every(line => text.includes(line)));
    expect("AC3 they cannot be collapsed before the first read", await form.hide.count() === 0 && await form.prep.locator("li").count() === 7 && await form.prep.locator("li").last().isVisible());
    await capture(fresh, join(out, "4-locked"), { fullPage: true });
    await form.next.click();
    expect("AC1 the only button goes to the guide, not to Clips", await form.next.textContent() === "Watch the guide first" && await form.video.evaluate(node => document.activeElement === node) && /part=photos/.test(fresh.page.url()));
    await capture(fresh, join(out, "5-next-goes-to-guide"));
    await form.visit("&part=review");
    expect("AC1 a link to a later part still opens on the guide", await form.video.isVisible() && /part=photos/.test(fresh.page.url()));

    // ---------- AC2 ----------
    const refused = await post(fresh);
    expect("AC2 the server refuses a send without the watched record", refused.status === 409 && refused.text.includes("Watch the filming guide to the end") && videoOf(NEW).length === 0 && watched(NEW).length === 0, `HTTP ${refused.status}`);
    await form.video.evaluate(async node => { node.muted = true; await node.play(); await new Promise(done => setTimeout(done, 1200)); node.currentTime = node.duration - 0.05; await new Promise(done => setTimeout(done, 1500)); node.pause(); });
    const skipped = await form.video.evaluate(node => ({ time: node.currentTime, duration: node.duration, ended: node.ended }));
    expect("AC2 skipping ahead is pulled back and does not open the tick", !skipped.ended && skipped.time < 4 && await form.tick.isDisabled() && await form.openFields() === 0, JSON.stringify(skipped));
    await capture(fresh, join(out, "6-skipped-still-locked"), { fullPage: true });

    // ---------- AC1: watched to the end, then the tick ----------
    await form.video.evaluate(node => node.play()); await fresh.page.waitForFunction(() => document.querySelector("video.ds-guide__video").ended);
    await fresh.page.waitForFunction(() => !document.querySelector(".ds-guide input").disabled);
    expect("AC1 the end alone opens the tick only: the fields are still off", await form.openFields() === 1 && await form.photoFiles.first().isDisabled() && watched(NEW).length === 0);
    await capture(fresh, join(out, "7-ended-not-ticked"), { fullPage: true });
    await form.tick.check(); await fresh.page.getByText("Form unlocked. Add your photos below.").waitFor();
    expect("AC1 the tick opens the form without a reload and stores the record", await form.openFields() > 1 && await form.next.textContent() === "Next: Clips" && watched(NEW)[0]?.video_url === LINK, JSON.stringify(watched(NEW)));
    expect("AC3 after the read, the instructions can be hidden", await form.hide.count() === 1 && await form.prep.locator("li").first().isVisible());
    await capture(fresh, join(out, "8-unlocked"), { fullPage: true });
    await form.hide.click(); await form.visit();
    expect("AC4 after a reload the player is not asked again, and the hidden instructions stay hidden", await form.tick.isChecked() && await form.photoFiles.first().isEnabled() && await form.hide.getAttribute("aria-expanded") === "false");
    const sent = await fillAndSend(fresh, "9-watched"); await settle(fresh.page);
    expect("AC1 the footage is sent after the guide", sent === 200 && videoOf(NEW)[0]?.files === 3, `HTTP ${sent}, ${JSON.stringify(videoOf(NEW))}`);
    await capture(fresh, join(out, "10-sent"), { fullPage: true });

  };
  const watchedBefore = async () => {
    // ---------- AC4: watched before ----------
    sql(`INSERT INTO player_filming_guide(account_id, watched_at, video_url) VALUES (${account(BEFORE)}, '2026-12-01T00:00:00.000Z', '/older-guide.webm')`);
    const known = on(before); await known.visit();
    expect("AC4 a player who watched before is not locked, also when the link has changed since", await known.openFields() > 0 && await known.next.textContent() === "Next: Clips" && await known.tick.isChecked());
    await capture(before, join(out, "11-watched-before"), { fullPage: true });

  };
  const sentBefore = async () => {
    // ---------- AC6: the player who sent with no link has no watched record ----------
    sql(`UPDATE player_videos SET status = 'files_missing', missing_files_note = 'Photo 2 is blurred' WHERE ghl_contact_id = '${contact(NOLINK)}'`);
    await plain.visit();
    expect("AC6 missing files: no guide, no lock, no watched record", await nolink.page.locator("video.ds-guide__video").count() === 0 && await plain.openFields() > 0 && watched(NOLINK).length === 0 && await plain.next.textContent() === "Send for review");
    await capture(nolink, join(out, "12-missing-files"), { fullPage: true });
    const again = nolink.page.waitForResponse(response => response.url().endsWith("/api/player/video") && response.request().method() === "POST"); await plain.next.click();
    const resent = (await again).status(); await settle(nolink.page);
    expect("AC6 the resend is taken", resent === 200 && videoOf(NOLINK)[0]?.status !== "files_missing", `HTTP ${resent}, ${JSON.stringify(videoOf(NOLINK))}`);
    sql(`UPDATE player_videos SET status = 'player_review', review_sent_at = '${new Date().toISOString()}' WHERE ghl_contact_id = '${contact(NOLINK)}'`);
    await go(nolink.page, "/player/home?step=video");
    await nolink.page.getByLabel(/What should change/).fill("Use the second goal");
    expect("AC6 a revision request: no guide and no lock", await nolink.page.locator("video.ds-guide__video").count() === 0 && await nolink.page.getByRole("button", { name: "Request a revision" }).isEnabled());
    await capture(nolink, join(out, "13-revision"), { fullPage: true });
    const decision = nolink.page.waitForResponse(response => response.url().endsWith("/api/player/video/decision")); await nolink.page.getByRole("button", { name: "Request a revision" }).click();
    const revised = (await decision).status(); await settle(nolink.page);
    expect("AC6 the revision request is taken", revised === 200 && videoOf(NOLINK)[0]?.status === "revision" && watched(NOLINK).length === 0, `HTTP ${revised}, ${JSON.stringify(videoOf(NOLINK))}`);
  };
  await Promise.all([newPlayer(), watchedBefore(), sentBefore()]);
  writeFileSync(join(out, "rows.json"), JSON.stringify({ videos: Object.fromEntries(WHO.map(who => [who, videoOf(who)])), watched: Object.fromEntries(WHO.map(who => [who, watched(who)])) }, null, 2));
} catch (error) {
  expect("the walk ran", false, String(error.message).split("\n").slice(0, 4).join(" "));
  for (const [index, session] of sessions.entries()) await capture(session, join(out, `failed-${index}`), { fullPage: true }).catch(() => undefined);
} finally { rmSync(FILE, { force: true }); rmSync(made, { recursive: true, force: true }); sql(CLEAN); for (const session of sessions) await session.close(); }
console.log(`Evidence: ${out} (server on port ${readState()?.port})`);
process.exit(results.every(Boolean) ? 0 : 1);
