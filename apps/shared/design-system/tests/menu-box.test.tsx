// Horizontal placement of the Dropdown / SelectionDropdown list. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { menuBox } from "../src/components/internal";

const base = { viewportWidth: 1000, edge: 12, minWidth: 200 };

test("a short list gets the 200px minimum, left edge on the field", () => {
  assert.deepEqual(menuBox({ ...base, anchorLeft: 100, contentWidth: 90 }), { left: 100, width: 200 });
});

test("a long list gets its content width, even when the field is narrower or wider", () => {
  assert.deepEqual(menuBox({ ...base, anchorLeft: 100, contentWidth: 340 }), { left: 100, width: 340 });
});

test("a list near the right edge is pulled back into the window", () => {
  assert.deepEqual(menuBox({ ...base, anchorLeft: 900, contentWidth: 300 }), { left: 688, width: 300 });
});

test("a list left of the window edge is pushed in to the edge gap", () => {
  assert.deepEqual(menuBox({ ...base, anchorLeft: -40, contentWidth: 300 }), { left: 12, width: 300 });
});

test("a list wider than the window is capped to the window less the edge gaps", () => {
  assert.deepEqual(menuBox({ ...base, anchorLeft: 300, contentWidth: 1400 }), { left: 12, width: 976 });
});

test("on a phone narrower than the minimum, the cap wins over the 200px minimum", () => {
  assert.deepEqual(menuBox({ ...base, viewportWidth: 200, anchorLeft: 50, contentWidth: 120 }), { left: 12, width: 176 });
});
