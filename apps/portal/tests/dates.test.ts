import assert from "node:assert/strict";
import { test } from "node:test";
import { longDate, longDateTime, longDay } from "../src/lib/dates";
import { dayText } from "../src/lib/payments";
import { submittedDate } from "../src/lib/closers";
import { expiryWhen } from "../src/lib/payment-flow-mail";

test("owner, 19 Nov 2026: one date format across onboarding, 'November 26, 2026'", () => {
  assert.equal(longDate("2026-11-26"), "November 26, 2026");
  assert.equal(longDate("2026-01-05"), "January 5, 2026");
  assert.equal(dayText("2026-11-26"), "November 26, 2026");
  assert.equal(longDay("2026-11-26T23:30:00Z", "UTC"), "November 26, 2026");
  assert.equal(longDay("2026-11-26T23:30:00Z", "Asia/Manila"), "November 27, 2026");
  assert.match(submittedDate("2026-11-26T12:00:00Z"), /^November 2[67], 2026$/);
  assert.match(longDateTime("2026-11-26T15:04:00Z", "UTC"), /^November 26, 2026 at 3:04\sPM$/);
});

test("issue #361: the expiry reminder's date reads DD/MM/YYYY, as every date in every email", () => {
  assert.equal(expiryWhen("2026-11-26"), "26/11/2026");
  assert.equal(expiryWhen("2026-11-26", "2026-11-26"), "today, 26/11/2026");
});
