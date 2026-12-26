import type { LetterBank, LetterGuarantee, LetterHeader, LetterNextSteps, LetterPathway, LetterPay, LetterPayment, LetterPlan, LetterPlayer, LetterStruggleRow, LetterValues } from "./types";
import { ValidationError } from "./validate";

/**
 * Validation of POST /letter (issues #152, #178). Strict like /generate: only the known keys, every value a single-line string within its limit, links https only. The portal
 * checks the closer's text at setup (lower limits); these limits only bound what the Worker draws. Characters the PDF font cannot draw are handled in render-letter.ts.
 * Rollout (issue #178): the #152 payload is still accepted. Its keys (`LEGACY_LIMITS`) are optional; without `plan` they give the plan (full, or split with the full price as
 * the pay-in-full line), with no bank details (the portal line), no guarantee lines and no terms link.
 * Issue #224: the optional section keys (`struggleRows`, `pathwaySection`, `focus`, `includedTwoWindow`, `guaranteeSection`) follow the same rules: known sub-keys only, one line each.
 * Issue #225: so do `header`, `player`, `parentName`, `payment`, `nextSteps` and `agreementUrl` (https, or http on localhost).
 */
export const LETTER_LIMITS = {
  issuedOn: 40, reference: 20, headlineName: 120, strategyCallOn: 60, packageLabel: 80, windows: 200, goal: 200, playingLevel: 200, playingLevelDetail: 200, pathway: 400,
  guaranteeIntro: 600, heldUntil: 120,
} as const;
/** The #152 keys: accepted during the rollout, each optional. */
export const LEGACY_LIMITS = {
  targetLevel: 200, firstMove: 200, fullPrice: 40, splitPrice: 80, splitCaption: 120, amountNow: 40, amountNowNote: 60, secondPayment: 120,
} as const;
const OPTIONAL = new Set<string>(["playingLevelDetail", "guaranteeIntro"]);
/** Issue #200: the optional letter opening (one paragraph). */
export const OPENING_MAX = 1200;
/** Issue #334: the optional pre-call lines, the portal's limits (lib/letter-fields.ts `LETTER_ANSWER_LIMITS`). */
export const ANSWER_LIMITS = { countriesTried: 200, callAnswer: 300 } as const;
const KEYS = new Set<string>([...Object.keys(LETTER_LIMITS), ...Object.keys(LEGACY_LIMITS), ...Object.keys(ANSWER_LIMITS), "opening", "included", "selected", "splitIsQuote", "caseStudy", "guarantee", "plan", "pay", "termsUrl",
  "struggleRows", "pathwaySection", "focus", "includedTwoWindow", "guaranteeSection", "header", "player", "parentName", "payment", "nextSteps", "agreementUrl"]);
const CONTROL = /[\u0000-\u001f\u007f\u2028\u2029]/;
const MAX_INCLUDED = 12, ITEM_MAX = 200, STORY = { name: 80, text: 300, url: 500 } as const;
const MAX_GUARANTEE = 4, GUARANTEE_MAX = 300, MAX_LINES = 12, AMOUNT_MAX = 40, WHEN_MAX = 120, TERMS_URL_MAX = 500;
const BANK_LIMITS: Record<keyof LetterBank, { max: number; optional: boolean }> = {
  accountName: { max: 200, optional: false }, bankName: { max: 200, optional: false }, accountNumber: { max: 100, optional: false }, routing: { max: 100, optional: true }, address: { max: 300, optional: true },
  intermediaryBank: { max: 200, optional: true }, intermediaryBic: { max: 100, optional: true },
};
/** Issue #428: the optional bank keys left out of the values when empty, so a letter without them draws as before. */
const DROP_EMPTY = new Set<string>(["intermediaryBank", "intermediaryBic"]);
/** Issue #428: the "Paying from elsewhere?" line under the bank details. */
export const PAY_NOTE_MAX = 200;
/** A money amount at the start of a #152 second payment line ("€1,250.00 due 28 days after..."). */
const LEADING_MONEY = /^((?:CA\$|A\$|[€£$])\s?\d[\d,]*(?:\.\d+)?)\s*(.*)$/;

