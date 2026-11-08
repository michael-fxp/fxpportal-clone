// RangeSlider Home/End logic (Radix moves the first or last thumb; here the focused one, stopping at the other). Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { placeThumb } from "../src/components/internal";

test("a thumb stops at the other thumb and inside min..max", () => {
  assert.deepEqual(placeThumb([20, 60], 0, 100, 0, 100), [60, 60], "End on the minimum stops at the maximum");
  assert.deepEqual(placeThumb([20, 60], 1, 0, 0, 100), [20, 20], "Home on the maximum stops at the minimum");
  assert.deepEqual(placeThumb([20, 60], 0, -5, 0, 100), [0, 60]);
  assert.deepEqual(placeThumb([20, 60], 1, 140, 0, 100), [20, 100]);
  assert.deepEqual(placeThumb([20, 60], 0, 35, 0, 100), [35, 60]);
});
