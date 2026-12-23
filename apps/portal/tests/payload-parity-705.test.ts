import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { mock } from "node:test";
import { SETUP_ADDED_SINCE_CAPTURE, completeForm, fakeServer, mount, savedBody, scenarioLead } from "./onboard-dom";
import type { Scenario } from "./onboard-dom";

/*
 * Issue #705: the redesigned Onboard Player form sends exactly what the old one sent. `fixtures/onboarding-payload-705.json` holds the request the old form (the page at commit 3b368cf87,
 * before the redesign) made for five closer calls, captured by running the same steps (`completeForm` in `onboard-dom.ts`) on that commit with the same clock:
 * - `full`: Two Window at its full price, the player pays.
 * - `split`: a split, a parent pays, a 7 day deadline, a proven spender, other goals.
 * - `custom`: a custom amount of 2,000 with a split of 1,200 and 800, and a custom onboard-by date.
 * - `minor`: a player under 18, so a parent pays: the payer typed with spare spaces and capitals.
 * - `other`: someone else pays and the letter is edited (route, level detail, countries tried, answer, opening), which clears the route confirmation.
 * The steps name the fields, and the helpers find the control each form draws: a segmented control, a tile or a dropdown on the old page, an Edit modal on the new one. This test runs the
 * steps on the new form and compares `answers` and `setup` key for key against those captured old-form payloads, so a field that the redesign drops, renames, trims differently or
 * sends in another shape fails here. Fictional data only.
 */
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-21T10:00:00Z") });
type Golden = { answers: Record<string, unknown>; setup: Record<string, unknown>; from: string | null; fields: string[]; seen?: { confirmedAfterRoute?: boolean } };
const golden = JSON.parse(readFileSync(new URL("./fixtures/onboarding-payload-705.json", import.meta.url), "utf8")) as Record<Scenario, Golden>;
const SCENARIOS = ["full", "split", "custom", "minor", "other"] as const;

for (const scenario of SCENARIOS) {
  test(`the ${scenario} call sends the payload the old form sent`, async () => {
    const server = fakeServer({ lead: scenarioLead(scenario) });
    const page = await mount();
    try {
      const seen = await completeForm(page, scenario);
      await page.submit();
      const sent = savedBody(server);
      assert.ok(sent, `the form posted (errors: ${[...document.body.querySelectorAll(".field-error:not([hidden])")].map(item => item.textContent).join(" | ")})`);
      assert.deepEqual(sent.answers, golden[scenario].answers, "answers");
      assert.deepEqual(sent.setup, { ...golden[scenario].setup, ...SETUP_ADDED_SINCE_CAPTURE }, "setup");
      assert.equal(sent.from, golden[scenario].from, "from");
      assert.deepEqual(sent.fields, golden[scenario].fields, "form parts, in order");
      assert.deepEqual(seen, golden[scenario].seen ?? {}, "what the steps saw besides the payload");
    } finally { await page.unmount(); server.restore(); }
  });
}

test("the golden payloads are not empty (the fixture is a real capture)", () => {
  for (const scenario of SCENARIOS) {
    assert.ok(Object.keys(golden[scenario].answers).length >= 10, `${scenario} answers`);
    assert.ok(Object.keys(golden[scenario].setup).length >= 30, `${scenario} setup`);
  }
  for (const scenario of ["full", "split", "custom", "minor"] as const) assert.equal(golden[scenario].setup.package, "two_window");
  assert.equal(golden.other.setup.package, "one_window");
  assert.equal(golden.full.answers.respondentRole, "player");
  assert.equal(golden.split.answers.respondentRole, "guardian");
  assert.equal(golden.minor.answers.respondentRole, "guardian", "a player under 18 is answered for by a parent");
  assert.equal(golden.custom.setup.customAmount, "2000.00", "the custom amount is tidied to two decimals");
  assert.equal(golden.custom.setup.expiryPreset, "custom");
  assert.equal(golden.other.seen?.confirmedAfterRoute, false, "changing the route clears the route confirmation, as the old form did");
});
