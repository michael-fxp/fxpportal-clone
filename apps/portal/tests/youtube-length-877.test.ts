import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act, createElement as h } from "react";
import type { PlayerVideoCardData, VideoClip } from "../src/lib/video";
import type { VideoLength } from "../src/lib/youtube-length";

/*
 * Issue #877: the length of a YouTube clip is read by YouTube's embed player in the browser. The player here is a stub that answers as the real one did on 30 Dec 2026: a finished video has
 * its length when the player is ready; a live stream has 0 until it plays, and then the time streamed so far; a video that cannot open gives an error right after it is ready.
 */
const window = new Window({ url: "https://portal.test/player/home?step=video", settings: { disableJavaScriptFileLoading: true, handleDisabledFileLoadingAsSuccess: true } });
// React decides at load whether the browser has `input` events: the document must exist before react-dom is imported.
Object.assign(globalThis, { React, window, document: window.document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true });
// The form reads DOM classes and a few functions from the global scope: copy what Node does not have, as `onboard-dom.ts` does.
for (const name of Object.getOwnPropertyNames(window)) {
  const value = (window as unknown as Record<string, unknown>)[name];
  if (name in globalThis || typeof value !== "function") continue;
  if (/^[A-Z]/.test(name)) Object.assign(globalThis, { [name]: value });
  else if (["getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"].includes(name)) Object.assign(globalThis, { [name]: (value as (...args: unknown[]) => unknown).bind(window) });
}
Object.assign(globalThis, { sessionStorage: window.sessionStorage });
Object.assign(window.document, { oninput: null });
const { createRoot } = await import("react-dom/client");
const { readYoutubeLength } = await import("../src/lib/youtube-length");
const { LENGTH_PROBLEM, PlayerVideoStepView, SubmissionForm } = await import("../src/components/player-video-board");

type Answer = { seconds?: number; live?: boolean; late?: number; error?: number; silent?: boolean };
type Options = { host: string; videoId: string; playerVars: Record<string, unknown>; events: { onReady: (event: { target: unknown }) => void; onError: (event: { data: number }) => void } };
/** What each video answers: a length in seconds, or the way it fails. `late`: a finished video whose length comes only once it plays. */
const videos = new Map<string, Answer>();
const stub = { made: [] as Options[], open: 0, most: 0, /** Milliseconds until a player is ready. */ ready: 1 };
class Player {
  private playing = false;
  constructor(slot: { ownerDocument: unknown }, readonly options: Options) {
    assert.ok(slot.ownerDocument, "the player gets an element of the page");
    stub.made.push(options); stub.open++; stub.most = Math.max(stub.most, stub.open);
    const answer = this.answer();
    if (!answer.silent) setTimeout(() => { options.events.onReady({ target: this }); if (answer.error) options.events.onError({ data: answer.error }); }, stub.ready);
  }
  private answer = () => videos.get(this.options.videoId) ?? { error: 150 };
  getDuration = () => { const { seconds = 0, live, late } = this.answer(); return live ? (this.playing ? 36_409.5 : 0) : late ? (this.playing ? late : 0) : seconds; };
  getVideoData = () => ({ isLive: Boolean(this.answer().live) && this.playing });
  mute() { /* no sound in a test */ }
  playVideo() { this.playing = true; }
  destroy() { stub.open--; }
}
const scripts = () => [...window.document.querySelectorAll("script")].map(script => script.src);
const page = window as unknown as { YT?: unknown; onYouTubeIframeAPIReady?: () => void };
const id = (n: number | string) => `v${String(n).padStart(10, "0")}`, link = (n: number | string) => `https://youtu.be/${id(n)}`;
const wait = (ms: number) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });
const until = async (done: () => boolean, what: string) => { for (let turn = 0; turn < 400 && !done(); turn++) await wait(10); assert.ok(done(), what); };
afterEach(() => { videos.clear(); Object.assign(stub, { made: [], open: 0, most: 0, ready: 1 }); page.YT = { Player }; window.sessionStorage.clear(); });
page.YT = undefined;

/* ---------- the reader ---------- */

test("AC16, AC17, AC18: YouTube's script comes only from www.youtube.com, once, and a load that fails is tried again on the next read", async () => {
  assert.deepEqual(scripts(), [], "importing the reader and the form loads nothing");
  const control = new AbortController(), scriptOf = () => window.document.querySelector("script")!;
  const first = readYoutubeLength(id(1), control.signal), second = readYoutubeLength(id(2), control.signal);
  assert.deepEqual(scripts(), ["https://www.youtube.com/iframe_api"], "one script for two videos");
  scriptOf().onerror!(new window.ErrorEvent("error") as never);
  assert.deepEqual(await Promise.all([first, second]), Array(2).fill({ state: "failed", problem: "unread" }), "blocked or offline");
  assert.deepEqual(scripts(), []);
  videos.set(id(1), { seconds: 80 });
  const again = readYoutubeLength(id(1), control.signal);
  page.YT = { Player }; page.onYouTubeIframeAPIReady!();
  assert.deepEqual(await again, { state: "read", seconds: 80 });
  const [made] = stub.made;
  assert.deepEqual([made.host, made.videoId, made.playerVars], ["https://www.youtube-nocookie.com", id(1), { playsinline: 1, controls: 0, disablekb: 1, origin: "https://portal.test" }], "YouTube gets the video's id and the page's origin only");
  assert.equal(window.document.body.children.length, 0, "the player is gone once it answered");
});

