import { letterLines } from "@/lib/payment-flow-mail";
import type { LetterInput } from "@/lib/payment-flow-mail";

/**
 * The Acceptance Letter PDF (issue #145, plan 0108; item 24). A one-page A4 PDF written here, with no library: the built-in Helvetica font with WinAnsi encoding (so "€" is one byte),
 * the lines from `letterLines` wrapped at a fixed width. Pure and synchronous; returns the bytes. The letter is attached to the email as base64 (`pdfBase64`).
 */

/** Characters WinAnsi has outside Latin-1 that the letter may use. Anything else outside Latin-1 becomes "?". */
const WIN_ANSI: Record<string, number> = { "€": 0x80, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "–": 0x96, "—": 0x97 };
function winAnsi(text: string): string {
  let out = "";
  for (const character of text) {
    const code = WIN_ANSI[character] ?? character.charCodeAt(0);
    const byte = code <= 0xff && character.length === 1 ? code : 0x3f;
    out += byte === 0x28 || byte === 0x29 || byte === 0x5c ? `\\${String.fromCharCode(byte)}` : byte < 0x20 || byte > 0x7e ? `\\${byte.toString(8).padStart(3, "0")}` : String.fromCharCode(byte);
  }
  return out;
}

/** Wraps a line at `width` characters on spaces (Helvetica 11pt: about 90 characters across the text column). */
export function wrap(text: string, width = 88): string[] {
  const words = text.split(/\s+/).filter(Boolean), lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (line && (line + " " + word).length > width) { lines.push(line); line = word; }
    else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

/** The PDF bytes of the letter. */
export function acceptanceLetterPdf(input: LetterInput): Uint8Array {
  const [title, ...paragraphs] = letterLines(input);
  const ops: string[] = ["BT", "/F2 20 Tf", "72 770 Td", `(${winAnsi(title)}) Tj`, "/F1 11 Tf", "0 -36 Td", "15 TL"];
  paragraphs.forEach((paragraph, index) => {
    for (const line of wrap(paragraph)) ops.push(`(${winAnsi(line)}) Tj`, "T*");
    if (index < paragraphs.length - 1) ops.push("T*");
  });
  ops.push("ET");
  const stream = ops.join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Title (Acceptance Letter) /Producer (FutXPerform Portal) >>",
  ];
  // Every character is one byte (winAnsi escapes the rest), so string offsets are byte offsets.
  let body = "%PDF-1.4\n%âãÏÓ\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => { offsets.push(body.length); body += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(body.length);
  for (let index = 0; index < body.length; index++) bytes[index] = body.charCodeAt(index) & 0xff;
  return bytes;
}

/** Base64 for an email attachment. */
export function pdfBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}
