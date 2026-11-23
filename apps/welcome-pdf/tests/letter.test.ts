import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/index";
import { composeLetter, letterPageTexts, renderLetterPdf, withMoney } from "../src/render-letter";
import type { Env, LetterValues } from "../src/types";
import { ValidationError } from "../src/validate";
import { parseLetterValues } from "../src/validate-letter";

/* Issue #152: POST /letter, the Acceptance Letter PDF from the letter snapshot. Bytes back, nothing stored. */
export const SAMPLE: LetterValues = {
  issuedOn: "November 13, 2026", reference: "FXP-867JRS", headlineName: "DANIEL", strategyCallOn: "Friday, November 13, 2026", packageLabel: "Two Window Pathway", windows: "Summer 2027 and Winter 2027/28",
  goal: "Play first team men's football abroad on a paid contract, then step up within two seasons.", playingLevel: "Semi pro lower", playingLevelDetail: "US college, NCAA Division II",
  targetLevel: "Semi professional first team football in Northern Europe", firstMove: "Regular senior minutes and match footage at a level clubs higher up respect",
  pathway: "Your goal is two steps, not one. Window one gets you senior minutes. Window two uses them to move up, with your profile rebuilt from real club feedback in between.",
  included: ["Club ready CV, professional highlight video and player profile", "Private opportunity network"], guaranteeIntro: "Two 3 month pushes across two transfer windows.",
  fullPrice: "€2,500.00", splitPrice: "€1,250.00 + €1,250.00", splitCaption: "€1,250.00 due 28 days after we receive your first payment", selected: "split", splitIsQuote: false,
  amountNow: "€1,250.00", amountNowNote: "(first of two payments)", secondPayment: "€1,250.00 due 28 days after we receive your first payment", heldUntil: "Tuesday, November 17, 2026, 18:00 your time",
  caseStudy: { name: "Robert", text: "Canada to the top division in New Zealand.", url: "https://futxperform.com/stories/robert", sameRoute: true },
};
const env = { WELCOME_FILES: new Proxy({}, { get: () => () => { throw new Error("/letter must not touch the bucket"); } }) } as unknown as Env;
const call = (body: unknown, init: { path?: string; method?: string; type?: string } = {}) => worker.fetch(new Request(`https://welcome-pdf.internal${init.path ?? "/letter"}`, {
  method: init.method ?? "POST", headers: { "content-type": init.type ?? "application/json" }, body: init.method === "GET" ? undefined : typeof body === "string" ? body : JSON.stringify(body),
}), env);
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log; console.log = () => undefined; try { return await work(); } finally { console.log = log; } };

test("POST /letter answers the PDF bytes, never touches the bucket", async () => {
  const response = await quietly(() => call(SAMPLE));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/pdf");
  assert.equal(response.headers.get("cache-control"), "no-store");
  const bytes = new Uint8Array(await response.arrayBuffer());
  assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), "%PDF-");
});

test("POST /letter refuses bad input with 400 and no detail; GET is 405; /generate still routes", async () => {
  for (const body of [{ ...SAMPLE, extra: 1 }, { ...SAMPLE, goal: "" }, { ...SAMPLE, goal: "a\nb" }, { ...SAMPLE, selected: "both" }, { ...SAMPLE, caseStudy: { ...SAMPLE.caseStudy, url: "http://x.example" } }, "not json"]) {
    const response = await quietly(() => call(body));
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "Invalid request." });
  }
  assert.equal((await quietly(() => call(SAMPLE, { type: "text/plain" }))).status, 400);
  assert.equal((await quietly(() => call(null, { method: "GET" }))).status, 405);
  assert.equal((await quietly(() => call(null, { path: "/other" }))).status, 404);
});

test("validation: optional fields may be empty, the case study may be null, the link must be https", () => {
  assert.equal(parseLetterValues({ ...SAMPLE, playingLevelDetail: " ", caseStudy: null }).caseStudy, null);
  assert.throws(() => parseLetterValues({ ...SAMPLE, caseStudy: { ...SAMPLE.caseStudy, url: "javascript:alert(1)" } }), ValidationError);
  assert.throws(() => parseLetterValues({ ...SAMPLE, included: "x" }), ValidationError);
});

test("issue #173: an empty first move is allowed and leaves its row out of the letter", async () => {
  assert.equal(parseLetterValues({ ...SAMPLE, firstMove: "" }).firstMove, "");
  const { drawn, pages } = await composeLetter({ ...SAMPLE, firstMove: "" });
  const text = letterPageTexts(drawn, pages).join("\n");
  assert.ok(!text.includes("What the first move must achieve"));
  assert.ok(text.includes("Target for your first move"));
});

