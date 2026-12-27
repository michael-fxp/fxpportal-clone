import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StartChoice } from "@fxp/design-system";
import { CV_START_OPTIONS, cvImportedNotice } from "../src/components/cv-answers-form";

/* Issue #235: the CV step's start choice and the prefill notice. The browser flow (upload, filled fields, Save) is checked by /fxp-qa; these pin the words and the rules in the source. */
Object.assign(globalThis, { React });

test("the CV step starts with 'Upload my CV' or 'Start blank', built from the design system's StartChoice with Phosphor icons", () => {
  assert.deepEqual(CV_START_OPTIONS.map(option => option.title), ["Upload my CV", "Start blank"]);
  const html = renderToStaticMarkup(createElement(StartChoice, { label: "How do you want to start your CV?", options: CV_START_OPTIONS, onChoose: () => undefined }));
  assert.match(html, /aria-label="How do you want to start your CV\?"/);
  assert.match(html, /Upload my CV/); assert.match(html, /Start blank/);
});

test("after an upload the player is told what was filled and that nothing is saved until they save", () => {
  assert.equal(cvImportedNotice(["dob", "clubs"]), "We filled date of birth, club history from your CV. Check each one, then save. Nothing is saved until you do.");
  assert.match(cvImportedNotice([]), /found no date of birth/);
});

test("filled values are not autosaved: autosave holds until the player saves, clears or edits, the choice shows only for a new or failed CV, and the review page links the staff-only route", async () => {
  const form = await readFile("src/components/cv-answers-form.tsx", "utf8"), card = await readFile("src/components/cv-card.tsx", "utf8"), review = await readFile("src/components/cv-review-detail.tsx", "utf8");
  // Issue #334: an edit (or a photo upload) while the filled details wait releases the hold and closes the banner, so nothing typed is lost and the banner never claims "nothing is saved".
  assert.match(form, /clearTimeout\(timer\.current\);\n\s*\/\/ Issue #334[^\n]*\n[^\n]*Issue #817[^\n]*\n\s*holding\.current = false;\n\s*if \(waited\) showWaiting\(\);\n\s*timer\.current = setTimeout/, "a change while holding releases the hold and autosaves");
  assert.match(form, /answers\.current = merged\.answers; dirty\.current = true; holding\.current = true;/, "filled values wait for the player");
  assert.match(form, /fetch\("\/api\/player\/cv\/upload"/);
  // Issue #653: the choice shows where the lifecycle table gives the player `start_form` (a new or failed CV).
  assert.match(card, /startChoice=\{can\("start_form"\)\}/);
  assert.match(review, /href=\{`\/api\/cv-review\/\$\{id\}\/upload`\}/);
  assert.doesNotMatch(form + review, /<svg/, "no hand-drawn icons");
});
