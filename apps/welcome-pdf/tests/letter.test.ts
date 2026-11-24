import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/index";
import { composeLetter, letterPageTexts, renderLetterPdf, withMoney } from "../src/render-letter";
import type { Env, LetterValues } from "../src/types";
import { ValidationError } from "../src/validate";
import { parseLetterValues } from "../src/validate-letter";

/* Issues #152 and #178: POST /letter, the Acceptance Letter PDF from the letter snapshot, on the letterhead. Bytes back, nothing stored. */
export const ONE_WINDOW = "a trial or signing at the level agreed within 3 months, or FXP keeps working up to 3 more months at no cost.";
export const TWO_WINDOW = "an opportunity (trial or signing) in each window. A window without one does not count and FXP pushes again next window at no cost.";
export const DECLINE = "If we present a suitable opportunity and you decline it, it counts as delivered.";
/** Fake bank details: never a real account. */
const FAKE_EUR = { accountName: "Example Payee Ltd", bankName: "Example Bank EU", accountNumber: "XX00 TEST 0000 0000 0000 00", routing: "TESTXX00", address: "1 Example Street" };
const FAKE_GBP = { accountName: "Example Payee Ltd", bankName: "Example Bank UK", accountNumber: "00000000", routing: "00-00-00", address: "" };
export const SAMPLE: LetterValues = {
  issuedOn: "13/11/2026", reference: "FXP-867JRS", headlineName: "Daniel", strategyCallOn: "13/11/2026", packageLabel: "Two Window Pathway", windows: "Summer 2027 and Winter 2027/28",
  goal: "Play first team men's football abroad on a paid contract, then step up within two seasons.", playingLevel: "Semi pro lower", playingLevelDetail: "US college, NCAA Division II",
  pathway: "Your goal is two steps, not one. Window one gets you senior minutes. Window two uses them to move up, with your profile rebuilt from real club feedback in between.",
  included: ["Club ready CV, professional highlight video and player profile", "Private opportunity network"], guaranteeIntro: "Two 3 month pushes across two transfer windows.",
  guarantee: [TWO_WINDOW, DECLINE],
  plan: { kind: "split", lines: [{ amount: "€850.00", when: "now" }, { amount: "€850.00", when: "due 28 days after we receive your first payment" }], payInFull: { amount: "€1,600.00", save: "€100.00" } },
  pay: { currency: "EUR", amount: "€850.00", bank: FAKE_EUR }, termsUrl: "https://portal.example/terms",
  heldUntil: "17/11/2026, 18:00 your time",
  caseStudy: { name: "Robert", text: "Canada to the top division in New Zealand.", url: "https://futxperform.com/stories/robert", sameRoute: true },
};
/** A #152 payload (rollout): the old keys, no plan, no bank details. */
const LEGACY = {
  issuedOn: "November 13, 2026", reference: "FXP-867JRS", headlineName: "DANIEL", strategyCallOn: "Friday, November 13, 2026", packageLabel: "Two Window Pathway", windows: "Summer 2027",
  goal: "Goal.", playingLevel: "Semi pro lower", playingLevelDetail: "", targetLevel: "Target.", firstMove: "Move.", pathway: "Why.", included: [], guaranteeIntro: "",
  fullPrice: "€2,500.00", splitPrice: "€1,250.00 + €1,250.00", splitCaption: "€1,250.00 due 28 days after we receive your first payment", selected: "split", splitIsQuote: false,
  amountNow: "€1,250.00", amountNowNote: "(first of two payments)", secondPayment: "€1,250.00 due 28 days after we receive your first payment", heldUntil: "Tuesday, November 17, 2026, 18:00 your time", caseStudy: null,
};
const textOf = async (values: LetterValues) => { const { drawn, pages } = await composeLetter(values); return letterPageTexts(drawn, pages).join("\n"); };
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
  for (const body of [{ ...SAMPLE, extra: 1 }, { ...SAMPLE, goal: "" }, { ...SAMPLE, goal: "a\nb" }, { ...SAMPLE, plan: { ...SAMPLE.plan, kind: "both" } }, { ...SAMPLE, pay: { ...SAMPLE.pay, bank: { ...SAMPLE.pay!.bank, accountNumber: "" } } }, { ...SAMPLE, caseStudy: { ...SAMPLE.caseStudy, url: "http://x.example" } }, "not json"]) {
    const response = await quietly(() => call(body));
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "Invalid request." });
  }
  assert.equal((await quietly(() => call(SAMPLE, { type: "text/plain" }))).status, 400);
  assert.equal((await quietly(() => call(null, { method: "GET" }))).status, 405);
  assert.equal((await quietly(() => call(null, { path: "/other" }))).status, 404);
});

