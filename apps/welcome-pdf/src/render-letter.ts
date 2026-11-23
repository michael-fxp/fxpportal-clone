import { PDFDocument, PDFName, PDFString, StandardFonts, rgb } from "pdf-lib";
import type { PDFFont, PDFPage, RGB } from "pdf-lib";
import type { LetterValues } from "./types";

/**
 * The Acceptance Letter PDF (issue #152), drawn with pdf-lib like the Welcome PDF: A4, the standard Helvetica fonts, no browser. The layout follows the mock
 * (docs/6-delivery-planning/assets/0109_acceptance_letter_mock.png): header with date and reference, headline, goal, three boxes, pathway, what's included, the two investment
 * boxes with the Selected badge, guarantee, the confirm table, the deadline, next steps, the case study with a clickable link, signature and footer. Long text wraps and the
 * letter continues on a new page when a block does not fit.
 * The standard fonts draw WinAnsi only (Latin-1 accents, the euro sign, curly quotes): any other character is drawn without its accent when it has a plain form (ł, ș), else "?".
 * Fixed copy (next steps, opportunity, signature, footer) lives here; everything per player comes in `LetterValues`.
 */
const PAGE = { width: 595.28, height: 841.89 }, M = { x: 48, top: 52, bottom: 64 };
const W = PAGE.width - M.x * 2;
const hex = (value: number) => rgb(((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255);
const C = { ink: hex(0x17191c), muted: hex(0x667085), line: hex(0xd8dfeb), gold: hex(0xcda249), goldText: hex(0x916b1a), paper: hex(0xfbfaf6), white: hex(0xffffff), link: hex(0x916b1a) };

export const OPPORTUNITY_TEXT = "One at the level we set together, tested against real club feedback in both directions. If clubs are interested, we push higher. If they need to see more, the target moves to where clubs are saying yes.";
export const NEXT_STEPS = [
  "Log in to your portal (details sent with this letter). Your pathway and payment details are waiting there",
  "Accept the Terms of Service, then pay using your reference and upload your confirmation",
  "Start building your profile straight away",
  "We verify your payment, and your team starts",
] as const;
export const CLOSING = "Our job is simple: open the right doors, and be straight with you at every step. Welcome in.";
export const SIGNATURE = ["Jaden Gasking", "Founder and Director", "FUTXPERFORM LTD"] as const;
export const FOOTER = "Full terms: Networking Program Terms of Service.";
export const CURRENCY_NOTE = "Amounts are in euros. Your portal shows the amount in your local currency.";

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
  constructor(readonly doc: PDFDocument, readonly fonts: Fonts) { this.newPage(); }
  get page() { return this.pages[this.pages.length - 1]; }
  newPage() {
    const page = this.doc.addPage([PAGE.width, PAGE.height]);
    page.drawRectangle({ x: 0, y: 0, width: PAGE.width, height: PAGE.height, color: C.paper });
    this.pages.push(page);
    this.y = PAGE.height - M.top;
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
  heading(label: string) {
    this.ensure(60);
    this.y -= 16;
    this.text([{ text: label.toUpperCase(), font: "bold" }], { size: 8.5, color: C.goldText, keep: false });
    this.y -= 3;
  }
  box(x: number, top: number, width: number, height: number, border = C.line, thickness = 0.75) {
    this.page.drawRectangle({ x, y: top - height, width, height, borderColor: border, borderWidth: thickness, color: C.white });
  }
}

const PAD = 10;
/** Boxes side by side: a muted label over bold text. All in one row share the row's height. */
function boxRow(w: Writer, cells: readonly { label: string; value: Seg[] }[]) {
  const gap = 10, width = (W - gap * (cells.length - 1)) / cells.length, inner = width - PAD * 2;
  const heights = cells.map(cell => PAD + 8.5 * 1.42 + 2 + w.height(cell.value, 10.5, inner) + PAD);
  const height = Math.max(...heights);
  w.ensure(height + 8);
  const top = w.y;
  cells.forEach((cell, index) => {
    const x = M.x + index * (width + gap);
    w.box(x, top, width, height);
    w.y = top - PAD;
    w.text([{ text: cell.label, font: "regular" }], { size: 8.5, x: x + PAD, width: inner, color: C.muted, keep: false });
    w.y -= 2;
    w.text(cell.value, { size: 10.5, x: x + PAD, width: inner, keep: false });
  });
  w.y = top - height - 8;
}

function investment(w: Writer, v: LetterValues) {
  const gap = 10, width = (W - gap) / 2, inner = width - PAD * 2, priceSize = 17;
  const cells = [
    { key: "full" as const, label: "Full payment", price: v.fullPrice, caption: "" },
    { key: "split" as const, label: v.splitIsQuote ? "Split payment (quote)" : "Split payment", price: v.splitPrice, caption: v.splitCaption },
  ];
  const heights = cells.map(cell => PAD + 8.5 * 1.42 + 4 + w.height([{ text: cell.price, font: "bold" }], priceSize, inner, priceSize * 1.25) + (cell.caption ? 4 + w.height([{ text: cell.caption, font: "regular" }], 8.5, inner) : 0) + PAD);
  const height = Math.max(...heights, 64);
  w.ensure(height + 30);
  const top = w.y - 6;
  cells.forEach((cell, index) => {
    const x = M.x + index * (width + gap), selected = v.selected === cell.key;
    w.box(x, top, width, height, selected ? C.gold : C.line, selected ? 1.2 : 0.75);
    if (selected) {
      const label = "SELECTED", size = 7, labelWidth = measure(w.fonts.bold, label, size) + 12;
      w.page.drawRectangle({ x: x + width - labelWidth - 8, y: top - 5, width: labelWidth, height: 12, color: C.gold });
      w.page.drawText(label, { x: x + width - labelWidth - 2, y: top - 1.5, size, font: w.fonts.bold, color: C.white });
      w.drawn.push({ page: w.pages.length, text: label });
    }
    w.y = top - PAD;
    w.text([{ text: cell.label, font: "regular" }], { size: 8.5, x: x + PAD, width: inner, color: C.muted, keep: false });
    w.y -= 4;
    w.text([{ text: cell.price, font: "bold" }], { size: priceSize, leading: priceSize * 1.25, x: x + PAD, width: inner, keep: false });
    if (cell.caption) { w.y -= 4; w.text([{ text: cell.caption, font: "regular" }], { size: 8.5, x: x + PAD, width: inner, color: C.muted, keep: false }); }
  });
  w.y = top - height - 4;
  w.text([{ text: CURRENCY_NOTE, font: "regular" }], { size: 8, color: C.muted });
}

function table(w: Writer, rows: readonly { label: string; value: Seg[] }[]) {
  const labelWidth = 150, valueWidth = W - labelWidth - 16;
  for (const row of rows) {
    const height = Math.max(w.height(row.value, 10, valueWidth), 14) + 12;
    w.ensure(height);
    const top = w.y;
    w.y = top - 6;
    w.text([{ text: row.label.toUpperCase(), font: "bold" }], { size: 7.5, x: M.x + 8, width: labelWidth - 8, color: C.muted, leading: 14, keep: false });
    w.y = top - 6;
    w.text(row.value, { size: 10, x: M.x + labelWidth + 16, width: valueWidth, leading: 14, keep: false });
    w.y = top - height;
    w.rule();
  }
}

function header(w: Writer, v: LetterValues) {
  const top = w.y;
  w.text([{ text: "FUTXPERFORM", font: "bold" }], { size: 16, keep: false });
  w.text([{ text: "Acceptance Letter", font: "regular" }], { size: 10, color: C.goldText, keep: false });
  const left = w.y;
  w.y = top;
  w.text([{ text: v.issuedOn, font: "regular" }], { size: 9, color: C.muted, align: "right", keep: false });
  w.text([{ text: "Ref ", font: "regular", color: C.muted }, { text: v.reference, font: "bold" }], { size: 9, align: "right", keep: false });
  w.y = Math.min(left, w.y) - 12;
  w.rule(C.gold, 1);
  w.y -= 10;
}

/** The laid out letter: the document, what was drawn and the page count. */
export async function composeLetter(v: LetterValues) {
  const doc = await PDFDocument.create();
  const fonts: Fonts = { regular: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold), italic: await doc.embedFont(StandardFonts.HelveticaOblique),
    mono: await doc.embedFont(StandardFonts.Courier), monoBold: await doc.embedFont(StandardFonts.CourierBold), monoItalic: await doc.embedFont(StandardFonts.CourierOblique) };
  const w = new Writer(doc, fonts);
  header(w, v);
  w.text([{ text: `${v.headlineName}, YOU'VE BEEN ACCEPTED.`, font: "bold" }], { size: 24, leading: 30 });
  w.y -= 4;
  w.text([
    { text: "Following your strategy call on ", font: "regular" }, { text: v.strategyCallOn, font: "bold" }, { text: ", we're offering you a place on the ", font: "regular" },
    { text: v.packageLabel, font: "bold" }, { text: `, ${v.windows}. This letter sets out what we agreed, what happens next and how to confirm your place.`, font: "regular" },
  ], { size: 10.5 });

  w.heading("Your goal");
  w.text([{ text: `“${v.goal}”`, font: "italic" }], { size: 10.5 });
  w.y -= 8;
  boxRow(w, [
    { label: "Where you are now", value: [{ text: v.playingLevelDetail ? `${v.playingLevel} (${v.playingLevelDetail})` : v.playingLevel, font: "bold" }] },
    { label: "Target for your first move", value: [{ text: v.targetLevel, font: "bold" }] },
  ]);
  if (v.firstMove) boxRow(w, [{ label: "What the first move must achieve", value: [{ text: v.firstMove, font: "bold" }] }]);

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
  investment(w, v);

  w.heading("Our guarantee");
  if (v.guaranteeIntro) { w.text([{ text: v.guaranteeIntro, font: "regular" }], { size: 10.5 }); w.y -= 4; }
  w.text([{ text: "What counts as an opportunity: ", font: "bold" }, { text: OPPORTUNITY_TEXT, font: "regular" }], { size: 9.5 });
  w.y -= 2;
  w.text([{ text: "Full terms in the Networking Program Terms of Service.", font: "regular" }], { size: 8, color: C.muted });

  w.heading("How to confirm your place");
  table(w, [
    { label: "Terms of Service", value: [{ text: "Accept them in your portal", font: "regular" }] },
    { label: "Account details", value: [{ text: "See your payment details in the portal", font: "regular" }] },
    { label: "Amount now", value: [{ text: v.amountNow, font: "bold" }, ...(v.amountNowNote ? [{ text: ` ${v.amountNowNote}`, font: "regular" as const }] : [])] },
    ...(v.secondPayment ? [{ label: "Second payment", value: [{ text: v.secondPayment, font: "regular" as const }] }] : []),
    { label: "Payment reference", value: [{ text: v.reference, font: "bold" }, { text: "  use exactly this", font: "regular", color: C.muted }] },
  ]);
  w.y -= 8;
  w.text([{ text: "Your place is held until ", font: "bold" }, { text: v.heldUntil, font: "bold", color: C.goldText }, { text: ".", font: "bold" }], { size: 10.5 });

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

  // Footer on every page.
  w.pages.forEach((page, index) => {
    page.drawRectangle({ x: 0, y: PAGE.height - 6, width: PAGE.width, height: 6, color: C.gold });
    page.drawLine({ start: { x: M.x, y: 44 }, end: { x: M.x + W, y: 44 }, thickness: 0.5, color: C.line });
    page.drawText(FOOTER, { x: M.x, y: 30, size: 7.5, font: fonts.regular, color: C.muted });
    const number = `Page ${index + 1} of ${w.pages.length}`;
    page.drawText(number, { x: M.x + W - measure(fonts.regular, number, 7.5), y: 30, size: 7.5, font: fonts.regular, color: C.muted });
  });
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
