import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument } from "pdf-lib";
import { compose, pageTexts, renderWelcomePdf } from "../src/render";
import { ValidationError } from "../src/validate";

const VALUES = { recipientName: "Ana Player", portalUrl: "https://portal.example/login", playerEmail: "ana.player@example.com", contact: "help@fut.example / +1 555 0100" };

test("smoke: the output is a PDF (starts %PDF, ends %%EOF) that loads again, on A4, with more than one page, and the title and metadata set", async () => {
  const bytes = await renderWelcomePdf(VALUES);
  assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), "%PDF-");
  assert.match(new TextDecoder().decode(bytes.slice(-8)), /%%EOF/);
  const loaded = await PDFDocument.load(bytes);
  assert.ok(loaded.getPageCount() >= 2, `pages: ${loaded.getPageCount()}`);
  for (const page of loaded.getPages()) { const { width, height } = page.getSize(); assert.ok(Math.abs(width - 595.28) < 0.1 && Math.abs(height - 841.89) < 0.1, "A4"); }
  assert.equal(loaded.getTitle(), "Welcome to FUTXPERFORM");
});

test("the emphasis of the source is in the file: the regular, bold and italic Helvetica are used (the standard fonts every viewer has, nothing embedded), and the words are placed without kerning so they never overlap", async () => {
  const text = new TextDecoder("latin1").decode(await renderWelcomePdf(VALUES));
  for (const font of ["/BaseFont /Helvetica\n", "/BaseFont /Helvetica-Bold", "/BaseFont /Helvetica-Oblique"]) assert.ok(text.includes(font), font);
  const { lines } = await compose(VALUES);
  const your = lines.filter((line): line is Extract<typeof line, { text: string }> => "text" in line && line.text === "Your" && line.size === 10.5).slice(0, 1);
  const next = lines.find((line): line is Extract<typeof line, { text: string }> => "text" in line && line.size === 10.5 && line.y === your[0].y && line.x > your[0].x)!;
  assert.ok(next.x - your[0].x >= 22, `"Your" is not kerned against the next word (gap ${next.x - your[0].x})`);
});

test("what is on the pages: the welcome text, the portal address, the player's login email and the support contact, and no [...] placeholder", async () => {
  const { lines, pages } = await compose(VALUES);
  const text = pageTexts(lines, pages).join("\n");
  for (const wanted of ["WELCOME TO FUTXPERFORM", "Your Football Opportunity Journey Starts Here", "01 | YOUR PROGRAM DURATION", "07 | PROGRAM COMPLETION", "YOUR PLAYER PORTAL", "Portal: https://portal.example/login", "Login Email: ana.player@example.com", "Support: help@fut.example / +1 555 0100", "Your development. Your preparation. Your opportunity."]) assert.ok(text.includes(wanted), wanted);
  assert.doesNotMatch(text, /\[[^\]]*\]/, "no placeholder");
  assert.ok(text.includes("•"), "the bullets are drawn");
});

test("layout: every line stays inside the margins on A4, a heading is never the last line of a page, and the footer room is kept", async () => {
  const { lines, pages } = await compose(VALUES);
  for (const line of lines) {
    if ("rule" in line) { assert.ok(line.y > 60 && line.y < 800); continue; }
    assert.ok(line.x >= 55 && line.x <= 595.28 - 55, `${line.text} x=${line.x}`);
    assert.ok(line.y >= 60 && line.y <= 790, `${line.text} y=${line.y}`);
  }
  const texts = pageTexts(lines, pages).map(page => page.split("\n").filter(Boolean));
  for (const page of texts) { const last = page[page.length - 1] ?? ""; assert.doesNotMatch(last, /^\d\d \| [A-Z]/, `a numbered heading ends a page: ${last.slice(0, 40)}`); }
  assert.ok(pages <= 4, `the guide fits ${pages} pages`);
});

test("the closing block is centered: its lines sit around the middle of the page, the portal block is left aligned", async () => {
  const { lines } = await compose(VALUES);
  const drawn = lines.filter((line): line is Extract<typeof line, { text: string }> => "text" in line);
  const closing = drawn.filter(line => line.text === "FUTXPERFORM" && line.size === 10.5);
  assert.equal(closing.length, 1);
  assert.ok(closing[0].x > 200, `centered, not at the margin (x=${closing[0].x})`);
  assert.equal(drawn.find(line => line.text === "Portal:")?.x, 56, "left aligned");
});

test("long unbroken text (a very long address) is cut to the line instead of running off the page", async () => {
  const { lines } = await compose({ ...VALUES, contact: "x".repeat(250) });
  for (const line of lines) if ("text" in line) assert.ok(line.x < 595.28 - 56, `x=${line.x}`);
});

test("a character the PDF font cannot draw is a validation failure, not a broken PDF; accented Latin letters are fine", async () => {
  await assert.rejects(renderWelcomePdf({ ...VALUES, contact: "support 中文" }), ValidationError);
  await assert.rejects(renderWelcomePdf({ ...VALUES, playerEmail: "anaЖ@example.com" }), ValidationError);
  const accented = await renderWelcomePdf({ ...VALUES, contact: "Atención al jugador: soporte@fut.example" });
  assert.equal(new TextDecoder().decode(accented.slice(0, 4)), "%PDF");
});
