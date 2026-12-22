import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { mock } from "node:test";
import { completeForm, fakeServer, mount, savedBody } from "./onboard-dom";

/*
 * Issue #705: the redesigned Onboard Player form sends exactly what the old one sent. `fixtures/onboarding-payload-705.json` holds the request the old form (the page at commit 3b368cf87,
 * before the redesign) made for two closer calls, captured with the same steps (`completeForm` in `onboard-dom.ts`) and the same clock. The steps name the fields, and the helpers find
 * the control each form draws: a segmented control, a tile or a dropdown on the old page, an Edit modal on the new one. This test runs the steps on the new form and compares
 * `answers` and `setup` key for key, so a field that the redesign drops, renames or sends in another shape fails here. Fictional data only.
 */
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-21T10:00:00Z") });
const golden = JSON.parse(readFileSync(new URL("./fixtures/onboarding-payload-705.json", import.meta.url), "utf8")) as Record<"full" | "split", { answers: Record<string, unknown>; setup: Record<string, unknown>; from: string | null; fields: string[] }>;

for (const scenario of ["full", "split"] as const) {
  test(`the ${scenario} call sends the payload the old form sent`, async () => {
    const server = fakeServer();
    const page = await mount();
    try {
      await completeForm(page, scenario);
      await page.submit();
      const sent = savedBody(server);
      assert.ok(sent, "the form posted");
      assert.deepEqual(sent.answers, golden[scenario].answers, "answers");
      assert.deepEqual(sent.setup, golden[scenario].setup, "setup");
      assert.equal(sent.from, golden[scenario].from, "from");
      assert.deepEqual(sent.fields, golden[scenario].fields, "form parts, in order");
    } finally { await page.unmount(); server.restore(); }
  });
}

test("the golden payloads are not empty (the fixture is a real capture)", () => {
  for (const scenario of ["full", "split"] as const) {
    assert.ok(Object.keys(golden[scenario].answers).length >= 10, `${scenario} answers`);
    assert.ok(Object.keys(golden[scenario].setup).length >= 30, `${scenario} setup`);
    assert.equal(golden[scenario].setup.package, "two_window");
  }
  assert.equal(golden.full.answers.respondentRole, "player");
  assert.equal(golden.split.answers.respondentRole, "guardian");
});
