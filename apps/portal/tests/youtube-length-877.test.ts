import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { TestContext } from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act, createElement as h } from "react";
import type { PlayerVideoCardData, VideoClip } from "../src/lib/video";
import type { VideoLength } from "../src/lib/youtube-length";

/*
 * Issue #877: the length of a YouTube clip is read from YouTube's embed player in the browser. The frame here is a stub that answers as the real one did on 30 Dec 2026, with nothing played:
 * a finished video has its length in the first message, and the same one after a cue; a live stream says 0 and `isLive: false` both times; a video that cannot open gives an error right after
 * it is ready.
 */
const window = new Window({ url: "https://portal.test/player/home?step=video&review_marker=example", settings: { disableIframePageLoading: true, disableJavaScriptFileLoading: true } });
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

const HOST = "https://www.youtube-nocookie.com";
type Info = { duration?: number; playerState?: number; videoData?: { video_id?: string; isLive?: boolean } };
type Message = { event: string; info?: Info | number };
/** What each video answers: a length, or the way it has none. `late`: a length that comes only after a cue. `grows`: seconds added with each cue. `says`, `then`: these messages, first and after a cue. */
type Answer = { seconds?: number; live?: boolean; late?: number; grows?: number; error?: number; silent?: boolean; says?: Message[]; then?: Message[] };
type Frame = { src: string; referrerPolicy: string; video: string; window: object; say: (message: unknown, origin?: string, source?: unknown) => void };
const videos = new Map<string, Answer>();
/** `posted`: every message the portal sent to a frame. */
const stub = { made: [] as Frame[], frames: [] as InstanceType<typeof window.HTMLIFrameElement>[], posted: [] as { event: string; func?: string; args?: unknown[]; to: string }[], open: 0, most: 0, /** Milliseconds until a frame has loaded. */ ready: 1 };
const cued = (video: string, duration: number, isLive = false): Message => ({ event: "infoDelivery", info: { duration, playerState: 5, videoData: { video_id: video, isLive } } });
const append = window.document.body.appendChild.bind(window.document.body);
/** YouTube's side of a frame that is put on the page. */
window.document.body.appendChild = (node => {
  const added = append(node), element = node as unknown as InstanceType<typeof window.HTMLIFrameElement>;
  if (element.tagName !== "IFRAME") return added;
  const video = new URL(element.src).pathname.split("/").pop()!, answer = () => videos.get(video) ?? { error: 150 };
  const say: Frame["say"] = (message, origin = HOST, source = frame) => { window.dispatchEvent(new window.MessageEvent("message", { data: typeof message === "string" ? message : JSON.stringify(message), origin, source: source as never })); };
  let greeted = false, cues = 0;
  const frame = { postMessage: (data: string, to: string) => {
    const message = JSON.parse(data) as { event: string; func?: string; args?: unknown[] }; stub.posted.push({ ...message, to });
    const { seconds = 0, late, grows = 0, error, silent, says, then } = answer();
    if (silent) return;
    if (message.event === "listening" && !greeted) {
      greeted = true;
      if (says) return void says.forEach(item => say(item));
      say({ ...cued(video, error ? 0 : seconds), event: "initialDelivery", ...(error ? { info: { duration: 0, playerState: -1, videoData: { video_id: video, isLive: false } } } : {}) }); say({ event: "onReady" });
      if (error) say({ event: "onError", info: error });
    } else if (message.func === "cueVideoById") {
      if (then) return void then.forEach(item => say(item));
      // The real player says its state at once, then that the video is not started, then that it is loaded again.
      const again = cued(video, late ?? seconds + grows * ++cues);
      say(again); say({ event: "infoDelivery", info: { ...again.info as Info, playerState: -1 } }); say(again);
    }
  } };
  Object.defineProperty(element, "contentWindow", { value: frame });
  const remove = element.remove.bind(element); element.remove = () => { stub.open--; remove(); };
  stub.frames.push(element); stub.made.push({ src: element.src, referrerPolicy: element.referrerPolicy, video, window: frame, say }); stub.open++; stub.most = Math.max(stub.most, stub.open);
  setTimeout(() => element.dispatchEvent(new window.Event("load")), stub.ready);
  return added;
}) as typeof window.document.body.appendChild;
const id = (n: number | string) => `v${String(n).padStart(10, "0")}`, link = (n: number | string) => `https://youtu.be/${id(n)}`;
const wait = (ms: number) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });
const until = async (done: () => boolean, what: string) => { for (let turn = 0; turn < 400 && !done(); turn++) await wait(10); assert.ok(done(), what); };
afterEach(() => { videos.clear(); Object.assign(stub, { made: [], frames: [], posted: [], open: 0, most: 0, ready: 1 }); window.sessionStorage.clear(); });
const read = (video: string) => readYoutubeLength(video, new AbortController().signal);