test("AC1a, AC6a, AC15a: a length, a live stream and each error of the player; 0 is never a length", async () => {
  const cases: [string, Answer, VideoLength][] = [
    ["a finished video, part seconds dropped", { seconds: 80.9 }, { state: "read", seconds: 80 }],
    ["a length that comes only once it plays", { late: 135.2 }, { state: "read", seconds: 135 }],
    ["a live stream of 10 hours", { live: true }, { state: "failed", problem: "live" }],
    ["removed or private", { error: 100 }, { state: "failed", problem: "unavailable" }], ["a bad id", { error: 2 }, { state: "failed", problem: "unavailable" }],
    ["embedding off", { error: 101 }, { state: "failed", problem: "closed" }], ["embedding off, the other code", { error: 150 }, { state: "failed", problem: "closed" }],
    ["the player broke", { error: 5 }, { state: "failed", problem: "unread" }], ["no referrer", { error: 153 }, { state: "failed", problem: "unread" }],
  ];
  cases.forEach(([, answer], index) => videos.set(id(index), answer));
  const got = await Promise.all(cases.map((_, index) => readYoutubeLength(id(index), new AbortController().signal)));
  cases.forEach(([name, , expected], index) => assert.deepEqual(got[index], expected, name));
  const made = stub.made.length;
  for (const bad of ["", "abc", "../../evil?x", id(1) + "x"]) assert.deepEqual(await readYoutubeLength(bad, new AbortController().signal), { state: "failed", problem: "unavailable" }, bad);
  assert.equal(stub.made.length, made, "an id that is not 11 characters never reaches YouTube");
});

test("AC6a: without the live field, a length that came only after playing is not trusted", async t => {
  videos.set(id(1), { late: 7200 });
  class Bare extends Player { override getVideoData = undefined as never; }
  page.YT = { Player: Bare };
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const read = readYoutubeLength(id(1), new AbortController().signal);
  for (let turn = 0; turn < 5; turn++) await Promise.resolve();
  t.mock.timers.tick(1); t.mock.timers.tick(15_000);
  assert.deepEqual(await read, { state: "failed", problem: "unread" });
});

test("AC16: a player that never answers gives up after 15 seconds and leaves nothing on the page; a read that is stopped opens no player", async t => {
  videos.set(id(1), { silent: true });
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  let answer: VideoLength | undefined;
  void readYoutubeLength(id(1), new AbortController().signal).then(length => { answer = length; });
  const turns = async () => { for (let turn = 0; turn < 10; turn++) await Promise.resolve(); };
  await turns(); t.mock.timers.tick(14_999); await turns();
  assert.equal(answer, undefined);
  t.mock.timers.tick(1); await turns();
  assert.deepEqual([answer, stub.open, window.document.body.children.length], [{ state: "failed", problem: "unread" }, 0, 0]);
  const stopped = new AbortController(); stopped.abort();
  await readYoutubeLength(id(2), stopped.signal);
  assert.equal(stub.made.length, 1);
});

/* ---------- the form ---------- */

const PHOTOS = ["https://example.com/p1.jpg", "https://example.com/p2.jpg"];
const sentBefore = (clips: Partial<VideoClip>[]): PlayerVideoCardData => ({ state: "video", cvUrl: "", video: {
  status: "files_missing", onScreenLabel: "", clipNote: "", missingFilesNote: "Add more", revisionsLeft: 3, photos: PHOTOS, finalUrl: "", revisions: [],
  clips: clips.map(clip => ({ url: "", title: "", timestamps: "", durationSeconds: null, linkKind: "single", ...clip })) } });
