/**
 * Plan 0113: synthetic CV fixtures with FAKE values only (no real player, no real CV). Run `pnpm fixtures`; the outputs are committed under test/fixtures/ and approved
 * by the owner in the PR. Each file is written with raw content streams (uncompressed) so the layout the tests rely on is explicit here.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import jpeg from "jpeg-js";
import { Font, Encodings } from "@pdf-lib/standard-fonts";
import { PDFDocument, PDFName, PDFString, StandardFonts, type PDFRef } from "pdf-lib";
import { FAKE } from "../tests/fake-player";

const OUT = resolve(import.meta.dirname, "../test/fixtures");
const A4: [number, number] = [595.28, 841.89];
const A3: [number, number] = [841.89, 1190.55];

/** WinAnsi string literal for a content stream. */
const lit = (s: string) => `(${Array.from(s, ch => { const c = Encodings.WinAnsi.encodeUnicodeCodePoint(ch.codePointAt(0)!).code; return c === 0x28 || c === 0x29 || c === 0x5c ? `\\${String.fromCharCode(c)}` : c < 32 || c > 126 ? `\\${c.toString(8).padStart(3, "0")}` : String.fromCharCode(c); }).join("")})`;
/** 2-byte hex string (code = Unicode code point) for the Identity-H fixture font. */
const hex = (s: string) => `<${Array.from(s, ch => ch.codePointAt(0)!.toString(16).padStart(4, "0")).join("")}>`;

type Fonts = Record<string, PDFRef>;
async function newDoc() {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const helv = (await doc.embedFont(StandardFonts.Helvetica)).ref;
  const bold = (await doc.embedFont(StandardFonts.HelveticaBold)).ref;
  return { doc, fonts: { F1: helv, F2: bold } as Fonts };
}
function addPage(doc: PDFDocument, size: [number, number], content: string | string[], resources: Record<string, unknown>) {
  const page = doc.addPage(size);
  const ctx = doc.context;
  const parts = (Array.isArray(content) ? content : [content]).map(c => ctx.register(ctx.stream(c)));
  page.node.set(PDFName.of("Contents"), parts.length === 1 ? parts[0] : ctx.obj(parts));
  page.node.set(PDFName.of("Resources"), ctx.obj(resources as never));
  return page;
}
const fontRes = (fonts: Fonts, extra: Record<string, unknown> = {}) => ({ Font: fonts, ...extra });
const save = async (name: string, doc: PDFDocument) => { await writeFile(resolve(OUT, name), await doc.save({ useObjectStreams: false })); console.log("wrote", name); };