/** Real time in the tests with no test clock would be 1 to 2 seconds for each video: the reader's own waits run 50 times faster. */
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = ((run: () => void, ms = 0, ...rest: never[]) => realTimeout(run, ms >= 300 && ms < 15_000 ? ms / 50 : ms, ...rest)) as typeof setTimeout;

/* ---------- the reader ---------- */

test("AC17, AC18, risk review 1: one frame from www.youtube-nocookie.com and no script; YouTube gets the video's id and the portal's origin, never the page's path or query", async () => {
  assert.equal(stub.made.length, 0, "importing the reader and the form opens nothing");
  videos.set(id(1), { seconds: 80 });
  assert.deepEqual(await read(id(1)), { state: "read", seconds: 80 });
  assert.deepEqual(stub.made.map(frame => [frame.src, frame.referrerPolicy]), [[`${HOST}/embed/${id(1)}?enablejsapi=1&origin=https%3A%2F%2Fportal.test`, "origin"]]);
  assert.deepEqual([...new Set(stub.posted.map(message => message.to))], [HOST], "messages go to YouTube's origin only");
  assert.doesNotMatch(JSON.stringify([stub.made, stub.posted]), /player\/home|step=|review_marker/);
  assert.equal(window.document.querySelectorAll("script").length, 0, "YouTube's widget script is never on the signed-in page");
  assert.equal(window.document.body.children.length, 0, "the frame is gone once it answered");
});

test("risk review 2: only a clip's own frame, from YouTube's origin, can answer for it", async () => {
  videos.set(id(1), { silent: true }); videos.set(id(2), { silent: true });
  const answers = [read(id(1)), read(id(2))];
  await wait(5);
  const [one, two] = stub.made;
  // The live flag and an error each end a read at once, so one that is let in shows here.
  for (const forged of [cued(id(1), 5000), cued(id(1), 5000, true), { event: "onError", info: 150 }]) {
    // Clip 2's frame may say that its own video has an error, so that one is not forged there.
    for (const source of [{ another: "frame" }, window, null, ...(forged.event === "onError" ? [] : [two.window])]) { one.say(forged, HOST, source); assert.equal(stub.open, 2, "another frame, the page itself, no sender"); }
    for (const origin of ["https://evil.example", "https://portal.test", "https://www.youtube.com"]) { one.say(forged, origin); assert.equal(stub.open, 2, origin); }
  }
  for (const noise of ["not json", "null", "7", { event: "infoDelivery" }, { event: "infoDelivery", info: null }, { event: "infoDelivery", info: { duration: "5000", playerState: 5, videoData: { video_id: id(1), isLive: false } } }, cued(id(2), 5000)]) one.say(noise);
  assert.equal(stub.open, 2, "none of these is an answer");
  videos.set(id(1), { seconds: 80 }); videos.set(id(2), { seconds: 45 });
  two.say(cued(id(2), 45)); one.say(cued(id(1), 80));
  assert.deepEqual(await Promise.all(answers), [{ state: "read", seconds: 80 }, { state: "read", seconds: 45 }]);
});

