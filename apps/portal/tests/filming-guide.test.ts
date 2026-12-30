import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FilmingGuidePanel, GUIDE_NEXT, GUIDE_UNLOCKED, PlayerVideoDetail, PlayerVideoStepView } from "../src/components/player-video-board";
import { FILMING_GUIDE_URL_ERROR, GUIDE_LOCKED_NOTE, GUIDE_OFF, GUIDE_RULES, GUIDE_NOT_WATCHED, GUIDE_TICK, GUIDE_TITLE, YOUTUBE_CLIP_ERROR, filmingGuideState, filmingGuideStatus, filmingGuideText, filmingGuideUrl, isYoutubeClipLink } from "../src/lib/filming-guide";
import { decisionSchema, footageLinkProblem, submissionSchema } from "../src/lib/video";
import type { PlayerVideo, PlayerVideoCardData } from "../src/lib/video";
import { filmingGuideByContact, filmingGuideForContact, filmingGuideGate, guideBlocks, recordFilmingGuide } from "../src/server/filming-guide";
import { paymentSettingsRoute, readPaymentSettings } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { openPortalDb } from "./portal-db";

// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

/*
 * Issue #228 (epic #222): the filming guide gate. The pure rules, the gate's markup in the footage form, the tick's API against a local D1, the staff lines and the setting.
 * The route-level flow (GET card, refused send, tick, send) is in player-video-api.test.ts.
 */
const GUIDE = "https://media.example.test/filming-guide.mp4", ORIGIN = "https://portal.test", NOW = Date.parse("2026-12-05T06:30:00Z");
const quietly = async <T>(work: () => Promise<T>) => { const error = console.error, log = console.log; console.error = () => undefined; console.log = () => undefined; try { return await work(); } finally { console.error = error; console.log = log; } };

/* ---------- YouTube-only clip links ---------- */

