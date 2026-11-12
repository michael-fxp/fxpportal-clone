import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { templateModule } from "../src/embed";
import { TEMPLATE_TEXT } from "../src/template-text";
import { PLACEHOLDERS, blockText, parseRuns, parseTemplate, resolveTemplate } from "../src/template";
import { ValidationError } from "../src/validate";

const VALUES = { recipientName: "Ana Player", portalUrl: "https://portal.example/login", playerEmail: "ana.player@example.com", contact: "help@fut.example / +1 555 0100" };

test("the embedded template is exactly the Markdown file (run `pnpm run template:embed` after editing it)", () => {
  const source = readFileSync(resolve("src/welcome-template.md"), "utf8");
  assert.equal(TEMPLATE_TEXT, source);
  assert.equal(readFileSync(resolve("src/template-text.ts"), "utf8"), templateModule(source));
});

test("the template keeps the text, heading levels and emphasis of the Welcome PDF tab: title, subtitle, eight headings, the paragraphs, three bullets, a rule, the centered closing block", () => {
  const blocks = parseTemplate(TEMPLATE_TEXT);
  const kinds = blocks.map(block => block.kind);
  assert.equal(kinds[0], "title"); assert.equal(blockText(blocks[0]), "WELCOME TO FUTXPERFORM");
  assert.equal(kinds[1], "subtitle"); assert.equal(blockText(blocks[1]), "Your Football Opportunity Journey Starts Here");
  const headings = blocks.filter(block => block.kind === "heading").map(blockText);
  assert.equal(headings.length, 9, "seven numbered sections, the portal section and the closing line");
  assert.deepEqual(headings.slice(0, 7).map(text => text.slice(0, 5)), ["01 | ", "02 | ", "03 | ", "04 | ", "05 | ", "06 | ", "07 | "]);
  assert.equal(headings[0], "01 | YOUR PROGRAM DURATION: 90 DAYS + AN ADDITIONAL 90 DAYS IF NO OPPORTUNITY");
  assert.equal(headings[7], "YOUR PLAYER PORTAL");
  assert.equal(headings[8], "WELCOME TO THE NEXT STEP IN YOUR FOOTBALL JOURNEY.");
  assert.deepEqual(blocks.filter(block => block.kind === "bullet").map(blockText), ["You sign a qualifying football contract.", "You are classified as inactive after the required notices.", "Another completion condition in your agreed program terms has been met."]);
  assert.equal(kinds.filter(kind => kind === "rule").length, 1);
  const centered = blocks.filter(block => block.centered).map(block => block.kind === "rule" ? "-----" : blockText(block));
  assert.deepEqual(centered, ["WELCOME TO THE NEXT STEP IN YOUR FOOTBALL JOURNEY.", "FUTXPERFORM", "Your development. Your preparation. Your opportunity."], "only the closing block is centered");
  // The words of a few paragraphs, exactly as in the source.
  const text = blocks.map(blockText).join("\n");
  for (const exact of ["Welcome to FUTXPERFORM! We are excited to have you on board.", "Days 1-3: Player CV. We will work on preparing and reviewing your football CV.", "Failure to meet the activity requirements may result in your account being marked as inactive and your program being completed under the approved terms.", "Being shortlisted does not automatically mean that a confirmed trial or contract has been offered.", "Hello [Player or Guardian Name],", "Your journey begins with your portal. Log in to complete your profile, select your window, submit your footage, and monitor your progress."]) assert.ok(text.includes(exact), exact.slice(0, 40));
  // Bold and italic where the source had them.
  const emphasis = blocks.flatMap(block => block.kind === "rule" ? [] : block.runs.filter(run => run.bold || run.italic).map(run => [run.bold ? "bold" : "italic", run.text]));
  assert.deepEqual(emphasis, [["italic", "An opportunity does not guarantee a professional contract."], ["bold", "Better footage helps us present your abilities more effectively."], ["bold", "Deemed Approved"], ["italic", "Your development. Your preparation. Your opportunity."]]);
});

test("inline markers: **bold** and *italic* split a line into runs, plain text stays plain", () => {
  assert.deepEqual(parseRuns("a **b** c *d* e"), [{ text: "a " }, { text: "b", bold: true }, { text: " c " }, { text: "d", italic: true }, { text: " e" }]);
  assert.deepEqual(parseRuns("plain"), [{ text: "plain" }]);
});

test("the four placeholders are in the template and are replaced with the values; nothing in square brackets is left", () => {
  const raw = TEMPLATE_TEXT;
  for (const { token } of PLACEHOLDERS) assert.ok(raw.includes(token), token);
  const text = resolveTemplate(VALUES).map(blockText).join("\n");
  assert.ok(text.includes("Hello Ana Player,"));
  assert.ok(text.includes("Portal: https://portal.example/login"));
  assert.ok(text.includes("Login Email: ana.player@example.com"));
  assert.ok(text.includes("Support: help@fut.example / +1 555 0100"));
  assert.doesNotMatch(text, /\[[^\]]*\]/, "no [...] placeholder is left");
});

test("a value that is empty, or that looks like a placeholder itself, never gives a PDF with a [...] in it", () => {
  assert.throws(() => resolveTemplate({ ...VALUES, contact: "   " }), ValidationError);
  assert.throws(() => resolveTemplate({ ...VALUES, contact: "[Insert Contact Information]" }), ValidationError);
  assert.throws(() => resolveTemplate({ ...VALUES, contact: "call [Player Email]" }), ValidationError);
  assert.throws(() => resolveTemplate(VALUES, TEMPLATE_TEXT + "\nExtra: [Insert Something Else]"), ValidationError, "an unknown placeholder in the template");
  assert.throws(() => resolveTemplate({ ...VALUES, playerEmail: "" }), ValidationError);
});
