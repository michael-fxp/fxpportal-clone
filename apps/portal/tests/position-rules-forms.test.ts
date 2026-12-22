// Issue #360: the three forms (closer form, CV form, Edit player) show the one position rule set: Primary and Secondary chips, a saved set that breaks a rule says why,
// and the closer form's date of birth is required. The rule itself is tested pair by pair in field-lists.test.ts, through the same function each form and its server use.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RegistrationPlayerSection } from "../src/components/registration-player-section";
import { EditFieldsPanel } from "../src/components/player-edit-modal";
import { POSITION_RULE_REASONS } from "../src/lib/field-lists";
import { emptyAnswers } from "../src/lib/onboarding";
import { emptySetup } from "../src/lib/payment-plan";
import type { EditField } from "../src/lib/player-edit";

Object.assign(globalThis, { React });

// Issue #705: the date of birth is a field of the Edit player details modal (open here); the page shows it as a summary value.
const closer = (positions: string, errors: Record<string, string> = {}, editing: "player" | null = null) => renderToStaticMarkup(createElement(RegistrationPlayerSection, {
  answers: emptyAnswers(), setup: { ...emptySetup(), positions }, errors, today: "2026-12-03", onAnswers: () => undefined, onSetup: () => undefined,
  modal: { editing, onEdit: () => undefined, onSave: () => undefined, onCancel: () => undefined },
}));

test("closer form: Date of birth carries the required mark, and its error shows under the field", () => {
  assert.match(closer("", {}, "player"), />Date of birth \*<\/label>/);
  assert.match(closer("", { dateOfBirth: "Enter the player's date of birth." }, "player"), /Enter the player&#x27;s date of birth\./);
  assert.match(closer("", { dateOfBirth: "Enter the player's date of birth." }), /Enter the player&#x27;s date of birth\./, "the summary on the page shows it too, with the modal closed");
});

test("closer form: the first position is Primary, the next Secondary; a saved set that breaks a rule shows why (warning), and a server error replaces it", () => {
  const fine = closer("CM, LW, RW");
  // Issue #705: the chips carry their slot: 1 is the primary position, 2 and 3 are secondary. LW and RW share one slot, so they carry the same number (2), not 2 and 3.
  assert.match(fine, /aria-label="CM \(Central Midfielder\), position 1"[^>]*>CM<span class="ds-chip-toggle__order" aria-hidden="true">1<\/span>/);
  assert.match(fine, /aria-label="LW \(Left Winger\), position 2"[^>]*>LW<span class="ds-chip-toggle__order" aria-hidden="true">2<\/span>/);
  assert.match(fine, /aria-label="RW \(Right Winger\), position 2"[^>]*>RW<span class="ds-chip-toggle__order" aria-hidden="true">2<\/span>/);
  assert.match(fine, /Primary first, then up to 2 secondary/);
  assert.doesNotMatch(fine, /Fix these positions/);
  const broken = closer("ST, LB");
  assert.match(broken, /Fix these positions/);
  assert.ok(broken.includes(`ST and LB cannot go together. ${POSITION_RULE_REASONS.strikerFullback}`.replace(/'/g, "&#x27;")), "the rule's reason");
  const refused = closer("ST, LB", { positions: "ST and LB cannot go together." });
  assert.doesNotMatch(refused, /Fix these positions/, "the save's error shows instead, once");
});

test("Edit player: Primary and Secondary Position read as one set; the first positions field says why a saved set cannot be saved", () => {
  const fields: EditField[] = [
    { key: "cf.pp", label: "Primary Position", tab: "profile", group: "Football", kind: "positions", value: "ST" },
    { key: "cf.sp", label: "Secondary Position", tab: "profile", group: "Football", kind: "positions", value: "LB" },
  ];
  const markup = renderToStaticMarkup(createElement(EditFieldsPanel, { fields, values: { "cf.pp": "ST", "cf.sp": "LB" }, errorOf: () => "", dirtyKeys: new Set(), busy: false, onChange: () => undefined, onBlur: () => undefined }));
  assert.match(markup, /chip-tag">Primary<\/span><span>Striker \(ST\)/);
  assert.match(markup, /chip-tag">Secondary<\/span><span>Left Back \(LB\)/);
  assert.equal(markup.match(/Fix these positions/g)?.length, 1, "once, on the first field");
});

test("one rule function: the three forms and their servers read positionChoices / positionProblem from lib/field-lists, and nothing else warns about positions", async () => {
  const read = (path: string) => readFile(new URL(`../src/${path}`, import.meta.url), "utf8");
  for (const path of ["components/registration-player-section.tsx", "components/cv-answers-form.tsx", "components/player-edit-modal.tsx"]) {
    const source = await read(path);
    assert.match(source, /positionChoices\(/, path);
    assert.match(source, /disabledReasons=\{choices\.reasons\}/, path);
    assert.doesNotMatch(source, /positionClash/, path);
  }
  assert.match(await read("lib/payment-plan.ts"), /strictPositions\(s\.positions\)/);
  assert.match(await read("lib/field-lists.ts"), /const codes = \[\.\.\.new Set\(parts\)\] as PositionCode\[\], problem = positionProblem\(codes\);/, "the closer form's server check is the rule");
  assert.match(await read("lib/cv-answers.ts"), /positionProblem\(positions\.codes\)/);
  assert.match(await read("lib/player-edit.ts"), /positionProblem\(\[\.\.\.new Set/);
});