/** An Identity-H Type0 font (Canva-style) with a ToUnicode CMap; code = Unicode code point, widths from Helvetica. */
function type0Font(doc: PDFDocument, extraPua = false) {
  const ctx = doc.context;
  const helv = Font.load("Helvetica" as never);
  const codes: [number, number][] = [];
  for (let c = 32; c < 127; c++) { const w = helv.getWidthOfGlyph(Encodings.WinAnsi.encodeUnicodeCodePoint(c).name); codes.push([c, typeof w === "number" ? w : 500]); }
  const tu = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Fake-UCS def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange\n1 beginbfrange <0020> <007E> <0020> endbfrange\n${extraPua ? "1 beginbfchar <E001> <E001> endbfchar\n" : ""}endcmap CMapName currentdict /CMap defineresource pop end end`;
  const descendant = ctx.obj({ Type: "Font", Subtype: "CIDFontType2", BaseFont: "FakeSans", CIDSystemInfo: { Registry: PDFString.of("Adobe"), Ordering: PDFString.of("Identity"), Supplement: 0 }, DW: 556, W: [32, codes.map(([, w]) => w)], CIDToGIDMap: "Identity" });
  return ctx.register(ctx.obj({ Type: "Font", Subtype: "Type0", BaseFont: "FakeSans", Encoding: "Identity-H", DescendantFonts: [ctx.register(descendant)], ToUnicode: ctx.register(ctx.stream(tu)) }));
}

/** A simple TrueType-style font with Widths (Word-style: Arial, WinAnsi, not embedded). */
function wordFont(doc: PDFDocument, base = "Arial") {
  const helv = Font.load("Helvetica" as never);
  const widths: number[] = [];
  for (let c = 32; c <= 255; c++) { let name = ""; try { name = Encodings.WinAnsi.encodeUnicodeCodePoint(c < 128 ? c : 0x20).name; } catch { /* unused code */ } const w = name ? helv.getWidthOfGlyph(name) : 0; widths.push(typeof w === "number" ? w : 0); }
  return doc.context.register(doc.context.obj({ Type: "Font", Subtype: "TrueType", BaseFont: base, FirstChar: 32, LastChar: 255, Widths: widths, Encoding: "WinAnsiEncoding" }));
}

function smallJpeg(width = 32, height = 32) {
  const data = new Uint8Array(width * height * 4);
  for (let k = 0; k < data.length; k += 4) { data[k] = 30 + (k % 200); data[k + 1] = 120; data[k + 2] = 200; data[k + 3] = 255; }
  return Uint8Array.from(jpeg.encode({ data, width, height }, 80).data);
}
/** A JPEG carrying the email in EXIF (APP1), XMP (APP1), a COM segment, an extra (APP13) table-like segment and after EOI. */
function jpegWithSecrets(email: string) {
  const base = smallJpeg(48, 32);
  const seg = (marker: number, body: Uint8Array) => { const len = body.length + 2; return Uint8Array.from([0xff, marker, len >> 8, len & 255, ...body]); };
  const t = (s: string) => new TextEncoder().encode(s);
  const exif = seg(0xe1, t(`Exif\0\0MM\0*\0\0\0\x08Artist ${email}`));
  const xmp = seg(0xe1, t(`http://ns.adobe.com/xap/1.0/\0<x:xmpmeta><dc:creator>${email}</dc:creator></x:xmpmeta>`));
  const com = seg(0xfe, t(`comment ${email}`));
  const app13 = seg(0xed, t(`Photoshop 3.0\0table ${email}`));
  const parts = [base.subarray(0, 2), exif, xmp, com, app13, base.subarray(2), t(`trailing ${email}`)];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

async function cvForm() {
  // CV-form style (the portal's CV Generator layout): bold labels, values in Helvetica, one Tj per field, plus stats and dates that must stay.
  const { doc, fonts } = await newDoc();
  const rows: [string, string][] = [["Email:", FAKE.email], ["Phone:", FAKE.phoneDisplay], ["WhatsApp:", FAKE.whatsapp], ["Address:", FAKE.address], ["Instagram:", `@${FAKE.instagram}`], ["Date of birth:", "12/03/2005"], ["Position:", "Winger"]];
  let y = 700, body = `BT /F2 22 Tf 56 770 Td ${lit(FAKE.name)} Tj ET\nBT /F1 11 Tf 56 748 Td ${lit("Professional footballer CV")} Tj ET\n`;
  for (const [k, v] of rows) { body += `BT /F2 10 Tf 56 ${y} Td ${lit(k)} Tj /F1 10 Tf 90 0 Td ${lit(v)} Tj ET\n`; y -= 18; }
  y -= 12;
  body += `BT /F2 13 Tf 56 ${y} Td ${lit("Career")} Tj ET\n`; y -= 18;
  for (const line of ["2019-2020  FC Sample Youth  24 apps  11 goals", "2020-2021  Example United U19  30 apps  17 goals", "Height 178 cm  Weight 70 kg  Preferred foot: Left"]) { body += `BT /F1 10 Tf 56 ${y} Td ${lit(line)} Tj ET\n`; y -= 16; }
  y -= 12;
  body += `BT /F2 13 Tf 56 ${y} Td ${lit("References")} Tj ET\n`; y -= 18;
  body += `BT /F1 10 Tf 56 ${y} Td ${lit(FAKE.referenceName)} Tj 0 -14 Td ${lit(FAKE.referencePhone)} Tj 0 -14 Td ${lit(FAKE.referenceEmail)} Tj ET\n`;
  addPage(doc, A4, body, fontRes(fonts));
  await save("cv-form.pdf", doc);
}

async function canva() {
  // Canva style: Identity-H Type0 font with ToUnicode, every glyph placed on its own (Tm per glyph), two columns, two icon glyphs in the private-use area.
  const { doc } = await newDoc();
  const f = type0Font(doc, true);
  const helv = Font.load("Helvetica" as never);
  const glyphs = (x: number, y: number, size: number, s: string) => {
    let out = "", at = x;
    for (const ch of s) { out += `1 0 0 1 ${at.toFixed(2)} ${y} Tm ${hex(ch)} Tj\n`; const w = helv.getWidthOfGlyph(Encodings.WinAnsi.encodeUnicodeCodePoint(ch.codePointAt(0)!).name); at += ((typeof w === "number" ? w : 556) / 1000) * size; }
    return out;
  };
  let body = `0.95 0.95 0.95 rg 0 0 200 841.89 re f 0 g\nBT /C1 18 Tf\n${glyphs(220, 780, 18, FAKE.name)}ET\n`;
  body += `BT /C1 9 Tf\n${glyphs(20, 760, 9, "CONTACT")}${`1 0 0 1 20 744 Tm <E001> Tj\n`}${glyphs(32, 744, 9, FAKE.phoneDisplay)}${`1 0 0 1 20 730 Tm <E001> Tj\n`}${glyphs(32, 730, 9, FAKE.email)}${glyphs(20, 716, 9, FAKE.address)}${glyphs(20, 702, 9, `instagram.com/${FAKE.instagram}`)}ET\n`;
  body += `BT /C1 10 Tf\n${glyphs(220, 740, 10, "Born 12.03.2005  Season 2019-2020: 24 apps, 11 goals")}${glyphs(220, 724, 10, "Top scorer 2021 with 1357911 views on highlights")}ET\n`;
  addPage(doc, A4, body, { Font: { C1: f } });
  await save("canva.pdf", doc);
}

async function word() {
  // Word style: TJ arrays with kerning, words split across operations, ' and " operators, text after the contact on the same line.
  const { doc } = await newDoc();
  const f = wordFont(doc);
  const tj = (s: string) => `[${s.split(" ").map(w => lit(w + " ")).join(" -12 ")}] TJ`;
  let body = `BT /W1 20 Tf 72 760 Td ${tj(FAKE.name)} ET\n`;
  body += `BT /W1 11 Tf 14 TL 72 730 Td ${lit("E-mail: ")} Tj ${tj(FAKE.email)} ${lit(" | Club: FC Sample")} Tj\n`;
  body += `${lit("Mobile: ")} ' ${lit(FAKE.phoneDisplay)} Tj ${lit(" (after)")} Tj\n`;
  body += `0 0 ${lit(FAKE.whatsapp)} " ${lit(" WhatsApp")} Tj\n`;
  body += `${lit("Lives at ")} ' [${lit(FAKE.address.slice(0, 9))} -20 ${lit(FAKE.address.slice(9))}] TJ ${lit(" since 2015")} Tj ET\n`;
  body += `BT /W1 11 Tf 72 640 Td ${lit("Instagram: @" + FAKE.instagram)} Tj ET\n`;
  body += `BT /W1 11 Tf 72 610 Td ${tj("Played 2019-2020 season with 24 apps and 11 goals.")} ET\n`;
  body += `BT /W1 11 Tf 72 590 Td ${lit("Coach: " + FAKE.referenceName + ", " + FAKE.referencePhone)} Tj ET\n`;
  addPage(doc, A4, body, { Font: { W1: f } });
  await save("word.pdf", doc);
}

async function dates() {
  // Acceptance 3 and 4: dates, seasons and stats stay; a TJ that holds a year and an email goes whole; labelled and + numbers go; the line after "Contact" keeps its date.
  const { doc, fonts } = await newDoc();
  const lines = ["Date of birth 12/03/2005", "Joined 2005-03-12", "Signed 12.03.2005", "Season 2019-2020 and 2020/2021", "Stats: 34 apps 2468013 minutes", "Phone: 0917 555 0101", "Call 0917 123 4567 any time", "Contact", "2005-03-12"];
  let y = 760, body = "";
  for (const l of lines) { body += `BT /F1 11 Tf 72 ${y} Td ${lit(l)} Tj ET\n`; y -= 20; }
  body += `BT /F1 11 Tf 72 ${y} Td [${lit("Born 2005 | john@x.com")}] TJ ET\n`;
  addPage(doc, A4, body, fontRes(fonts));
  await save("dates.pdf", doc);
}

async function splitContents() {
  // Acceptance 1: an email split across two /Contents parts, and another split between the page stream and a Form XObject drawn on the same line.
  const { doc, fonts } = await newDoc();
  const [user, domain] = FAKE.email.split("@");
  const form = doc.context.register(doc.context.stream(`BT /F1 11 Tf 0 0 Td ${lit("@" + domain)} Tj ET`, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 300, 20], Resources: { Font: fonts } }));
  const helv = Font.load("Helvetica" as never);
  const width = (s: string) => Array.from(s).reduce((n, ch) => n + (helv.getWidthOfGlyph(Encodings.WinAnsi.encodeUnicodeCodePoint(ch.codePointAt(0)!).name) as number), 0) * 11 / 1000;
  const part1 = `BT /F1 11 Tf 72 760 Td ${lit("Email " + user)} Tj`;
  const part2 = `${lit("@" + domain)} Tj ET\nBT /F1 11 Tf 72 730 Td ${lit(FAKE.referenceEmail.split("@")[0])} Tj ET\nq 1 0 0 1 ${(72 + width(FAKE.referenceEmail.split("@")[0])).toFixed(3)} 730 cm /X1 Do Q\nBT /F1 11 Tf 72 700 Td ${lit("Kept line 2019-2020")} Tj ET`;
  addPage(doc, A4, [part1, part2], fontRes(fonts, { XObject: { X1: form } }));
  await save("split-contents.pdf", doc);
}

