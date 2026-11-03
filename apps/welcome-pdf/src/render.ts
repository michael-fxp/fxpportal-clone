import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { PDFFont, PDFPage } from "pdf-lib";
import { blockText, resolveTemplate } from "./template";
import type { Block, Run } from "./template";
import type { WelcomeValues } from "./types";
import { ValidationError } from "./validate";

/**
 * Draws the Welcome PDF (plan 0067) with pdf-lib: pure JavaScript, so it runs on a Worker with no browser binding. A4, the four standard Helvetica fonts (WinAnsi, nothing to embed or
 * download), wrapped paragraphs, bullets, a rule, page breaks that keep a heading with the text under it, a gold bar at the top and a footer on every page.
 * The look is an approximation: the source gave text, heading levels, bold and italic only, so the structure and emphasis follow the Google Doc and the colours are the design system's
 * brand tokens (ink #17191c, muted #667085, line #d8dfeb, gold #cda249 with #916b1a for text).
 * `layout` (the lines and where they go) is separate from drawing so a test can read what will be on each page; a character the fonts cannot draw is a ValidationError.
 */
const PAGE = { width: 595.28, height: 841.89 }, MARGIN = { x: 56, top: 64, bottom: 64 };
const COLOR = { ink: rgb(0x17 / 255, 0x19 / 255, 0x1c / 255), muted: rgb(0x66 / 255, 0x70 / 255, 0x85 / 255), line: rgb(0xd8 / 255, 0xdf / 255, 0xeb / 255), gold: rgb(0xcd / 255, 0xa2 / 255, 0x49 / 255), goldText: rgb(0x91 / 255, 0x6b / 255, 0x1a / 255) };

type Style = { size: number; leading: number; before: number; after: number; color: typeof COLOR.ink; bold?: boolean; italic?: boolean; indent?: number; keepWithNext?: boolean };
const STYLE: Record<Exclude<Block["kind"], "rule">, Style> = {
  title: { size: 25, leading: 30, before: 0, after: 4, color: COLOR.ink, bold: true },
  subtitle: { size: 13, leading: 18, before: 0, after: 16, color: COLOR.goldText },
  heading: { size: 12, leading: 16, before: 18, after: 5, color: COLOR.ink, bold: true, keepWithNext: true },
  paragraph: { size: 10.5, leading: 15, before: 0, after: 7, color: COLOR.ink },
  bullet: { size: 10.5, leading: 15, before: 0, after: 3, color: COLOR.ink, indent: 16 },
};

export type Fonts = { regular: PDFFont; bold: PDFFont; italic: PDFFont; boldItalic: PDFFont };
export type DrawnLine = { page: number; text: string; x: number; y: number; size: number; font: keyof Fonts; color: typeof COLOR.ink; bullet?: boolean }
  | { page: number; rule: true; y: number };

const fontFor = (fonts: Fonts, run: Run, base: Style): [keyof Fonts, PDFFont] => {
  const bold = run.bold || base.bold, italic = run.italic || base.italic;
  const key: keyof Fonts = bold && italic ? "boldItalic" : bold ? "bold" : italic ? "italic" : "regular";
  return [key, fonts[key]];
};

/** The characters one font can draw. pdf-lib throws on the first it cannot; that becomes a ValidationError naming no value. */
function checkEncodable(fonts: Fonts, blocks: readonly Block[]) {
  for (const block of blocks) {
    if (block.kind === "rule") continue;
    const text = blockText(block);
    try { fonts.regular.encodeText(text); } catch { throw new ValidationError("the text has a character the PDF font cannot draw"); }
  }
}

/**
 * The width of a text in a font, one character at a time. pdf-lib's own `widthOfTextAtSize` subtracts kerning pairs ("Yo", "To"), but a PDF viewer draws a string without kerning,
 * so a word measured with kerning is shorter than it is drawn and the next word lands on top of it. Summing single characters matches what is drawn.
 */
const measure = (font: PDFFont, text: string, size: number) => [...text].reduce((total, character) => total + font.widthOfTextAtSize(character, size), 0);

type Word = { text: string; key: keyof Fonts; font: PDFFont; width: number; space: number };

/** Words of a block's runs with the font each one is drawn in; a word wider than the line is cut. */
function wordsOf(runs: readonly Run[], fonts: Fonts, style: Style, maxWidth: number): Word[] {
  const words: Word[] = [];
  for (const run of runs) {
    const [key, font] = fontFor(fonts, run, style);
    const parts = run.text.split(/(\s+)/).filter(part => part !== "");
    for (const part of parts) {
      if (/^\s+$/.test(part)) { if (words.length) words[words.length - 1].space = measure(font, " ", style.size); continue; }
      let rest = part;
      while (measure(font, rest, style.size) > maxWidth) {
        let cut = rest.length - 1;
        while (cut > 1 && measure(font, rest.slice(0, cut), style.size) > maxWidth) cut--;
        words.push({ text: rest.slice(0, cut), key, font, width: measure(font, rest.slice(0, cut), style.size), space: 0 });
        rest = rest.slice(cut);
      }
      words.push({ text: rest, key, font, width: measure(font, rest, style.size), space: 0 });
    }
    // Words from two runs that touch ("**Deemed Approved** according") keep no gap unless the text had a space.
  }
  return words;
}

