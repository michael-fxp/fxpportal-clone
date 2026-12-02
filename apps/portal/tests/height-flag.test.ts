// Issue #360 (R2 §6.3): the height flag of CV Review. GK or CB under 175 cm, ST under 170 cm, by the primary position; free-text height read as cm, m or feet and inches;
// an empty or unreadable height is "Height missing". Staff only, and the approval needs the tick.
import assert from "node:assert/strict";
import test from "node:test";
import { HEIGHT_CHECK_REQUIRED, HEIGHT_MINIMUM_CM, cvHeightFlag, heightCheckLine } from "../src/lib/height-flag";
import { cvAdminMoveSchema } from "../src/lib/cv";
import { cvHistoryItems } from "../src/components/cv-review-detail";

const cv = (position: string, height: string) => ({ position, personal: { height } });

test("the minimums: GK and CB 175 cm, ST 170 cm; the primary (first) position decides", () => {
  assert.deepEqual(HEIGHT_MINIMUM_CM, { GK: 175, CB: 175, ST: 170 });
  assert.equal(cvHeightFlag(cv("ST", "168 cm"))?.kind, "low");
  assert.equal(cvHeightFlag(cv("ST", "170 cm")), null, "170 is not under 170");
  assert.equal(cvHeightFlag(cv("GK", "174 cm"))?.kind, "low");
  assert.equal(cvHeightFlag(cv("CB", "175 cm")), null);
  assert.equal(cvHeightFlag(cv("CB, CM", "172 cm"))?.position, "CB");
  assert.equal(cvHeightFlag(cv("CM, CB", "172 cm")), null, "CB secondary: the primary is CM");
  assert.equal(cvHeightFlag(cv("LW", "160 cm")), null, "no minimum for a winger");
});

test("free-text height: cm, metres and feet and inches all read", () => {
  assert.equal(cvHeightFlag(cv("ST", "1.68 m"))?.heightCm, 168);
  assert.equal(cvHeightFlag(cv("ST", `5'6"`))?.heightCm, 168);
  assert.equal(cvHeightFlag(cv("ST", "5 ft 6 in"))?.heightCm, 168);
  assert.equal(cvHeightFlag(cv("GK", "168"))?.heightCm, 168, "a bare number is cm");
  assert.equal(cvHeightFlag(cv("GK", `6'0"`)), null, "183 cm");
  assert.equal(cvHeightFlag(cv("ST", "1,82m")), null);
});

test("an empty or unreadable height is Height missing; no answers is no flag", () => {
  const empty = cvHeightFlag(cv("ST", ""));
  assert.deepEqual([empty?.kind, empty?.title], ["missing", "Height missing"]);
  const unread = cvHeightFlag(cv("CM", "tall"));
  assert.equal(unread?.title, "Height missing");
  assert.match(unread?.text ?? "", /"tall" could not be read/);
  assert.equal(cvHeightFlag(null), null, "an uploaded CV has no answers to read");
});

test("the flag's text names the position and height; the logged line is short", () => {
  const flag = cvHeightFlag(cv("ST", "168 cm"))!;
  assert.equal(flag.text, "ST at 168 cm. Clubs expect a striker to be 170 cm or taller. The player is not told.");
  assert.equal(heightCheckLine(flag), "ST at 168 cm");
  assert.equal(heightCheckLine(cvHeightFlag(cv("ST", ""))!), "Height missing");
  assert.equal(HEIGHT_CHECK_REQUIRED, `Tick "I've checked the height flag" to approve this CV.`);
});

test("the approval takes the tick, nothing else; the history shows who ticked it and when", () => {
  assert.ok(cvAdminMoveSchema.safeParse({ to: "approved", heightChecked: true }).success);
  assert.ok(cvAdminMoveSchema.safeParse({ to: "approved" }).success);
  assert.equal(cvAdminMoveSchema.safeParse({ to: "approved", heightChecked: false }).success, false);
  const [item] = cvHistoryItems([{ id: "1", from: "for_review", to: "approved", note: null, actorName: "Ada Admin", at: "2026-12-01T10:00:00.000Z", heightCheck: "ST at 168 cm" }], Date.parse("2026-12-02T10:00:00.000Z"));
  assert.equal(item.title, "For Review to Approved by Ada Admin · Height flag checked (ST at 168 cm)");
  assert.equal(item.dateTime, "2026-12-01T10:00:00.000Z");
});
