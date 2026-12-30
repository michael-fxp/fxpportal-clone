#!/usr/bin/env node
// The length of each YouTube clip, read by YouTube's embed player (#877), on the local server, players at 390 px.
//   mise exec node@22.13.0 -- node .agent/skills/verify/scripts/launch.mjs --port 3123
//   mise exec node@22.13.0 -- node .agent/skills/verify/walks/youtube-length.mjs            (YouTube's frame is a stub: AC1a to AC18, about 1 minute)
//   mise exec node@22.13.0 -- node .agent/skills/verify/walks/youtube-length.mjs --real     (the real YouTube: AC1b, AC6b, AC15b and AC18, and AC13 with REAL_IDS=<80 ids>; sends nothing. Ids below go stale: replace a live stream that ended)
// Local only. By SQL it sets what is not in question here: an 80-clip video with missing files (AC13), and a live player with a done video, who may send new footage (AC9). It removes the videos at the start and the end.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PORTAL, capture, evidenceDir, open, readState, settle } from "../scripts/lib.mjs";
import { stubYoutube } from "../scripts/youtube-stub.mjs";

const real = process.argv.includes("--real");
/** Public videos of other people, only read. `seconds`: the length YouTube shows. */
const REAL = {
  public: { id: "dQw4w9WgXcQ", length: "3:34" }, unlisted: { id: "4OeyJNljz74", length: "0:44" }, private: "ov_wKKB4W88", deleted: "Npt-_LYfVsY", live: process.env.LIVE_ID ?? "0muHFBSiybw", noEmbed: "3CBzT2pv1Jc",
};
const out = evidenceDir(real ? "youtube-length-877-real" : "youtube-length-877"), results = [], made = mkdtempSync(join(tmpdir(), "verify877-"));
const expect = (name, ok, detail = "") => { results.push(Boolean(ok)); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`); };
const sql = text => JSON.parse(execFileSync(join(PORTAL, "node_modules/.bin/wrangler"), ["d1", "execute", "portal-db-local", "--local", "--json", "--command", text], { cwd: PORTAL, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })).flatMap(part => part.results ?? []);
const SENDER = "funds-received", LIVE = "funds-received-split", MANY = "second-proof-uploaded", ALL = [SENDER, LIVE, MANY], contact = who => `skipped-seed-${who}`, OF = who => `(SELECT id FROM player_videos WHERE ghl_contact_id = '${contact(who)}')`;
const CONTACTS = ALL.map(who => `'${contact(who)}'`).join(","), VIDEOS = `(SELECT id FROM player_videos WHERE ghl_contact_id IN (${CONTACTS}))`;
const CLEAN = `DELETE FROM player_video_files WHERE video_id IN ${VIDEOS}; DELETE FROM player_video_events WHERE video_id IN ${VIDEOS}; DELETE FROM player_videos WHERE ghl_contact_id IN (${CONTACTS}); UPDATE payment_plan_extras SET profile_live_at = NULL WHERE submission_id = 'seed-sub-${LIVE}'`;
const id = name => `v877-${name}`.padEnd(11, "_"), link = video => `https://youtu.be/${video}`;
const photos = [1, 2].map(n => join(made, `photo-${n}.jpg`)), file = join(made, "clip.webm");
const ffmpeg = (source, ...rest) => execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", source, ...rest]);
photos.forEach((path, index) => ffmpeg(`testsrc2=size=900x${900 + index * 100}`, "-frames:v", "1", path));
ffmpeg("testsrc=size=160x90:rate=5:duration=20", "-c:v", "libvpx", "-b:v", "40k", file);
sql(CLEAN);

const ANSWERS = {
  [id("one")]: { seconds: 80 }, [id("two")]: { seconds: 45 }, [id("reel")]: { seconds: 135 }, [id("match")]: { seconds: 200 }, [id("half1")]: { seconds: 65 }, [id("half2")]: { seconds: 65 },
  [id("gone")]: { error: 100 }, [id("closed")]: { error: 150 }, [id("live")]: { live: true }, [id("late")]: { seconds: 183, turnsLive: true }, [id("grows")]: { seconds: 183, grows: 1 }, [id("broken")]: { error: 5 }, [id("silent")]: { silent: true },
  ...Object.fromEntries(Array.from({ length: 80 }, (_, n) => [id(`c${n}`), { seconds: 2 }])),
};
const sessions = [];
const player = async who => {
  const session = await open({ as: `player:${who.replaceAll("-", "_")}`, width: 390 }), { page, context, base } = session; sessions.push(session);
  // Home polls, so its network is never quiet: `settle` waits 3 s for that at most.
  page.setDefaultTimeout(15_000); page.setDefaultNavigationTimeout(3_000);
  // AC17 and AC18: every request to YouTube, and each script and frame that the portal's own page loads from another site.
  session.youtube = []; session.outside = new Set(); session.embeds = []; session.told = [];
  page.on("request", request => {
    const url = new URL(request.url()), type = request.resourceType();
    if (/(^|\.)(youtube(-nocookie)?\.com|ytimg\.com|googlevideo\.com|youtu\.be)$/.test(url.hostname)) {
      session.youtube.push(`${type} ${url.hostname}`);
      // What YouTube is told: each address and its referrer, and the embed requests by themselves.
      session.told.push(request.allHeaders().then(headers => { const line = `${url.href} referer: ${headers.referer ?? "none"}`; if (url.pathname.startsWith("/embed/")) session.embeds.push(line); return line; }, () => url.href));
    }
    const frame = request.frame(), own = type === "script" ? frame === page.mainFrame() : type === "document" && frame.parentFrame() === page.mainFrame();
    if (own && url.origin !== base && url.protocol.startsWith("http")) session.outside.add(`${type} ${url.origin}`);
  });
  if (!real) session.asked = await stubYoutube(context, ANSWERS, { readyMs: who === MANY ? 500 : 60 });
  session.go = async path => { await page.goto(path, { timeout: 60_000, waitUntil: "domcontentloaded" }); await settle(page); };
  await session.go("/player/home");
  return session;
};
const box = (scope, n) => scope.getByRole("group", { name: new RegExp(`^Clip ${n}( ?Optional)?$`) });
const length = (scope, n) => box(scope, n).locator(".ds-footage-length");
const kind = (scope, n, name) => box(scope, n).getByRole("radio", { name }).click();
const paste = async (scope, n, url) => {
  if (!(await box(scope, n).count())) await scope.getByRole("button", { name: "Add another clip" }).click();
  const field = box(scope, n).getByLabel(`Clip ${n} link`);
  if (!(await field.count())) await box(scope, n).getByRole("button", { name: "or paste a link" }).click();
  await field.fill(url);
};
const says = (scope, n, text, timeout = 25_000) => length(scope, n).getByText(text).waitFor({ timeout }).then(() => true, () => false);
const isWide = page => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
const parts = page => ({ part: page.locator(".footage-wizard__part:not([hidden])"), next: page.locator(".footage-form__send button[type=submit]"), total: () => page.locator(".footage-wizard__part:not([hidden]) .footage-total").innerText() });
/** From the first part to Clips, with two photos uploaded. */
const toClips = async page => {
  const { part, next } = parts(page);
  for (const [index, path] of photos.entries()) { await part.locator('.ds-file-slot:not(.ds-file-slot--filled) input[type="file"]').first().setInputFiles(path); await page.getByRole("button", { name: `Remove photo ${index + 1}` }).waitFor(); }
  await next.click(); await page.getByRole("heading", { name: "Clips", exact: true }).waitFor();
};
const post = async (session, path, clips) => { const sent = await session.context.request.post(`${session.base}${path}`, { data: { photos: ["https://example.com/1.jpg", "https://example.com/2.jpg"], clips, labelSuggestion: "", clipNote: "" }, headers: { origin: session.base } }); return { status: sent.status(), error: (await sent.json().catch(() => ({}))).error ?? "" }; };
const single = (video, durationSeconds) => ({ url: link(video), linkKind: "single", durationSeconds });
/** The 80 clips a form takes, sent before with files missing. */
const eighty = ids => sql(`INSERT INTO player_videos (id, ghl_contact_id, player_name, status, missing_files_note, on_screen_label, created_at, updated_at) VALUES ('verify877', '${contact(MANY)}', 'Verify Player', 'files_missing', 'Send again', '', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z');
  INSERT INTO player_video_files (id, video_id, kind, url, link_kind, created_at) VALUES ${[1, 2].map(n => `('verify877-p${n}', 'verify877', 'photo', 'https://example.com/${n}.jpg', NULL, '2026-12-01T00:00:00.000Z')`).join(",")},${ids.map((video, n) => `('verify877-c${String(n).padStart(2, "0")}', 'verify877', 'clip', '${link(video)}', 'single', '2026-12-01T00:00:00.000Z')`).join(",")}`);
/** Opens the 80-clip form, types on Details while the lengths are read, and answers how long the reading took. */
const readEighty = async session => {
  const { page } = session, { next } = parts(page), started = Date.now();
  await page.goto("/player/home?step=video&part=review", { timeout: 60_000, waitUntil: "domcontentloaded" }); await page.getByRole("heading", { name: "Check and send" }).waitFor();
  const busy = await next.isDisabled() && await next.textContent() === "Checking lengths…";
  await capture(session, join(out, "20-80-clips-reading"));
  await page.getByRole("button", { name: "Edit details" }).click(); await page.getByLabel(/Clip note/).fill("White shirt, number 9");
  const usable = await page.getByLabel(/Clip note/).inputValue() === "White shirt, number 9";
  await next.click(); await page.getByRole("button", { name: "Send for review" }).waitFor({ timeout: 180_000 });
  return { busy, usable, seconds: Math.round((Date.now() - started) / 1000) };
};

/** The three flows are independent players, so they run side by side. The seeds come first: one `wrangler d1` at a time. */
async function stubbed() {
  sql(`INSERT INTO payment_plan_extras(submission_id, profile_live_at) VALUES ('seed-sub-${LIVE}','2026-12-01T00:00:00.000Z') ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at;
    INSERT INTO player_videos (id, ghl_contact_id, player_name, status, on_screen_label, created_at, updated_at) VALUES ('verify877-done', '${contact(LIVE)}', 'Verify Player', 'done', '', '2026-11-01T00:00:00.000Z', '2026-11-02T00:00:00.000Z')`);
  eighty(Array.from({ length: 80 }, (_, n) => id(`c${n}`)));
  const [sender, live, many] = await Promise.all([player(SENDER), player(LIVE), player(MANY)]);
  await Promise.all([form(sender, live), newFootage(live), eightyClips(many)]);
  const outside = new Set([sender, live, many].flatMap(session => [...session.outside]));
  expect("AC18 the page's own scripts and frames from other sites (stub)", [...outside].join() === "document https://www.youtube-nocookie.com", [...outside].join(", "));
  const said = new Set([sender, live, many].flatMap(session => [...session.asked.said]));
  expect("risk review 5: no frame is told to play", [...said].every(name => ["listening", "cueVideoById"].includes(name)) && said.has("listening"), [...said].join(", "));
  await privacy([sender, live, many]);
}
/** Risk review 1: YouTube gets the video's id and the portal's origin, never the page's path or query. The page has a marker in its query. */
async function privacy(all) {
  const told = (await Promise.all(all.flatMap(session => session.told))), embeds = all.flatMap(session => session.embeds), base = all[0].base;
  const clean = embeds.every(line => line.replace(/embed\/[\w-]{11}\?/, "embed/ID?") === `https://www.youtube-nocookie.com/embed/ID?enablejsapi=1&origin=${encodeURIComponent(base)} referer: ${base}/`);
  writeFileSync(join(out, "told-youtube.json"), JSON.stringify({ embeds, told }, null, 2));
  expect("risk review 1: the embed request carries the video's id and the portal's origin only", embeds.length > 0 && clean, `${embeds.length} requests, such as ${embeds[0]}`);
  const leaks = told.filter(line => /review_marker|step(=|%3D)|player(\/|%2F)(home|profile)/i.test(line));
  expect("risk review 1: no request to YouTube carries the page's path or query", leaks.length === 0, `${told.length} requests${leaks.length ? `, such as ${leaks[0].slice(0, 300)}` : ""}`);
}
async function form(sender, live) {
  const { page } = sender, { part, next, total } = parts(page);
  await sender.go("/player/home?step=video&review_marker=example"); await toClips(page);
  await box(part, 1).locator('input[type="file"]').setInputFiles(file); await page.getByRole("button", { name: "Remove clip 1" }).first().waitFor();
  expect("AC14 an uploaded file counts its full length", (await total()).includes("0:20 of 2:00 minimum"));
  await part.getByRole("button", { name: "Add another clip" }).click(); await box(part, 2).getByRole("button", { name: "or paste a link" }).click(); await page.waitForTimeout(500);
  expect("AC17 no request to YouTube before a link is in a clip row", sender.youtube.length === 0 && sender.asked.length === 0, sender.youtube.join(", "));
  await paste(part, 2, link(id("one")));
  expect("AC1a a pasted link shows its length", await says(part, 2, "Length 1:20")); expect("AC1a and the total goes up", (await total()).includes("1:40 of 2:00 minimum"), (await total()).replace(/\n/g, " "));
  await kind(part, 2, "Single clip");
  expect("AC12 no estimate, no 10 seconds", !/about \d|estimate|10 seconds/i.test(await page.locator("form.footage-form").innerText()) && !(await isWide(page)));
  expect("AC7 the length is no field", await length(part, 2).locator("input, textarea, select, [contenteditable]").count() === 0);
  await capture(sender, join(out, "1-length-read"), { fullPage: true });
  await paste(part, 3, link(id("one")).replace("youtu.be/", "www.youtube.com/watch?v=")); await kind(part, 3, "Single clip"); await says(part, 3, "Length 1:20");
  expect("AC4 the same video twice counts once and is read once", (await total()).includes("1:40 of 2:00 minimum") && (await total()).includes("adds no time") && sender.asked.length === 1, sender.asked.join(", "));

  for (const [name, video, text] of [["removed or private (error 100)", "gone", "We could not find this YouTube video."], ["a live stream", "live", "A live stream has none until it ends"], ["a stream that says 3:03 and not live, then live", "late", "A live stream has none until it ends"], ["a stream whose length grows", "grows", "A live stream has none until it ends"], ["embedding off (error 150)", "closed", "Embedding is turned off"], ["a player error", "broken", "Check your connection and try again."]]) {
    await paste(part, 3, link(id(video)));
    const ok = await says(part, 3, text), sum = await total(); await next.click();
    expect(`${video === "closed" ? "AC15a" : video === "broken" ? "AC16" : "AC6a"} ${name}: a message, no time, and Next stays`, ok && sum.includes("1:40 of 2:00") && await part.getByRole("heading", { name: "Clips", exact: true }).isVisible() && await length(part, 3).getByRole("button").evaluate(node => node === document.activeElement), (await length(part, 3).locator("p").innerText()));
    await box(part, 3).scrollIntoViewIfNeeded(); await capture(sender, join(out, `2-${video}`));
  }
  ANSWERS[id("broken")] = { seconds: 10 }; await length(part, 3).getByRole("button", { name: "Try again to read the length of clip 3" }).click();
  expect("AC16 Try again reads it without a reload", await says(part, 3, "Length 0:10") && (await total()).includes("1:50 of 2:00"));
  await paste(part, 3, "https://youtu.be/abc");
  expect("AC6a a link to no video", await says(part, 3, "We could not find this YouTube video.") && !sender.asked.includes("abc"));
  await paste(part, 3, link(id("silent")));
  expect("AC16 no answer in time: a message after 15 s, nothing counted", await says(part, 3, "Check your connection and try again.") && (await total()).includes("1:40 of 2:00"));

  await paste(part, 3, link(id("match"))); await kind(part, 3, "Full video"); await says(part, 3, "Length 3:20");
  await box(part, 3).getByLabel(/Title/).fill("Cup match"); await box(part, 3).getByLabel(/Timestamps/).fill("0:10 - 0:40, 3:10 - 3:21"); await next.click();
  expect("AC5 times past the end are refused, with the video's length", await box(part, 3).getByText("This video is 3:20 long. Change the times that go past its end.").isVisible() && await part.getByRole("heading", { name: "Clips", exact: true }).isVisible() && (await total()).includes("2:10 of 2:00"));
  await box(part, 3).scrollIntoViewIfNeeded(); await capture(sender, join(out, "3-times-past-the-end"));
  await box(part, 3).getByLabel(/Timestamps/).fill("0:10 - 0:15");
  await next.click(); await next.click(); await page.getByRole("heading", { name: "Check and send" }).waitFor();
  expect("AC2 1:45 keeps Send off, and the total is named", await next.isDisabled() && (await total()).includes("1:45 of 2:00 minimum"));
  await capture(sender, join(out, "4-review-short"), { fullPage: true });
  await page.getByRole("button", { name: "Edit clip 3" }).click(); await box(part, 3).getByLabel(/Timestamps/).fill("0:10 - 0:30"); await next.click(); await next.click();
  await capture(sender, join(out, "5-review-ready"), { fullPage: true });

  for (const path of ["/api/player/video", "/api/player/video/new-footage"]) {
    const row = path.endsWith("new-footage") ? "AC9" : "AC2", session = path.endsWith("new-footage") ? live : sender;
    for (const [name, clips, text] of [["one clip of 1:30", [single(id("one"), 90)], "add up to 1:30."], ["119.9996 seconds", [single(id("one"), 119.9996)], "add up to 1:59."], ["twelve Shorts of 0:05", Array.from({ length: 12 }, (_, n) => single(id(`c${n}`), 5)), "add up to 1:00."], ["a clip with no length (AC7)", [single(id("one"))], "we do not have the length"],
      ["times past the end (AC5)", [{ url: link(id("match")), title: "Match", timestamps: "0:00 - 3:21", linkKind: "full", durationSeconds: 200 }], "3:20 long"], ["one video twice (AC4)", [single(id("one"), 80), single(id("one"), 80)], "add up to 1:20."]]) {
      const sent = await post(session, path, clips);
      expect(`${row} ${path} refuses ${name}`, sent.status === 400 && sent.error.includes(text), `HTTP ${sent.status}: ${sent.error}`);
    }
  }
  const taken = page.waitForResponse(response => response.url().endsWith("/api/player/video") && response.request().method() === "POST"); await next.click();
  const reply = await taken, status = reply.status(), lengths = reply.request().postDataJSON().clips.map(clip => clip.durationSeconds), rows = sql(`SELECT url, link_kind, timestamps, duration_seconds FROM player_video_files WHERE kind = 'clip' AND video_id = ${OF(SENDER)} ORDER BY rowid`);
  writeFileSync(join(out, "sent-rows.json"), JSON.stringify({ lengths, rows }, null, 2));
  expect("AC3, AC7 and AC14 2:00 is taken, with the lengths the player read", status === 200 && JSON.stringify(lengths) === "[20,80,200]" && JSON.stringify(rows.map(row => row.duration_seconds)) === "[20,80,200]", `HTTP ${status}, ${JSON.stringify(rows.map(row => row.duration_seconds))}`);
  await capture(sender, join(out, "6-sent"));

}
async function newFootage(live) {
  const { page: mine } = live, dialog = mine.getByRole("dialog");
  await live.go("/player/profile"); await mine.getByRole("button", { name: "Send footage" }).click();
  const mineForm = { ...parts(dialog), total: () => dialog.locator(".footage-wizard__part:not([hidden]) .footage-total").innerText() };
  for (const [index, path] of photos.entries()) { await mineForm.part.locator('.ds-file-slot:not(.ds-file-slot--filled) input[type="file"]').first().setInputFiles(path); await dialog.getByRole("button", { name: `Remove photo ${index + 1}` }).waitFor(); }
  await mineForm.next.click(); await dialog.getByRole("heading", { name: "Clips", exact: true }).waitFor();
  expect("AC17 Send new footage: no request to YouTube before a link", live.youtube.length === 0);
  await paste(mineForm.part, 1, link(id("half1"))); await kind(mineForm.part, 1, "Single clip"); await says(mineForm.part, 1, "Length 1:05"); await paste(mineForm.part, 2, link(id("half2"))); await kind(mineForm.part, 2, "Single clip");
  expect("AC9 Send new footage reads the lengths too", await says(mineForm.part, 2, "Length 1:05") && (await mineForm.total()).includes("2:10 of 2:00"));
  await capture(live, join(out, "7-new-footage"));
  await mineForm.next.click(); await mineForm.next.click();
  const update = mine.waitForResponse(response => response.url().endsWith("/new-footage") && response.request().method() === "POST"); await mineForm.next.click();
  expect("AC3 and AC9 two clips of 1:05 are taken there", (await update).status() === 200, JSON.stringify(sql(`SELECT is_update, duration_seconds FROM player_videos v JOIN player_video_files f ON f.video_id = v.id WHERE v.ghl_contact_id = '${contact(LIVE)}' AND f.kind = 'clip'`)));
}
async function eightyClips(session) {
  const { page } = session, { next } = parts(page), run = await readEighty(session), last = page.waitForResponse(response => response.url().endsWith("/api/player/video") && response.request().method() === "POST");
  // React's development mode mounts twice: the first 4 frames are closed and opened again.
  const read = new Set(session.asked).size;
  await capture(session, join(out, "21-80-clips-read")); await next.click(); const eightieth = (await last).status();
  expect("AC13 80 clips: Send waits, the form is usable meanwhile, every length is read and the send is taken", run.busy && run.usable && read === 80 && session.asked.length <= 84 && eightieth === 200, `${read} read in ${run.seconds} s with the stub, HTTP ${eightieth}`);
}

async function onYoutube() {
  const ids = process.env.REAL_IDS?.split(",").slice(0, 80) ?? [];
  if (ids.length) eighty(ids);
  await Promise.all([realForm(), ids.length && realEighty(ids.length)]);
}
async function realEighty(count) {
  const session = await player(MANY), run = await readEighty(session).catch(error => ({ error: String(error.message).split("\n")[0] }));
  await capture(session, join(out, "21-80-real"), { fullPage: true });
  const total = await session.page.locator(".footage-wizard__part:not([hidden]) .footage-total").innerText();
  expect(`AC13 ${count} real videos are read and the form stays usable`, run.busy && run.usable, `${JSON.stringify(run)} ${total.split("\n")[0]}`);
}
async function realForm() {
  const session = await player(SENDER), { page } = session, { part, next, total } = parts(page);
  await session.go("/player/home?step=video&review_marker=example"); await toClips(page);
  expect("AC17 no request to YouTube before a link", session.youtube.length === 0);
  await paste(part, 1, `https://www.youtube.com/watch?v=${REAL.public.id}`);
  expect(`AC1b a real Public video, ${REAL.public.id}`, await says(part, 1, `Length ${REAL.public.length}`) && (await total()).includes(`${REAL.public.length} of 2:00`), await length(part, 1).innerText());
  await paste(part, 2, link(REAL.unlisted.id));
  expect(`AC1b a real Unlisted video, ${REAL.unlisted.id}`, await says(part, 2, `Length ${REAL.unlisted.length}`), `${await length(part, 2).innerText()}; ${(await total()).split("\n")[0]}`);
  await capture(session, join(out, "10-public-and-unlisted"), { fullPage: true });
  const before = (await total()).split("\n")[0];
  for (const [row, name, video, text] of [["AC6b", "a real private video", REAL.private, "private or deleted"], ["AC6b", "a real deleted video", REAL.deleted, "private or deleted"], ["AC6b", "a real live stream", REAL.live, "A live stream has none until it ends"], ["AC15b", "a real video with embedding turned off", REAL.noEmbed, "Embedding is turned off"]]) {
    await paste(part, 3, link(video));
    const ok = await says(part, 3, text); await next.click();
    expect(`${row} ${name}, ${video}`, ok && (await total()).split("\n")[0] === before && await part.getByRole("heading", { name: "Clips", exact: true }).isVisible(), (await length(part, 3).innerText()).split("\n")[0]);
    await box(part, 3).scrollIntoViewIfNeeded(); await capture(session, join(out, `11-${video}`));
  }
  expect("AC18 the page's own scripts and frames from other sites", [...session.outside].join() === "document https://www.youtube-nocookie.com", [...session.outside].join(", "));
  const media = session.youtube.filter(item => /googlevideo/.test(item));
  expect("risk review 5: nothing plays, so no video data is fetched", media.length === 0, `${media.length} requests to googlevideo.com`);
  await privacy([session]);
}

try { await (real ? onYoutube() : stubbed()); } catch (error) {
  expect("the walk ran", false, String(error.message).split("\n").slice(0, 4).join(" "));
  for (const [index, session] of sessions.entries()) await capture(session, join(out, `failed-${index}`), { fullPage: true }).catch(() => undefined);
} finally { rmSync(made, { recursive: true, force: true }); sql(CLEAN); for (const session of sessions) await session.close(); }
console.log(`Evidence: ${out} (server on port ${readState()?.port})`);
process.exit(results.every(Boolean) ? 0 : 1);
