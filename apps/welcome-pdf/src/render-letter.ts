import { PDFDocument, PDFName, PDFString, StandardFonts, rgb } from "pdf-lib";
import type { PDFFont, PDFImage, PDFPage, RGB } from "pdf-lib";
import { LOGO_PNG_BASE64 } from "./logo-png";
import type { LetterPathway, LetterPlan, LetterPriceCard, LetterValues } from "./types";

/**
 * The Acceptance Letter PDF (issues #152, #178), drawn with pdf-lib like the Welcome PDF: A4, the standard Helvetica fonts, no browser. Issue #178 puts it on the FXP letterhead:
 * page 1 has the logo, the wordmark and the company block; later pages a slim header; every page a grey footer band; the section headings are numbered and gold. Then the headline
 * and, issue #224, the Portal Pack's sections 1 to 6: where you are now, what is holding you back (a two-column table), your pathway (the staircase and price cards), where we will
 * focus, what is included (5.1 and 5.2) and our guarantee. Then the chosen plan only, how to pay (the offer currency's bank details, the amount and the reference), the terms small
 * print, the deadline, next steps and the signature (#225 rebuilds these). Long text wraps and the letter continues on a new page when a block does not fit.
 * The standard fonts draw WinAnsi only (Latin-1 accents, the euro sign, curly quotes): any other character is drawn without its accent when it has a plain form (ł, ș), else "?".
 * Fixed copy (next steps, opportunity, signature, letterhead) lives here; everything per player comes in `LetterValues`.
 * The logo is the design system's badge (src/logo-png.ts); the company block holds the company name only until the owner supplies the letterhead artwork and details.
 */