test("AC1a, AC6a, AC15a: a length and each error of the player", async () => {
  const cases: [string, Answer, VideoLength][] = [
    ["a finished video, part seconds kept", { seconds: 80.9 }, { state: "read", seconds: 80.9 }],
    ["a length that comes only after a cue", { late: 135 }, { state: "read", seconds: 135 }],
    ["removed or private", { error: 100 }, { state: "failed", problem: "unavailable" }], ["a bad id", { error: 2 }, { state: "failed", problem: "unavailable" }],
    ["embedding off", { error: 101 }, { state: "failed", problem: "closed" }], ["embedding off, the other code", { error: 150 }, { state: "failed", problem: "closed" }],
    ["the player broke", { error: 5 }, { state: "failed", problem: "unread" }], ["no referrer", { error: 153 }, { state: "failed", problem: "unread" }],
  ];
  cases.forEach(([, answer], index) => videos.set(id(index), answer));
  const got = await Promise.all(cases.map((_, index) => read(id(index))));
  cases.forEach(([name, , expected], index) => assert.deepEqual(got[index], expected, name));
  const made = stub.made.length;
  for (const bad of ["", "abc", "../../evil?x", id(1) + "x"]) assert.deepEqual(await read(bad), { state: "failed", problem: "unavailable" }, bad);
  assert.equal(stub.made.length, made, "an id that is not 11 characters never reaches YouTube");
});

/** Reads one video on a test clock. `after(ms)` moves the clock and says what the answer is by then. */
async function clocked(t: TestContext, video: string) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  let answer: VideoLength | undefined;
  void read(video).then(length => { answer = length; });
  const turns = async () => { for (let turn = 0; turn < 10; turn++) await Promise.resolve(); };
  await turns();
  return async (ms: number) => { t.mock.timers.tick(ms); await turns(); return answer; };
}

test("AC6a, risk review 4: 183 seconds before the live flag is no length; the flag then says it is a live stream", async t => {
  videos.set(id(1), { says: [{ event: "initialDelivery", info: { duration: 183, playerState: 5 } }, { event: "onReady" }] });
  const after = await clocked(t, id(1));
  assert.equal(await after(1000), undefined, "183 seconds with no flag");
  stub.made[0].say({ event: "infoDelivery", info: { videoData: { video_id: id(1), isLive: true } } });
  assert.deepEqual(await after(0), { state: "failed", problem: "live" });
});

test("risk review 4: a length waits for the flag and for the loaded video; with no flag in 15 seconds the clip has no length", async t => {
  videos.set(id(1), { says: [{ event: "initialDelivery", info: { duration: 183, playerState: -1, videoData: { video_id: id(1), isLive: false } } }] });
  const after = await clocked(t, id(1));
  assert.equal(await after(1000), undefined, "the video is not loaded yet");
  stub.made[0].say({ event: "infoDelivery", info: { playerState: 5 } });
  videos.set(id(1), { seconds: 183 });
  assert.equal(await after(0), undefined, "one answer is not enough");
  await after(1_000);
  assert.deepEqual(await after(300), { state: "read", seconds: 183 });
  videos.set(id(2), { says: [{ event: "initialDelivery", info: { duration: 183, playerState: 5 } }, { event: "onReady" }] });
  let bare: VideoLength | undefined; void read(id(2)).then(length => { bare = length; });
  await after(14_990); assert.equal(bare, undefined);
  await after(20); assert.deepEqual(bare, { state: "failed", problem: "unread" });
});

test("AC6a, risk review 2.1: 183 seconds and \"not live\", then \"live\", is a live stream, before the second look and after it", async t => {
  videos.set(id(1), { seconds: 183 });
  const after = await clocked(t, id(1));
  assert.equal(await after(1), undefined, "the first answer is never taken");
  stub.made[0].say({ event: "infoDelivery", info: { videoData: { video_id: id(1), isLive: true } } });
  assert.deepEqual(await after(0), { state: "failed", problem: "live" });
  // The flag turns only with the second answer, or just after it.
  videos.set(id(2), { seconds: 183, then: [cued(id(2), 183, true)] }); videos.set(id(3), { seconds: 183, then: [cued(id(3), 183), cued(id(3), 183, true)] });
  const got: VideoLength[] = []; for (const n of [2, 3]) void read(id(n)).then(length => { got.push(length); });
  await after(1); await after(1_000); await after(300);
  assert.deepEqual(got, Array(2).fill({ state: "failed", problem: "live" }));
});