const line = (value: unknown, name: string, max: number, optional = false) => {
  if (typeof value !== "string") throw new ValidationError(`${name} must be text`);
  const trimmed = value.trim();
  if ((!trimmed && !optional) || trimmed.length > max) throw new ValidationError(`${name} must be ${optional ? 0 : 1} to ${max} characters`);
  if (CONTROL.test(trimmed)) throw new ValidationError(`${name} must be one line`);
  return trimmed;
};
const record = (value: unknown, name: string, keys: readonly string[]) => {
  if (typeof value !== "object" || value === null || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) throw new ValidationError(`${name} must be an object`);
  return value as Record<string, unknown>;
};

/** An https address with a host and no credentials. */
export function httpsUrl(value: string, name = "caseStudy.url"): string {
  let url: URL;
  try { url = new URL(value); } catch { throw new ValidationError(`${name} must be a web address`); }
  if (url.protocol !== "https:" || !url.hostname || url.username || url.password) throw new ValidationError(`${name} must be an https address`);
  return url.href;
}
/** The terms link (and, issue #225, the Player Agreement link): https, or http on localhost (a local portal). */
function termsUrl(value: string, name = "termsUrl"): string {
  if (!value) return "";
  try { const url = new URL(value); if (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname) && !url.username && !url.password) return url.href; } catch { /* below */ }
  return httpsUrl(value, name);
}

