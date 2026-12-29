import assert from "node:assert/strict";
import test from "node:test";
import { PDFPage } from "pdf-lib";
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

test("the letter: letterhead, headline, every personalised row, no target or first move, the bank details for the offer currency, terms small print; no case study block (#224)", async () => {
  const { drawn, pages } = await composeLetter(SAMPLE);
  const text = letterPageTexts(drawn, pages).join("\n");
  for (const part of ["FUTXPERFORM", "FUTXPERFORM LTD", "Acceptance Letter", "13/11/2026", "FXP-867JRS", "Daniel, you've been accepted.", "1. WHERE YOU ARE NOW", "Two Window Pathway", "(US college, NCAA Division II)",
    "Example Bank EU", "XX00 TEST 0000 0000 0000 00", "TESTXX00", "€850.00 (first of two payments)", "Paying confirms you accept the FUTXPERFORM Terms of Service", "17/11/2026, 18:00 your time", "Jaden Gasking"])
    assert.ok(text.includes(part), part);
  assert.ok(!/first move|target for|SELECTED|price book|player report|Amounts are in euros|Robert:|Watch the story/i.test(text));
  assert.ok(!drawn.some(item => item.url === "https://futxperform.com/stories/robert"));
  assert.ok(drawn.some(item => item.url === "https://portal.example/terms"));
  const bytes = new TextDecoder("latin1").decode(await renderLetterPdf(SAMPLE));
  assert.match(bytes, /\/Subtype \/Link/);
  assert.match(bytes, /\/URI \(https:\/\/portal\.example\/terms\)/);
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
  const { drawn, pages } = await composeLetter({ ...SAMPLE, headlineName: "José", goal: "Jugar en Łódź y Bucureşti, ganar €", playingLevelDetail: "Zoë" });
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
export const A5_OPENING = "You want to play senior men's football for the first time, so you can get regular men's minutes and build the stats and CV for your next move. You've been training more than playing, and you don't have a video yet that shows what you can do. Both are fixable, and they're where we start."; // Issue #361: the opening names the problems only.
test("issue #200: the optional opening replaces the quoted goal under Where you are now; an old payload without it keeps the quote; no struggle label prints", async () => {
  const response = await quietly(() => call({ ...SAMPLE, opening: A5_OPENING }));
  assert.equal(response.status, 200);
  assert.equal((await quietly(() => call({ ...SAMPLE, opening: "x".repeat(1201) }))).status, 400);
  assert.equal(parseLetterValues({ ...SAMPLE, opening: A5_OPENING }).opening, A5_OPENING);
  assert.equal(parseLetterValues(SAMPLE).opening, undefined);
  const text = (await textOf({ ...SAMPLE, opening: A5_OPENING })).replace(/\s+/g, " ");
  assert.ok(text.includes(A5_OPENING), "the A5 paragraph");
  assert.ok(!text.includes(SAMPLE.goal), "the quoted goal is replaced");
  assert.ok(text.includes("1. WHERE YOU ARE NOW") && text.includes("Your current level"), "the heading and the level box stay");
  for (const label of ["No game time", "No CV or video"]) assert.ok(!text.includes(label), label);
  const old = (await textOf(SAMPLE)).replace(/\s+/g, " ");
  assert.ok(old.includes(`“${SAMPLE.goal}”`));
});

/* Issue #224: sections 1 to 6 of the pack. The values as the portal words them (apps/portal/src/lib/letter-sections.ts). */
const STEPS = [
  { label: "Now", level: "COLLEGE OR ACADEMY", why: "No men's minutes on your CV yet" },
  { label: "Window 1 · Early 2027 (Jan to Mar)", level: "SEMI PRO", why: "Clubs higher up sign players with men's minutes and stats. This window gets you them." },
  { label: "Window 2", level: "LOW PRO", why: "A full season of minutes, stats and footage makes you a proven player, not a prospect.", target: "Your next target: Low pro. This is what we'll be working towards with you." },
];
const SECTIONS = {
  opening: "You want to play senior men's football for the first time, so you can get regular men's minutes.",
  struggleRows: [
    { found: "No men's minutes on your CV yet", fix: "We target clubs that give young players first team minutes, so your next season builds real numbers." },
    { found: "Your current clips do not show your full level", fix: "We rebuild your highlight video around your best actions, edited and labelled the way scouts watch them." },
    { found: "No direct contacts with clubs abroad", fix: "Your profile goes to clubs and scouts across our network, with curated shortlists for your level." },
  ],
  focus: ["Based on your level, position and passport, we will start with Scandinavia and Central Europe.", "As a non EU passport holder, some leagues limit foreign players."],
  included: ["Your FUTXPERFORM CV and an edited highlight video"], includedTwoWindow: ["A direct WhatsApp line to your team manager"], guaranteeIntro: "", guarantee: [],
  guaranteeSection: { rows: [{ label: "One Window", text: "you receive an opportunity within 3 months." }, { label: "Two Window", text: "you receive an opportunity in each window." }], note: "An opportunity means a trial or a contract opportunity." },
};
export const FULL: LetterValues = {
  ...SAMPLE, ...SECTIONS,
  pathwaySection: {
    version: "full", headline: "DANIEL, THIS IS YOUR PATHWAY.", intro: "Window 1 gets you in. Window 2 builds on it.", steps: STEPS,
    coverage: [{ label: "One Window", text: "window 1" }, { label: "Two Window", text: "Windows 1 and 2, with a guaranteed opportunity in each" }],
    cards: [{ label: "One Window", price: "€1,600", anchor: "", keep: "", note: "Everything you need for window 1, with a guaranteed opportunity." },
      { label: "Two Window", price: "€2,500", anchor: "€3,200", keep: "You save €700", note: "Both windows for €1,250 each. Only €900 more than One Window, when chosen before you pay." }],
    extras: [], quote: "“Window 1 gets you in the door.”", quoteBy: "Jay · Founder, FUTXPERFORM",
  },
};
export const TWO_ONLY: LetterValues = {
  ...FULL, guaranteeSection: { rows: [SECTIONS.guaranteeSection.rows[1]], note: SECTIONS.guaranteeSection.note },
  pathwaySection: {
    version: "two_only", headline: "DANIEL, BOTH WINDOWS ARE LOCKED IN.", intro: "Window 1 gets you in. Window 2 builds on it.", steps: STEPS,
    coverage: [{ label: "Your Two Window pathway", text: "a guaranteed opportunity in each window" }],
    cards: [{ label: "Your investment", price: "€2,500", anchor: "€3,200", keep: "You save €700", note: "€1,250 a window" }],
    extras: ["CV and highlights refreshed between windows"], quote: "“You have chosen the full pathway.”", quoteBy: "Jay · Founder, FUTXPERFORM",
  },
};
const pageOf = (drawn: readonly { page: number; text: string }[], text: string) => drawn.find(item => item.text.includes(text))?.page;

test("issue #224: Full and Two Window only render sections 1 to 6 in order; the staircase, cards and quote stay on one page; no 'move' in the pathway copy", async () => {
  for (const values of [FULL, TWO_ONLY]) {
    const parsed = parseLetterValues(JSON.parse(JSON.stringify(values)));
    assert.deepEqual(parsed.pathwaySection, values.pathwaySection);
    const { drawn, pages } = await composeLetter(parsed);
    const text = letterPageTexts(drawn, pages).join("\n").replace(/\s+/g, " ");
    const order = ["1. WHERE YOU ARE NOW", "2. WHAT IS HOLDING YOU BACK, AND HOW WE FIX IT", "3. YOUR PATHWAY", "4. WHERE WE WILL FOCUS", "5. WHAT IS INCLUDED", "6. OUR GUARANTEE", "7. YOUR INVESTMENT"];
    order.reduce((at, part) => { const next = text.indexOf(part); assert.ok(next > at, part); return next; }, -1);
    assert.ok(!text.includes("Your current level") && !text.includes(`WHY THE`), "the Now step replaces the level box; no Why the package section");
    const page = pageOf(drawn, "COLLEGE OR ACADEMY");
    const p = values.pathwaySection!;
    for (const part of ["SEMI", "LOW", p.coverage[p.coverage.length - 1].label.toUpperCase().split(" ")[0], "€2,500", "Jay"]) assert.equal(pageOf(drawn.filter(item => item.page >= page!), part), page, part);
    assert.ok(!/\bmoves?\b/i.test(letterPageTexts(drawn, pages).join(" ").replace(SAMPLE.goal, "")), "window, never move");
    assert.ok(pages <= 4, `pages ${pages}`);
  }
  const full = (await textOf(FULL)).replace(/\s+/g, " "), two = (await textOf(TWO_ONLY)).replace(/\s+/g, " ");
  for (const part of ["DANIEL, THIS IS YOUR PATHWAY.", "ONE WINDOW", "window 1", "€1,600", "YOU SAVE €700", "€3,200", "Both windows for €1,250 each. Only €900 more than One Window", "5.1 Every pathway", "5.2 Added with Two Window", "One Window: you receive", "Two Window: you receive"])
    assert.ok(full.includes(part), part);
  for (const part of ["DANIEL, BOTH WINDOWS ARE LOCKED IN.", "YOUR TWO WINDOW PATHWAY", "YOUR INVESTMENT", "€1,250 a window", "CV and highlights refreshed between windows", "Two Window: you receive"]) assert.ok(two.includes(part), part);
  assert.ok(!two.includes("ONE WINDOW") && !two.includes("One Window: you receive") && !two.includes("Only €900"), "no One Window card or guarantee on Two Window only");
});

test("issue #789: window 2 prints its target sentence above its why line; without a level the step and the why line stay; a letter frozen before still renders", async () => {
  const withStep = (step: object): LetterValues => ({ ...FULL, pathwaySection: { ...FULL.pathwaySection!, steps: [STEPS[0], STEPS[1], step as typeof STEPS[2]] } });
  const flat = async (values: LetterValues) => (await textOf(parseLetterValues(JSON.parse(JSON.stringify(values))))).replace(/\s+/g, " ");
  const { target, ...noTarget } = STEPS[2];
  for (const values of [FULL, TWO_ONLY]) {
    const text = await flat(values);
    assert.ok(text.includes("WINDOW 2 LOW PRO") && text.includes(`${target} ${STEPS[2].why}`), "the sentence, then the why line");
  }
  const none = await flat(withStep({ ...noTarget, level: "" }));
  assert.ok(none.includes("WINDOW 2") && none.includes(STEPS[2].why) && !none.includes("LOW PRO") && !none.includes("next target"));
  const old = await flat(withStep({ ...noTarget, label: "Window 2 · 6 months later" }));
  assert.ok(old.includes("WINDOW 2 · 6 MONTHS LATER LOW PRO") && old.includes(STEPS[2].why), "frozen snapshots are not rewritten");
  const steps = (index: number) => STEPS.map((step, at) => (at === index ? { ...step, level: "" } : step));
  for (const index of [0, 1]) assert.throws(() => parseLetterValues({ ...FULL, pathwaySection: { ...FULL.pathwaySection, steps: steps(index) } }), ValidationError, "only window 2 may have no level");
});

/** What pdf-lib is told to draw while `work` runs: every filled box and every piece of text with its place. */
async function placed(work: () => Promise<unknown>) {
  const { drawText, drawRectangle } = PDFPage.prototype, texts: { page: PDFPage; text: string; x: number; y: number; right: number }[] = [], boxes: { page: PDFPage; x: number; y: number; width: number; height: number }[] = [];
  PDFPage.prototype.drawText = function (text, options) { texts.push({ page: this, text, x: options!.x!, y: options!.y!, right: options!.x! + options!.font!.widthOfTextAtSize(text, options!.size!) }); return drawText.call(this, text, options); };
  PDFPage.prototype.drawRectangle = function (options) { boxes.push({ page: this, x: options!.x!, y: options!.y!, width: options!.width!, height: options!.height! }); return drawRectangle.call(this, options); };
  try { await work(); } finally { Object.assign(PDFPage.prototype, { drawText, drawRectangle }); }
  return { texts, boxes };
}
test("issue #816: every word of the staircase stays inside its box, with room under it, for the longest levels; a one-line level keeps the box heights of a letter sent before", async () => {
  const staircase = async (values: LetterValues, levels: string[]) => {
    const steps = STEPS.map((step, index) => ({ ...step, level: levels[index] })), { texts, boxes } = await placed(() => composeLetter(parseLetterValues({ ...values, pathwaySection: { ...values.pathwaySection!, steps } })));
    // The staircase: three boxes side by side on one base line.
    const first = boxes.findIndex((box, index) => boxes[index + 2]?.y === box.y && Math.abs(boxes[index + 1].x - box.x - box.width) < 0.01);
    const stairs = boxes.slice(first, first + 3), base = stairs[0].y;
    stairs.forEach((box, index) => {
      const words = levels[index].split(" ").filter(Boolean), drawn = texts.filter(item => item.page === box.page && item.x >= box.x && item.x < box.x + box.width && item.y < box.y + box.height && words.includes(item.text));
      assert.equal(drawn.length, words.length, `${levels[index]}: every word`);
      for (const item of drawn) assert.ok(item.y >= box.y + 6 && item.right <= box.x + box.width, `${item.text} in ${levels[index]}`);
      assert.equal(box.y, base);
    });
    return stairs.map(box => Math.round(box.height));
  };
  for (const values of [FULL, TWO_ONLY]) {
    assert.deepEqual((await staircase(values, ["COLLEGE OR ACADEMY", "SEMI PRO", "ENTRY PRO"])).slice(0, 2), [46, 96]);
    await staircase(values, ["AMATEUR, NO MEN'S MINUTES", "AMATEUR MEN'S FOOTBALL", "TARGET: ENTRY SEMI PRO"]);
    const tall = await staircase(values, [`${"COLLEGE FOOTBALL ".repeat(11)}USA`, "AMATEUR MEN'S FOOTBALL", "TARGET: HIGH SEMI PRO"]);
    assert.ok(tall[0] <= tall[1] && tall[1] < tall[2], `the steps still climb: ${tall}`);
  }
});

test("issue #224: section 2 draws at most 3 rows in the order sent; section 2 and 4 are left out without data; an old payload keeps the #200 layout", async () => {
  assert.throws(() => parseLetterValues({ ...FULL, struggleRows: [...SECTIONS.struggleRows, SECTIONS.struggleRows[0]] }), ValidationError);
  const text = (await textOf(FULL)).replace(/\s+/g, " ");
  const at = SECTIONS.struggleRows.map(row => text.indexOf(row.found));
  assert.ok(at.every((index, i) => index > 0 && (i === 0 || index > at[i - 1])), "rows in order");
  assert.ok(text.includes("WHAT WE FOUND") && text.includes("WHAT WE DO ABOUT IT"));
  const bare = (await textOf({ ...FULL, struggleRows: [], focus: [] })).replace(/\s+/g, " ");
  assert.ok(!bare.includes("HOLDING YOU BACK") && !bare.includes("WHERE WE WILL FOCUS") && bare.includes("2. YOUR PATHWAY"));
  const old = (await textOf(parseLetterValues(SAMPLE))).replace(/\s+/g, " ");
  assert.ok(old.includes("Your current level") && old.includes("2. YOUR PATHWAY") && old.includes(SAMPLE.pathway) && old.includes(`Your guarantee: ${TWO_WINDOW}`), "an old payload still renders");
});

test("issue #224: the validator checks the new keys: unknown sub-keys, wrong version, a Two Window only letter with two cards, too long", () => {
  const bad = (pathwaySection: unknown) => assert.throws(() => parseLetterValues({ ...FULL, pathwaySection }), ValidationError);
  bad({ ...FULL.pathwaySection, extra: 1 });
  bad({ ...FULL.pathwaySection, version: "both" });
  bad({ ...TWO_ONLY.pathwaySection, cards: FULL.pathwaySection!.cards });
  bad({ ...FULL.pathwaySection, steps: STEPS.slice(0, 2) });
  bad({ ...FULL.pathwaySection, headline: "x".repeat(161) });
  bad({ ...FULL.pathwaySection, cards: [{ ...FULL.pathwaySection!.cards[0], note: "a\nb" }] });
  assert.throws(() => parseLetterValues({ ...FULL, guaranteeSection: { rows: [], note: "" } }), ValidationError);
  assert.throws(() => parseLetterValues({ ...FULL, focus: ["a", "b", "c"] }), ValidationError);
  assert.equal(parseLetterValues({ ...FULL, struggleRows: [] }).struggleRows, undefined);
});

/* Issue #225: the title block, the player table, the opening lines, sections 7 and 8, the footer line; and no heading alone at the foot of a page. */
export const PACK: LetterValues = {
  ...FULL, reference: "FXP-0427",
  header: { letterRef: "FXP-ACC-2026-0007", fullName: "Daniel Example", closerName: "Cara Closer", closerFirstName: "Cara" },
  player: { player: "Daniel Example, 20", position: "Striker, Right Winger", email: "daniel@example.test", whatsapp: "+44 7700 900000", basedIn: "United Kingdom", passports: "Portugal, EU" },
  parentName: "Pat Parent",
  pay: { currency: "USD", amount: "USD 1,470.00", bank: { ...FAKE_GBP, bankName: "Example Bank US" } },
  payment: { pathway: "Two Window Pathway", investment: "€2,500.00", youPay: "USD 2,935.00", rateOn: "13/11/2026", planLine: "Split, USD 1,470.00 by 17/11/2026 then USD 1,465.00 due 28 days after we receive your first payment.",
    planNote: "Your first payment covers your CV, profile and highlight video. Once your CV and highlight video are approved, we start presenting you to clubs." },
  nextSteps: { window: "January 2027", heldUntil: "Friday 27 November 2026", reopen: "If your date passes, your onboarding locks. You can request to reopen it once, which holds the same price until 23:59 the next day in your time zone." },
  agreementUrl: "https://portal.example/player/agreement",
};

test("issue #225: company block, title block, player table, Dear and parent lines, sections 7 and 8, links, footer; the quote prints once; an old payload keeps its blocks", async () => {
  const parsed = parseLetterValues(JSON.parse(JSON.stringify(PACK)));
  assert.deepEqual([parsed.header, parsed.player, parsed.payment, parsed.nextSteps, parsed.parentName, parsed.agreementUrl], [PACK.header, PACK.player, PACK.payment, PACK.nextSteps, PACK.parentName, PACK.agreementUrl]);
  const { drawn, pages } = await composeLetter(parsed);
  const flat = (value: string) => value.replace(/\s+/g, " ").replace(/ ([.,])/g, "$1");
  const text = flat(letterPageTexts(drawn, pages).join("\n")), page1 = flat(letterPageTexts(drawn, pages)[0]);
  for (const part of ["FUTXPERFORM LTD", "20 Dimou Irodotou, Kato Platres", "4815 Limassol, Cyprus", "Company No. HE 496549", "VAT No. CY60385486U", "futxperform.com", "LETTER OF ACCEPTANCE",
    "Prepared for Daniel Example following your strategy call on 13/11/2026.", "Reference: FXP-ACC-2026-0007", "Date: 13/11/2026", "Your FXP contact: Cara Closer",
    "Player Daniel Example, 20", "Position Striker, Right Winger", "WhatsApp +44 7700 900000", "Based in United Kingdom", "Passport(s) Portugal, EU", "Dear Daniel,", "After your call with Cara, you have been accepted",
    "This letter is also for Pat Parent, who joined the call"]) assert.ok(page1.includes(part), part);
  const order = ["6. OUR GUARANTEE", "7. YOUR INVESTMENT AND PAYMENT", "Pathway Two Window Pathway", "Investment €2,500.00", "You pay USD 2,935.00 converted from EUR at the live rate via Airwallex on 13/11/2026",
    "Payment plan Split, USD 1,470.00 by 17/11/2026", "Once your CV and highlight video are approved, we start presenting you to clubs.", "7.1 Bank details for your payment in USD", "Example Bank US", "Payment reference FXP-0427 please use this",
    "Payment is by bank transfer. Upload your proof of payment in your portal or send it to onboarding@futxperform.com", "Player Agreement and Terms of Service. This letter is part of your Player Agreement.",
    "8. YOUR PLACE AND NEXT STEPS", "Your place for the January 2027 window is held until Friday 27 November 2026.", "1 Secure your place", "4 Go live", "request to reopen it once", "Welcome to FUTXPERFORM.",
    "Jaden Gasking Founder and Director, FUTXPERFORM LTD"];
  order.reduce((at, part) => { const next = text.indexOf(part, at); assert.ok(next >= at, part); return next; }, 0);
  assert.deepEqual(drawn.filter(item => item.url).map(item => [item.text, item.url]), [["Player", PACK.agreementUrl], ["Agreement", PACK.agreementUrl], ["Terms", PACK.termsUrl], ["of", PACK.termsUrl], ["Service", PACK.termsUrl]]);
  assert.equal(text.split(PACK.pathwaySection!.quote).length - 1, 1, "the quote prints once, in section 3");
  assert.ok(!text.includes("Next steps") && !text.includes("Or pay in full") && !text.includes("you've been accepted"), "no #178 blocks on a new payload");
  for (const page of letterPageTexts(drawn, pages)) assert.ok(page.includes("FUTXPERFORM LTD | 20 Dimou Irodotou, Kato Platres, 4815 Limassol, Cyprus | No. HE 496549 | VAT CY60385486U | onboarding@futxperform.com Page"), "the footer line on every page");
  const eur = (await textOf({ ...PACK, parentName: undefined, pay: { currency: "EUR", amount: "€1,250.00", bank: FAKE_EUR }, payment: { ...PACK.payment!, youPay: "", rateOn: "", planLine: "Paid in full by 17/11/2026", planNote: "" } })).replace(/\s+/g, " ");
  assert.ok(eur.includes("7.1 Bank details for your payment in EUR") && eur.includes("Paid in full by 17/11/2026") && !eur.includes("You pay") && !eur.includes("Airwallex") && !eur.includes("also for"), "EUR: no converted line, no parent line");
  assert.throws(() => parseLetterValues({ ...PACK, payment: { ...PACK.payment, rateOn: "" } }), ValidationError, "a converted amount needs its rate date");
  assert.throws(() => parseLetterValues({ ...PACK, header: { ...PACK.header, letterRef: "FXP-0427" } }), ValidationError);
  assert.throws(() => parseLetterValues({ ...PACK, player: { ...PACK.player, extra: "x" } }), ValidationError);
  assert.throws(() => parseLetterValues({ ...PACK, agreementUrl: "http://portal.example/player/agreement" }), ValidationError);
  const old = (await textOf(parseLetterValues(SAMPLE))).replace(/\s+/g, " ");
  assert.ok(old.includes("Daniel, you've been accepted.") && old.includes("HOW TO PAY") && old.includes("Ref FXP-867JRS") && old.includes("Company No. HE 496549"), "an old payload: the #178 blocks on the new letterhead");
});

test("issue #337, PR D: an updated letter keeps its number with a version mark, drawn in the title block", async () => {
  const marked = parseLetterValues(JSON.parse(JSON.stringify({ ...PACK, header: { ...PACK.header, letterRef: "FXP-ACC-2026-0007-V2" } })));
  assert.equal(marked.header?.letterRef, "FXP-ACC-2026-0007-V2");
  const { drawn, pages } = await composeLetter(marked);
  const text = letterPageTexts(drawn, pages).join("\n").replace(/\s+/g, " ").replace(/ ([.,])/g, "$1");
  assert.ok(text.includes("Reference: FXP-ACC-2026-0007-V2"), "the mark in the title block");
  for (const good of ["FXP-ACC-2026-0007", "FXP-ACC-2026-0007-V9", "FXP-ACC-2026-0007-V10", "FXP-ACC-2026-0007-V100", "FXP-ACC-2026-0007-V999"]) assert.equal(parseLetterValues({ ...PACK, header: { ...PACK.header, letterRef: good } }).header?.letterRef, good, good);
  for (const bad of ["FXP-ACC-2026-0007-V", "FXP-ACC-2026-0007-v2", "FXP-ACC-2026-0007-V2x", "FXP-ACC-2026-0007-V1234", "FXP-ACC-2026-0007-V0", "FXP-ACC-2026-0007-V1", "FXP-ACC-2026-0007-V01", "FXP-ACC-2026-0007-V02", "FXP-ACC-2026-0007-V010"]) assert.throws(() => parseLetterValues({ ...PACK, header: { ...PACK.header, letterRef: bad } }), ValidationError, bad);
});

test("issue #225: no section heading or subheading is left alone at the foot of a page, wherever the page breaks fall", async () => {
  const heading = /^(\d+\. [A-Z]|\d+\.\d )/;
  for (let words = 0; words <= 180; words += 6) {
    const opening = `${"Word ".repeat(words)}end.`.slice(0, 1200);
    for (const values of [{ ...PACK, opening }, { ...FULL, opening }]) {
      const { drawn } = await composeLetter(values);
      drawn.forEach((item, index) => {
        if (!heading.test(item.text)) return;
        const next = drawn.slice(index + 1).find(other => !heading.test(other.text) && !other.text.startsWith("FUTXPERFORM LTD |"));
        assert.equal(next?.page, item.page, `"${item.text}" (opening of ${words} words) is on the page of what follows it`);
      });
    }
  }
});

test("issue #334: countries already tried prints one line under the player table, the closer's answer under \"Your question from the call\"; blank or missing prints neither", async () => {
  const sent = { ...PACK, countriesTried: "Spain, Portugal (trials in 2025)", callAnswer: "Yes: we start with the clubs that watched your 2025 trials, then widen to the Nordic leagues." };
  const parsed = parseLetterValues(JSON.parse(JSON.stringify(sent)));
  assert.equal(parsed.countriesTried, sent.countriesTried);
  assert.equal(parsed.callAnswer, sent.callAnswer);
  const { drawn, pages } = await composeLetter(parsed);
  const page1 = letterPageTexts(drawn, pages)[0].replace(/\s+/g, " "), text = letterPageTexts(drawn, pages).join(" ").replace(/\s+/g, " ");
  const order = ["Passport(s) Portugal, EU", "Countries you've already tried: Spain, Portugal (trials in 2025)", "Dear Daniel,"];
  order.reduce((at, part) => { const next = page1.indexOf(part, at); assert.ok(next >= at, part); return next; }, 0);
  const section = ["1. WHERE YOU ARE NOW", "Your question from the call", "we start with the clubs that watched your 2025 trials", "2. "];
  section.reduce((at, part) => { const next = text.indexOf(part, at); assert.ok(next >= at, part); return next; }, 0);
  for (const blank of [{ ...PACK }, { ...PACK, countriesTried: "  ", callAnswer: "" }]) {
    const plain = await textOf(parseLetterValues(JSON.parse(JSON.stringify(blank))));
    assert.ok(!plain.includes("already tried") && !plain.includes("Your question from the call"), "blank or missing: neither line");
  }
  // An older layout (no player table) keeps the countries line in section 1.
  const old = (await textOf(parseLetterValues({ ...SAMPLE, countriesTried: "Italy" }))).replace(/\s+/g, " ");
  assert.ok(old.includes("Countries you've already tried: Italy"));
  assert.throws(() => parseLetterValues({ ...PACK, countriesTried: "x".repeat(201) }), ValidationError);
  assert.throws(() => parseLetterValues({ ...PACK, callAnswer: "x".repeat(301) }), ValidationError);
  assert.throws(() => parseLetterValues({ ...PACK, callAnswer: "two\nlines" }), ValidationError);
  assert.throws(() => parseLetterValues({ ...PACK, callQuestion: "Never sent" }), ValidationError, "the player's question is never part of the letter");
});

/* Issue #428 (0.8.0): the EUR SWIFT account's intermediary bank rows and the "Paying from elsewhere?" line; a payload without them draws and validates as before. */
const FAKE_SWIFT = { accountName: "Example Payee Ltd", bankName: "Example Receiving Bank", accountNumber: "XX00 TEST 1111 2222 3333 44", routing: "TESTXXSW", address: "", intermediaryBank: "Example Intermediary SA", intermediaryBic: "TESTXXIM" };
const ELSEWHERE = "Paying from elsewhere? See your portal for other bank details.";

test("issue #428: the intermediary bank rows and the elsewhere line print under the one account, in section 7 and in the #178 How to pay", async () => {
  const swift = { currency: "EUR", amount: "€1,250.00", bank: FAKE_SWIFT, note: ELSEWHERE };
  const parsed = parseLetterValues(JSON.parse(JSON.stringify({ ...PACK, pay: swift })));
  assert.deepEqual(parsed.pay, swift);
  const flat = (values: LetterValues) => textOf(values).then(text => text.replace(/\s+/g, " "));
  const pack = await flat(parsed);
  ["7.1 Bank details for your payment in EUR", "Example Receiving Bank", "Intermediary bank Example Intermediary SA", "Intermediary BIC/SWIFT TESTXXIM", "Payment reference FXP-0427", ELSEWHERE, "Upload your proof of payment"]
    .reduce((at, part) => { const next = pack.indexOf(part, at); assert.ok(next >= at, part); return next; }, 0);
  const old = await flat(parseLetterValues(JSON.parse(JSON.stringify({ ...SAMPLE, pay: swift }))));
  assert.ok(/intermediary bank example intermediary sa/i.test(old) && /intermediary bic\/swift testxxim/i.test(old) && old.includes(ELSEWHERE), old.slice(old.indexOf("HOW TO PAY"), old.indexOf("HOW TO PAY") + 600));
});

test("issue #428: without a second account or intermediary bank the payload and the letter are as before; bad values are refused", async () => {
  const plain = parseLetterValues(JSON.parse(JSON.stringify(SAMPLE)));
  assert.deepEqual(plain.pay, SAMPLE.pay, "no new keys added");
  const empty = parseLetterValues(JSON.parse(JSON.stringify({ ...SAMPLE, pay: { ...SAMPLE.pay, bank: { ...FAKE_EUR, intermediaryBank: "", intermediaryBic: "" }, note: "" } })));
  assert.deepEqual(empty.pay, SAMPLE.pay, "empty intermediary fields and note are left out");
  const text = await textOf(plain);
  assert.ok(!text.includes("Intermediary") && !text.includes("Paying from elsewhere"));
  assert.throws(() => parseLetterValues({ ...SAMPLE, pay: { ...SAMPLE.pay, note: "a\nb" } }), ValidationError);
  assert.throws(() => parseLetterValues({ ...SAMPLE, pay: { ...SAMPLE.pay, note: "x".repeat(201) } }), ValidationError);
  assert.throws(() => parseLetterValues({ ...SAMPLE, pay: { ...SAMPLE.pay, bank: { ...FAKE_EUR, intermediaryIban: "x" } } }), ValidationError);
});