test("AC6a, risk review 2.1: a length that grows between two answers is a live stream; the same length twice, 1 to 2 seconds apart, is taken", async t => {
  videos.set(id(1), { seconds: 183, grows: 1 }); videos.set(id(2), { seconds: 183.2, grows: 1.3 }); videos.set(id(3), { seconds: 183 });
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const got = new Map<number, VideoLength>(), turns = async (ms: number) => { t.mock.timers.tick(ms); for (let turn = 0; turn < 10; turn++) await Promise.resolve(); };
  for (const n of [1, 2, 3]) void read(id(n)).then(length => { got.set(n, length); });
  await turns(1); await turns(999);
  assert.equal(got.size, 0, "no answer in the first second");
  await turns(1); await turns(300);
  assert.deepEqual([got.get(1), got.get(2)], Array(2).fill({ state: "failed", problem: "live" }));
  assert.deepEqual(got.get(3), { state: "read", seconds: 183 });
  // The second answer has to say it all again: a length alone is not one.
  videos.set(id(4), { seconds: 183, then: [{ event: "infoDelivery", info: { duration: 183, playerState: 5 } }] });
  void read(id(4)).then(length => { got.set(4, length); });
  await turns(1); await turns(1_000); await turns(13_990); assert.equal(got.get(4), undefined);
  await turns(20); assert.deepEqual(got.get(4), { state: "failed", problem: "unread" });
});

test("risk review 2.2: no timer, listener or frame is left behind: an answer, an error, a live stream, no answer, a row removed, a frame that loads twice", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const { setTimeout: later, clearTimeout: dropLater, setInterval: every, clearInterval: dropEvery } = globalThis, running = new Set<unknown>(), heard = new Set<unknown>();
  const listen = window.addEventListener.bind(window), unlisten = window.removeEventListener.bind(window);
  const drop = (stop: (id: never) => void) => (handle: unknown) => { running.delete(handle); stop(handle as never); };
  Object.assign(globalThis, {
    setTimeout: (run: () => void, ms: number) => { const handle: unknown = later(() => { running.delete(handle); run(); }, ms); running.add(handle); return handle; },
    setInterval: (run: () => void, ms: number) => { const handle: unknown = every(run, ms); running.add(handle); return handle; }, clearTimeout: drop(dropLater as never), clearInterval: drop(dropEvery as never),
  });
  window.addEventListener = ((name: string, run: never) => { if (name === "message") heard.add(run); listen(name as never, run); }) as never;
  window.removeEventListener = ((name: string, run: never) => { heard.delete(run); unlisten(name as never, run); }) as never;
  const turns = async (ms: number) => { t.mock.timers.tick(ms); for (let turn = 0; turn < 10; turn++) await Promise.resolve(); };
  try {
    const reload = () => stub.frames.at(-1)!.dispatchEvent(new window.Event("load"));
    const cases: [string, Answer, (control: AbortController) => Promise<void>, string][] = [
      ["an answer", { seconds: 80 }, async () => { await turns(1_000); await turns(300); }, "read"],
      ["an error", { error: 150 }, async () => undefined, "closed"],
      ["a live stream at 0", { live: true }, async () => { for (let look = 0; look < 3; look++) { await turns(1_000); await turns(300); } }, "live"],
      ["no answer", { silent: true }, async () => { await turns(15_000); }, "unread"],
      ["the row removed, with no answer yet", { silent: true }, async control => { control.abort(); await turns(0); }, "unread"],
      ["the row removed between the two answers", { seconds: 80 }, async control => { control.abort(); await turns(0); }, "unread"],
      ["two loads, then no answer", { silent: true }, async () => { reload(); assert.equal(running.size, 2, "one timer for the greeting and one for the 15 seconds"); await turns(15_000); }, "unread"],
      ["a load between the two answers", { seconds: 80 }, async () => { reload(); await turns(15_000); }, "unread"],
    ];
    for (const [name, answer, act, expected] of cases) {
      const control = new AbortController(); let got: VideoLength | undefined;
      videos.set(id("one"), answer);
      void readYoutubeLength(id("one"), control.signal).then(length => { got = length; });
      await turns(0); await turns(1); assert.ok(name === "an error" || running.size > 0, name);
      await act(control);
      assert.equal(got?.state === "failed" ? got.problem : got?.state, expected, name);
      assert.deepEqual([running.size, heard.size, stub.open, window.document.querySelectorAll("iframe").length], [0, 0, 0, 0], name);
      const said = stub.posted.length; await turns(60_000); assert.equal(stub.posted.length, said, `${name}: nothing goes on afterwards`);
    }
  } finally { Object.assign(globalThis, { setTimeout: later, clearTimeout: dropLater, setInterval: every, clearInterval: dropEvery }); window.addEventListener = listen as never; window.removeEventListener = unlisten as never; }
});

