import { PDFDocument, PDFString, StandardFonts, rgb } from "pdf-lib";
import type { PDFFont, PDFImage, PDFPage, RGB } from "pdf-lib";
import type { CvAnswers } from "@/lib/cv-answers";
import { buildFxpCvTemplate } from "@/lib/cv-template";

/**
 * Issue #182: FXP-branded Player CV PDF renderer using pdf-lib (A4, standard Helvetica fonts, no browser required).
 * Brand palette matches FUTXPERFORM's dark obsidian + gold + warm paper identity (as in apps/welcome-pdf).
 * Never renders personal player email, phone, WhatsApp, or reference contact details.
 * Always renders:
 * - FUTXPERFORM header with player name & position (+ optional photo)
 * - Name, position, DOB (DD/MM/YYYY), nationality, clubs and stats
 * - Highlight-video link slot (clickable URI link when approved, or Pending)
 * - Contact block: "Player enquiries: players@futxperform.com"
 * - Footer on every page: "Profile prepared by FUTXPERFORM."
 */
const PAGE = { width: 595.28, height: 841.89 };
const M = { x: 44, top: 44, bottom: 56 };
const W = PAGE.width - M.x * 2;
const hex = (v: number) => rgb(((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255);
const C = {
  obsidian: hex(0x14161a),
  ink: hex(0x17191c),
  muted: hex(0x5c6470),
  line: hex(0xdce2ec),
  gold: hex(0xcda249),
  goldText: hex(0x8c6514),
  paper: hex(0xfbfaf6),
  white: hex(0xffffff),
  soft: hex(0xf2efe6),
};

export type DrawnText = { page: number; text: string; url?: string };
export type CvPdfPhoto = { bytes: Uint8Array; mime: string };

/** Encodes a string safely for WinAnsi standard PDF fonts. */
function drawable(font: PDFFont, text: string): string {
  let out = "";
  for (const ch of text) {
    try { font.encodeText(ch); out += ch; continue; } catch { /* fallback */ }
    const plain = ch.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
    const mapped = ({ "\u0142": "l", "\u0141": "L", "\u0111": "d", "\u0110": "D", "\u00f8": "o", "\u0131": "i" } as Record<string, string>)[ch] ?? plain;
    try { font.encodeText(mapped); out += mapped || "?"; } catch { out += "?"; }
  }
  return out;
}

function wrapText(font: PDFFont, raw: string, size: number, maxWidth: number): string[] {
  const safe = drawable(font, raw);
  const paragraphs = safe.split(/\r?\n/);
  const lines: string[] = [];
  for (const paragraph of paragraphs) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) { if (lines.length) lines.push(""); continue; }
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        if (font.widthOfTextAtSize(word, size) <= maxWidth) {
          current = word;
        } else {
          let rest = word;
          while (font.widthOfTextAtSize(rest, size) > maxWidth && rest.length > 1) {
            let cut = rest.length - 1;
            while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > maxWidth) cut--;
            lines.push(rest.slice(0, cut));
            rest = rest.slice(cut);
          }
          current = rest;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines.length ? lines : [""];
}

class CvWriter {
  pages: PDFPage[] = [];
  drawn: DrawnText[] = [];
  y = 0;

  constructor(readonly doc: PDFDocument, readonly regular: PDFFont, readonly bold: PDFFont) {
    this.newPage();
  }

  get page() { return this.pages[this.pages.length - 1]; }

  newPage() {
    const page = this.doc.addPage([PAGE.width, PAGE.height]);
    page.drawRectangle({ x: 0, y: 0, width: PAGE.width, height: PAGE.height, color: C.paper });
    this.pages.push(page);
    this.y = PAGE.height - M.top;
  }

  ensure(height: number) {
    if (this.y - height < M.bottom) this.newPage();
  }

  drawText(text: string, opts: { x: number; y: number; size: number; bold?: boolean; color?: RGB; url?: string }) {
    const font = opts.bold ? this.bold : this.regular;
    const safe = drawable(font, text);
    if (!safe.trim()) return;
    this.page.drawText(safe, { x: opts.x, y: opts.y, size: opts.size, font, color: opts.color ?? C.ink });
    if (opts.url) {
      const width = font.widthOfTextAtSize(safe, opts.size);
      this.page.drawLine({ start: { x: opts.x, y: opts.y - 1.5 }, end: { x: opts.x + width, y: opts.y - 1.5 }, thickness: 0.7, color: opts.color ?? C.goldText });
      const annot = this.doc.context.register(this.doc.context.obj({
        Type: "Annot", Subtype: "Link", Rect: [opts.x, opts.y - 3, opts.x + width, opts.y + opts.size + 3], Border: [0, 0, 0],
        A: { Type: "Action", S: "URI", URI: PDFString.of(opts.url) },
      }));
      this.page.node.addAnnot(annot);
    }
    this.drawn.push({ page: this.pages.length, text: safe, url: opts.url });
  }

  sectionHeading(label: string) {
    this.ensure(42);
    this.y -= 14;
    this.drawText(label.toUpperCase(), { x: M.x, y: this.y, size: 8.5, bold: true, color: C.goldText });
    this.y -= 5;
    this.page.drawLine({ start: { x: M.x, y: this.y }, end: { x: M.x + W, y: this.y }, thickness: 0.75, color: C.line });
    this.y -= 12;
  }

  paragraph(text: string, opts: { size?: number; bold?: boolean; color?: RGB; x?: number; width?: number; url?: string } = {}) {
    const size = opts.size ?? 10, leading = size * 1.45, x = opts.x ?? M.x, width = opts.width ?? W;
    const font = opts.bold ? this.bold : this.regular;
    const lines = wrapText(font, text, size, width);
    for (const line of lines) {
      this.ensure(leading);
      this.drawText(line, { x, y: this.y, size, bold: opts.bold, color: opts.color, url: opts.url });
      this.y -= leading;
    }
  }
}

async function embedPhoto(doc: PDFDocument, photo?: CvPdfPhoto | null): Promise<PDFImage | null> {
  if (!photo || !photo.bytes.byteLength) return null;
  try {
    if (photo.mime === "image/jpeg") return await doc.embedJpg(photo.bytes);
    if (photo.mime === "image/png") return await doc.embedPng(photo.bytes);
    return null;
  } catch {
    return null;
  }
}

/**
 * Generates an FXP-branded Player CV PDF from submitted form answers and an optional approved highlight video URL.
 */
export async function renderFxpCvPdf(
  answers: CvAnswers,
  options: { highlightVideoUrl?: string | null; photo?: CvPdfPhoto | null } = {},
): Promise<{ bytes: Uint8Array; drawn: DrawnText[] }> {
  const data = buildFxpCvTemplate(answers, { highlightVideoUrl: options.highlightVideoUrl });
  const doc = await PDFDocument.create();
  doc.setTitle(`${data.name || "Player"} — ${data.brand} Player CV`);
  doc.setAuthor(data.brand);
  doc.setCreator(data.brand);
  doc.setProducer(data.brand);

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const w = new CvWriter(doc, regular, bold);
  const photo = await embedPhoto(doc, options.photo);

  // --- Branded FXP Dark Obsidian + Gold Header Band ---
  const headerHeight = 114;
  const headerBottom = PAGE.height - headerHeight;
  w.page.drawRectangle({ x: 0, y: headerBottom, width: PAGE.width, height: headerHeight, color: C.obsidian });
  w.page.drawRectangle({ x: 0, y: headerBottom, width: PAGE.width, height: 3.5, color: C.gold });

  let textX = M.x;
  let textWidth = W;
  if (photo) {
    const size = 72;
    const photoX = M.x;
    const photoY = headerBottom + (headerHeight - size) / 2;
    w.page.drawRectangle({ x: photoX - 2, y: photoY - 2, width: size + 4, height: size + 4, color: C.gold });
    const dims = photo.scaleToFit(size, size);
    w.page.drawImage(photo, { x: photoX + (size - dims.width) / 2, y: photoY + (size - dims.height) / 2, width: dims.width, height: dims.height });
    textX = M.x + size + 18;
    textWidth = W - size - 18;
  }

  w.drawText(data.brand, { x: textX, y: PAGE.height - 32, size: 9, bold: true, color: C.gold });
  const nameLines = wrapText(bold, data.name || "Player Profile", 22, textWidth);
  w.drawText(nameLines[0], { x: textX, y: PAGE.height - 60, size: 22, bold: true, color: C.white });
  if (data.position) {
    w.drawText(data.position.toUpperCase(), { x: textX, y: PAGE.height - 82, size: 11, bold: true, color: C.gold });
  }
  w.drawText("OFFICIAL PLAYER CV", { x: PAGE.width - M.x - bold.widthOfTextAtSize("OFFICIAL PLAYER CV", 8), y: PAGE.height - 32, size: 8, bold: true, color: C.muted });

  w.y = headerBottom - 20;

  // --- Player Details Grid ---
  w.sectionHeading("Player Profile");
  const profileItems: [string, string][] = [
    ["Date of Birth", data.dob || "—"],
    ["Nationality", data.nationality || "—"],
    ["Place of Birth", data.placeOfBirth || "—"],
    ["Current Club", data.currentClub || "Free Agent"],
    ["Height", data.height || "—"],
    ["Weight", data.weight || "—"],
    ["Preferred Foot", data.foot || "—"],
  ];
  const cols = 3;
  const colGap = 10;
  const colW = (W - colGap * (cols - 1)) / cols;
  const cellH = 38;
  for (let i = 0; i < profileItems.length; i += cols) {
    w.ensure(cellH + 8);
    const row = profileItems.slice(i, i + cols);
    const top = w.y;
    row.forEach(([label, value], colIdx) => {
      const x = M.x + colIdx * (colW + colGap);
      w.page.drawRectangle({ x, y: top - cellH, width: colW, height: cellH, color: C.white, borderColor: C.line, borderWidth: 0.75 });
      w.drawText(label.toUpperCase(), { x: x + 8, y: top - 13, size: 7.5, bold: true, color: C.muted });
      const valLines = wrapText(bold, value, 10, colW - 16);
      w.drawText(valLines[0], { x: x + 8, y: top - 28, size: 10, bold: true, color: C.ink });
    });
    w.y = top - cellH - 8;
  }

  // --- Stats Section ---
  const hasMatchStats = Boolean(data.stats.season || data.stats.appearances || data.stats.goals || data.stats.assists);
  if (hasMatchStats) {
    w.sectionHeading(data.stats.season ? `Stats (${data.stats.season})` : "Stats");
    const statItems: [string, string][] = [
      ["Appearances", data.stats.appearances || "—"],
      ["Goals", data.stats.goals || "—"],
      ["Assists", data.stats.assists || "—"],
    ];
    const statW = (W - colGap * 2) / 3;
    const statH = 42;
    w.ensure(statH + 8);
    const top = w.y;
    statItems.forEach(([label, value], idx) => {
      const x = M.x + idx * (statW + colGap);
      w.page.drawRectangle({ x, y: top - statH, width: statW, height: statH, color: C.soft, borderColor: C.gold, borderWidth: 0.75 });
      w.drawText(label.toUpperCase(), { x: x + 10, y: top - 14, size: 7.5, bold: true, color: C.goldText });
      w.drawText(value, { x: x + 10, y: top - 32, size: 14, bold: true, color: C.ink });
    });
    w.y = top - statH - 8;
  }

  // --- Highlight Video Link Slot (Always present) ---
  w.sectionHeading("Highlight Video");
  w.ensure(42);
  const videoTop = w.y;
  const videoH = 34;
  w.page.drawRectangle({ x: M.x, y: videoTop - videoH, width: W, height: videoH, color: C.white, borderColor: data.highlightVideoUrl ? C.gold : C.line, borderWidth: 0.9 });
  if (data.highlightVideoUrl) {
    w.drawText("Watch highlight video:", { x: M.x + 10, y: videoTop - 13, size: 8, bold: true, color: C.goldText });
    const linkText = wrapText(bold, data.highlightVideoUrl, 9.5, W - 20)[0];
    w.drawText(linkText, { x: M.x + 10, y: videoTop - 26, size: 9.5, bold: true, color: C.goldText, url: data.highlightVideoUrl });
  } else {
    w.drawText(data.highlightVideoLabel, { x: M.x + 10, y: videoTop - 21, size: 9.5, color: C.muted });
  }
  w.y = videoTop - videoH - 8;

  // --- Club History ---
  w.sectionHeading("Club History");
  if (data.clubs.length) {
    for (const club of data.clubs) {
      w.ensure(22);
      const yearsWidth = 96;
      w.drawText(club.years || "—", { x: M.x, y: w.y, size: 9.5, bold: true, color: C.goldText });
      w.drawText(club.name, { x: M.x + yearsWidth, y: w.y, size: 10, bold: true, color: C.ink });
      if (club.country) {
        const nameW = bold.widthOfTextAtSize(drawable(bold, club.name), 10);
        w.drawText(` — ${club.country}`, { x: M.x + yearsWidth + nameW, y: w.y, size: 9.5, color: C.muted });
      }
      w.y -= 18;
    }
  } else {
    w.paragraph("No club history recorded.", { color: C.muted });
  }

  // --- Languages ---
  if (data.languages.length) {
    w.sectionHeading("Languages");
    const langText = data.languages.map(l => (l.level ? `${l.name} (Level ${l.level}/5)` : l.name)).join("   •   ");
    w.paragraph(langText, { size: 10 });
  }

  // --- Achievements ---
  if (data.achievements.length) {
    w.sectionHeading(data.achievementTitle);
    for (const item of data.achievements) {
      w.paragraph(`•  ${item}`, { size: 10 });
    }
  }

  // --- Profile Summary / About ---
  if (data.aboutMe) {
    w.sectionHeading("Player Summary");
    w.paragraph(data.aboutMe, { size: 10 });
  }

  // --- References (Name and Role ONLY — never personal phone or email) ---
  if (data.references.length) {
    w.sectionHeading("References");
    for (const ref of data.references) {
      w.paragraph(ref.role ? `${ref.name} — ${ref.role}` : ref.name, { size: 10 });
    }
  }

  // --- Contact Block (FXP Enquiries ONLY — never personal email or WhatsApp) ---
  w.ensure(56);
  w.y -= 10;
  const contactH = 38;
  const contactTop = w.y;
  w.page.drawRectangle({ x: M.x, y: contactTop - contactH, width: W, height: contactH, color: C.obsidian });
  w.page.drawRectangle({ x: M.x, y: contactTop - contactH, width: 4, height: contactH, color: C.gold });
  w.drawText(data.contactBlock, { x: M.x + 14, y: contactTop - 23, size: 10.5, bold: true, color: C.white });
  w.y = contactTop - contactH - 8;

  // --- Footer on Every Page ---
  w.pages.forEach((page, index) => {
    page.drawLine({ start: { x: M.x, y: 38 }, end: { x: M.x + W, y: 38 }, thickness: 0.6, color: C.line });
    const footerText = drawable(regular, data.footer);
    page.drawText(footerText, { x: M.x, y: 24, size: 8.5, font: regular, color: C.muted });
    w.drawn.push({ page: index + 1, text: footerText });
    const pageLabel = `Page ${index + 1} of ${w.pages.length}`;
    page.drawText(pageLabel, { x: PAGE.width - M.x - regular.widthOfTextAtSize(pageLabel, 8.5), y: 24, size: 8.5, font: regular, color: C.muted });
  });

  const bytes = await doc.save();
  return { bytes, drawn: w.drawn };
}