test("validation: optional fields may be empty, the case study may be null, the link must be https; the #152 payload still renders (rollout)", async () => {
  assert.equal(parseLetterValues({ ...SAMPLE, playingLevelDetail: " ", caseStudy: null }).caseStudy, null);
  assert.throws(() => parseLetterValues({ ...SAMPLE, caseStudy: { ...SAMPLE.caseStudy, url: "javascript:alert(1)" } }), ValidationError);
  assert.throws(() => parseLetterValues({ ...SAMPLE, included: "x" }), ValidationError);
  assert.throws(() => parseLetterValues({ ...SAMPLE, plan: { kind: "custom", lines: SAMPLE.plan.lines, payInFull: { amount: "€1,600.00" } } }), ValidationError, "a custom plan has no pay-in-full line");
  const legacy = parseLetterValues(LEGACY);
  assert.deepEqual(legacy.plan, { kind: "split", lines: [{ amount: "€1,250.00", when: "now" }, { amount: "€1,250.00", when: "due 28 days after we receive your first payment" }], payInFull: { amount: "€2,500.00" } });
  assert.equal(legacy.pay, null);
  const text = await textOf(legacy);
  assert.ok(text.includes("See your payment details in the portal") && !/IBAN/.test(text));
  assert.equal((await quietly(() => call(LEGACY))).status, 200);
});

test("issue #173 payload (#152 shape, empty first move) is still accepted and draws no first move row", async () => {
  const values = parseLetterValues({ ...LEGACY, firstMove: "" });
  const text = await textOf(values);
  assert.ok(!/first move/i.test(text));
});

test("the letter: letterhead, headline, every personalised row, no target or first move, the bank details for the offer currency, terms small print and a clickable case study link", async () => {
  const { drawn, pages } = await composeLetter(SAMPLE);
  const text = letterPageTexts(drawn, pages).join("\n");
  for (const part of ["FUTXPERFORM", "FUTXPERFORM LTD", "Acceptance Letter", "13/11/2026", "FXP-867JRS", "Daniel, you've been accepted.", "1. YOUR GOAL", "Two Window Pathway", "(US college, NCAA Division II)",
    "Example Bank EU", "XX00 TEST 0000 0000 0000 00", "TESTXX00", "€850.00 (first of two payments)", "Paying confirms you accept the FUTXPERFORM Terms of Service", "17/11/2026, 18:00 your time", "Robert:", "Same route, same plan.", "Watch the story", "Jaden Gasking"])
    assert.ok(text.includes(part), part);
  assert.ok(!/first move|target for|SELECTED|price book|player report|Amounts are in euros/i.test(text));
  assert.ok(drawn.some(item => item.url === "https://futxperform.com/stories/robert"));
  assert.ok(drawn.some(item => item.url === "https://portal.example/terms"));
  const bytes = new TextDecoder("latin1").decode(await renderLetterPdf(SAMPLE));
  assert.match(bytes, /\/Subtype \/Link/);
  assert.match(bytes, /\/URI \(https:\/\/futxperform\.com\/stories\/robert\)/);
  assert.match(bytes, /\/Subtype \/Image/, "the letterhead logo");
});

test("investment shows only the chosen plan: full price only; split amounts with 'Or pay in full' and the saving; custom lines without a pay-in-full line", async () => {
  const full = await textOf({ ...SAMPLE, plan: { kind: "full", lines: [{ amount: "€1,600.00", when: "" }] }, pay: { ...SAMPLE.pay!, amount: "€1,600.00" } });
  assert.ok(full.includes("Full payment") && full.includes("€1,600.00"));
  assert.ok(!/Split payment|Or pay in full|€850\.00|first of two/.test(full));
  const split = await textOf(SAMPLE);
  assert.ok(split.includes("€850.00 now") && split.includes("€850.00 due 28 days after we receive your first payment"));
  assert.ok(split.includes("Or pay in full: €1,600.00 , save €100.00") || split.includes("Or pay in full: €1,600.00, save €100.00"), split);
  const noSaving = await textOf({ ...SAMPLE, plan: { ...SAMPLE.plan, payInFull: { amount: "€1,700.00" } } });
  assert.ok(noSaving.includes("Or pay in full: €1,700.00") && !noSaving.includes("save"));
  const custom = await textOf({ ...SAMPLE, plan: { kind: "custom", lines: [{ amount: "€600.00", when: "now" }, { amount: "€500.00", when: "by 15/12/2026" }, { amount: "€500.00", when: "by 15/01/2027" }] } });
  assert.ok(custom.includes("Your payment plan") && custom.includes("€500.00 by 15/12/2026") && custom.includes("€500.00 by 15/01/2027") && custom.includes("(payment 1 of 3)"));
  assert.ok(!custom.includes("Or pay in full"));
});

