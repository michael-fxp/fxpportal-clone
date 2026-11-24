import type { LetterBank, LetterPay, LetterPlan, LetterValues } from "./types";
import { ValidationError } from "./validate";

/**
 * Validation of POST /letter (issues #152, #178). Strict like /generate: only the known keys, every value a single-line string within its limit, links https only. The portal
 * checks the closer's text at setup (lower limits); these limits only bound what the Worker draws. Characters the PDF font cannot draw are handled in render-letter.ts.
 * Rollout (issue #178): the #152 payload is still accepted. Its keys (`LEGACY_LIMITS`) are optional; without `plan` they give the plan (full, or split with the full price as
 * the pay-in-full line), with no bank details (the portal line), no guarantee lines and no terms link.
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
const KEYS = new Set<string>([...Object.keys(LETTER_LIMITS), ...Object.keys(LEGACY_LIMITS), "opening", "included", "selected", "splitIsQuote", "caseStudy", "guarantee", "plan", "pay", "termsUrl"]);
const CONTROL = /[\u0000-\u001f\u007f\u2028\u2029]/;
const MAX_INCLUDED = 12, ITEM_MAX = 200, STORY = { name: 80, text: 300, url: 500 } as const;
const MAX_GUARANTEE = 4, GUARANTEE_MAX = 300, MAX_LINES = 12, AMOUNT_MAX = 40, WHEN_MAX = 120, TERMS_URL_MAX = 500;
const BANK_LIMITS: Record<keyof LetterBank, { max: number; optional: boolean }> = {
  accountName: { max: 200, optional: false }, bankName: { max: 200, optional: false }, accountNumber: { max: 100, optional: false }, routing: { max: 100, optional: true }, address: { max: 300, optional: true },
};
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
/** The terms link: https, or http on localhost (a local portal). */
function termsUrl(value: string): string {
  if (!value) return "";
  try { const url = new URL(value); if (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname) && !url.username && !url.password) return url.href; } catch { /* below */ }
  return httpsUrl(value, "termsUrl");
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
  const body = record(value, "pay", ["currency", "amount", "bank"]);
  if (typeof body.currency !== "string" || !/^[A-Z]{3}$/.test(body.currency)) throw new ValidationError("pay.currency must be a currency code");
  const bank = record(body.bank, "pay.bank", Object.keys(BANK_LIMITS));
  return {
    currency: body.currency, amount: line(body.amount, "pay.amount", AMOUNT_MAX),
    bank: Object.fromEntries(Object.entries(BANK_LIMITS).map(([key, limit]) => [key, line(bank[key] ?? "", `pay.bank.${key}`, limit.max, limit.optional)])) as LetterBank,
  };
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
  return { ...text, ...(opening ? { opening } : {}), included, guarantee, plan, pay, termsUrl: terms, caseStudy };
}