/** Breaks words into lines no wider than `maxWidth`. A line is a list of words; a space follows a word only when the text had one. */
function wrap(words: readonly Word[], maxWidth: number): Word[][] {
  const lines: Word[][] = [[]];
  let used = 0;
  for (const word of words) {
    const line = lines[lines.length - 1], gap = line.length ? line[line.length - 1].space : 0;
    if (line.length && used + gap + word.width > maxWidth) { lines.push([word]); used = word.width; }
    else { line.push(word); used += gap + word.width; }
  }
  return lines;
}

/** Where every line goes, page by page. Pure given the fonts' measurements. */
export function layout(blocks: readonly Block[], fonts: Fonts): { lines: DrawnLine[]; pages: number } {
  checkEncodable(fonts, blocks);
  const lines: DrawnLine[] = [], width = PAGE.width - MARGIN.x * 2, top = PAGE.height - MARGIN.top;
  let page = 0, y = top;
  const room = (needed: number) => y - needed >= MARGIN.bottom;
  const newPage = () => { page++; y = top; };
  newPage();
  blocks.forEach((block, index) => {
    if (block.kind === "rule") {
      if (!room(22)) newPage();
      y -= 10; lines.push({ page, rule: true, y }); y -= 12;
      return;
    }
    const style = STYLE[block.kind], indent = style.indent ?? 0;
    const wrapped = wrap(wordsOf(block.runs, fonts, style, width - indent), width - indent);
    // A heading never sits alone at the bottom of a page: it needs room for its own lines and the first two lines of the text after it.
    const next = blocks[index + 1], nextStyle = next && next.kind !== "rule" ? STYLE[next.kind] : undefined;
    const needed = style.before + wrapped.length * style.leading + (style.keepWithNext && nextStyle ? nextStyle.leading * 2 : 0);
    if (!room(needed) && y < top) newPage();
    if (y < top) y -= style.before;
    wrapped.forEach((line, row) => {
      if (!room(style.leading)) newPage();
      y -= style.leading;
      const total = line.reduce((sum, word, i) => sum + word.width + (i < line.length - 1 ? word.space : 0), 0);
      let x = block.centered ? MARGIN.x + (width - total) / 2 : MARGIN.x + indent;
      if (block.kind === "bullet" && row === 0) lines.push({ page, text: "•", x: MARGIN.x + 3, y, size: style.size, font: "regular", color: COLOR.goldText, bullet: true });
      for (const [i, word] of line.entries()) {
        lines.push({ page, text: word.text, x, y, size: style.size, font: word.key, color: style.color });
        x += word.width + (i < line.length - 1 ? word.space : 0);
      }
    });
    y -= style.after;
  });
  return { lines, pages: page };
}

/** The text of each drawn line, joined by page: what a reader of the PDF sees. For tests. */
export function pageTexts(lines: readonly DrawnLine[], pages: number): string[] {
  return Array.from({ length: pages }, (_, index) => {
    const rows = new Map<number, string[]>();
    for (const line of lines) if (line.page === index + 1 && "text" in line) rows.set(line.y, [...(rows.get(line.y) ?? []), line.text]);
    return [...rows.entries()].sort((a, b) => b[0] - a[0]).map(([, words]) => words.join(" ")).join("\n");
  });
}

async function loadFonts(doc: PDFDocument): Promise<Fonts> {
  return { regular: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold), italic: await doc.embedFont(StandardFonts.HelveticaOblique), boldItalic: await doc.embedFont(StandardFonts.HelveticaBoldOblique) };
}

/** The laid out document for a set of values (no bytes yet). */
export async function compose(values: WelcomeValues) {
  const doc = await PDFDocument.create(), fonts = await loadFonts(doc);
  const blocks = resolveTemplate(values), { lines, pages } = layout(blocks, fonts);
  return { doc, fonts, blocks, lines, pages };
}

function decorate(page: PDFPage, fonts: Fonts, number: number, pages: number) {
  page.drawRectangle({ x: 0, y: PAGE.height - 8, width: PAGE.width, height: 8, color: COLOR.gold });
  const footer = `FUTXPERFORM  |  Welcome guide  |  Page ${number} of ${pages}`;
  const width = measure(fonts.regular, footer, 8);
  page.drawText(footer, { x: (PAGE.width - width) / 2, y: 30, size: 8, font: fonts.regular, color: COLOR.muted });
}

/** The Welcome PDF for these values, as bytes (starts with %PDF). Throws a ValidationError for a value the fonts cannot draw or an empty value. */
export async function renderWelcomePdf(values: WelcomeValues): Promise<Uint8Array> {
  const { doc, fonts, lines, pages } = await compose(values);
  doc.setTitle("Welcome to FUTXPERFORM");
  doc.setAuthor("FUTXPERFORM");
  doc.setProducer("FUTXPERFORM welcome-pdf");
  doc.setCreator("FUTXPERFORM welcome-pdf");
  const sheets = Array.from({ length: pages }, () => doc.addPage([PAGE.width, PAGE.height]));
  for (const line of lines) {
    const sheet = sheets[line.page - 1];
    if ("rule" in line) sheet.drawLine({ start: { x: MARGIN.x, y: line.y }, end: { x: PAGE.width - MARGIN.x, y: line.y }, thickness: 0.75, color: COLOR.line });
    else sheet.drawText(line.text, { x: line.x, y: line.y, size: line.size, font: fonts[line.font], color: line.color });
  }
  sheets.forEach((sheet, index) => decorate(sheet, fonts, index + 1, pages));
  return doc.save({ useObjectStreams: false });
}
