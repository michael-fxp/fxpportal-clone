// Issue #372: the top loading bar's clock (show after 150 ms, creep, done, the 15-second limit, reduced motion), which links start it, its markup and its tokens.
// Issue #898: the holds of running actions (none, one, two), a page change while an action runs, the two limits, and the hidden status line.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mock, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TOP_LOADER_DELAY, TOP_LOADER_FADE, TOP_LOADER_HOLD_LIMIT, TOP_LOADER_LIMIT, TopLoader, createTopLoader, linkStartsLoader } from "../src/components/top-loader";

const timers = {
  setTimeout: (run: () => void, ms: number) => setTimeout(run, ms), clearTimeout: (id: unknown) => clearTimeout(id as never),
  setInterval: (run: () => void, ms: number) => setInterval(run, ms), clearInterval: (id: unknown) => clearInterval(id as never),
};
function clock(reducedMotion = false) {
  mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  return createTopLoader({ timers, reducedMotion: () => reducedMotion });
}

test("nothing shows before 150 ms, so a fast page change shows no bar", t => {
  t.after(() => mock.timers.reset());
  const loader = clock();
  loader.start();
  mock.timers.tick(TOP_LOADER_DELAY - 1);
  assert.equal(loader.state().phase, "waiting");
  loader.done();
  assert.deepEqual(loader.state(), { phase: "idle", progress: 0 });
  mock.timers.tick(TOP_LOADER_LIMIT);
  assert.equal(loader.state().phase, "idle", "no bar later either");
});

test("after 150 ms it shows and creeps toward 90% with slowing steps, never past it", t => {
  t.after(() => mock.timers.reset());
  const loader = clock();
  loader.start();
  mock.timers.tick(TOP_LOADER_DELAY);
  assert.equal(loader.state().phase, "running");
  const first = loader.state().progress;
  mock.timers.tick(250);
  const second = loader.state().progress;
  mock.timers.tick(250);
  const third = loader.state().progress;
  assert.ok(first < second && second < third, `${first} ${second} ${third}`);
  assert.ok(third - second < second - first, "the steps slow down");
  mock.timers.tick(10_000);
  assert.ok(loader.state().progress < 0.9);
  loader.start();
  assert.ok(loader.state().progress > 0.8, "a second start keeps the running bar");
});

test("done() fills it to 100%, then it fades and is removed after 200 ms", t => {
  t.after(() => mock.timers.reset());
  const loader = clock();
  loader.start();
  mock.timers.tick(TOP_LOADER_DELAY + 500);
  loader.done();
  assert.deepEqual(loader.state(), { phase: "done", progress: 1 });
  mock.timers.tick(TOP_LOADER_FADE);
  assert.deepEqual(loader.state(), { phase: "idle", progress: 0 });
});

test("the 15-second limit ends a page that never comes", t => {
  t.after(() => mock.timers.reset());
  const loader = clock();
  loader.start();
  mock.timers.tick(TOP_LOADER_LIMIT);
  assert.equal(loader.state().phase, "done");
  mock.timers.tick(TOP_LOADER_FADE);
  assert.equal(loader.state().phase, "idle");
});

test("reduced motion: a still bar at 30% with no creep, removed at once with no fade", t => {
  t.after(() => mock.timers.reset());
  const loader = clock(true);
  loader.start();
  mock.timers.tick(TOP_LOADER_DELAY);
  assert.deepEqual(loader.state(), { phase: "running", progress: 0.3 });
  mock.timers.tick(2_000);
  assert.equal(loader.state().progress, 0.3);
  loader.done();
  assert.deepEqual(loader.state(), { phase: "idle", progress: 0 });
});

test("no action: the bar is idle, and releasing a hold twice changes nothing", t => {
  t.after(() => mock.timers.reset());
  const loader = clock();
  mock.timers.tick(TOP_LOADER_LIMIT);
  assert.deepEqual(loader.state(), { phase: "idle", progress: 0 });
  const release = loader.hold();
  release(); release();
  assert.deepEqual(loader.state(), { phase: "idle", progress: 0 }, "an action over before 150 ms shows no bar");
  assert.equal(loader.working(), false);
});

test("one action: the bar shows 150 ms after the press and stays until the action ends, however long", t => {
  t.after(() => mock.timers.reset());
  const loader = clock();
  const release = loader.hold();
  mock.timers.tick(TOP_LOADER_DELAY - 1);
  assert.equal(loader.state().phase, "waiting");
  assert.equal(loader.working(), false, "nothing is said before the bar shows");
  mock.timers.tick(1);
  assert.equal(loader.state().phase, "running");
  assert.equal(loader.working(), true);
  mock.timers.tick(20_000);
  assert.equal(loader.state().phase, "running", "the 15-second limit is not for actions (a 20-second upload)");
  release();
  assert.deepEqual(loader.state(), { phase: "done", progress: 1 });
  assert.equal(loader.working(), false);
  mock.timers.tick(TOP_LOADER_FADE);
  assert.equal(loader.state().phase, "idle");
});

test("two actions: one bar, and it ends when the last one ends", t => {
  t.after(() => mock.timers.reset());
  const loader = clock();
  const upload = loader.hold();
  mock.timers.tick(1_000);
  const send = loader.hold();
  mock.timers.tick(1_000);
  send();
  assert.equal(loader.state().phase, "running", "the first to finish does not end it");
  assert.equal(loader.working(), true);
  upload();
  assert.equal(loader.state().phase, "done");
});