async function noToUnicode() {
  // Acceptance 5: a font whose Differences use /g17-style names and has no ToUnicode: the text cannot be read, so no_text_layer.
  const { doc } = await newDoc();
  const diffs: (number | string)[] = [65]; for (let k = 0; k < 26; k++) diffs.push(`g${17 + k}`);
  const f = doc.context.register(doc.context.obj({ Type: "Font", Subtype: "Type1", BaseFont: "ABCDEF+Subset", FirstChar: 65, LastChar: 90, Widths: Array(26).fill(600), Encoding: { Type: "Encoding", Differences: diffs.map(d => typeof d === "number" ? d : PDFName.of(d)) } }));
  addPage(doc, A4, `BT /G1 12 Tf 72 760 Td (JORDAN EXAMPLE) Tj ET`, { Font: { G1: f } });
  await save("no-tounicode.pdf", doc);
}

async function noText() {
  // Acceptance 5: a scanned CV: page 1 is one image and no text.
  const { doc } = await newDoc();
  const img = await doc.embedJpg(smallJpeg(64, 90));
  const page = doc.addPage(A4);
  page.drawImage(img, { x: 0, y: 0, width: A4[0], height: A4[1] });
  await save("no-text.pdf", doc);
}

async function hidden() {
  // Acceptance 7: contact data hidden in places a viewer does not show: Info and XMP metadata, under an opaque rectangle, render mode 3, a font name, image EXIF and an off-page run.
  const { doc, fonts } = await newDoc();
  doc.setAuthor(FAKE.email); doc.setSubject(`Call ${FAKE.phoneDisplay}`); doc.setKeywords([FAKE.instagram]);
  const xmp = `<?xpacket begin=""?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>${FAKE.email}</dc:creator></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
  doc.catalog.set(PDFName.of("Metadata"), doc.context.register(doc.context.stream(xmp, { Type: "Metadata", Subtype: "XML" })));
  const named = doc.context.register(doc.context.obj({ Type: "Font", Subtype: "Type1", BaseFont: `Jordan.Example${"#"}40example.com`.replace("#40", "-at-"), Encoding: "WinAnsiEncoding" }));
  const img = await doc.embedJpg(jpegWithSecrets(FAKE.email));
  const body = [
    `BT /F1 12 Tf 72 760 Td ${lit("Visible: Winger, 2019-2020")} Tj ET`,
    `BT /F1 12 Tf 72 730 Td ${lit(FAKE.email)} Tj ET 1 1 1 rg 70 725 300 20 re f 0 g`,
    `BT /F1 12 Tf 3 Tr 72 700 Td ${lit(FAKE.phoneDisplay)} Tj ET`,
    `BT /N1 12 Tf 72 670 Td ${lit("Plain words")} Tj ET`,
    `BT /F1 12 Tf -900 400 Td ${lit(FAKE.whatsapp)} Tj ET`,
    `q 48 0 0 32 72 600 cm /Im1 Do Q`,
  ].join("\n");
  addPage(doc, A4, body, fontRes({ ...fonts, N1: named }, { XObject: { Im1: img.ref } }));
  await save("hidden.pdf", doc);
}

async function a3() {
  const { doc, fonts } = await newDoc();
  addPage(doc, A3, `BT /F1 14 Tf 72 1100 Td ${lit(FAKE.name)} Tj 0 -20 Td ${lit("Email: " + FAKE.email)} Tj 0 -20 Td ${lit("Season 2019-2020")} Tj ET`, fontRes(fonts));
  await save("a3.pdf", doc);
}

async function renderMode7() {
  const { doc, fonts } = await newDoc();
  addPage(doc, A4, `BT /F1 12 Tf 7 Tr 72 760 Td ${lit(FAKE.email)} Tj ET 0 0 100 100 re f`, fontRes(fonts));
  await save("render-mode-7.pdf", doc);
}

async function sizeZero() {
  const { doc, fonts } = await newDoc();
  addPage(doc, A4, `BT /F1 0 Tf 2 Tc 72 760 Td ${lit(FAKE.email)} Tj ET BT /F1 12 Tf 72 700 Td ${lit("Other text")} Tj ET`, fontRes(fonts));
  await save("size-zero.pdf", doc);
}

async function unbalancedCm() {
  // Acceptance 5: content that ends with a cm and no Q: the boxes must still land in default page coordinates.
  const { doc, fonts } = await newDoc();
  addPage(doc, A4, `BT /F1 12 Tf 72 760 Td ${lit("Email " + FAKE.email)} Tj ET\n0.5 0 0 0.5 300 300 cm`, fontRes(fonts));
  await save("unbalanced-cm.pdf", doc);
}

async function tinyEmail() {
  // Acceptance 17: a 3 pt email, readable only when zoomed.
  const { doc, fonts } = await newDoc();
  addPage(doc, A4, `BT /F1 12 Tf 72 760 Td ${lit(FAKE.name)} Tj ET BT /F1 3 Tf 72 740 Td ${lit(FAKE.email)} Tj ET`, fontRes(fonts));
  await save("tiny-email.pdf", doc);
}

async function tenPages() {
  // Spike: a 10-page CV for CPU, size and browser rendering.
  const { doc, fonts } = await newDoc();
  for (let p = 1; p <= 10; p++) {
    let body = `BT /F2 16 Tf 56 780 Td ${lit(`${FAKE.name} - page ${p}`)} Tj ET\n`;
    let y = 750;
    for (let k = 0; k < 40; k++) { body += `BT /F1 10 Tf 56 ${y} Td ${lit(k % 10 === 0 ? `Email: ${FAKE.email}  Phone: ${FAKE.phoneDisplay}` : `Match ${p}.${k}: 2019-2020 season, 90 minutes, rating 7.${k % 10}`)} Tj ET\n`; y -= 17; }
    addPage(doc, A4, body, fontRes(fonts));
  }
  await save("ten-pages.pdf", doc);
}

async function main() {
  await mkdir(OUT, { recursive: true });
  await cvForm(); await canva(); await word(); await dates(); await splitContents(); await noToUnicode(); await noText(); await hidden(); await a3();
  await renderMode7(); await sizeZero(); await unbalancedCm(); await tinyEmail(); await tenPages();
  await writeFile(resolve(OUT, "secrets.jpg"), jpegWithSecrets(FAKE.email)); console.log("wrote secrets.jpg");
}
await main();
