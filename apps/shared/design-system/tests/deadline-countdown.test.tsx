// Issue #173: the offer countdown. Pure time maths and the server render (the ticking needs a browser).
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DeadlineCountdown, timeLeft, timeLeftText } from "../src/components/deadline-countdown";

test("time left is split into days, hours, minutes and seconds and never goes below zero", () => {
  const now = Date.UTC(2026, 10, 21, 10, 0, 0), deadline = now + ((2 * 24 + 4) * 3600 + 13 * 60 + 22) * 1000;
  assert.deepEqual(timeLeft(deadline, now), { days: 2, hours: 4, minutes: 13, seconds: 22, done: false });
  assert.equal(timeLeftText(deadline, now), "2d 04h 13m 22s");
  assert.equal(timeLeftText(now + 5000, now), "00h 00m 05s");
  assert.equal(timeLeft(now - 1000, now).done, true);
});

test("the server render shows the label and the time left at the given moment, and the ended label once it has passed", () => {
  const now = Date.UTC(2026, 10, 21, 10, 0, 0);
  const html = renderToStaticMarkup(h(DeadlineCountdown, { deadlineMs: now + 3_600_000, initialNowMs: now, label: "Offer ends in" }));
  assert.match(html, /Offer ends in/);
  assert.match(html, /01h 00m 00s/);
  assert.match(html, /aria-live="polite"/);
  assert.match(renderToStaticMarkup(h(DeadlineCountdown, { deadlineMs: now - 1, initialNowMs: now, expiredLabel: "Offer ended" })), /Offer ended/);
});
