import { PDFDocument, PDFName, PDFString, StandardFonts, rgb } from "pdf-lib";
import type { PDFFont, PDFImage, PDFPage, RGB } from "pdf-lib";
import { LOGO_PNG_BASE64 } from "./logo-png";
import type { LetterPlan, LetterValues } from "./types";

/**
 * The Acceptance Letter PDF (issues #152, #178), drawn with pdf-lib like the Welcome PDF: A4, the standard Helvetica fonts, no browser. Issue #178 puts it on the FXP letterhead:
 * page 1 has the logo, the wordmark and the company block; later pages a slim header; every page a grey footer band; the section headings are numbered and gold. Then the headline,
 * goal, current level, why this pathway, what's included, the chosen plan only, the guarantee by program, how to pay (the offer currency's bank details, the amount and the
 * reference), the terms small print, the deadline, next steps, the case study with a clickable link and the signature. Long text wraps and the letter continues on a new page when a
 * block does not fit.
 * The standard fonts draw WinAnsi only (Latin-1 accents, the euro sign, curly quotes): any other character is drawn without its accent when it has a plain form (ł, ș), else "?".
 * Fixed copy (next steps, opportunity, signature, letterhead) lives here; everything per player comes in `LetterValues`.
 * The logo is the design system's badge (src/logo-png.ts); the company block holds the company name only until the owner supplies the letterhead artwork and details.
 */
const PAGE = { width: 595.28, height: 841.89 }, M = { x: 48, top: 52, bottom: 66 };
const W = PAGE.width - M.x * 2;
const hex = (value: number) => rgb(((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255);
const C = { ink: hex(0x17191c), muted: hex(0x667085), line: hex(0xd8dfeb), gold: hex(0xcda249), goldText: hex(0x916b1a), paper: hex(0xfbfaf6), white: hex(0xffffff), link: hex(0x916b1a), band: hex(0xebebe8), bandText: hex(0x4d5562) };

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

  w.heading("Your goal");
  // Issue #200: the letter opening (goal sentence and struggle paragraph) replaces the quoted goal; an older payload without it keeps the quote.
  w.text(v.opening ? [{ text: v.opening, font: "regular" }] : [{ text: `“${v.goal}”`, font: "italic" }], { size: 10.5 });
  w.y -= 8;
  labelBox(w, "Where you are now", [{ text: v.playingLevelDetail ? `${v.playingLevel} (${v.playingLevelDetail})` : v.playingLevel, font: "bold" }]);

  w.heading(`Why the ${v.packageLabel}`);
  w.text([{ text: v.pathway, font: "regular" }], { size: 10.5 });

  if (v.included.length) {
    w.heading("What's included");
    for (const item of v.included) {
      w.ensure(15);
      const top = w.y;
      w.text([{ text: "•", font: "regular", color: C.goldText }], { size: 10.5, x: M.x + 2, width: 10, keep: false });
      w.y = top;
      w.text([{ text: item, font: "regular" }], { size: 10.5, x: M.x + 16, width: W - 16 });
    }
  }

  w.heading("Your investment");
  investment(w, v.plan);

  w.heading("Our guarantee");
  if (v.guaranteeIntro) { w.text([{ text: v.guaranteeIntro, font: "regular" }], { size: 10.5 }); w.y -= 4; }
  v.guarantee.forEach((item, index) => {
    w.text(index === 0 ? [{ text: "Your guarantee: ", font: "bold" }, { text: item, font: "regular" }] : [{ text: item, font: "regular" }], { size: 10.5 });
    w.y -= 4;
  });
  w.text([{ text: "What counts as an opportunity: ", font: "bold" }, { text: OPPORTUNITY_TEXT, font: "regular" }], { size: 9.5 });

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

  if (v.caseStudy) {
    const story = v.caseStudy;
    w.heading("A player in your position");
    const segs: Seg[] = [{ text: `${story.name}: `, font: "bold" }, { text: `${story.text}${story.sameRoute ? " Same route, same plan." : ""} `, font: "regular" }, { text: "Watch the story", font: "bold", color: C.link, url: story.url }];
    const height = w.height(segs, 10, W - PAD * 2) + PAD * 2;
    w.ensure(height + 4);
    const top = w.y;
    w.box(M.x, top, W, height);
    w.y = top - PAD;
    w.text(segs, { size: 10, x: M.x + PAD, width: W - PAD * 2, keep: false });
    w.y = top - height;
  }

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
