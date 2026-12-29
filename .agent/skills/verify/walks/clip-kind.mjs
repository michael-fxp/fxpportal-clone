#!/usr/bin/env node
// Each clip link says if it is a single clip or a full video (#823), on the local server: players at 390 px, staff and an editor at 1280 px.
//   mise exec node@22.13.0 -- node .agent/skills/verify/scripts/launch.mjs --port 3123
//   mise exec node@22.13.0 -- node .agent/skills/verify/walks/clip-kind.mjs
// YouTube's embed player is a stub (scripts/youtube-stub.mjs): each video is 0:10 long, and the full video 50:00. Lengths have their own walk, youtube-length.mjs (#877).
// Local only. Needs ffmpeg, for two photos and a 1:05 clip. It removes the two players' videos and extra clips, its editor and its feedback card at the start and the end.
// By SQL it only sets what is not in question here: an editor's account, a link stored before this change (AC5), a video ready for the player, and a club feedback card that asks for clips (AC8).
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ADMIN_EMAIL, PORTAL, capture, evidenceDir, open, readState, settle, stateDir } from "../scripts/lib.mjs";
import { stubYoutube } from "../scripts/youtube-stub.mjs";

const out = evidenceDir("clip-kind-823"), results = [], made = mkdtempSync(join(tmpdir(), "verify823-"));
const expect = (name, ok, detail = "") => { results.push(Boolean(ok)); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`); };
const sql = text => JSON.parse(execFileSync(join(PORTAL, "node_modules/.bin/wrangler"), ["d1", "execute", "portal-db-local", "--local", "--json", "--command", text], { cwd: PORTAL, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })).flatMap(part => part.results ?? []);
const SENDER = "funds-received", EXTRA = "funds-received-split", CONTACTS = [SENDER, EXTRA].map(who => `'skipped-seed-${who}'`).join(","), OWN = `(SELECT id FROM player_videos WHERE ghl_contact_id = 'skipped-seed-${SENDER}')`;
const account = who => `(SELECT id FROM account WHERE email = 'pay-${who}@example.test')`, EDITOR = "verify823-editor", FEEDBACK = "verify823-feedback";
const CLEAN = `DELETE FROM player_video_files WHERE video_id IN (SELECT id FROM player_videos WHERE ghl_contact_id IN (${CONTACTS})); DELETE FROM player_video_events WHERE video_id IN (SELECT id FROM player_videos WHERE ghl_contact_id IN (${CONTACTS}));
  DELETE FROM player_videos WHERE ghl_contact_id IN (${CONTACTS}); DELETE FROM player_extra_clips WHERE contact_id IN (${CONTACTS}); DELETE FROM club_feedback WHERE id = '${FEEDBACK}'; DELETE FROM account WHERE id = '${EDITOR}'`;
const link = n => `https://youtu.be/verify823${String(n).padStart(2, "0")}`, photos = [1, 2].map(n => join(made, `photo-${n}.jpg`)), long = join(made, "long.webm");
const ffmpeg = (source, ...rest) => execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", source, ...rest]);
photos.forEach((path, index) => ffmpeg(`testsrc2=size=900x${900 + index * 100}`, "-frames:v", "1", path));
ffmpeg("testsrc=size=160x90:rate=5:duration=65", "-c:v", "libvpx", "-b:v", "40k", long);
sql(`${CLEAN};
  INSERT INTO account (id, name, email, emailVerified, role, status, password_reset_required, must_change_password) VALUES ('${EDITOR}', 'Verify Editor', '${EDITOR}@example.test', 1, 'staff', 'active', 0, 0);
  INSERT INTO credential (id, accountId, providerId, userId, password, createdAt, updatedAt) SELECT '${EDITOR}', '${EDITOR}', 'credential', '${EDITOR}', password, createdAt, updatedAt FROM credential WHERE userId = (SELECT id FROM account WHERE email = '${ADMIN_EMAIL}');
  INSERT INTO user_hub_access (user_id, hub) VALUES ('${EDITOR}', 'highlight_editors');
  INSERT INTO club_feedback (id, account_id, body, kind, action, created_at) VALUES ('${FEEDBACK}', ${account(EXTRA)}, 'Send more finishing clips.', 'video', 'upload_extra_clips', '2026-12-01T00:00:00.000Z')`);
const editorEmail = join(made, "editor.email"); writeFileSync(editorEmail, `${EDITOR}@example.test`);

// Home polls, so it may never go quiet on the network: `settle` waits 3 s for that at most, and a page load has its own limit.
const sessions = [], as = async options => { const session = await open(options); session.page.setDefaultTimeout(15_000); session.page.setDefaultNavigationTimeout(3_000); sessions.push(session); return session; };
const go = async (page, path) => { await page.goto(path, { timeout: 60_000, waitUntil: "domcontentloaded" }); await settle(page); };
// The first Home after the payment shows "You're in" once, whatever step is asked for.
const player = async who => { const session = await as({ as: `player:${who.replaceAll("-", "_")}`, width: 390 }); session.asked = await stubYoutube(session.context, { verify82314: { seconds: 3000 } }, { fallback: { seconds: 10 } }); await go(session.page, "/player/home"); return session; };
const post = async (session, path, data) => { const answer = await session.context.request.post(`${session.base}${path}`, { data, headers: { origin: session.base } }); return { status: answer.status(), error: (await answer.json().catch(() => ({}))).error ?? "" }; };
const box = (scope, n) => scope.getByRole("group", { name: new RegExp(`^Clip ${n}( ?Optional)?$`) });
/** Pastes a link into clip `n`, adding its row when it is not there. */
const paste = async (scope, n, url = link(n)) => {
  if (!(await box(scope, n).count())) await scope.getByRole("button", { name: "Add another clip" }).or(scope.getByRole("button", { name: "Add a clip" })).click();
  await box(scope, n).getByRole("button", { name: "or paste a link" }).click(); await box(scope, n).getByLabel(`Clip ${n} link`).fill(url);
};
const choose = (scope, n, kind) => box(scope, n).getByRole("radio", { name: kind }).click();
const isWide = page => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

try {
  const [sender, extra, admin, editor] = await Promise.all([player(SENDER), player(EXTRA), as({ as: "admin", width: 1280 }), as({ emailFile: editorEmail, passwordFile: join(stateDir(), "admin.password"), width: 1280 })]);
  const send = async () => {
    const { page } = sender, part = page.locator(".footage-wizard__part:not([hidden])"), next = page.locator(".footage-form__send button[type=submit]");
    await go(page, "/player/home?step=video");
    for (const [index, path] of photos.entries()) { await part.locator('.ds-file-slot:not(.ds-file-slot--filled) input[type="file"]').first().setInputFiles(path); await page.getByRole("button", { name: `Remove photo ${index + 1}` }).waitFor(); }
    await next.click(); await page.getByRole("heading", { name: "Clips", exact: true }).waitFor();

    await paste(part, 1); await next.click();
    expect("AC7 the form refuses a link with no kind", await box(part, 1).getByText("Choose single clip or full video.").isVisible() && await part.getByRole("heading", { name: "Clips", exact: true }).isVisible() && await box(part, 1).getByRole("radio", { name: "Single clip" }).evaluate(node => node === document.activeElement));
    await capture(sender, join(out, "1-no-kind-refused"), { fullPage: true });
    // A title typed for a full video, before the player changes it to a single clip.
    await choose(part, 1, "Full video"); await box(part, 1).getByLabel(/Title/).fill("Typed before the change"); await next.click();
    expect("AC2 the form refuses a full video with no timestamps", await box(part, 1).getByText("Add timestamps for this full video.").isVisible() && await part.getByRole("heading", { name: "Clips", exact: true }).isVisible());
    await capture(sender, join(out, "2-full-video-no-timestamps"), { fullPage: true });
    await choose(part, 1, "Single clip");
    expect("AC1 a single clip has no Title and no Timestamps field", await box(part, 1).getByLabel(/Timestamps|Title/).count() === 0 && !(await isWide(page)));
    await capture(sender, join(out, "3-single-clip"), { fullPage: true });

    // The same video again, linked another way: it adds no time, and the screen says why. Then the row gets its own link.
    await paste(part, 2, link(1).replace("youtu.be/", "www.youtube.com/watch?v=")); await choose(part, 2, "Single clip");
    await box(part, 2).getByText("Length 0:10").waitFor();
    const again = await part.locator(".footage-total").innerText();
    expect("AC3 a video linked twice counts once, and the screen says why", again.includes("0:10 of 2:00 minimum") && again.includes("1 link adds no time: its video is already in your clips.") && await box(part, 2).getByText("This video is already in your clips, so this link adds no time.").isVisible() && await box(part, 1).getByText("adds no time").count() === 0 && !(await isWide(page)), again.replace(/\n/g, " "));
    await capture(sender, join(out, "3b-same-video-twice"), { fullPage: true });
    await box(part, 2).getByLabel("Clip 2 link").fill(link(2)); await box(part, 2).getByText("Length 0:10").waitFor();
    expect("AC3 with its own link the row counts", (await part.locator(".footage-total").innerText()).includes("0:20 of 2:00 minimum") && await part.getByText("adds no time").count() === 0);

    for (let n = 2; n <= 12; n++) {
      if (n > 2) { await paste(part, n); await box(part, n).getByText("Length 0:10").waitFor(); }
      if (n === 11) { await choose(part, n, "Single clip"); expect("AC3 eleven single clips of 0:10 are 1:50, under the minimum", (await part.locator(".footage-total").innerText()).includes("1:50 of 2:00 minimum")); }
      await choose(part, n, "Single clip");
    }
    const total = await part.locator(".footage-total").innerText();
    expect("AC3 twelve single clips of 0:10 are 2:00, and nothing says estimate (#877)", total.includes("2:00 of 2:00 minimum") && !/estimate|about/i.test(total), total.replace(/\n/g, " "));
    await part.locator(".footage-total").scrollIntoViewIfNeeded(); await capture(sender, join(out, "4-twelve-single-clips"));

    await part.getByRole("button", { name: "Add another clip" }).click(); await box(part, 13).locator('input[type="file"]').setInputFiles(long); await page.getByRole("button", { name: "Remove clip 13" }).first().waitFor(); await next.click();
    expect("AC6 a file of 1:05 is asked for timestamps and not for a kind", await box(part, 13).getByText("Add timestamps for this clip.").isVisible() && await box(part, 13).getByRole("radio").count() === 0);
    await box(part, 13).scrollIntoViewIfNeeded(); await capture(sender, join(out, "5-long-file"));
    await box(part, 13).getByLabel(/Timestamps/).fill("0:05 - 0:20 Run in behind");
    await paste(part, 14); await choose(part, 14, "Full video"); await box(part, 14).getByLabel(/Title/).fill("Cup match, first half"); await box(part, 14).getByLabel(/Timestamps/).fill("3:10 - 3:25 Assist");
    await go(page, "/player/home?step=video&part=clips");
    const kept = part.getByText("Single clip · 0:10 · Link added"); await kept.nth(11).waitFor();
    expect("a refresh keeps each link's kind, and its length is read again", await kept.count() === 12);
    await capture(sender, join(out, "6-after-refresh"), { fullPage: true });

    const one = { url: link(1), title: "Goal", timestamps: "0:00 - 2:10", durationSeconds: 200 }, body = clip => ({ photos: ["https://example.com/1.jpg", "https://example.com/2.jpg"], clips: [clip], labelSuggestion: "", clipNote: "" });
    const none = await post(sender, "/api/player/video", body(one)), noTimes = await post(sender, "/api/player/video", body({ url: link(1), title: "Goal", linkKind: "full", durationSeconds: 200 }));
    expect("AC7 the server refuses a link with no kind", none.status === 400 && none.error.includes("say if this link is a single clip or a full video"), `HTTP ${none.status}: ${none.error}`);
    expect("AC2 the server refuses a full video with no timestamps", noTimes.status === 400 && noTimes.error.includes("is a full video: add timestamps"), `HTTP ${noTimes.status}: ${noTimes.error}`);

    const twelve = await post(sender, "/api/player/video", { ...body(one), clips: Array.from({ length: 12 }, (_, n) => ({ url: n % 2 ? link(1) : link(1).replace("youtu.be/", "www.youtube.com/watch?v="), linkKind: "single", durationSeconds: 10 })) });
    expect("AC3 the server refuses one video in twelve single-clip rows", twelve.status === 400 && twelve.error.includes("add up to 0:10") && twelve.error.includes("counts once"), `HTTP ${twelve.status}: ${twelve.error}`);

    await next.click(); await next.click(); await page.getByRole("heading", { name: "Check and send" }).waitFor();
    await capture(sender, join(out, "7-review"), { fullPage: true });
    const answer = page.waitForResponse(response => response.url().endsWith("/api/player/video") && response.request().method() === "POST"); await next.click();
    const status = (await answer).status(), rows = sql(`SELECT url, title, timestamps, duration_seconds, link_kind FROM player_video_files WHERE kind = 'clip' AND video_id = ${OWN} ORDER BY rowid`);
    writeFileSync(join(out, "sent-rows.json"), JSON.stringify(rows, null, 2));
    expect("AC1 the send is taken: single clips with no title and no timestamps", status === 200 && rows.length === 14 && rows.slice(0, 12).every(row => row.link_kind === "single" && row.duration_seconds === 10 && !row.title && !row.timestamps), `HTTP ${status}, ${rows.length} clips`);
    expect("AC6 the file has no kind, the full video has its own", rows[12]?.link_kind === null && rows[12]?.duration_seconds === 65 && rows[13]?.link_kind === "full");
  };
  const extras = async () => {
    const { page } = extra, form = page.getByRole("form", { name: "Extra clips" }), button = form.getByRole("button", { name: "Send extra clips" });
    await go(page, `/player/home?step=video&extra=${FEEDBACK}`);
    await paste(form, 1); await button.click();
    expect("AC8 extra clips: the form refuses a link with no kind", await box(form, 1).getByText("Choose single clip or full video.").isVisible());
    await form.scrollIntoViewIfNeeded(); await capture(extra, join(out, "8-extra-no-kind"));
    const none = await post(extra, "/api/player/market/extra-clips", { feedbackId: FEEDBACK, clips: [{ url: link(1), title: "Goal" }] });
    expect("AC8 extra clips: so does the server", none.status === 400 && none.error.includes("say if this link"), `HTTP ${none.status}: ${none.error}`);
    await choose(form, 1, "Full video"); await box(form, 1).getByLabel(/Title/).fill("Typed before the change"); await choose(form, 1, "Single clip"); await paste(form, 2); await choose(form, 2, "Full video"); await button.click();
    expect("AC8 extra clips: a full video needs timestamps", await box(form, 2).getByText("Add timestamps for this full video.").isVisible());
    await box(form, 2).getByLabel(/Title/).fill("League match"); await box(form, 2).getByLabel(/Timestamps/).fill("0:10 - 0:20 Header");
    await capture(extra, join(out, "9-extra-filled")); await button.click(); await page.getByText("2 clips sent.").waitFor();
    const rows = sql(`SELECT title, timestamps, link_kind FROM player_extra_clips WHERE feedback_id = '${FEEDBACK}' ORDER BY rowid`);
    expect("AC1 and AC8 the title sent with a single extra clip is dropped", !rows[0].title && rows[1].title === "League match");
    expect("AC8 extra clips are stored with their kind", JSON.stringify(rows.map(row => row.link_kind)) === '["single","full"]', JSON.stringify(rows));
    expect("#877 extra clips have no minimum, so they never ask YouTube", extra.asked.length === 0, extra.asked.join(", "));
  };
  await Promise.all([send(), extras()]);

  // ---------- staff, with one link stored before this change ----------
  sql(`INSERT INTO player_video_files (id, video_id, kind, url, title, timestamps, created_at) SELECT 'verify823-old', id, 'clip', 'https://youtu.be/before823', 'Sent before', '0:01 - 0:09', '2026-01-01T00:00:00.000Z' FROM player_videos WHERE id = ${OWN}; UPDATE player_videos SET status = 'editing', assigned_editor_id = '${EDITOR}', assigned_at = '2026-12-28T00:00:00.000Z' WHERE id = ${OWN}`);
  const id = sql(`SELECT id FROM player_videos WHERE id = ${OWN}`)[0].id;
  const staff = async (session, path, name) => {
    const { page } = session; await go(page, path); await page.locator(`[data-card-id="${id}"] [data-kanban-open]`).click();
    const dialog = page.getByRole("dialog"), kinds = dialog.locator(".video-clip__kind"); await kinds.first().waitFor(); const words = await kinds.allInnerTexts(), old = dialog.locator(".ds-media", { hasText: "Sent before" }).first();
    expect(`AC4 ${name} sees the kind of each link`, words.length === 13 && words.filter(word => word === "Single clip").length === 12 && words[12] === "Full video", words.join(", "));
    expect(`AC5 ${name} still sees the link sent before, with its times and no kind`, (await old.innerText()).includes("0:01 - 0:09") && !/Single clip|Full video/.test(await old.innerText()));
    await kinds.first().scrollIntoViewIfNeeded(); await capture(session, join(out, `10-${name}`));
    await kinds.last().scrollIntoViewIfNeeded(); await capture(session, join(out, `11-${name}-full-video`));
  };
  const market = async page => {
    await go(page, `/players/skipped-seed-${EXTRA}`);
    const item = page.getByText("Full video · 0:10 - 0:20 Header", { exact: false }).first();
    if (!(await item.isVisible().catch(() => false))) for (const name of [/^Market/, /^Admin/]) { const tab = page.getByRole("tab", { name }).or(page.getByRole("button", { name })).first(); if (await tab.isVisible().catch(() => false)) await tab.click(); }
    await item.waitFor(); await item.scrollIntoViewIfNeeded();
    expect("AC4 and AC8 the admin sees the kind of each extra clip", await page.getByText(/^Single clip · Sent/).first().isVisible());
  };
  await Promise.all([staff(editor, "/video/editing", "editor"), staff(admin, "/video", "admin")]);
  await market(admin.page); await capture(admin, join(out, "12-admin-extra-clips"));

  // ---------- the revision request ----------
  sql(`UPDATE player_videos SET status = 'player_review', review_sent_at = '2026-12-28T00:00:00.000Z' WHERE id = ${OWN}`);
  const { page } = sender; await go(page, "/player/home?step=video");
  expect("AC5 the player still sees the link sent before", await page.getByText("Sent before").first().isVisible());
  const review = page.getByRole("region", { name: "Your review" }), ask = review.getByRole("button", { name: "Request a revision" });
  await review.getByLabel(/What should change/).fill("Use this one too"); await paste(review, 1, link("rv")); await ask.click();
  expect("AC8 a revision: the form refuses a link with no kind", await box(review, 1).getByText("Choose single clip or full video.").isVisible());
  await box(review, 1).scrollIntoViewIfNeeded(); await capture(sender, join(out, "13-revision-no-kind"));
  const none = await post(sender, "/api/player/video/decision", { decision: "revise", note: "More", clips: [{ url: link("rv"), title: "Goal" }] });
  expect("AC8 a revision: so does the server", none.status === 400 && none.error.includes("say if this link"), `HTTP ${none.status}: ${none.error}`);
  await choose(review, 1, "Full video"); await ask.click();
  expect("AC8 a revision: a full video needs timestamps", await box(review, 1).getByText("Add timestamps for this full video.").isVisible());
  await choose(review, 1, "Single clip"); await capture(sender, join(out, "14-revision-single"));
  const answer = page.waitForResponse(response => response.url().endsWith("/api/player/video/decision")); await ask.click();
  const status = (await answer).status(), added = sql(`SELECT title, timestamps, link_kind FROM player_video_files WHERE url = '${link("rv")}'`);
  expect("AC8 a revision: a single clip is taken with no title and no timestamps", status === 200 && added.length === 1 && added[0].link_kind === "single" && !added[0].title && !added[0].timestamps, `HTTP ${status}, ${JSON.stringify(added)}`);
} catch (error) {
  expect("the walk ran", false, String(error.message).split("\n").slice(0, 4).join(" "));
  for (const [index, session] of sessions.entries()) await capture(session, join(out, `failed-${index}`), { fullPage: true }).catch(() => undefined);
} finally { rmSync(made, { recursive: true, force: true }); sql(CLEAN); for (const session of sessions) await session.close(); }
console.log(`Evidence: ${out} (server on port ${readState()?.port})`);
process.exit(results.every(Boolean) ? 0 : 1);
