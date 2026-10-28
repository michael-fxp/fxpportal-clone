// Horizontal placement of the Dropdown / SelectionDropdown list. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { menuBox } from "../src/components/internal";

const base = { viewportWidth: 1000, edge: 12 };

test("the list is as wide as its field, left edge on the field", () => {
  assert.deepEqual(menuBox({ ...base, anchorLeft: 100, anchorWidth: 340 }), { left: 100, width: 340 });
});

test("a narrow field gives a narrow list", () => {
  assert.deepEqual(menuBox({ ...base, anchorLeft: 100, anchorWidth: 85 }), { left: 100, width: 85 });
});

test("a list near the right edge is pulled back into the window", () => {
  assert.deepEqual(menuBox({ ...base, anchorLeft: 900, anchorWidth: 300 }), { left: 688, width: 300 });
});

test("a list left of the window edge is pushed in to the edge gap", () => {
  assert.deepEqual(menuBox({ ...base, anchorLeft: -40, anchorWidth: 300 }), { left: 12, width: 300 });
});

test("a field wider than the window gives a list capped to the window less the edge gaps", () => {
  assert.deepEqual(menuBox({ ...base, anchorLeft: 300, anchorWidth: 1400 }), { left: 12, width: 976 });
});
