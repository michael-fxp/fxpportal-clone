// Markup and rule checks for GuideVideoGate (portal issue #228). Run with `pnpm test` in this package. Playing the video needs a browser; the rules that decide "played to the end" are pure.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GUIDE_TICK_WAIT, GuideVideoGate, WATCH_START, advanceWatch, seekTarget, watchedToEnd } from "../src/components/guide-video-gate";
import type { GuideVideoGateProps, WatchProgress } from "../src/components/guide-video-gate";

const props: GuideVideoGateProps = {
  title: "How clubs watch your video", src: "/guide.mp4", caption: "Watch to the end to unlock upload", tickLabel: "I've watched this and understand what to send",
  lockedNote: "Unlocks after the guide", unlockedNote: "Clips unlocked", eyebrow: "Step 4 of 6 · CV and footage", done: false, onConfirm: () => undefined,
  rules: [{ id: "best", icon: "star", text: "Best clips first" }, { id: "label", icon: "t-shirt", text: "Label every clip" }],
};
const play = (from: WatchProgress, to: number, step = 0.25) => { let progress = from; for (let time = from.last + step; time <= to + 1e-9; time += step) progress = advanceWatch(progress, time); return progress; };
const tick = (html: string) => html.match(/<input[^>]*type="checkbox"[^>]*>/)?.[0] ?? "";

test("played from start to end counts; at 2x speed too", () => {
  assert.equal(watchedToEnd(play(WATCH_START, 10), 10), true);
  assert.equal(watchedToEnd(play(WATCH_START, 10, 0.5), 10), true);
  assert.equal(watchedToEnd(play(WATCH_START, 8), 10), false);
});

test("a seek straight to the end never counts, and the seek is pulled back to the furthest point played", () => {
  const watched = play(WATCH_START, 3);
  assert.equal(seekTarget(watched, 9.9), watched.reached);
  // Even if the browser ignores the pull-back, the jump moves only `last`, and playing on from there never counts.
  const jumped = play(advanceWatch(watched, 9.5), 10);
  assert.equal(jumped.reached, watched.reached);
  assert.equal(watchedToEnd(jumped, 10), false);
});

test("going back is free, and playing on from inside the watched part still counts", () => {
  const watched = play(WATCH_START, 6), back = { ...watched, last: seekTarget(watched, 2) };
  assert.equal(back.last, 2);
  assert.equal(watchedToEnd(play(back, 10), 10), true);
});

test("an unknown or zero length never counts", () => {
  assert.equal(watchedToEnd({ reached: 100, last: 100 }, Number.NaN), false);
  assert.equal(watchedToEnd({ reached: 0, last: 0 }, 0), false);
});

test("locked: a native video with controls, the rules, a disabled unticked tick that says when it opens, and the lock note", () => {
  const html = renderToStaticMarkup(h(GuideVideoGate, props));
  assert.match(html, /data-state="locked"/);
  assert.match(html, /<video class="ds-guide__video" src="\/guide.mp4" controls="" preload="metadata" playsInline=""/);
  assert.ok(html.includes("Step 4 of 6 · CV and footage") && html.includes("How clubs watch your video") && html.includes("Watch to the end to unlock upload"));
  assert.ok(html.includes("Best clips first") && html.includes("Label every clip"));
  assert.match(tick(html), /disabled=""/);
  assert.doesNotMatch(tick(html), /checked/);
  assert.ok(html.includes(GUIDE_TICK_WAIT) && html.includes("Unlocks after the guide"));
  // No button anywhere counts as "I watched".
  assert.doesNotMatch(html, /<button/);
});

test("ended: the tick can be ticked; done: ticked, disabled and the unlocked note", () => {
  const ended = renderToStaticMarkup(h(GuideVideoGate, { ...props, defaultEnded: true }));
  assert.match(ended, /data-state="ended"/);
  assert.doesNotMatch(tick(ended), /disabled/);
  assert.ok(!ended.includes(GUIDE_TICK_WAIT));
  const done = renderToStaticMarkup(h(GuideVideoGate, { ...props, done: true }));
  assert.match(done, /data-state="done"/);
  assert.match(tick(done), /checked=""/);
  assert.match(tick(done), /disabled=""/);
  assert.ok(done.includes("Clips unlocked") && !done.includes("Unlocks after the guide"));
});

test("a failed save shows its error under the tick; children (the written steps) come after", () => {
  const html = renderToStaticMarkup(h(GuideVideoGate, { ...props, defaultEnded: true, error: "We could not save your tick." }, h("p", { id: "steps" }, "Written steps")));
  const at = (text: string) => html.indexOf(text);
  assert.ok(at("ds-guide__tick") < at("We could not save your tick.") && at("We could not save your tick.") < at("Written steps"));
  assert.match(html, /role="alert"/);
});

test("the styles use theme tokens only and are imported", () => {
  const css = readFileSync(new URL("../src/styles/guide-video-gate.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|rgba?\(/i);
  assert.match(css, /var\(--line\)/);
  assert.match(readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8"), /@import "\.\/guide-video-gate\.css";/);
});
