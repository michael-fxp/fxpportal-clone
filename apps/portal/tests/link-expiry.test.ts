import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_BUSINESS_ZONE, heldDateOf, heldEndMs, linkExpiryMs, liveHeldDate } from "../src/lib/link-expiry";
import { zoneCity } from "../src/lib/letter-fields";
import { R3_DEFAULTS } from "../src/lib/r3-settings";

/* Issue #595 (R3 4.4): the one rule for how long an emailed link works. */
const HOUR = 3_600_000, DAY = 24 * HOUR, settings = { link_min_hours: R3_DEFAULTS.link_min_hours, link_no_held_date_days: R3_DEFAULTS.link_no_held_date_days };
const held = { date: "2026-11-30", zone: "Europe/Lisbon" };

test("the defaults are 72 hours and 30 days", () => {
  assert.deepEqual(settings, { link_min_hours: 72, link_no_held_date_days: 30 });
});

test("a held date: the link works to that date at 23:59 in the player's zone", () => {
  const sent = Date.parse("2026-11-01T10:00:00Z");
  assert.equal(linkExpiryMs({ sentAtMs: sent, held, settings }), Date.parse("2026-11-30T23:59:00Z"), "Lisbon is UTC in November");
  assert.equal(linkExpiryMs({ sentAtMs: sent, held: { date: "2026-11-30", zone: "Asia/Manila" }, settings }), Date.parse("2026-11-30T15:59:00Z"), "the player's zone, not the business zone");
});

test("a link sent with 2 days left on the held date still works at 72 hours, and not after", () => {
  const sent = Date.parse("2026-11-28T12:00:00Z"), expires = linkExpiryMs({ sentAtMs: sent, held, settings });
  assert.equal(expires, sent + 72 * HOUR);
  assert.ok(sent + 72 * HOUR - 1 < expires && sent + 72 * HOUR + 1 > expires, "valid at 72 hours less a moment, invalid a moment after");
  assert.ok(expires > heldEndMs(held), "the 72 hour floor is later than the held date here");
});

test("a held date already past still gives the 72 hours", () => {
  const sent = Date.parse("2026-12-05T08:00:00Z");
  assert.equal(linkExpiryMs({ sentAtMs: sent, held, settings }), sent + 72 * HOUR);
});

test("no held date: 30 days; the settings change both numbers", () => {
  const sent = Date.parse("2026-11-01T10:00:00Z");
  assert.equal(linkExpiryMs({ sentAtMs: sent, held: null, settings }), sent + 30 * DAY);
  assert.equal(linkExpiryMs({ sentAtMs: sent, held: null, settings: { link_min_hours: 72, link_no_held_date_days: 10 } }), sent + 10 * DAY);
  assert.equal(linkExpiryMs({ sentAtMs: Date.parse("2026-11-29T00:00:00Z"), held, settings: { link_min_hours: 100, link_no_held_date_days: 30 } }), Date.parse("2026-11-29T00:00:00Z") + 100 * HOUR);
});

test("the held date of a plan: a timed deadline's day in its own zone, an old date-only plan's date in the business zone", () => {
  assert.deepEqual(heldDateOf({ offer_expires_on: "2026-11-30", offer_deadline_at: "2026-11-30T23:59:00Z", offer_zone: "Europe/Lisbon" }), held);
  assert.deepEqual(heldDateOf({ offer_expires_on: "2026-11-30", offer_deadline_at: "2026-11-30T16:00:00Z", offer_zone: "Asia/Manila" }), { date: "2026-11-30", zone: "Asia/Manila" }, "00:00 on the 1st in Manila ends the 30th");
  assert.deepEqual(heldDateOf({ offer_expires_on: "2026-11-30" }), { date: "2026-11-30", zone: DEFAULT_BUSINESS_ZONE });
});

test("the city of a zone: never the raw zone", () => {
  assert.equal(zoneCity("Europe/Lisbon"), "Lisbon");
  assert.equal(zoneCity("America/Argentina/Buenos_Aires"), "Buenos Aires");
  assert.equal(zoneCity("America/New_York"), "New York");
  assert.equal(zoneCity("UTC"), "UTC");
});

test("a held date counts only while the plan waits for payment and its end is still ahead", () => {
  const plan = { offer_expires_on: "2026-11-30", offer_deadline_at: "2026-11-30T23:59:00Z", offer_zone: "Europe/Lisbon" };
  const before = Date.parse("2026-11-28T12:00:00Z"), after = Date.parse("2026-12-17T10:00:00Z");
  for (const status of ["awaiting_payment", "card_requested", "card_link_sent"]) assert.deepEqual(liveHeldDate({ ...plan, status }, before), held, status);
  for (const status of ["proof_uploaded", "funds_received", "approved"]) assert.equal(liveHeldDate({ ...plan, status }, before), null, `${status}: nothing is waiting`);
  assert.equal(liveHeldDate({ ...plan, status: "awaiting_payment" }, after), null, "the deadline has passed");
  assert.equal(liveHeldDate({ ...plan, status: "awaiting_payment" }, heldEndMs(held)), null, "at the held end itself");
  assert.equal(linkExpiryMs({ sentAtMs: after, held: liveHeldDate({ ...plan, status: "funds_received" }, after), settings }), after + 30 * DAY, "a parent invite after payment lasts 30 days");
});
