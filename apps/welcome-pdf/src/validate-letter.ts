import type { LetterValues } from "./types";
import { ValidationError } from "./validate";

/**
 * Validation of POST /letter (issue #152). Strict like /generate: only the known keys, every value a single-line string within its limit, the case study link https only. The portal
 * checks the closer's text at setup (lower limits); these limits only bound what the Worker draws. Characters the PDF font cannot draw are handled in render-letter.ts.
 */
export const LETTER_LIMITS = {
  issuedOn: 40, reference: 20, headlineName: 120, strategyCallOn: 60, packageLabel: 80, windows: 200, goal: 200, playingLevel: 200, playingLevelDetail: 200, targetLevel: 200,
  firstMove: 200, pathway: 400, guaranteeIntro: 600, fullPrice: 40, splitPrice: 80, splitCaption: 120, amountNow: 40, amountNowNote: 60, secondPayment: 120, heldUntil: 120,
} as const;
/** Issue #173: firstMove is optional (the registration no longer asks it); an empty one leaves its row out. */
const OPTIONAL = new Set<string>(["playingLevelDetail", "firstMove", "guaranteeIntro", "amountNowNote", "secondPayment"]);
const KEYS = new Set<string>([...Object.keys(LETTER_LIMITS), "included", "selected", "splitIsQuote", "caseStudy"]);
const CONTROL = /[\u0000-\u001f\u007f\u2028\u2029]/;
const MAX_INCLUDED = 12, ITEM_MAX = 200, STORY = { name: 80, text: 300, url: 500 } as const;

const line = (value: unknown, name: string, max: number, optional = false) => {
  if (typeof value !== "string") throw new ValidationError(`${name} must be text`);
  const trimmed = value.trim();
  if ((!trimmed && !optional) || trimmed.length > max) throw new ValidationError(`${name} must be ${optional ? 0 : 1} to ${max} characters`);
  if (CONTROL.test(trimmed)) throw new ValidationError(`${name} must be one line`);
  return trimmed;
};

/** An https address with a host and no credentials. */
export function httpsUrl(value: string): string {
  let url: URL;
  try { url = new URL(value); } catch { throw new ValidationError("caseStudy.url must be a web address"); }
  if (url.protocol !== "https:" || !url.hostname || url.username || url.password) throw new ValidationError("caseStudy.url must be an https address");
  return url.href;
}

/** The letter values, trimmed, or a ValidationError naming the field (never its value). */
export function parseLetterValues(input: unknown): LetterValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new ValidationError("body must be an object");
  if (Object.keys(input).some(key => !KEYS.has(key))) throw new ValidationError("unknown field");
  const body = input as Record<string, unknown>;
  const text = Object.fromEntries(Object.entries(LETTER_LIMITS).map(([key, max]) => [key, line(body[key], key, max, OPTIONAL.has(key))])) as Record<keyof typeof LETTER_LIMITS, string>;
  if (!Array.isArray(body.included) || body.included.length > MAX_INCLUDED) throw new ValidationError(`included must be a list of up to ${MAX_INCLUDED}`);
  const included = body.included.map((item, index) => line(item, `included.${index}`, ITEM_MAX));
  if (body.selected !== "full" && body.selected !== "split") throw new ValidationError("selected must be full or split");
  if (typeof body.splitIsQuote !== "boolean") throw new ValidationError("splitIsQuote must be true or false");
  let caseStudy: LetterValues["caseStudy"] = null;
  if (body.caseStudy !== null) {
    const story = body.caseStudy as Record<string, unknown> | undefined;
    if (typeof story !== "object" || story === null || Array.isArray(story) || Object.keys(story).some(key => !["name", "text", "url", "sameRoute"].includes(key))) throw new ValidationError("caseStudy must be an object or null");
    if (typeof story.sameRoute !== "boolean") throw new ValidationError("caseStudy.sameRoute must be true or false");
    caseStudy = { name: line(story.name, "caseStudy.name", STORY.name), text: line(story.text, "caseStudy.text", STORY.text), url: httpsUrl(line(story.url, "caseStudy.url", STORY.url)), sameRoute: story.sameRoute };
  }
  return { ...text, included, selected: body.selected, splitIsQuote: body.splitIsQuote, caseStudy };
}
