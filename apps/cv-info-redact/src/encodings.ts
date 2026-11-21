import { Encodings } from "@pdf-lib/standard-fonts";

/** Code -> glyph name tables and glyph name -> Unicode (a subset of the Adobe Glyph List: WinAnsi names, uniXXXX, uXXXX, ligatures). */
const winAnsiNames: string[] = [];
const nameToUnicode = new Map<string, string>();
for (const cp of Encodings.WinAnsi.supportedCodePoints) {
  const { code, name } = Encodings.WinAnsi.encodeUnicodeCodePoint(cp);
  if (winAnsiNames[code] === undefined) winAnsiNames[code] = name;
  if (!nameToUnicode.has(name)) nameToUnicode.set(name, String.fromCodePoint(cp));
}
for (const [k, v] of Object.entries({ fi: "fi", fl: "fl", ff: "ff", ffi: "ffi", ffl: "ffl", quoteright: "’", quoteleft: "‘", minus: "-", nbspace: " ", sfthyphen: "-", dotlessi: "ı", fraction: "/", hyphen: "-", space: " " })) nameToUnicode.set(k, v);

/** StandardEncoding differs from ASCII at 39 and 96 only in the printable range we care about. */
const standardNames: string[] = winAnsiNames.slice(0, 128);
standardNames[39] = "quoteright"; standardNames[96] = "quoteleft";
const macNames: string[] = winAnsiNames.slice(0, 128);

export const baseEncoding = (name: string | undefined): string[] =>
  name === "WinAnsiEncoding" ? winAnsiNames : name === "MacRomanEncoding" ? macNames : name === "StandardEncoding" ? standardNames : winAnsiNames;

export function glyphToUnicode(name: string): string | undefined {
  const direct = nameToUnicode.get(name);
  if (direct !== undefined) return direct;
  const base = name.split(".")[0];
  if (base !== name && base) return glyphToUnicode(base);
  if (name.includes("_")) {
    const parts = name.split("_").map(glyphToUnicode);
    return parts.every(p => p !== undefined) ? parts.join("") : undefined;
  }
  let m = /^uni((?:[0-9A-F]{4})+)$/.exec(name);
  if (m) return m[1].match(/.{4}/g)!.map(h => String.fromCharCode(parseInt(h, 16))).join("");
  m = /^u([0-9A-F]{4,6})$/.exec(name);
  if (m) { const cp = parseInt(m[1], 16); return cp <= 0x10ffff ? String.fromCodePoint(cp) : undefined; }
  if (/^[A-Za-z]$/.test(name)) return name;
  return undefined;
}
