import assert from "node:assert/strict";
import test from "node:test";
import { rateLabel } from "../src/components/payment-plan-review";

/* The approval page shows each locked rate with 2 decimals; a value that is not a number is shown as stored. */
test("rateLabel: 2 decimals, rounded; not a number unchanged", () => {
  assert.equal(rateLabel("0.839337"), "0.84");
  assert.equal(rateLabel("21.693681"), "21.69");
  assert.equal(rateLabel("1.005"), "1.00");
  assert.equal(rateLabel("1"), "1.00");
  assert.equal(rateLabel("n/a"), "n/a");
});