function parsePlan(value: unknown): LetterPlan {
  const body = record(value, "plan", ["kind", "lines", "payInFull"]);
  if (body.kind !== "full" && body.kind !== "split" && body.kind !== "custom") throw new ValidationError("plan.kind must be full, split or custom");
  if (!Array.isArray(body.lines) || !body.lines.length || body.lines.length > MAX_LINES) throw new ValidationError(`plan.lines must be a list of 1 to ${MAX_LINES}`);
  const lines = body.lines.map((item, index) => {
    const entry = record(item, `plan.lines.${index}`, ["amount", "when"]);
    return { amount: line(entry.amount, `plan.lines.${index}.amount`, AMOUNT_MAX), when: line(entry.when ?? "", `plan.lines.${index}.when`, WHEN_MAX, true) };
  });
  if (body.kind === "full" && lines.length !== 1) throw new ValidationError("a full plan has one line");
  if (body.kind === "split" && lines.length !== 2) throw new ValidationError("a split plan has two lines");
  if (body.payInFull === undefined) return { kind: body.kind, lines };
  if (body.kind !== "split") throw new ValidationError("only a split plan has a pay-in-full line");
  const full = record(body.payInFull, "plan.payInFull", ["amount", "save"]);
  const save = full.save === undefined ? "" : line(full.save, "plan.payInFull.save", AMOUNT_MAX, true);
  return { kind: body.kind, lines, payInFull: { amount: line(full.amount, "plan.payInFull.amount", AMOUNT_MAX), ...(save ? { save } : {}) } };
}
function parsePay(value: unknown): LetterPay | null {
  if (value === null || value === undefined) return null;
  const body = record(value, "pay", ["currency", "amount", "bank", "note"]);
  if (typeof body.currency !== "string" || !/^[A-Z]{3}$/.test(body.currency)) throw new ValidationError("pay.currency must be a currency code");
  const bank = record(body.bank, "pay.bank", Object.keys(BANK_LIMITS));
  const note = body.note === undefined ? "" : line(body.note, "pay.note", PAY_NOTE_MAX, true);
  return {
    currency: body.currency, amount: line(body.amount, "pay.amount", AMOUNT_MAX),
    bank: Object.fromEntries(Object.entries(BANK_LIMITS).map(([key, limit]) => [key, line(bank[key] ?? "", `pay.bank.${key}`, limit.max, limit.optional)]).filter(([key, text]) => text || !DROP_EMPTY.has(key))) as LetterBank,
    ...(note ? { note } : {}),
  };
}
/** Issue #224: the limits of the new sections (each key optional). */
export const SECTION_LIMITS = {
  rows: 3, rowLine: 200, headline: 160, intro: 200, stepLabel: 60, level: 200, why: 200, coverageLabel: 40, coverageText: 120, cardLabel: 40, cardNote: 300, keep: 60,
  extras: 4, quote: 300, quoteBy: 80, focus: 2, focusLine: 800, guaranteeRows: 2, guaranteeLabel: 40, guaranteeText: 300, note: 300,
} as const;
const L = SECTION_LIMITS;
const list = (value: unknown, name: string, min: number, max: number) => {
  if (!Array.isArray(value) || value.length < min || value.length > max) throw new ValidationError(`${name} must be a list of ${min} to ${max}`);
  return value as unknown[];
};
function parseRows(value: unknown): LetterStruggleRow[] {
  return list(value, "struggleRows", 0, L.rows).map((item, index) => {
    const row = record(item, `struggleRows.${index}`, ["found", "fix"]);
    return { found: line(row.found, `struggleRows.${index}.found`, L.rowLine), fix: line(row.fix, `struggleRows.${index}.fix`, L.rowLine) };
  });
}
function parsePathway(value: unknown): LetterPathway {
  const body = record(value, "pathwaySection", ["version", "headline", "intro", "steps", "coverage", "cards", "extras", "quote", "quoteBy"]);
  if (body.version !== "full" && body.version !== "two_only") throw new ValidationError("pathwaySection.version must be full or two_only");
  const full = body.version === "full";
  const steps = list(body.steps, "pathwaySection.steps", 3, 3).map((item, index) => {
    const step = record(item, `pathwaySection.steps.${index}`, ["label", "level", "why", "target"]), target = line(step.target ?? "", `pathwaySection.steps.${index}.target`, L.why, true);
    return { label: line(step.label, `pathwaySection.steps.${index}.label`, L.stepLabel), level: line(step.level, `pathwaySection.steps.${index}.level`, L.level, index === 2), why: line(step.why ?? "", `pathwaySection.steps.${index}.why`, L.why, true), ...(target ? { target } : {}) };
  });
  const coverage = list(body.coverage, "pathwaySection.coverage", full ? 2 : 1, full ? 2 : 1).map((item, index) => {
    const entry = record(item, `pathwaySection.coverage.${index}`, ["label", "text"]);
    return { label: line(entry.label, `pathwaySection.coverage.${index}.label`, L.coverageLabel), text: line(entry.text, `pathwaySection.coverage.${index}.text`, L.coverageText) };
  });
  const cards = list(body.cards, "pathwaySection.cards", 1, full ? 2 : 1).map((item, index) => {
    const card = record(item, `pathwaySection.cards.${index}`, ["label", "price", "anchor", "keep", "note"]);
    const name = `pathwaySection.cards.${index}`;
    return { label: line(card.label, `${name}.label`, L.cardLabel), price: line(card.price, `${name}.price`, AMOUNT_MAX), anchor: line(card.anchor ?? "", `${name}.anchor`, AMOUNT_MAX, true),
      keep: line(card.keep ?? "", `${name}.keep`, L.keep, true), note: line(card.note ?? "", `${name}.note`, L.cardNote, true) };
  });
  const extras = list(body.extras ?? [], "pathwaySection.extras", 0, L.extras).map((item, index) => line(item, `pathwaySection.extras.${index}`, ITEM_MAX));
  return {
    version: body.version, headline: line(body.headline, "pathwaySection.headline", L.headline), intro: line(body.intro ?? "", "pathwaySection.intro", L.intro, true), steps, coverage, cards, extras,
    quote: line(body.quote ?? "", "pathwaySection.quote", L.quote, true), quoteBy: line(body.quoteBy ?? "", "pathwaySection.quoteBy", L.quoteBy, true),
  };
}
function parseGuarantee(value: unknown): LetterGuarantee {
  const body = record(value, "guaranteeSection", ["rows", "note"]);
  const rows = list(body.rows, "guaranteeSection.rows", 1, L.guaranteeRows).map((item, index) => {
    const row = record(item, `guaranteeSection.rows.${index}`, ["label", "text"]);
    return { label: line(row.label, `guaranteeSection.rows.${index}.label`, L.guaranteeLabel), text: line(row.text, `guaranteeSection.rows.${index}.text`, L.guaranteeText) };
  });
  return { rows, note: line(body.note ?? "", "guaranteeSection.note", L.note, true) };
}
/** Issue #225: the limits of the title block, the player table, section 7 and section 8. */
export const HEADER_LIMITS = {
  header: { letterRef: 30, fullName: 160, closerName: 160, closerFirstName: 80 },
  player: { player: 200, position: 200, email: 200, whatsapp: 60, basedIn: 120, passports: 300 },
  payment: { pathway: 120, investment: AMOUNT_MAX, youPay: AMOUNT_MAX, rateOn: 40, planLine: 400, planNote: 300 },
  nextSteps: { window: 80, heldUntil: 80, reopen: 300 },
  parentName: 160,
} as const;
const OPTIONAL_PARTS = new Set(["payment.youPay", "payment.rateOn", "payment.planNote", "nextSteps.reopen"]);
/** One object of one-line strings, each key required unless listed in OPTIONAL_PARTS. */
function lines<T>(value: unknown, name: keyof typeof HEADER_LIMITS): T {
  const limits = HEADER_LIMITS[name] as Record<string, number>, body = record(value, name, Object.keys(limits));
  return Object.fromEntries(Object.entries(limits).map(([key, max]) => [key, line(body[key] ?? "", `${name}.${key}`, max, OPTIONAL_PARTS.has(`${name}.${key}`))])) as T;
}
/** The issue #225 keys that were sent, checked; a key left out stays out. */
function headerKeys(body: Record<string, unknown>): Partial<LetterValues> {
  const out: Partial<LetterValues> = {};
  if (body.header !== undefined) {
    out.header = lines<LetterHeader>(body.header, "header");
    // Issue #337, PR D (decision 10): an updated letter keeps its number with a plan version mark ("FXP-ACC-2026-0012-V2"): V2 to V999, no leading zero (version 1 has no mark).
    if (!/^FXP-ACC-\d{4}-\d{4,}(-V([2-9]|[1-9]\d{1,2}))?$/.test(out.header.letterRef)) throw new ValidationError("header.letterRef must be a letter number");
  }
  if (body.player !== undefined) out.player = lines<LetterPlayer>(body.player, "player");
  if (body.parentName !== undefined) { const name = line(body.parentName, "parentName", HEADER_LIMITS.parentName, true); if (name) out.parentName = name; }
  if (body.payment !== undefined) {
    out.payment = lines<LetterPayment>(body.payment, "payment");
    if (!!out.payment.youPay !== !!out.payment.rateOn) throw new ValidationError("payment.youPay and payment.rateOn go together");
  }
  if (body.nextSteps !== undefined) out.nextSteps = lines<LetterNextSteps>(body.nextSteps, "nextSteps");
  if (body.agreementUrl !== undefined) { const url = termsUrl(line(body.agreementUrl, "agreementUrl", TERMS_URL_MAX, true), "agreementUrl"); if (url) out.agreementUrl = url; }
  return out;
}
/** The issue #224 keys that were sent, checked; a key left out stays out. */
function sections(body: Record<string, unknown>): Partial<LetterValues> {
  const out: Partial<LetterValues> = {};
  if (body.struggleRows !== undefined) { const rows = parseRows(body.struggleRows); if (rows.length) out.struggleRows = rows; }
  if (body.pathwaySection !== undefined) out.pathwaySection = parsePathway(body.pathwaySection);
  if (body.focus !== undefined) { const focus = list(body.focus, "focus", 0, L.focus).map((item, index) => line(item, `focus.${index}`, L.focusLine)); if (focus.length) out.focus = focus; }
  if (body.includedTwoWindow !== undefined) out.includedTwoWindow = list(body.includedTwoWindow, "includedTwoWindow", 0, MAX_INCLUDED).map((item, index) => line(item, `includedTwoWindow.${index}`, ITEM_MAX));
  if (body.guaranteeSection !== undefined) out.guaranteeSection = parseGuarantee(body.guaranteeSection);
  return out;
}

