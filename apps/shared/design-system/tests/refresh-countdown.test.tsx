// Plan 0100: the refresh countdown. The timing runs with mocked timers; the button is checked as markup.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createCountdown, formatCountdown, RefreshCountdown, singleFlight, type CountdownClock } from "../src/components/refresh-countdown";

Object.assign(globalThis, { React });

/** A clock whose time moves only when the test says so. */
function fakeClock() {
  let now = 0, next = 1;
  const timers = new Map<number, { at: number; run: () => void }>();
  const clock: CountdownClock = {
    now: () => now,
    setTimeout: (run, ms) => { const id = next++; timers.set(id, { at: now + ms, run }); return id; },
    clearTimeout: id => { timers.delete(id as number); },
  };
  const advance = (ms: number) => {
    const end = now + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]); now = due[1].at; due[1].run();
    }
    now = end;
  };
  return { clock, advance, pending: () => timers.size, jump: (ms: number) => { now += ms; } };
}

test("formatCountdown shows m:ss", () => {
  assert.equal(formatCountdown(300), "5:00");
  assert.equal(formatCountdown(299), "4:59");
  assert.equal(formatCountdown(7), "0:07");
  assert.equal(formatCountdown(0), "0:00");
});

test("counts down one second per tick with a single timeout, fires once at 0 and starts again on reset", () => {
  const { clock, advance, pending } = fakeClock();
  const ticks: number[] = []; let fired = 0;
  const countdown = createCountdown({ seconds: 300, clock, onTick: value => ticks.push(value), onElapsed: () => { fired++; } });
  assert.equal(countdown.remaining(), 300);
  countdown.setPaused(false);
  assert.equal(pending(), 1, "one chained timeout, no interval");
  advance(1000); assert.equal(countdown.remaining(), 299);
  advance(1000); assert.equal(countdown.remaining(), 298);
  assert.deepEqual(ticks.slice(-2), [299, 298]);
  advance(298_000);
  assert.equal(fired, 1); assert.equal(countdown.remaining(), 0); assert.equal(pending(), 0);
  advance(10_000); assert.equal(fired, 1, "stays at 0 until reset");
  countdown.reset(); assert.equal(countdown.remaining(), 300);
  advance(300_000); assert.equal(fired, 2);
});

test("uses the wall clock: a late timeout does not drift", () => {
  const { clock, advance, jump } = fakeClock();
  const countdown = createCountdown({ seconds: 300, clock, onElapsed: () => undefined });
  countdown.setPaused(false);
  jump(60_500); advance(0);
  assert.equal(countdown.remaining(), 240);
});

test("paused: the time left freezes and nothing fires; resuming continues from the frozen value", () => {
  const { clock, advance, pending } = fakeClock();
  let fired = 0;
  const countdown = createCountdown({ seconds: 300, clock, onElapsed: () => { fired++; } });
  countdown.setPaused(false);
  advance(48_000); assert.equal(formatCountdown(countdown.remaining()), "4:12");
  countdown.setPaused(true);
  assert.equal(pending(), 0, "the timeout is cleared");
  advance(60_000); assert.equal(formatCountdown(countdown.remaining()), "4:12", "time stops");
  advance(400_000); assert.equal(fired, 0, "a pause never makes it due");
  countdown.setPaused(false); assert.equal(formatCountdown(countdown.remaining()), "4:12", "resumes from the frozen value");
  advance(1000); assert.equal(formatCountdown(countdown.remaining()), "4:11");
  assert.equal(fired, 0);
});

test("paused when already due: fires once on resume, then reset starts again from the full time", () => {
  const { clock, advance, jump } = fakeClock();
  let fired = 0;
  const countdown = createCountdown({ seconds: 300, clock, onElapsed: () => { fired++; } });
  countdown.setPaused(false);
  jump(300_000); // the deadline passed but the timeout has not run yet (throttled tab)
  countdown.setPaused(true); assert.equal(countdown.remaining(), 0);
  advance(60_000); assert.equal(fired, 0, "no fetch while paused");
  countdown.setPaused(false); assert.equal(fired, 1, "due: fires right after the pause ends");
  countdown.setPaused(true); countdown.setPaused(false); assert.equal(fired, 1, "once");
  countdown.reset(); assert.equal(formatCountdown(countdown.remaining()), "5:00");
  advance(1000); assert.equal(formatCountdown(countdown.remaining()), "4:59");
});

test("dispose clears the pending timeout", () => {
  const { clock, advance, pending } = fakeClock();
  let fired = 0;
  const countdown = createCountdown({ seconds: 2, clock, onElapsed: () => { fired++; } });
  countdown.setPaused(false); countdown.dispose();
  assert.equal(pending(), 0); advance(5_000); assert.equal(fired, 0);
});

test("singleFlight ignores a second call while one runs and settles even after a failure", async () => {
  let calls = 0, settled = 0, release: () => void = () => undefined;
  const run = singleFlight(() => { calls++; return new Promise<void>((_resolve, reject) => { release = () => reject(new Error("offline")); }); }, () => undefined, () => { settled++; });
  const first = run(); void run();
  assert.equal(calls, 1);
  release(); await first;
  assert.equal(settled, 1);
  void run(); assert.equal(calls, 2);
});

test("the button: arrow icon, Refresh and 5:00, a stable name with the digits hidden and no live region", () => {
  const html = renderToStaticMarkup(createElement(RefreshCountdown, { onRefresh: async () => undefined }));
  assert.match(html, /^<button[^>]*class="btn btn-secondary btn-small ds-refresh-countdown"|^<button[^>]*ds-refresh-countdown/);
  assert.ok(html.includes('aria-label="Refresh board"'));
  assert.ok(html.includes('title="Refreshes automatically every 5 minutes"'));
  assert.match(html, /<svg[^>]*aria-hidden="true"/);
  assert.ok(html.includes('Refresh<span class="ds-refresh-countdown__time" aria-hidden="true">5:00</span>'));
  assert.ok(!html.includes("aria-live") && !html.includes('role="status"'));
  assert.ok(!html.includes("disabled"));
});