test("a clip link is a YouTube watch, shorts, live, embed or share link; anything else is refused with a clear message", () => {
  for (const ok of ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://youtube.com/watch?v=abc&t=42s", "https://m.youtube.com/watch?v=abc", "https://youtu.be/dQw4w9WgXcQ?si=share", "https://www.youtube.com/shorts/abc123", "https://www.youtube.com/live/abc", " https://youtu.be/abc "])
    assert.equal(isYoutubeClipLink(ok), true, ok);
  for (const bad of ["http://youtu.be/abc", "https://drive.google.com/file/d/1/view", "https://vimeo.com/1", "https://youtube.com/", "https://www.youtube.com/channel/abc", "https://youtube.com.evil.test/watch?v=a", "https://user:pw@youtu.be/abc", "https://youtu.be/", "https://www.youtube.com/watch", "not a link"])
    assert.equal(isYoutubeClipLink(bad), false, bad);
  assert.equal(footageLinkProblem("https://drive.google.com/file/d/1/view", "clip"), "youtube");
  assert.equal(footageLinkProblem("https://youtu.be/abc", "clip"), "");
  assert.equal(footageLinkProblem("ftp://x", "clip"), "link", "not a full link stays the old message");
  assert.equal(footageLinkProblem("https://drive.google.com/p.jpg", "photo"), "", "photo links keep the old rule (any https link)");
  assert.equal(footageLinkProblem("/api/player/video/files/" + "a".repeat(32) + ".mp4", "clip"), "", "an uploaded clip is not a link: uploads stay");
});

test("the server's schemas refuse a non-YouTube clip link in a submission and a revision, with the same words as the form", () => {
  const photos = ["https://example.com/p1.jpg", "https://example.com/p2.jpg"], clip = { title: "Goal", timestamps: "0:00 - 2:00", linkKind: "full", durationSeconds: 5400 };
  const refused = submissionSchema.safeParse({ photos, clips: [{ ...clip, url: "https://vimeo.com/1" }] });
  assert.deepEqual(refused.success ? [] : refused.error.issues.map(issue => issue.message), [YOUTUBE_CLIP_ERROR]);
  assert.equal(submissionSchema.safeParse({ photos, clips: [{ ...clip, url: "https://youtu.be/goal" }] }).success, true);
  assert.equal(decisionSchema.safeParse({ decision: "revise", note: "More", clips: [{ url: "https://drive.google.com/x", title: "x", linkKind: "single" }] }).success, false);
  assert.equal(decisionSchema.safeParse({ decision: "revise", note: "More", clips: [{ url: "https://youtu.be/x", title: "x", linkKind: "single" }] }).success, true);
});

/* ---------- The setting and the gate state ---------- */

test("the guide setting takes an https file link or a path on the portal; a YouTube or Vimeo page, http, or junk is refused", () => {
  for (const ok of [GUIDE, "https://pub-1.r2.dev/filming-guide.webm", "/media/filming-guide.mp4", "https://portal.futxperform.com/api/files/guide"]) assert.equal(filmingGuideUrl(ok), ok, ok);
  for (const bad of ["", "   ", "http://example.com/g.mp4", "https://www.youtube.com/watch?v=abc", "https://youtu.be/abc", "https://player.vimeo.com/video/1", "//evil.test/g.mp4", "/a b.mp4", "javascript:alert(1)", "https://" + "x".repeat(500)])
    assert.equal(filmingGuideUrl(bad), null, bad);
});

test("gate state: off when unset, locked before the tick, open after it", () => {
  assert.equal(filmingGuideState(null), "off");
  assert.equal(filmingGuideState(undefined), "off");
  assert.equal(filmingGuideState({ videoUrl: "", watchedAt: null }), "off");
  assert.equal(filmingGuideState({ videoUrl: GUIDE, watchedAt: null }), "locked");
  assert.equal(filmingGuideState({ videoUrl: GUIDE, watchedAt: "2026-12-05T06:30:00.000Z" }), "open");
});

/* ---------- The form's markup ---------- */

const form = (guide?: PlayerVideoCardData extends infer C ? C extends { state: "form"; guide?: infer G } ? G : never : never) =>
  renderToStaticMarkup(createElement(PlayerVideoStepView, { card: { state: "form", cvUrl: "", label: "Pia", ...(guide ? { guide } : {}) }, onChanged: () => undefined }));
/** The form's parts by name, each from its section to the next one. */
const partsOf = (html: string) => { const [, photos = "", clips = "", details = "", review = ""] = html.split('<section class="footage-wizard__part"'); return { photos, clips, details, review }; };
/** Every control the player fills in: all fields and buttons of Photos, Clips and Details, without the guide's own tick and the read-only CV label. */
const fields = (html: string) => { const { photos, clips, details } = partsOf(html); return [photos, clips, details].map(part => [...part.matchAll(/<(?:input|textarea|button)\b[^>]*>/g)].map(match => match[0]).filter(tag => !tag.includes('type="checkbox"') && !tag.includes("ds-prep__toggle") && !/readonly/i.test(tag))); };
const off = (tag: string) => /\sdisabled=""/.test(tag);
const TICK = GUIDE_TICK.replace("'", "&#x27;"), WATCHED = "2026-12-05T06:30:00.000Z";

test("markup: with no guide set the form has the written instructions alone, every field open and no lock", () => {
  const html = form();
  assert.ok(html.includes("What to include") && !html.includes(GUIDE_TITLE) && !html.includes("<video"));
  for (const part of fields(html)) assert.ok(part.length > 0 && !part.some(off), "every field is open");
  assert.ok(!html.includes(GUIDE_LOCKED_NOTE) && !html.includes(GUIDE_NEXT) && html.includes(">Next: Clips<"));
});

test("issue #821: locked before the guide ends: instructions, then the video and its tick, then Photos; every field of every part off, no way on, and the instructions cannot be hidden", () => {
  const html = form({ videoUrl: GUIDE, watchedAt: null }), { photos } = partsOf(html);
  const order = ["What to include", `<video class="ds-guide__video" src="${GUIDE}"`, TICK, "Photo 1"].map(text => photos.indexOf(text));
  assert.ok(order.every((at, index) => at > (order[index - 1] ?? 0)), `in this order: ${order}`);
  for (const text of [GUIDE_TITLE, "Watch to the end to unlock the form", ...GUIDE_RULES.map(rule => rule.text), GUIDE_LOCKED_NOTE]) assert.ok(photos.includes(text), text);
  assert.match(photos, /<ol class="ds-guide__rules ds-guide__rules--numbered">/, "screen 06: the rules are numbered");
  assert.match(photos.match(/<input[^>]*type="checkbox"[^>]*>/)?.[0] ?? "", /disabled=""/, "the tick waits for the video's end");
  for (const part of fields(html)) assert.ok(part.length > 0 && part.every(off), "every field is locked");
  assert.ok(!html.includes("ds-prep__toggle"), "no Hide button before the first read");
  assert.ok(html.includes(`>${GUIDE_NEXT}<`) && !html.includes("Next: Clips"));
  assert.ok(!html.includes("I watched"), "no fake watched button");
});

test("markup: watched before: the tick shows ticked, every field is open and the instructions can be hidden", () => {
  const html = form({ videoUrl: GUIDE, watchedAt: WATCHED }), { photos } = partsOf(html);
  assert.match(photos.match(/<input[^>]*type="checkbox"[^>]*>/)?.[0] ?? "", /checked=""/);
  for (const part of fields(html)) assert.ok(part.length > 0 && !part.some(off), "every field is open");
  assert.ok(photos.includes(GUIDE_UNLOCKED) && !html.includes(GUIDE_LOCKED_NOTE) && html.includes(">Next: Clips<"));
  assert.match(photos, /ds-prep__toggle/);
});

test("markup: the tick can be ticked only once the video has ended (FilmingGuidePanel)", () => {
  const tick = (html: string) => html.match(/<input[^>]*type="checkbox"[^>]*>/)?.[0] ?? "";
  assert.match(tick(renderToStaticMarkup(createElement(FilmingGuidePanel, { videoUrl: GUIDE, done: false, onConfirm: () => undefined }))), /disabled=""/);
  assert.doesNotMatch(tick(renderToStaticMarkup(createElement(FilmingGuidePanel, { videoUrl: GUIDE, done: false, defaultEnded: true, onConfirm: () => undefined }))), /disabled/);
});

test("markup: not gated: a files-missing resubmission (even if a guide was passed) and a revision request show no guide video and no lock", () => {
  const video: PlayerVideo = { status: "files_missing", onScreenLabel: "", clipNote: "", missingFilesNote: "Clip 1 is private", revisionsLeft: 3, photos: ["https://example.com/p1.jpg", "https://example.com/p2.jpg"], clips: [{ url: "https://youtu.be/a", title: "Goal", timestamps: "0:00 - 2:00", durationSeconds: null, linkKind: "full" }], finalUrl: "", revisions: [] };
  for (const status of ["files_missing", "player_review"] as const) {
    const html = renderToStaticMarkup(createElement(PlayerVideoDetail, { card: { state: "video", cvUrl: "", video: { ...video, status } }, onDone: () => undefined }));
    assert.ok(!html.includes("<video") && !html.includes(GUIDE_LOCKED_NOTE) && !html.includes(GUIDE_NEXT), status);
  }
});

/* ---------- The tick's API and the staff lines, against a local D1 ---------- */

const PLAYER = { id: "pia", role: "player", status: "active", mustChangePassword: false };
const post = (body: unknown, origin = ORIGIN) => new Request(`${ORIGIN}/api/player/video/filming-guide`, { method: "POST", headers: { origin, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });
async function world() {
  const opened = await openPortalDb(), { database } = opened;
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('pia','Pia','pia@example.test','player','active',1), ('ola','Ola','ola@example.test','player','active',1), ('boss','Boss','boss@example.test','admin','active',1)"),
    database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id) VALUES ('s-pia','t','2026-11-01','t','pia@example.test','c-pia','{}','[]','approved','pia')"),
    database.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_by) VALUES ('ola','c-ola','boss')"),
  ]);
  const setGuide = (value: string) => database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES ('filming_guide_video_url', ?, 't', 'boss')").bind(value).run();
  return { ...opened, setGuide };
}