/** The plan from a #152 payload: full (the full price), or split (the amount now, the second payment, the full price as the pay-in-full line). */
function legacyPlan(body: Record<string, unknown>): LetterPlan {
  if (body.selected !== "full" && body.selected !== "split") throw new ValidationError("plan is required");
  const fullPrice = line(body.fullPrice, "fullPrice", LEGACY_LIMITS.fullPrice);
  if (body.selected === "full") return { kind: "full", lines: [{ amount: fullPrice, when: "" }] };
  const now = line(body.amountNow, "amountNow", LEGACY_LIMITS.amountNow), second = line(body.secondPayment, "secondPayment", LEGACY_LIMITS.secondPayment);
  const match = LEADING_MONEY.exec(second);
  return { kind: "split", lines: [{ amount: now, when: "now" }, match ? { amount: match[1], when: match[2] } : { amount: second, when: "" }], payInFull: { amount: fullPrice } };
}

/** The letter values, trimmed, or a ValidationError naming the field (never its value). */
export function parseLetterValues(input: unknown): LetterValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new ValidationError("body must be an object");
  if (Object.keys(input).some(key => !KEYS.has(key))) throw new ValidationError("unknown field");
  const body = input as Record<string, unknown>;
  const text = Object.fromEntries(Object.entries(LETTER_LIMITS).map(([key, max]) => [key, line(body[key], key, max, OPTIONAL.has(key))])) as Record<keyof typeof LETTER_LIMITS, string>;
  // The #152 keys: still checked when sent (one line, within the limit), used only without `plan`.
  for (const [key, max] of Object.entries(LEGACY_LIMITS)) if (body[key] !== undefined) line(body[key], key, max, true);
  if (body.selected !== undefined && body.selected !== "full" && body.selected !== "split") throw new ValidationError("selected must be full or split");
  if (body.splitIsQuote !== undefined && typeof body.splitIsQuote !== "boolean") throw new ValidationError("splitIsQuote must be true or false");
  if (!Array.isArray(body.included) || body.included.length > MAX_INCLUDED) throw new ValidationError(`included must be a list of up to ${MAX_INCLUDED}`);
  const included = body.included.map((item, index) => line(item, `included.${index}`, ITEM_MAX));
  const guaranteeIn = body.guarantee ?? [];
  if (!Array.isArray(guaranteeIn) || guaranteeIn.length > MAX_GUARANTEE) throw new ValidationError(`guarantee must be a list of up to ${MAX_GUARANTEE}`);
  const guarantee = guaranteeIn.map((item, index) => line(item, `guarantee.${index}`, GUARANTEE_MAX));
  const plan = body.plan === undefined ? legacyPlan(body) : parsePlan(body.plan);
  const pay = parsePay(body.pay);
  const terms = termsUrl(line(body.termsUrl ?? "", "termsUrl", TERMS_URL_MAX, true));
  let caseStudy: LetterValues["caseStudy"] = null;
  if (body.caseStudy !== null) {
    const story = body.caseStudy as Record<string, unknown> | undefined;
    if (typeof story !== "object" || story === null || Array.isArray(story) || Object.keys(story).some(key => !["name", "text", "url", "sameRoute"].includes(key))) throw new ValidationError("caseStudy must be an object or null");
    if (typeof story.sameRoute !== "boolean") throw new ValidationError("caseStudy.sameRoute must be true or false");
    caseStudy = { name: line(story.name, "caseStudy.name", STORY.name), text: line(story.text, "caseStudy.text", STORY.text), url: httpsUrl(line(story.url, "caseStudy.url", STORY.url)), sameRoute: story.sameRoute };
  }
  const opening = body.opening === undefined ? "" : line(body.opening, "opening", OPENING_MAX, true);
  // Issue #334: each pre-call line only when sent and not blank.
  const answers: Partial<Record<keyof typeof ANSWER_LIMITS, string>> = {};
  for (const [key, max] of Object.entries(ANSWER_LIMITS) as [keyof typeof ANSWER_LIMITS, number][]) {
    const value = body[key] === undefined ? "" : line(body[key], key, max, true);
    if (value) answers[key] = value;
  }
  return { ...text, ...(opening ? { opening } : {}), ...answers, included, guarantee, plan, pay, termsUrl: terms, caseStudy, ...sections(body), ...headerKeys(body) };
}