test("the letter shows every personalised row, the Selected badge, the portal line instead of bank details, and a clickable https case study link", async () => {
  const { drawn, pages } = await composeLetter(SAMPLE);
  const text = letterPageTexts(drawn, pages).join("\n");
  for (const part of ["November 13, 2026", "FXP-867JRS", "DANIEL,", "Friday, November 13, 2026", "Two Window Pathway", "(US college, NCAA Division II)", "Northern Europe", "SELECTED",
    "€2,500.00", "€1,250.00 + €1,250.00", "(first of two payments)", "See your payment details in the portal", "18:00 your time", "Robert:", "Same route, same plan.", "Watch the story", "Jaden Gasking"])
    assert.ok(text.includes(part), part);
  assert.ok(!/account name|IBAN|price book|player report/i.test(text));
  assert.ok(drawn.some(item => item.url === "https://futxperform.com/stories/robert"));
  const bytes = new TextDecoder("latin1").decode(await renderLetterPdf(SAMPLE));
  assert.match(bytes, /\/Subtype \/Link/);
  assert.match(bytes, /\/URI \(https:\/\/futxperform\.com\/stories\/robert\)/);
});

test("fallbacks: no detail means no brackets, no story means no block, no 'Same route' sentence when the match is partial, full payment quotes the split", async () => {
  const textOf = async (values: LetterValues) => { const { drawn, pages } = await composeLetter(values); return letterPageTexts(drawn, pages).join("\n"); };
  const plain = await textOf({ ...SAMPLE, playingLevelDetail: "", amountNowNote: "", caseStudy: null });
  assert.ok(!plain.includes("Semi pro lower (") && !plain.includes("A PLAYER IN YOUR POSITION") && !plain.includes("Watch the story"));
  const partial = await composeLetter({ ...SAMPLE, caseStudy: { ...SAMPLE.caseStudy!, sameRoute: false } });
  assert.ok(!letterPageTexts(partial.drawn, partial.pages).join(" ").includes("Same route"));
  const full = await composeLetter({ ...SAMPLE, selected: "full", splitIsQuote: true });
  assert.ok(letterPageTexts(full.drawn, full.pages).join(" ").includes("Split payment (quote)"));
});

test("Unicode: accents and the euro sign draw as they are; other letters lose their accent, never fail", async () => {
  const { drawn, pages } = await composeLetter({ ...SAMPLE, headlineName: "JOSÉ", goal: "Jugar en Łódź y Bucureşti, ganar €", caseStudy: { ...SAMPLE.caseStudy!, name: "Zoë" } });
  const text = letterPageTexts(drawn, pages).join(" ");
  assert.ok(text.includes("JOSÉ") && text.includes("Zoë") && text.includes("€"));
  assert.ok(text.includes("Lódz") && text.includes("Bucuresti"));
});

test("every free-text field at its max length renders and paginates (page numbers stay right)", async () => {
  const long = (n: number) => `${"Long words that wrap across the line ".repeat(20)}`.slice(0, n).trim().padEnd(n, "x");
  const values = { ...SAMPLE, goal: long(200), playingLevel: long(200), playingLevelDetail: long(200), targetLevel: long(200), firstMove: long(200), pathway: long(400), windows: long(200) };
  parseLetterValues(values);
  const { pages } = await composeLetter(values);
  assert.ok(pages >= 1 && pages <= 3, `pages ${pages}`);
  const bytes = await renderLetterPdf(values);
  assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), "%PDF-");
});

test("money amounts are drawn in Courier of the same weight; other text stays Helvetica", () => {
  assert.deepEqual(withMoney({ text: "€1,250.00 due 28 days, then A$90 and CA$ 1,200.50", font: "regular" }), [
    { text: "€1,250.00", font: "mono" }, { text: " due 28 days, then ", font: "regular" }, { text: "A$90", font: "mono" }, { text: " and ", font: "regular" }, { text: "CA$ 1,200.50", font: "mono" }]);
  assert.deepEqual(withMoney({ text: "€2,500.00", font: "bold" }), [{ text: "€2,500.00", font: "monoBold" }]);
  assert.deepEqual(withMoney({ text: "18:00 your time", font: "italic" }), [{ text: "18:00 your time", font: "italic" }]);
});