test("how to pay: the bank block is the one sent for the offer currency", async () => {
  const gbp = await textOf({ ...SAMPLE, pay: { currency: "GBP", amount: "£730.00", bank: FAKE_GBP } });
  assert.ok(gbp.includes("Example Bank UK") && gbp.includes("00-00-00") && gbp.includes("£730.00"));
  assert.ok(!gbp.includes("Example Bank EU") && !gbp.includes("BANK ADDRESS"), "an empty optional row is left out");
});

test("the guarantee by program, word for word, with the decline line", async () => {
  const two = await textOf(SAMPLE);
  assert.ok(two.includes(`Your guarantee: ${TWO_WINDOW}`) && two.includes(DECLINE));
  const one = await textOf({ ...SAMPLE, packageLabel: "One Window Pathway", guarantee: [ONE_WINDOW, DECLINE] });
  assert.ok(one.includes(`Your guarantee: ${ONE_WINDOW}`) && one.includes(DECLINE) && !one.includes(TWO_WINDOW));
});

test("fallbacks: no detail means no brackets, no story means no block, no 'Same route' sentence when the match is partial", async () => {
  const plain = await textOf({ ...SAMPLE, playingLevelDetail: "", caseStudy: null });
  assert.ok(!plain.includes("Semi pro lower (") && !plain.includes("A PLAYER IN YOUR POSITION") && !plain.includes("Watch the story"));
  const partial = await composeLetter({ ...SAMPLE, caseStudy: { ...SAMPLE.caseStudy!, sameRoute: false } });
  assert.ok(!letterPageTexts(partial.drawn, partial.pages).join(" ").includes("Same route"));
});

test("Unicode: accents and the euro sign draw as they are; other letters lose their accent, never fail", async () => {
  const { drawn, pages } = await composeLetter({ ...SAMPLE, headlineName: "José", goal: "Jugar en Łódź y Bucureşti, ganar €", caseStudy: { ...SAMPLE.caseStudy!, name: "Zoë" } });
  const text = letterPageTexts(drawn, pages).join(" ");
  assert.ok(text.includes("José") && text.includes("Zoë") && text.includes("€"));
  assert.ok(text.includes("Lódz") && text.includes("Bucuresti"));
});

test("every free-text field at its max length renders and paginates (page numbers stay right)", async () => {
  const long = (n: number) => `${"Long words that wrap across the line ".repeat(20)}`.slice(0, n).trim().padEnd(n, "x");
  const values = { ...SAMPLE, goal: long(200), playingLevel: long(200), playingLevelDetail: long(200), pathway: long(400), windows: long(200) };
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

/** Issue #200: the Addendum A5 opening, word for word. */
export const A5_OPENING = "You want to play senior men's football for the first time, so you can get regular men's minutes and build the stats and CV for your next move. You've been training more than playing, and you don't have a video yet that shows what you can do. Both are fixable, and they're where we start: we build your highlight video and FXP CV first, then we target clubs where you'd realistically get minutes.";
test("issue #200: the optional opening replaces the quoted goal under Your goal; an old payload without it keeps the quote; no struggle label prints", async () => {
  const response = await quietly(() => call({ ...SAMPLE, opening: A5_OPENING }));
  assert.equal(response.status, 200);
  assert.equal((await quietly(() => call({ ...SAMPLE, opening: "x".repeat(1201) }))).status, 400);
  assert.equal(parseLetterValues({ ...SAMPLE, opening: A5_OPENING }).opening, A5_OPENING);
  assert.equal(parseLetterValues(SAMPLE).opening, undefined);
  const text = (await textOf({ ...SAMPLE, opening: A5_OPENING })).replace(/\s+/g, " ");
  assert.ok(text.includes(A5_OPENING), "the A5 paragraph");
  assert.ok(!text.includes(SAMPLE.goal), "the quoted goal is replaced");
  assert.ok(text.includes("1. YOUR GOAL") && /where you are now/i.test(text), "the heading and the level box stay");
  for (const label of ["No game time", "No CV or video"]) assert.ok(!text.includes(label), label);
  const old = (await textOf(SAMPLE)).replace(/\s+/g, " ");
  assert.ok(old.includes(`“${SAMPLE.goal}”`));
});