/** The form on the page, and what a player does with it. `sent`: each request it makes. */
async function mount(element: React.ReactNode) {
  const sent: { url: string; body: { clips: VideoClip[] } }[] = [], original = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: { body?: string }) => { if (init?.body) sent.push({ url, body: JSON.parse(init.body) }); return new Response(JSON.stringify({ ok: true }), { status: init?.body ? 200 : 404 }); }) as never;
  const host = window.document.createElement("div"); window.document.body.append(host);
  const root = createRoot(host as never);
  await act(async () => root.render(element));
  const part = () => [...host.querySelectorAll(".footage-wizard__part")].find(item => !item.hasAttribute("hidden"))!, total = () => host.querySelector(".footage-total")!.textContent!;
  const button = (name: string) => [...host.querySelectorAll("button")].find(item => item.textContent === name || item.getAttribute("aria-label") === name);
  const press = async (name: string) => { const found = button(name); assert.ok(found, name); await act(async () => { found.click(); }); };
  const line = (n: number) => part().querySelectorAll(".ds-footage-row")[n - 1]?.querySelector(".ds-footage-length")?.textContent ?? "";
  const type = async (field: { value: string } | null, value: string) => {
    assert.ok(field);
    const proto = "rows" in field ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    await act(async () => { Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(field, value); (field as unknown as InstanceType<typeof window.HTMLElement>).dispatchEvent(new window.Event("input", { bubbles: true })); });
  };
  const send = () => part().closest("form")!.querySelector<InstanceType<typeof window.HTMLButtonElement>>(".footage-form__send button[type=submit]")!;
  return { host, part, total, button, press, line, type, send, sent, done: async () => { await act(async () => root.unmount()); host.remove(); globalThis.fetch = original; } };
}
const step = (card: PlayerVideoCardData) => h(PlayerVideoStepView, { card, onChanged: () => undefined });
const onClips = async (clips: Partial<VideoClip>[]) => { const form = await mount(step(sentBefore(clips))); if (form.button("Edit clip 1")) await form.press("Edit clip 1"); return form; };

