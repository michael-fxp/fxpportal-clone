// RangeSlider thumb logic (Radix lets thumbs swap and reports both values sorted). Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { movedThumbValue, placeThumb } from "../src/components/internal";

test("a thumb stops at the other thumb and inside min..max", () => {
  assert.deepEqual(placeThumb([20, 60], 0, 100, 0, 100), [60, 60], "End on the minimum stops at the maximum");
  assert.deepEqual(placeThumb([20, 60], 1, 0, 0, 100), [20, 20], "Home on the maximum stops at the minimum");
  assert.deepEqual(placeThumb([20, 60], 0, -5, 0, 100), [0, 60]);
  assert.deepEqual(placeThumb([20, 60], 1, 140, 0, 100), [20, 100]);
  assert.deepEqual(placeThumb([20, 60], 0, 35, 0, 100), [35, 60]);
});

test("the moved value is found in Radix's sorted pair, also after the thumbs would have crossed", () => {
  assert.equal(movedThumbValue([25, 60], [20, 60], 0), 25);
  assert.equal(movedThumbValue([60, 70], [20, 60], 0), 70, "the minimum dragged past the maximum");
  assert.equal(movedThumbValue([50, 60], [60, 60], 1), 50, "the maximum dragged below the minimum");
  assert.equal(movedThumbValue([60, 60], [60, 60], 0), 60);
});