test("API: refuses cross-origin, signed out, staff and any other body; 409 with no guide; stores once per own account, idempotent, with one plan event when a registration exists", async () => {
  const { proxy, database, setGuide } = await world();
  try {
    const deps = { database, now: () => NOW }, call = (body: unknown, user: Parameters<typeof recordFilmingGuide>[2] = PLAYER, origin = ORIGIN) => quietly(() => recordFilmingGuide(post(body, origin), deps, user));
    assert.equal((await call({ watched: true })).status, 409, "no guide set: nothing to watch");
    assert.equal(await filmingGuideGate(database, "pia"), null, "the gate is off");
    assert.equal(await guideBlocks(database, "pia"), false);
    await setGuide(GUIDE);
    assert.deepEqual(await filmingGuideGate(database, "pia"), { videoUrl: GUIDE, watchedAt: null });
    assert.equal(await guideBlocks(database, "pia"), true);

    assert.equal((await call({ watched: true }, PLAYER, "https://evil.test")).status, 403);
    assert.equal((await call({ watched: true }, null)).status, 401);
    assert.equal((await call({ watched: true }, { ...PLAYER, status: "disabled" })).status, 401);
    assert.equal((await call({ watched: true }, { ...PLAYER, mustChangePassword: true })).status, 403);
    assert.equal((await call({ watched: true }, { id: "boss", role: "admin", status: "active" })).status, 403);
    for (const body of [{}, null, { watched: false }, { watched: true, accountId: "ola" }]) assert.equal((await call(body)).status, 400, JSON.stringify(body));

    const first = await call({ watched: true }), again = await call({ watched: true });
    assert.deepEqual(await first.json(), { ok: true, stored: true, watchedAt: "2026-12-05T06:30:00.000Z" });
    assert.deepEqual(await again.json(), { ok: true, stored: false, watchedAt: "2026-12-05T06:30:00.000Z" });
    assert.equal(first.headers.get("cache-control"), "no-store");
    assert.equal(await guideBlocks(database, "pia"), false);
    assert.deepEqual((await database.prepare("SELECT account_id, watched_at, video_url FROM player_filming_guide").all()).results, [{ account_id: "pia", watched_at: "2026-12-05T06:30:00.000Z", video_url: GUIDE }]);
    const events = (await database.prepare("SELECT submission_id, actor_user_id, detail_json FROM plan_events WHERE kind = 'filming_guide_watched'").all()).results;
    assert.deepEqual(events, [{ submission_id: "s-pia", actor_user_id: "pia", detail_json: JSON.stringify({ videoUrl: GUIDE }) }]);

    // Ola has no registration: the time is stored, and no plan event is written.
    assert.equal((await call({ watched: true }, { ...PLAYER, id: "ola" })).status, 200);
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM plan_events WHERE kind = 'filming_guide_watched'").first<{ n: number }>())?.n, 1);
  } finally { await proxy.dispose(); }
});

