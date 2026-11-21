// Plan 0113 retro round 1: a page change in the partner copy review resets the zoom to fit.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { turnPage } from "../src/lib/cv-review-page";

test("zoom to 400%, Next: the next page fits; Back also fits", () => {
  assert.deepEqual(turnPage({ page: 1, zoom: 4 }, 1, 3), { page: 2, zoom: "fit" });
  assert.deepEqual(turnPage({ page: 2, zoom: 4 }, -1, 3), { page: 1, zoom: "fit" });
});

test("no page change at either end keeps the zoom", () => {
  assert.deepEqual(turnPage({ page: 3, zoom: 2 }, 1, 3), { page: 3, zoom: 2 });
  assert.deepEqual(turnPage({ page: 1, zoom: 2 }, -1, 3), { page: 1, zoom: 2 });
});

test("the review modal turns pages through turnPage only", async () => {
  const source = await readFile("src/components/cv-partner-review.tsx", "utf8");
  assert.match(source, /turnPage\(/);
  assert.doesNotMatch(source, /setPage\(page [+-] 1\)/);
});