test("a page change does not end the bar of a running action, and the action does not end the bar of the page change", t => {
  t.after(() => mock.timers.reset());
  const loader = clock();
  const release = loader.hold();
  mock.timers.tick(500);
  loader.start();
  loader.done();
  assert.equal(loader.state().phase, "running", "the next page showed, the action still runs");
  loader.start();
  release();
  assert.equal(loader.state().phase, "running", "the action ended, the page change still runs");
  assert.equal(loader.working(), false, "only the page change is left, which is not announced");
  loader.done();
  assert.equal(loader.state().phase, "done");
});

test("the 15-second limit ends only the page change; an action has its own 2-minute limit", t => {
  t.after(() => mock.timers.reset());
  const loader = clock();
  const release = loader.hold();
  loader.start();
  mock.timers.tick(TOP_LOADER_LIMIT);
  assert.equal(loader.state().phase, "running", "the page never came, the action still holds the bar");
  mock.timers.tick(TOP_LOADER_HOLD_LIMIT - TOP_LOADER_LIMIT);
  assert.equal(loader.state().phase, "done", "an action that never ends gives the bar up after 2 minutes");
  release();
  mock.timers.tick(TOP_LOADER_FADE);
  assert.equal(loader.state().phase, "idle");
});

test("reduced motion: an action shows the same still bar", t => {
  t.after(() => mock.timers.reset());
  const loader = clock(true);
  const release = loader.hold();
  mock.timers.tick(TOP_LOADER_DELAY + 2_000);
  assert.deepEqual(loader.state(), { phase: "running", progress: 0.3 });
  release();
  assert.deepEqual(loader.state(), { phase: "idle", progress: 0 });
});

test("arrive() ends the page change and tells its listeners; a hold is told to the subscribers when the bar already runs", t => {
  t.after(() => mock.timers.reset());
  const loader = clock();
  let arrived = 0, told = 0;
  const off = loader.onArrive(() => { arrived += 1; });
  loader.start();
  mock.timers.tick(TOP_LOADER_DELAY);
  loader.subscribe(() => { told += 1; });
  const release = loader.hold();
  assert.equal(told, 1, "the status line must learn that an action joined the page change");
  assert.equal(loader.working(), true);
  release();
  assert.equal(told, 2);
  loader.arrive();
  assert.equal(arrived, 1);
  assert.equal(loader.state().phase, "done");
  off();
  loader.arrive();
  assert.equal(arrived, 1);
});

test("only a plain left click on a link to another page of this site starts it", () => {
  const here = "https://portal.test/players?tab=all";
  const click = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
  const link = (href: string, target = "", download = false) => ({ href, target, hasAttribute: (name: string) => name === "download" && download });
  assert.equal(linkStartsLoader(click, link("https://portal.test/approvals"), here), true);
  assert.equal(linkStartsLoader(click, link("/players?tab=issues"), here), true, "another query is another page");
  for (const key of ["metaKey", "ctrlKey", "shiftKey", "altKey"]) assert.equal(linkStartsLoader({ ...click, [key]: true }, link("/approvals"), here), false, key);
  assert.equal(linkStartsLoader({ ...click, button: 1 }, link("/approvals"), here), false, "middle click");
  assert.equal(linkStartsLoader(click, link("/approvals", "_blank"), here), false, "new tab");
  assert.equal(linkStartsLoader(click, link("/approvals", "_self"), here), true);
  assert.equal(linkStartsLoader(click, link("/export.csv", "", true), here), false, "download");
  assert.equal(linkStartsLoader(click, link("https://example.com/"), here), false, "external");
  assert.equal(linkStartsLoader(click, link("mailto:lore@portal.test"), here), false, "mail link");
  assert.equal(linkStartsLoader(click, link("#results"), here), false, "a # link on this page");
  assert.equal(linkStartsLoader(click, link("https://portal.test/players?tab=all#top"), here), false, "this page");
});

test("idle renders only the empty status line; the bar is hidden from screen readers; its colours are tokens only", () => {
  assert.equal(renderToStaticMarkup(h(TopLoader, { routeKey: "/players?" })), '<span class="ds-top-loader-status" role="status"></span>');
  const css = readFileSync(new URL("../src/styles/top-loader.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/#[0-9a-f]{3,8}\b|rgba?\(/i.test(css), "no colour values, tokens only");
  assert.match(css, /\.ds-top-loader\{--top-loader-fill:var\(--accent\)[^}]*--top-loader-height:3px;position:fixed;top:0/);
  assert.match(css, /\.ds-top-loader\[data-frame=player\]\{--top-loader-height:2px\}/, "2px on the player frame");
  const source = readFileSync(new URL("../src/components/top-loader.tsx", import.meta.url), "utf8");
  assert.match(source, /\["player", "\.ds-player-shell", "--brush", "--brush-mid"\], \["auth", "\.auth-shell", "--accent", "--accent"\]/, "the player's brushed gold, the auth shell's gold");
  assert.match(readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8"), /@import "\.\/toast\.css";\n@import "\.\/top-loader\.css";\n/);
  assert.match(source, /<div ref=\{bar\} className="ds-top-loader" data-phase=\{state\.phase\} aria-hidden="true">/);
  assert.match(source, /<span className="ds-top-loader-status" role="status">\{working \? TOP_LOADER_WORKING : ""\}<\/span>/, "one status line, mounted with the bar");
  assert.match(css, /\.ds-top-loader-status\{position:absolute;width:1px;height:1px;[^}]*clip:rect\(0,0,0,0\)/, "the status line is for screen readers only");
});