const PAGE = { width: 595.28, height: 841.89 }, M = { x: 48, top: 52, bottom: 66 };
const W = PAGE.width - M.x * 2;
const hex = (value: number) => rgb(((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255);
const C = { ink: hex(0x17191c), muted: hex(0x667085), line: hex(0xd8dfeb), gold: hex(0xcda249), goldText: hex(0x916b1a), paper: hex(0xfbfaf6), white: hex(0xffffff), link: hex(0x916b1a), band: hex(0xebebe8), bandText: hex(0x4d5562),
  stepNow: hex(0xe4e5e6), goldLight: hex(0xdcb873), goldPaper: hex(0xf8f1e1), onInk: hex(0xc3c8d0) };

export const OPPORTUNITY_TEXT = "One at the level we set together, tested against real club feedback in both directions. If clubs are interested, we push higher. If they need to see more, the target moves to where clubs are saying yes.";
export const NEXT_STEPS = [
  "Log in to your portal (details sent with this letter). Your pathway and payment details are waiting there",
  "Accept the Terms of Service, then pay using your reference and upload your confirmation",
  "Start building your profile straight away",
  "We verify your payment, and your team starts",
] as const;
export const CLOSING = "Our job is simple: open the right doors, and be straight with you at every step. Welcome in.";
export const SIGNATURE = ["Jaden Gasking", "Founder and Director", "FUTXPERFORM LTD"] as const;
/** The letterhead's company block (issue #178): the company name only until the owner supplies the registered details. */
export const COMPANY = ["FUTXPERFORM LTD"] as const;
export const WORDMARK = "FUTXPERFORM";
export const TERMS_LINE = "Paying confirms you accept the FUTXPERFORM Terms of Service";
/** The bank detail rows in the portal's order (BANK_FIELDS there); empty optional rows are left out. */
export const BANK_ROWS = [["accountName", "Account name"], ["bankName", "Bank"], ["accountNumber", "IBAN or account number"], ["routing", "BIC, SWIFT or routing"], ["address", "Bank address"]] as const;

type Fonts = { regular: PDFFont; bold: PDFFont; italic: PDFFont; mono: PDFFont; monoBold: PDFFont; monoItalic: PDFFont };
type TextFont = "regular" | "bold" | "italic";
/** A money amount with its currency symbol ("€2,500.00", "A$90", "CA$ 1,200.50"). Drawn in Courier so the figures line up. */
export const MONEY = /(?:CA\$|A\$|[€£$])\s?\d[\d,]*(?:\.\d+)?/g;
const MONO: Record<TextFont, keyof Fonts> = { regular: "mono", bold: "monoBold", italic: "monoItalic" };
/** The segment split so each money amount is its own segment in the monospace font of the same weight. */
export function withMoney(seg: Seg): Seg[] {
  if (seg.font.startsWith("mono")) return [seg];
  const out: Seg[] = [];
  let at = 0;
  for (const match of seg.text.matchAll(MONEY)) {
    if (match.index > at) out.push({ ...seg, text: seg.text.slice(at, match.index) });
    out.push({ ...seg, text: match[0], font: MONO[seg.font as TextFont] });
    at = match.index + match[0].length;
  }
  if (at < seg.text.length) out.push({ ...seg, text: seg.text.slice(at) });
  return out;
}
type Seg = { text: string; font: keyof Fonts; color?: RGB; url?: string };
/** What was drawn, page by page: for tests. */
export type Drawn = { page: number; text: string; url?: string };

/** One character the font can draw: itself, its plain letter without accents, or "?". */
export function drawable(font: PDFFont, text: string): string {
  let out = "";
  for (const character of text) {
    try { font.encodeText(character); out += character; continue; } catch { /* below */ }
    const plain = character.normalize("NFKD").replace(/[̀-ͯ]/g, "");
    const mapped = ({ "ł": "l", "Ł": "L", "đ": "d", "Đ": "D", "ø": "o", "ı": "i" } as Record<string, string>)[character] ?? plain;
    try { font.encodeText(mapped); out += mapped || "?"; } catch { out += "?"; }
  }
  return out;
}
const measure = (font: PDFFont, text: string, size: number) => [...text].reduce((total, character) => total + font.widthOfTextAtSize(character, size), 0);

class Writer {
  pages: PDFPage[] = [];
  drawn: Drawn[] = [];
  y = 0;
  /** Numbered gold headings (issue #178). */
  sections = 0;
  /** Draws the slim header of a page after the first and returns the y below it. */
  slim?: (page: PDFPage) => number;
  constructor(readonly doc: PDFDocument, readonly fonts: Fonts) { this.newPage(); }
  get page() { return this.pages[this.pages.length - 1]; }
  newPage() {
    const page = this.doc.addPage([PAGE.width, PAGE.height]);
    page.drawRectangle({ x: 0, y: 0, width: PAGE.width, height: PAGE.height, color: C.paper });
    this.pages.push(page);
    this.y = this.pages.length > 1 && this.slim ? this.slim(page) : PAGE.height - M.top;
  }
  ensure(height: number) { if (this.y - height < M.bottom) this.newPage(); }
  /** Words of the segments, wrapped to `width`. A word wider than the line is cut. */
  wrap(segs: readonly Seg[], size: number, width: number): Seg[][] {
    const words: (Seg & { width: number; space: boolean })[] = [];
    for (const seg of segs.flatMap(withMoney)) {
      const font = this.fonts[seg.font], text = drawable(font, seg.text);
      for (const part of text.split(/(\s+)/).filter(Boolean)) {
        if (/^\s+$/.test(part)) { if (words.length) words[words.length - 1].space = true; continue; }
        let rest = part;
        while (measure(font, rest, size) > width && rest.length > 1) {
          let cut = rest.length - 1;
          while (cut > 1 && measure(font, rest.slice(0, cut), size) > width) cut--;
          words.push({ ...seg, text: rest.slice(0, cut), width: measure(font, rest.slice(0, cut), size), space: false });
          rest = rest.slice(cut);
        }
        words.push({ ...seg, text: rest, width: measure(font, rest, size), space: false });
      }
    }
    const lines: Seg[][] = [[]];
    let used = 0;
    for (const word of words) {
      const line = lines[lines.length - 1], last = line[line.length - 1] as (typeof words)[number] | undefined;
      const gap = last?.space ? measure(this.fonts[last.font], " ", size) : 0;
      if (line.length && used + gap + word.width > width) { lines.push([word]); used = word.width; }
      else { if (last?.space) line.push({ ...last, text: " " }); line.push(word); used += gap + word.width; }
    }
    return lines.map(line => line.filter((seg, index) => !(seg.text === " " && index === line.length - 1)));
  }
  /** Draws wrapped text at the current y (top of the first line) and moves y down. Returns the height used. */
  text(segs: readonly Seg[], options: { size: number; leading?: number; x?: number; width?: number; color?: RGB; align?: "left" | "right"; keep?: boolean } ) {
    const size = options.size, leading = options.leading ?? size * 1.42, x = options.x ?? M.x, width = options.width ?? W;
    const lines = this.wrap(segs, size, width);
    if (options.keep !== false) this.ensure(Math.min(lines.length, 3) * leading);
    for (const line of lines) {
      if (options.keep !== false) this.ensure(leading);
      this.y -= leading;
      const total = line.reduce((sum, seg) => sum + measure(this.fonts[seg.font], seg.text, size), 0);
      let cursor = options.align === "right" ? x + width - total : x;
      for (const seg of line) {
        const font = this.fonts[seg.font], segWidth = measure(font, seg.text, size), baseline = this.y + (leading - size) / 2;
        this.page.drawText(seg.text, { x: cursor, y: baseline, size, font, color: seg.color ?? options.color ?? C.ink });
        if (seg.url && seg.text.trim()) {
          this.page.drawLine({ start: { x: cursor, y: baseline - 1.5 }, end: { x: cursor + segWidth, y: baseline - 1.5 }, thickness: 0.6, color: seg.color ?? C.link });
          this.link(cursor, baseline - 3, segWidth, size + 4, seg.url);
        }
        if (seg.text.trim()) this.drawn.push({ page: this.pages.length, text: seg.text, url: seg.url });
        cursor += segWidth;
      }
    }
    return lines.length * leading;
  }
  /** The width of one unwrapped line of segments. */
  width(segs: readonly Seg[], size: number) { return this.wrap(segs, size, 1e6)[0].reduce((sum, seg) => sum + measure(this.fonts[seg.font], seg.text, size), 0); }
  /** Measures wrapped text without drawing it. */
  height(segs: readonly Seg[], size: number, width: number, leading = size * 1.42) { return this.wrap(segs, size, width).length * leading; }
  link(x: number, y: number, width: number, height: number, url: string) {
    const annotation = this.doc.context.register(this.doc.context.obj({
      Type: "Annot", Subtype: "Link", Rect: [x, y, x + width, y + height], Border: [0, 0, 0],
      A: { Type: "Action", S: "URI", URI: PDFString.of(url) },
    }));
    this.page.node.addAnnot(annotation);
  }
  rule(color = C.line, thickness = 0.75) { this.page.drawLine({ start: { x: M.x, y: this.y }, end: { x: M.x + W, y: this.y }, thickness, color }); }
  /** A numbered gold heading with a short gold rule under it. */
  heading(label: string) {
    this.ensure(60);
    this.y -= 18;
    this.sections++;
    this.text([{ text: `${this.sections}. ${label.toUpperCase()}`, font: "bold" }], { size: 9, color: C.goldText, keep: false });
    this.page.drawLine({ start: { x: M.x, y: this.y - 1 }, end: { x: M.x + 28, y: this.y - 1 }, thickness: 1.2, color: C.gold });
    this.y -= 7;
  }
  box(x: number, top: number, width: number, height: number, border = C.line, thickness = 0.75) {
    this.page.drawRectangle({ x, y: top - height, width, height, borderColor: border, borderWidth: thickness, color: C.white });
  }
}

const PAD = 10;
/** One full-width box: a muted label over bold text. */
function labelBox(w: Writer, label: string, value: Seg[]) {
  const inner = W - PAD * 2, height = PAD + 8.5 * 1.42 + 2 + w.height(value, 10.5, inner) + PAD;
  w.ensure(height + 8);
  const top = w.y;
  w.box(M.x, top, W, height);
  w.y = top - PAD;
  w.text([{ text: label, font: "regular" }], { size: 8.5, x: M.x + PAD, width: inner, color: C.muted, keep: false });
  w.y -= 2;
  w.text(value, { size: 10.5, x: M.x + PAD, width: inner, keep: false });
  w.y = top - height - 8;
}

const PLAN_LABEL: Record<LetterPlan["kind"], string> = { full: "Full payment", split: "Split payment", custom: "Your payment plan" };
const lineSegs = (item: LetterPlan["lines"][number]): Seg[] => [{ text: item.amount, font: "bold" }, ...(item.when ? [{ text: ` ${item.when}`, font: "regular" as const }] : [])];
/** Issue #178: only the chosen plan. Full: the full price. Split: both amounts, then "Or pay in full". Custom: each amount and date. */
function investment(w: Writer, plan: LetterPlan) {
  const inner = W - PAD * 2, priceSize = 18, lineSize = 11.5;
  const full = plan.kind === "full";
  const body = full ? w.height([{ text: plan.lines[0].amount, font: "bold" }], priceSize, inner, priceSize * 1.25)
    : plan.lines.reduce((sum, item) => sum + w.height(lineSegs(item), lineSize, inner, lineSize * 1.5), 0);
  const height = PAD + 8.5 * 1.42 + 4 + body + PAD;
  w.ensure(height + 30);
  const top = w.y - 4;
  w.box(M.x, top, W, height, C.gold, 1.2);
  w.y = top - PAD;
  w.text([{ text: PLAN_LABEL[plan.kind], font: "regular" }], { size: 8.5, x: M.x + PAD, width: inner, color: C.muted, keep: false });
  w.y -= 4;
  if (full) w.text([{ text: plan.lines[0].amount, font: "bold" }], { size: priceSize, leading: priceSize * 1.25, x: M.x + PAD, width: inner, keep: false });
  else for (const item of plan.lines) w.text(lineSegs(item), { size: lineSize, leading: lineSize * 1.5, x: M.x + PAD, width: inner, keep: false });
  w.y = top - height - 6;
  if (plan.kind === "split" && plan.payInFull) {
    w.text([{ text: "Or pay in full: ", font: "regular" }, { text: plan.payInFull.amount, font: "bold" }, ...(plan.payInFull.save ? [{ text: `, save ${plan.payInFull.save}`, font: "regular" as const }] : [])], { size: 10.5 });
  }
}

/** Label and value rows with a rule under each. The row is as tall as its longer side. */
function table(w: Writer, rows: readonly { label: string; value: Seg[] }[]) {
  const labelWidth = 150, valueWidth = W - labelWidth - 16;
  for (const row of rows) {
    const label: Seg[] = [{ text: row.label.toUpperCase(), font: "bold" }];
    const height = Math.max(w.height(row.value, 10, valueWidth, 14), w.height(label, 7.5, labelWidth - 8, 14), 14) + 12;
    w.ensure(height);
    const top = w.y;
    w.y = top - 6;
    w.text(label, { size: 7.5, x: M.x + 8, width: labelWidth - 8, color: C.muted, leading: 14, keep: false });
    w.y = top - 6;
    w.text(row.value, { size: 10, x: M.x + labelWidth + 16, width: valueWidth, leading: 14, keep: false });
    w.y = top - height;
    w.rule();
  }
}

/** Issue #224: a gold subheading inside a section ("5.1 Every pathway"). */
function subheading(w: Writer, label: string) {
  w.ensure(30);
  w.text([{ text: label, font: "bold" }], { size: 9.5, color: C.goldText });
  w.y -= 2;
}
/** A bulleted list with gold bullets. */
function bullets(w: Writer, items: readonly string[]) {
  for (const item of items) {
    w.ensure(15);
    const top = w.y;
    w.text([{ text: "•", font: "regular", color: C.goldText }], { size: 10.5, x: M.x + 2, width: 10, keep: false });
    w.y = top;
    w.text([{ text: item, font: "regular" }], { size: 10.5, x: M.x + 16, width: W - 16 });
  }
}
/** Issue #224, section 2: a two-column table with a grey header row. Each row is as tall as its longer side. */
function twoColumns(w: Writer, head: readonly [string, string], rows: readonly (readonly [string, string])[]) {
  const left = W * 0.42, gap = 14, right = W - left - gap, leading = 13.5;
  const all = [{ cells: head, isHead: true }, ...rows.map(cells => ({ cells, isHead: false }))];
  for (const { cells, isHead } of all) {
    const size = isHead ? 7.5 : 9.5, font = isHead ? "bold" as const : "regular" as const;
    const a: Seg[] = [{ text: isHead ? cells[0].toUpperCase() : cells[0], font }], b: Seg[] = [{ text: isHead ? cells[1].toUpperCase() : cells[1], font }];
    const height = Math.max(w.height(a, size, left - 8, leading), w.height(b, size, right - 8, leading)) + 12;
    w.ensure(height + (isHead ? 40 : 0));
    const top = w.y, color = isHead ? C.bandText : C.ink;
    if (isHead) w.page.drawRectangle({ x: M.x, y: top - height, width: W, height, color: C.band });
    w.y = top - 6;
    w.text(a, { size, leading, x: M.x + 8, width: left - 8, color, keep: false });
    w.y = top - 6;
    w.text(b, { size, leading, x: M.x + left + gap, width: right - 8, color, keep: false });
    w.y = top - height;
    if (!isHead) w.rule();
  }
}

/** Issue #224, section 3: the staircase heights (Now, window 1) and the price sizes. Window 2 is as tall as the whole staircase. */
const STEP = { now: 46, one: 96, two: 150 } as const;
const PRICE = 20, ANCHOR = 10, TAG = 7.5;
const priceSegs = (text: string, font: "bold" | "regular" = "bold"): Seg[] => [{ text, font }];
/** The crossed-out anchor next to a price whose line has just been drawn (y is under it). */
function anchorAfter(w: Writer, card: LetterPriceCard, x: number, lineTop: number, size: number) {
  const leading = size * 1.2, small = ANCHOR * 1.2;
  w.y = lineTop - (leading - small) + 1;
  w.text(priceSegs(card.anchor, "regular"), { size: ANCHOR, leading: small, x, width: 140, color: C.muted, keep: false });
  const baseline = w.y + (small - ANCHOR) / 2, width = w.width(priceSegs(card.anchor, "regular"), ANCHOR);
  w.page.drawLine({ start: { x, y: baseline + ANCHOR * 0.32 }, end: { x: x + width, y: baseline + ANCHOR * 0.32 }, thickness: 0.9, color: C.muted });
}
/** The "YOU KEEP €700" tag: an ink box with gold capitals, its top left corner at (x, top). Returns its width. */
function keepTag(w: Writer, text: string, x: number, top: number) {
  const segs: Seg[] = [{ text: text.toUpperCase(), font: "bold", color: C.gold }], width = w.width(segs, TAG) + 12, height = 15;
  w.page.drawRectangle({ x, y: top - height, width, height, color: C.ink });
  w.y = top - 2;
  w.text(segs, { size: TAG, leading: 11, x: x + 6, width: width, keep: false });
  return width;
}
const cardHeight = (w: Writer, card: LetterPriceCard, width: number) => PAD + 10 + 4 + PRICE * 1.2 + (card.note ? 4 + w.height([{ text: card.note, font: "regular" }], 8.5, width - PAD * 2, 12) : 0) + PAD + 2;
function priceCard(w: Writer, card: LetterPriceCard, x: number, top: number, width: number, height: number, gold: boolean) {
  w.page.drawRectangle({ x, y: top - height, width, height, color: gold ? C.goldPaper : C.white, borderColor: gold ? C.gold : C.line, borderWidth: gold ? 1.2 : 0.75 });
  if (card.keep) { const tag = w.width([{ text: card.keep.toUpperCase(), font: "bold" }], TAG) + 12; keepTag(w, card.keep, x + width - tag - PAD, top + 7); }
  w.y = top - PAD;
  w.text([{ text: card.label.toUpperCase(), font: "regular" }], { size: 7, leading: 10, x: x + PAD, width: width - PAD * 2, color: gold ? C.goldText : C.muted, keep: false });
  w.y -= 4;
  const lineTop = w.y;
  w.text(priceSegs(card.price), { size: PRICE, leading: PRICE * 1.2, x: x + PAD, width: width - PAD * 2, keep: false });
  const below = w.y;
  if (card.anchor) anchorAfter(w, card, x + PAD + w.width(priceSegs(card.price), PRICE) + 8, lineTop, PRICE);
  w.y = below;
  if (card.note) { w.y -= 4; w.text([{ text: card.note, font: "regular" }], { size: 8.5, leading: 12, x: x + PAD, width: width - PAD * 2, keep: false }); }
}
/** Two Window only: the investment (price, anchor, tag and price per window) on the left, the Two Window extras on the right, between two rules. */
function investmentCard(w: Writer, card: LetterPriceCard, extras: readonly string[], measureOnly = false) {
  const leftWidth = W * 0.56, rightX = M.x + W * 0.6, rightWidth = W * 0.4, size = 24;
  const left = 10 + 10 + 4 + size * 1.2 + (card.keep || card.note ? 6 + 15 : 0) + 10;
  const right = 10 + extras.reduce((sum, item) => sum + w.height([{ text: item, font: "regular" }], 8.5, rightWidth, 12) + 6, 0) + 6;
  const height = Math.max(left, right);
  if (measureOnly) return height;
  const top = w.y;
  w.rule();
  w.y = top - 10;
  w.text([{ text: card.label.toUpperCase(), font: "regular" }], { size: 7, leading: 10, width: leftWidth, color: C.goldText, keep: false });
  w.y -= 4;
  const lineTop = w.y;
  w.text(priceSegs(card.price), { size, leading: size * 1.2, width: leftWidth, keep: false });
  const below = w.y;
  if (card.anchor) anchorAfter(w, card, M.x + w.width(priceSegs(card.price), size) + 8, lineTop, size);
  w.y = below - 6;
  const tagTop = w.y;
  const tagWidth = card.keep ? keepTag(w, card.keep, M.x, tagTop) + 8 : 0;
  if (card.note) { w.y = tagTop - 2; w.text([{ text: card.note, font: "regular" }], { size: 8.5, leading: 11, x: M.x + tagWidth, width: leftWidth - tagWidth, color: C.muted, keep: false }); }
  w.y = top - 10;
  extras.forEach((item, index) => {
    if (index) { w.page.drawLine({ start: { x: rightX, y: w.y + 3 }, end: { x: rightX + rightWidth, y: w.y + 3 }, thickness: 0.5, color: C.line }); }
    w.text([{ text: item, font: "regular" }], { size: 8.5, leading: 12, x: rightX, width: rightWidth, keep: false });
    w.y -= 6;
  });
  w.page.drawLine({ start: { x: rightX - 10, y: top - 8 }, end: { x: rightX - 10, y: top - height + 8 }, thickness: 0.5, color: C.line });
  w.y = top - height;
  w.rule();
  return height;
}
/**
 * Issue #224, section 3 (pack ch.2): the headline, the staircase (Now grey; window 1 ink, or light gold on Two Window only; window 2 gold) with labels, levels and why lines, the
 * coverage lines, the price cards and the line from Jay. The staircase, its why lines and coverage lines, the cards and the quote are kept on one page.
 */
function pathwaySection(w: Writer, p: LetterPathway) {
  const two = p.version === "two_only", colW = W / 3;
  const headSize = 18, headLead = 21, headWidth = colW * 2 - 14;
  const head: Seg[] = [{ text: p.headline, font: "bold" }], intro: Seg[] = [{ text: p.intro, font: "regular" }];
  const headHeight = w.height(head, headSize, headWidth, headLead) + (p.intro ? 2 + w.height(intro, 9, headWidth) : 0);
  const stair = Math.max(STEP.two, headHeight + 10 + STEP.one);
  const whySize = 8.5, whyLead = 12, whyWidth = colW - 14;
  const whyHeight = Math.max(0, ...p.steps.map(step => (step.why ? w.height([{ text: step.why, font: "regular" }], whySize, whyWidth, whyLead) : 0)));
  const cardsHeight = two ? investmentCard(w, p.cards[0], p.extras, true)
    : Math.max(...p.cards.map(card => cardHeight(w, card, p.cards.length === 2 ? (card === p.cards[0] ? W * 0.4 : W * 0.6 - 12) : W)));
  const quoteHeight = p.quote ? 14 + w.height([{ text: p.quote, font: "italic" }], 11, W, 15) + 12 : 0;
  w.ensure(60 + stair + 8 + whyHeight + 10 + p.coverage.length * 22 + 14 + cardsHeight + quoteHeight);
  w.heading("Your pathway");
  const top = w.y, base = top - stair;
  w.text(head, { size: headSize, leading: headLead, width: headWidth, keep: false });
  if (p.intro) { w.y -= 2; w.text(intro, { size: 9, width: headWidth, color: C.muted, keep: false }); }
  const fills = [C.stepNow, two ? C.goldLight : C.ink, C.gold], heights = [STEP.now, STEP.one, stair];
  p.steps.forEach((step, index) => {
    const x = M.x + colW * index, dark = fills[index] === C.ink;
    w.page.drawRectangle({ x, y: base, width: colW, height: heights[index], color: fills[index] });
    w.y = base + heights[index] - 7;
    w.text([{ text: step.label.toUpperCase(), font: "regular" }], { size: 6.5, leading: 9, x: x + 8, width: colW - 16, color: dark ? C.onInk : C.bandText, keep: false });
    w.y -= 2;
    w.text([{ text: step.level.toUpperCase(), font: "bold" }], { size: 10.5, leading: 13, x: x + 8, width: colW - 16, color: dark ? C.white : C.ink, keep: false });
  });
  p.steps.forEach((step, index) => {
    if (!step.why) return;
    w.y = base - 6;
    w.text([{ text: step.why, font: "regular" }], { size: whySize, leading: whyLead, x: M.x + colW * index + (index ? 6 : 0), width: whyWidth, keep: false });
  });
  w.y = base - 6 - whyHeight - 12;
  p.coverage.forEach((entry, index) => {
    const short = !two && index === 0 && p.coverage.length === 2;
    const x1 = M.x + colW + 6, x2 = short ? M.x + colW * 2 - 6 : M.x + W, color = short ? C.ink : C.goldText, lineTop = w.y;
    w.page.drawLine({ start: { x: x1, y: lineTop }, end: { x: x2, y: lineTop }, thickness: short ? 0.9 : 2, color: short ? C.ink : C.gold });
    w.y = lineTop - 3;
    const label: Seg[] = [{ text: entry.label.toUpperCase(), font: "bold" }], labelWidth = Math.min(w.width(label, 7.5) + 2, (x2 - x1) / 2);
    w.text(label, { size: 7.5, leading: 12, x: x1, width: labelWidth, color, keep: false });
    w.y = lineTop - 3;
    w.text([{ text: entry.text, font: short ? "regular" : "bold" }], { size: 7.5, leading: 12, x: x1 + labelWidth + 8, width: x2 - x1 - labelWidth - 8, align: "right", color, keep: false });
    w.y = lineTop - 22;
  });
  w.y -= 14;
  if (two) investmentCard(w, p.cards[0], p.extras);
  else {
    const cardTop = w.y;
    if (p.cards.length === 2) {
      const oneW = W * 0.4, twoW = W * 0.6 - 12;
      priceCard(w, p.cards[0], M.x, cardTop, oneW, cardsHeight, false);
      priceCard(w, p.cards[1], M.x + oneW + 12, cardTop, twoW, cardsHeight, true);
    } else priceCard(w, p.cards[0], M.x, cardTop, W, cardsHeight, true);
    w.y = cardTop - cardsHeight;
  }
  if (p.quote) {
    w.y -= 14;
    w.text([{ text: p.quote, font: "italic" }], { size: 11, leading: 15, keep: false });
    if (p.quoteBy) { w.y -= 2; w.text([{ text: p.quoteBy, font: "regular" }], { size: 7.5, color: C.muted, keep: false }); }
  }
}

/** Page 1 (issue #178): the logo, the wordmark and "Acceptance Letter" on the left; the company block, the date and the reference on the right; a gold rule. */
function letterhead(w: Writer, v: LetterValues, logo: PDFImage) {
  const top = PAGE.height - 40, size = 62;
  w.page.drawImage(logo, { x: M.x, y: top - size, width: size, height: size });
  w.y = top - 8;
  w.text([{ text: WORDMARK, font: "bold" }], { size: 22, leading: 26, x: M.x + size + 14, width: 240, keep: false });
  w.text([{ text: "Acceptance Letter", font: "regular" }], { size: 10.5, x: M.x + size + 14, width: 240, color: C.goldText, keep: false });
  w.y = top - 4;
  for (const name of COMPANY) w.text([{ text: name, font: "bold" }], { size: 9, align: "right", keep: false });
  w.text([{ text: "Date ", font: "regular", color: C.muted }, { text: v.issuedOn, font: "regular" }], { size: 9, align: "right", keep: false });
  w.text([{ text: "Ref ", font: "regular", color: C.muted }, { text: v.reference, font: "bold" }], { size: 9, align: "right", keep: false });
  w.y = Math.min(w.y, top - size) - 12;
  w.rule(C.gold, 1.2);
  w.y -= 14;
}
/** Pages after the first: a small logo, the wordmark and the reference, with a thin rule. Returns the y below it. */
function slimHeader(w: Writer, v: LetterValues, logo: PDFImage, page: PDFPage) {
  const top = PAGE.height - 30, size = 20, fonts = w.fonts;
  page.drawImage(logo, { x: M.x, y: top - size, width: size, height: size });
  page.drawText(WORDMARK, { x: M.x + size + 8, y: top - 14, size: 9.5, font: fonts.bold, color: C.ink });
  const right = `Acceptance Letter · Ref ${v.reference}`, text = drawable(fonts.regular, right);
  page.drawText(text, { x: M.x + W - measure(fonts.regular, text, 8), y: top - 13.5, size: 8, font: fonts.regular, color: C.muted });
  page.drawLine({ start: { x: M.x, y: top - size - 8 }, end: { x: M.x + W, y: top - size - 8 }, thickness: 0.75, color: C.gold });
  return top - size - 22;
}
/** Every page: the grey footer band with the company name, the reference and the page number. */
function footer(w: Writer, v: LetterValues) {
  const fonts = w.fonts, height = 34;
  w.pages.forEach((page, index) => {
    page.drawRectangle({ x: 0, y: 0, width: PAGE.width, height, color: C.band });
    page.drawLine({ start: { x: 0, y: height }, end: { x: PAGE.width, y: height }, thickness: 1, color: C.gold });
    page.drawText(COMPANY[0], { x: M.x, y: 13, size: 7.5, font: fonts.bold, color: C.bandText });
    const rest = drawable(fonts.regular, `  ·  Acceptance Letter  ·  Ref ${v.reference}`);
    page.drawText(rest, { x: M.x + measure(fonts.bold, COMPANY[0], 7.5), y: 13, size: 7.5, font: fonts.regular, color: C.bandText });
    const number = `Page ${index + 1} of ${w.pages.length}`;
    page.drawText(number, { x: M.x + W - measure(fonts.regular, number, 7.5), y: 13, size: 7.5, font: fonts.regular, color: C.bandText });
  });
}

/** The amount note: "(first of two payments)" on a split, "(payment 1 of 3)" on a longer custom plan, nothing on a full plan. */
const amountNote = (plan: LetterPlan) => plan.lines.length === 2 ? " (first of two payments)" : plan.lines.length > 2 ? ` (payment 1 of ${plan.lines.length})` : "";
const PNG_PREFIX = "data:image/png;base64,";

/** The laid out letter: the document, what was drawn and the page count. */
export async function composeLetter(v: LetterValues) {
  const doc = await PDFDocument.create();
  const fonts: Fonts = { regular: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold), italic: await doc.embedFont(StandardFonts.HelveticaOblique),
    mono: await doc.embedFont(StandardFonts.Courier), monoBold: await doc.embedFont(StandardFonts.CourierBold), monoItalic: await doc.embedFont(StandardFonts.CourierOblique) };
  const logo = await doc.embedPng(`${PNG_PREFIX}${LOGO_PNG_BASE64}`);
  const w = new Writer(doc, fonts);
  w.slim = page => slimHeader(w, v, logo, page);
  letterhead(w, v, logo);
  w.text([{ text: `${v.headlineName}, you've been accepted.`, font: "bold" }], { size: 24, leading: 30 });
  w.y -= 4;
  w.text([
    { text: "Following your strategy call on ", font: "regular" }, { text: v.strategyCallOn, font: "bold" }, { text: ", we're offering you a place on the ", font: "regular" },
    { text: v.packageLabel, font: "bold" }, { text: `, ${v.windows}. This letter sets out what we agreed, what happens next and how to confirm your place.`, font: "regular" },
  ], { size: 10.5 });

  // Issue #224: the body follows the pack's numbered sections 1 to 6 (section 2 and 4 only with their data); the investment (the chosen plan) and How to pay follow until #225.
  w.heading("Where you are now");
  // Issue #200: the letter opening (goal sentence and struggle paragraph) replaces the quoted goal; an older payload without it keeps the quote.
  w.text(v.opening ? [{ text: v.opening, font: "regular" }] : [{ text: `“${v.goal}”`, font: "italic" }], { size: 10.5 });
  w.y -= 8;
  // The staircase's Now step carries the level; an older payload keeps the level box.
  if (!v.pathwaySection) labelBox(w, "Your current level", [{ text: v.playingLevelDetail ? `${v.playingLevel} (${v.playingLevelDetail})` : v.playingLevel, font: "bold" }]);

  if (v.struggleRows?.length) {
    w.heading("What is holding you back, and how we fix it");
    twoColumns(w, ["What we found", "What we do about it"], v.struggleRows.map(row => [row.found, row.fix]));
  }

  if (v.pathwaySection) pathwaySection(w, v.pathwaySection);
  else { w.heading("Your pathway"); w.text([{ text: v.pathway, font: "regular" }], { size: 10.5 }); }

  if (v.focus?.length) {
    w.heading("Where we will focus");
    v.focus.forEach((paragraph, index) => { if (index) w.y -= 4; w.text([{ text: paragraph, font: "regular" }], { size: 10.5 }); });
  }

  if (v.included.length || v.includedTwoWindow?.length) {
    w.heading("What is included");
    if (v.includedTwoWindow) {
      const section = w.sections;
      subheading(w, `${section}.1 Every pathway`);
      bullets(w, v.included);
      if (v.includedTwoWindow.length) { w.y -= 4; subheading(w, `${section}.2 Added with Two Window`); bullets(w, v.includedTwoWindow); }
    } else bullets(w, v.included);
  }

  w.heading("Our guarantee");
  if (v.guaranteeSection) {
    for (const row of v.guaranteeSection.rows) { w.text([{ text: `${row.label}: `, font: "bold" }, { text: row.text, font: "regular" }], { size: 10.5 }); w.y -= 4; }
    if (v.guaranteeSection.note) w.text([{ text: v.guaranteeSection.note, font: "regular" }], { size: 9.5 });
  } else {
    if (v.guaranteeIntro) { w.text([{ text: v.guaranteeIntro, font: "regular" }], { size: 10.5 }); w.y -= 4; }
    v.guarantee.forEach((item, index) => {
      w.text(index === 0 ? [{ text: "Your guarantee: ", font: "bold" }, { text: item, font: "regular" }] : [{ text: item, font: "regular" }], { size: 10.5 });
      w.y -= 4;
    });
    w.text([{ text: "What counts as an opportunity: ", font: "bold" }, { text: OPPORTUNITY_TEXT, font: "regular" }], { size: 9.5 });
  }

  w.heading("Your investment");
  investment(w, v.plan);

  w.heading("How to pay");
  const amount = v.pay?.amount ?? v.plan.lines[0].amount;
  table(w, [
    ...(v.pay
      ? BANK_ROWS.filter(([key]) => v.pay!.bank[key]).map(([key, label]) => ({ label, value: [{ text: v.pay!.bank[key], font: key === "accountNumber" || key === "routing" ? "bold" as const : "regular" as const }] }))
      : [{ label: "Account details", value: [{ text: "See your payment details in the portal", font: "regular" as const }] }]),
    { label: "Amount", value: [{ text: amount, font: "bold" }, ...(amountNote(v.plan) ? [{ text: amountNote(v.plan), font: "regular" as const }] : [])] },
    { label: "Payment reference", value: [{ text: v.reference, font: "bold" }, { text: "  use exactly this", font: "regular", color: C.muted }] },
  ]);
  w.y -= 8;
  w.text([{ text: "Your place is held until ", font: "bold" }, { text: v.heldUntil, font: "bold", color: C.goldText }, { text: ".", font: "bold" }], { size: 10.5 });
  w.y -= 4;
  w.text(v.termsUrl
    ? [{ text: "Paying confirms you accept the ", font: "regular" }, { text: "FUTXPERFORM Terms of Service", font: "regular", color: C.link, url: v.termsUrl }, { text: ": ", font: "regular" }, { text: v.termsUrl, font: "regular", color: C.link, url: v.termsUrl }]
    : [{ text: `${TERMS_LINE}.`, font: "regular" }], { size: 8.5, color: C.muted });

  w.heading("Next steps");
  NEXT_STEPS.forEach((step, index) => {
    w.ensure(15);
    const top = w.y;
    w.text([{ text: `${index + 1}.`, font: "regular" }], { size: 10.5, x: M.x + 2, width: 14, keep: false });
    w.y = top;
    w.text([{ text: step, font: "regular" }], { size: 10.5, x: M.x + 16, width: W - 16 });
  });

  w.y -= 14;
  w.text([{ text: CLOSING, font: "regular" }], { size: 10.5 });
  w.y -= 18;
  w.ensure(50);
  w.text([{ text: SIGNATURE[0], font: "bold" }], { size: 10.5 });
  for (const line of SIGNATURE.slice(1)) w.text([{ text: line, font: "regular" }], { size: 10.5 });

  footer(w, v);
  return { doc, drawn: w.drawn, pages: w.pages.length };
}

/** The text drawn on each page, in drawing order: what a reader sees. For tests. */
export const letterPageTexts = (drawn: readonly Drawn[], pages: number) => Array.from({ length: pages }, (_, index) => drawn.filter(item => item.page === index + 1).map(item => item.text).join(" "));

/** The Acceptance Letter for these values, as bytes (starts with %PDF). */
export async function renderLetterPdf(values: LetterValues): Promise<Uint8Array> {
  const { doc } = await composeLetter(values);
  doc.setTitle("FUTXPERFORM Acceptance Letter");
  doc.setAuthor("FUTXPERFORM");
  doc.setProducer("FUTXPERFORM welcome-pdf");
  doc.setCreator("FUTXPERFORM welcome-pdf");
  // Viewer hint: open at the top of page one.
  doc.catalog.set(PDFName.of("PageMode"), PDFName.of("UseNone"));
  return doc.save({ useObjectStreams: false });
}