test("AC6a, risk review 5: a live stream, 0 seconds also after a cue, is told so in seconds; nothing is ever played", async t => {
  videos.set(id(1), { live: true });
  const after = await clocked(t, id(1));
  await after(1);
  for (let look = 0; look < 3; look++) { assert.equal(await after(1_000), undefined, "it waits for a late length first"); await after(300); }
  assert.deepEqual(await after(0), { state: "failed", problem: "live" });
  t.mock.timers.reset();
  const others: Answer[] = [{ seconds: 80 }, { late: 90 }, { error: 150 }, { error: 5 }, { says: [cued(id(4), 60, true)] }];
  others.forEach((answer, index) => videos.set(id(index), answer));
  await Promise.all(others.map((_, index) => read(id(index))));
  assert.deepEqual([...new Set(stub.posted.map(message => message.func ?? message.event))].sort(), ["cueVideoById", "listening"], "the only things a frame is ever told: no call that starts playback");
  assert.ok(stub.made.every(frame => !/autoplay/.test(frame.src)));
});

test("AC16: a frame that never answers gives up after 15 seconds and leaves nothing on the page; a read that is stopped opens no frame", async t => {
  videos.set(id(1), { silent: true });
  const after = await clocked(t, id(1));
  assert.equal(await after(14_999), undefined);
  assert.deepEqual([await after(1), stub.open, window.document.body.children.length], [{ state: "failed", problem: "unread" }, 0, 0]);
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

test("AC3, AC9, risk review 3: 59.7 and 60.4 seconds are 2:00 and can be sent from both forms; each row shows whole seconds", async () => {
  videos.set(id("a"), { seconds: 59.7 }); videos.set(id("b"), { seconds: 60.4 });
  const card = sentBefore([{ url: link("a") }, { url: link("b") }]), { video } = card as Extract<PlayerVideoCardData, { state: "video" }>;
  for (const element of [step(card), h(SubmissionForm, { path: "/api/player/video/new-footage", video, onDone: () => undefined })]) {
    const form = await mount(element);
    await until(() => !form.send().disabled, "2:00 may be sent");
    assert.match(form.total(), /2:00 of 2:00/);
    await act(async () => { form.send().click(); });
    assert.deepEqual(form.sent[0].body.clips.map(clip => clip.durationSeconds), [59.7, 60.4]);
    await form.press("Edit clip 1"); assert.deepEqual([form.line(1), form.line(2)], ["Length 0:59", "Length 1:00"]);
    await form.done();
  }
});

test("AC2, AC9, risk review 2.3: 119.9996 seconds are 1:59 and cannot be sent from either form", async () => {
  videos.set(id("near"), { seconds: 119.9996 });
  const card = sentBefore([{ url: link("near") }]), { video } = card as Extract<PlayerVideoCardData, { state: "video" }>;
  for (const element of [step(card), h(SubmissionForm, { path: "/api/player/video/new-footage", video, onDone: () => undefined })]) {
    const form = await mount(element);
    await until(() => form.send().textContent === "Send for review", "the length is read");
    assert.equal(form.send().disabled, true); assert.match(form.total(), /1:59 of 2:00/); assert.match(form.host.textContent!, /1:59 of 2:00 minimum: add 0:01 more/);
    await act(async () => { form.send().click(); });
    assert.equal(form.sent.length, 0);
    await form.done();
  }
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
  stub.ready = 20;
  for (const [answer, problem] of [[{ error: 100 }, "unavailable"], [{ error: 150 }, "closed"], [{ says: [cued(id("reel"), 0, true)] }, "live"], [{ error: 5 }, "unread"]] as const) {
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