test("AC1a, AC12, AC17: nothing goes to YouTube until a link is in a clip row; then its length shows and the total goes up, with no estimate", async () => {
  videos.set(id("reel"), { seconds: 80 }); videos.set(id("next"), { seconds: 45 });
  const form = await onClips([{ url: `/api/player/video/files/${"a".repeat(32)}.mp4`, linkKind: null, durationSeconds: 20 }]);
  await wait(20);
  assert.equal(stub.made.length, 0, "a form with files only");
  await form.press("Add another clip"); await form.press("or paste a link");
  assert.equal(stub.made.length, 0, "an empty link box");
  const box = () => form.part().querySelector<InstanceType<typeof window.HTMLInputElement>>('input[type="url"]');
  await form.type(box(), link("reel"));
  assert.match(form.line(2), /Reading this video's length/);
  await until(() => form.line(2) === "Length 1:20", "the length is on the row");
  assert.match(form.total(), /^\s*Footage total: 1:40 of 2:00 minimum/);
  // Another link in the same box: its own length, and the first video's is gone.
  await form.type(box(), link("next"));
  await until(() => form.line(2) === "Length 0:45", "the new length");
  assert.match(form.total(), /1:05 of 2:00/);
  assert.doesNotMatch(form.host.textContent!, /about 1|estimate|10 seconds/i);
  assert.equal(form.part().querySelectorAll('input[type="number"], input[type="time"]').length, 0, "the length is not a field");
  await form.done();
});

test("AC2, AC3, AC7: Send stays off under 2:00 and while a length is read; the form sends the length the player read, not the one stored before", async () => {
  videos.set(id("reel"), { seconds: 90 }); stub.ready = 50;
  const short = await mount(step(sentBefore([{ url: link("reel"), durationSeconds: 5000 }])));
  assert.deepEqual([short.send().textContent, short.send().disabled], ["Checking lengths…", true]);
  await until(() => short.send().textContent === "Send for review", "the length is read");
  assert.equal(short.send().disabled, true, "1:30 is under 2:00"); assert.match(short.host.textContent!, /1:30 of 2:00 minimum: add 0:30 more/);
  await short.done();
  videos.set(id("reel"), { seconds: 135 });
  const long = await mount(step(sentBefore([{ url: link("reel"), durationSeconds: 5000 }])));
  await until(() => !long.send().disabled, "2:15 may be sent");
  await act(async () => { long.send().click(); });
  assert.deepEqual(long.sent, [{ url: "/api/player/video", body: { photos: PHOTOS, clips: [{ url: link("reel"), title: "", timestamps: "", durationSeconds: 135, linkKind: "single" }], labelSuggestion: "", clipNote: "" } }]);
  await long.done();
});

test("AC9: Send new footage is the same form: it reads the lengths and sends them to its own route", async () => {
  videos.set(id("reel"), { seconds: 135 });
  const video = (sentBefore([{ url: link("reel") }]) as Extract<PlayerVideoCardData, { state: "video" }>).video;
  const form = await mount(h(SubmissionForm, { path: "/api/player/video/new-footage", video, onDone: () => undefined }));
  await until(() => !form.send().disabled, "the length is read");
  await act(async () => { form.send().click(); });
  assert.deepEqual(form.sent.map(item => [item.url, item.body.clips[0].durationSeconds]), [["/api/player/video/new-footage", 135]]);
  await form.done();
});

test("AC4: the same video twice is read once and counts once", async () => {
  videos.set(id("reel"), { seconds: 70 });
  const form = await onClips([{ url: link("reel") }, { url: `https://www.youtube.com/watch?v=${id("reel")}` }]);
  await until(() => form.line(2) === "Length 1:10", "both rows show it");
  assert.equal(stub.made.length, 1); assert.match(form.total(), /1:10 of 2:00 minimum.*1 link adds no time/);
  await form.done();
});

test("AC5: times past the end of a full video are refused at once, with the video's length, and do not count", async () => {
  videos.set(id("match"), { seconds: 200 });
  const form = await onClips([{ url: link("match"), linkKind: "full", title: "Cup match", timestamps: "0:00 - 2:00, 3:00 - 3:21" }]);
  await until(() => form.line(1) === "Length 3:20", "read");
  assert.match(form.part().textContent!, /This video is 3:20 long\. Change the times that go past its end\./);
  assert.match(form.total(), /2:00 of 2:00/);
  assert.match(form.host.textContent!, /Clip 1 has times past the end of its video/);
  await act(async () => { form.send().click(); });
  assert.ok(form.part().querySelector(".ds-footage-length"), "Next stays on Clips");
  await form.type(form.part().querySelector("textarea"), "0:00 - 2:00, 3:00 - 3:20");
  assert.doesNotMatch(form.host.textContent!, /past (its|the) end/); assert.match(form.total(), /2:20 of 2:00/);
  await form.done();
});

test("AC6a, AC15a, AC16: a video with no length says why, does not count and holds the form; Try again can succeed without a reload", async () => {
  for (const [answer, problem] of [[{ error: 100 }, "unavailable"], [{ error: 150 }, "closed"], [{ live: true }, "live"], [{ error: 5 }, "unread"]] as const) {
    videos.set(id("reel"), answer); videos.set(id("good"), { seconds: 200 });
    const form = await mount(step(sentBefore([{ url: link("good") }, { url: link("reel") }])));
    await until(() => form.send().textContent === "Send for review", problem);
    assert.match(form.total(), /3:20 of 2:00/, "it does not count");
    assert.match(form.host.textContent!, /Clip 2: the length of its video could not be read/);
    await act(async () => { form.send().click(); });
    assert.equal(form.sent.length, 0, "it cannot be sent"); await until(() => form.line(2).startsWith(LENGTH_PROBLEM[problem]), problem);
    await until(() => window.document.activeElement?.getAttribute("aria-label") === "Try again to read the length of clip 2", "focus is on the problem");
    videos.set(id("reel"), { seconds: 30 });
    await form.press("Try again to read the length of clip 2");
    assert.match(form.line(2), /Reading/); assert.ok(form.part().querySelectorAll(".ds-footage-length")[1] === (window.document.activeElement as unknown), "focus stays on the row");
    await until(() => form.line(2) === "Length 0:30", "read on the second try"); assert.match(form.total(), /3:50 of 2:00/);
    await form.done();
  }
  assert.match(LENGTH_PROBLEM.closed, /Embedding is turned off.*allow embedding.*upload the file/s);
});

test("AC13: 80 links are read four at a time, the form stays usable meanwhile, and it can be sent", async () => {
  stub.ready = 40;
  const clips = Array.from({ length: 80 }, (_, n) => { videos.set(id(n), { seconds: 2 }); return { url: link(n) }; });
  const form = await mount(step(sentBefore(clips)));
  assert.equal(form.send().disabled, true); assert.match(form.host.textContent!, /Reading the length of \d+ links/);
  await form.press("Edit clips");
  assert.ok(form.part().querySelector(".is-reading"), "the player moved to Clips while the lengths were read");
  await until(() => /2:40 of 2:00/.test(form.total()) && !/Reading the length/.test(form.total()), "every length is read");
  assert.deepEqual([stub.made.length, stub.most <= 4, stub.open], [80, true, 0]);
  for (let part = 0; part < 2; part++) await act(async () => { form.send().click(); });
  await act(async () => { form.send().click(); });
  assert.deepEqual([form.sent[0]?.body.clips.length, form.sent[0]?.body.clips.every(clip => clip.durationSeconds === 2)], [80, true]);
  await form.done();
});

test("AC7: a kept draft never brings a length back: it is read again", async () => {
  const { draftRows, footageDraft } = await import("../src/components/player-video-board");
  const [kept] = draftRows([{ source: "link", url: link("reel"), title: "", timestamps: "", durationSeconds: 5000, linkKind: "single" }]);
  assert.equal(kept.durationSeconds, null);
  assert.deepEqual(Object.keys(footageDraft([], [{ ...kept, length: { state: "read", seconds: 5000 } }], "", "").clips[0]).includes("length"), false);
});
