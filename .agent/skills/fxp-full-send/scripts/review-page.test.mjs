import assert from "node:assert/strict";
import { test } from "node:test";
import { embed, evidenceOf, page } from "./review-page.mjs";

test("takes the evidence of the newest report only", () => {
  const bodies = ["### fxp-qa report\nold", "### fxp-qa screenshots\nold", "### Risk review", "### fxp-qa report\nnew", "### fxp-qa screenshots\nnew", "### fxp-qa demo video"].map(body => ({ body }));
  const { report, evidence } = evidenceOf(bodies);
  assert.equal(report.body, "### fxp-qa report\nnew");
  assert.deepEqual(evidence.map(item => item.body), ["### fxp-qa screenshots\nnew", "### fxp-qa demo video"]);
  assert.deepEqual(evidenceOf([{ body: "hello" }]), { report: null, evidence: [] });
});
test("captures left inside the report are shown, not reported as a change with no screen", () => {
  const report = { body: "### fxp-qa report\n![a](https://github.com/user-attachments/assets/1)" };
  assert.deepEqual(evidenceOf([report]).evidence, [report]);
  const shots = { body: "### fxp-qa screenshots\nnew" };
  assert.deepEqual(evidenceOf([report, shots]).evidence, [shots]);
});
test("embeds each capture and leaves no signed URL behind", async () => {
  const url = "https://private-user-images.githubusercontent.com/1/2-a.png?jwt=secret&amp;x=1", loaded = [];
  const html = await embed(`<a href="${url}"><img src="${url}"></a>`, async source => { loaded.push(source); return "data:image/png;base64,AA=="; });
  assert.equal(html, `<img src="data:image/png;base64,AA==">`);
  assert.deepEqual(loaded, ["https://private-user-images.githubusercontent.com/1/2-a.png?jwt=secret&x=1"]);
  await assert.rejects(embed(`<img src="${url}">`, async () => { throw new Error("404"); }), /404/);
});
test("text from GitHub cannot break out of the page", () => {
  const html = page({ run: "r1", prs: [{ number: 1, issue: 2, title: "<img onerror=x>", url: "https://github.com/a/b/pull/1", sha: "a".repeat(40), model: "gemini-4-neon", evidence: [], criteria: [{ id: "AC1", criterion: "</script><b>", result: "PASS", evidence: "\"x\"" }] }] });
  assert.ok(!html.includes("<img onerror")); assert.equal(html.split("</script>").length, 3); assert.match(html, /\/fxp-full-send fixes/);
});