test("staff lines: Watched on DD/MM/YYYY HH:mm (business time), Not watched, or Gate off; through the registration or the account link; one read for the board", async () => {
  assert.equal(filmingGuideText(filmingGuideStatus(GUIDE, "2026-12-05T06:30:00.000Z")), "Watched on 05/12/2026 14:30", "Asia/Manila by default");
  assert.equal(filmingGuideText(filmingGuideStatus(GUIDE, "2026-12-05T06:30:00.000Z"), "UTC"), "Watched on 05/12/2026 06:30");
  assert.equal(filmingGuideText(filmingGuideStatus(GUIDE, null)), GUIDE_NOT_WATCHED);
  assert.equal(filmingGuideText(filmingGuideStatus(null, null)), GUIDE_OFF);
  assert.equal(GUIDE_OFF, "Gate off (no guide video set)");
  assert.deepEqual(filmingGuideStatus(null, "2026-12-05T06:30:00.000Z"), { state: "watched", at: "2026-12-05T06:30:00.000Z" }, "a time watched before the setting was cleared still shows");

  const { proxy, database, setGuide } = await world();
  try {
    assert.deepEqual(await filmingGuideForContact(database, "c-pia"), { state: "off" });
    await setGuide(GUIDE);
    assert.deepEqual(await filmingGuideForContact(database, "c-pia"), { state: "not_watched" });
    await database.prepare("INSERT INTO player_filming_guide(account_id, watched_at, video_url) VALUES ('pia', '2026-12-05T06:30:00.000Z', ?), ('ola', '2026-12-04T01:00:00.000Z', ?)").bind(GUIDE, GUIDE).run();
    assert.deepEqual(await filmingGuideForContact(database, "c-pia"), { state: "watched", at: "2026-12-05T06:30:00.000Z" }, "through the registration");
    assert.deepEqual(await filmingGuideForContact(database, "c-ola"), { state: "watched", at: "2026-12-04T01:00:00.000Z" }, "through the account link");
    assert.deepEqual(await filmingGuideForContact(database, "c-nobody"), { state: "not_watched" });
    assert.deepEqual(await filmingGuideByContact(database, ["c-pia", "c-ola", "c-nobody"]), {
      "c-pia": { state: "watched", at: "2026-12-05T06:30:00.000Z" }, "c-ola": { state: "watched", at: "2026-12-04T01:00:00.000Z" }, "c-nobody": { state: "not_watched" },
    });
  } finally { await proxy.dispose(); }
});

test("payment settings: the funds reviewer sets, reads and clears the guide video; a YouTube page or http link is refused", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)").run();
    const flow = { database, files, mailer: async () => undefined, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW } as unknown as FlowDeps;
    const lore = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
    const put = async (body: unknown) => { const response = await quietly(() => paymentSettingsRoute(new Request(`${ORIGIN}/api/settings/payment`, { method: "PUT", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) }), flow, lore)); return { status: response.status, body: await response.json() as { error?: string } }; };
    assert.equal((await readPaymentSettings(database)).filmingGuideVideoUrl, "");
    assert.equal((await put({ filmingGuideVideoUrl: GUIDE })).status, 200);
    assert.equal((await readPaymentSettings(database)).filmingGuideVideoUrl, GUIDE);
    for (const bad of ["https://youtu.be/abc", "http://example.com/g.mp4", 5]) assert.deepEqual(await put({ filmingGuideVideoUrl: bad }), { status: 400, body: { error: FILMING_GUIDE_URL_ERROR } }, String(bad));
    assert.equal((await readPaymentSettings(database)).filmingGuideVideoUrl, GUIDE, "a refused value changes nothing");
    assert.equal((await put({ filmingGuideVideoUrl: null })).status, 200);
    assert.equal((await readPaymentSettings(database)).filmingGuideVideoUrl, "", "cleared: the gate is off");
  } finally { await proxy.dispose(); }
});
