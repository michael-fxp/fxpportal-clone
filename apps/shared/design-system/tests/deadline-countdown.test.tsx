// Issue #173: the offer countdown. Pure time maths and the server render (the ticking needs a browser).
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DeadlineCountdown, countdownText, timeLeft, timeLeftText } from "../src/components/deadline-countdown";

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

// Issue #362: the readable countdown, "7d 15h 26m", with no colon-split tiles.
test("countdown text reads with units: days, hours and minutes; hours and minutes under a day; minutes under an hour; seconds in the last minute; empty when time is up", () => {
  const now = Date.UTC(2026, 11, 3, 10, 0, 0), at = (days: number, hours: number, minutes: number, seconds = 0) => now + (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000;
  assert.equal(countdownText(at(7, 15, 26, 2), now), "7d 15h 26m");
  assert.equal(countdownText(at(1, 0, 0), now), "1d 0h 0m");
  assert.equal(countdownText(at(0, 15, 26, 59), now), "15h 26m");
  assert.equal(countdownText(at(0, 0, 26, 30), now), "26m");
  assert.equal(countdownText(at(0, 0, 0, 45), now), "45s");
  assert.equal(countdownText(now, now), "");
  assert.equal(countdownText(now - 5000, now), "");
});

test("the units variant: the label and the readable time, gold or urgent red with a dot, no tiles and no colons; the expired label once the time is up", () => {
  const now = Date.UTC(2026, 11, 3, 10, 0, 0), deadline = now + (((7 * 24 + 15) * 60 + 26) * 60 + 2) * 1000;
  const html = renderToStaticMarkup(h(DeadlineCountdown, { deadlineMs: deadline, initialNowMs: now, label: "Held for", variant: "units" }));
  assert.match(html, /^<div class="ds-deadline-countdown ds-deadline-countdown--units"><span class="ds-deadline-countdown-label">Held for<\/span><span class="ds-deadline-countdown-value" aria-hidden="true">7d 15h 26m<\/span>/);
  assert.match(html, /<span class="sr-only" aria-live="polite">7 days, 15 hours and 26 minutes<\/span>/);
  for (const absent of ["ds-flip", ":"]) assert.ok(!html.replace(/aria-[a-z]+="[^"]*"/g, "").includes(absent), absent);
  const urgent = renderToStaticMarkup(h(DeadlineCountdown, { deadlineMs: now + 26 * 60_000, initialNowMs: now, label: "Offer ends in", variant: "units", tone: "urgent" }));
  assert.match(urgent, /ds-deadline-countdown--units ds-deadline-countdown--urgent"><span class="ds-deadline-countdown-label"><span class="ds-status-dot ds-status-dot--urgent" aria-hidden="true"><\/span>Offer ends in<\/span><span class="ds-deadline-countdown-value" aria-hidden="true">26m<\/span>/);
  assert.match(renderToStaticMarkup(h(DeadlineCountdown, { deadlineMs: now - 1, initialNowMs: now, variant: "units", expiredLabel: "Offer ended" })), /is-done.*aria-hidden="true">Offer ended<\/span>/);
});
