/**
 * Content stream tokenizer (PDF 32000-1 7.2 and 8.9.7). Groups tokens into operations: the operands and their operator, with the byte span [start, end) of the whole
 * operation so a matched text operation can be replaced in place. Inline images (BI ... ID <binary> EI) are skipped as one operation.
 */
export type Operand = number | string | Name | Operand[] | { [key: string]: Operand } | boolean | null | Bytes;
export class Name { constructor(readonly name: string) {} }
/** A PDF string's raw bytes (literal or hex). */
export class Bytes { constructor(readonly bytes: Uint8Array) {} }
export type Operation = { op: string; args: Operand[]; start: number; end: number };

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0x2f, 0x25]);
const isRegular = (c: number) => !WS.has(c) && !DELIM.has(c);

export class LexError extends Error {}

export function parseContent(data: Uint8Array): Operation[] {
  let i = 0;
  const n = data.length;
  const ops: Operation[] = [];
  let stack: Operand[] = [];
  let opStart = -1;

  const skipWs = () => {
    while (i < n) {
      const c = data[i];
      if (WS.has(c)) i++;
      else if (c === 0x25) { while (i < n && data[i] !== 10 && data[i] !== 13) i++; }
      else break;
    }
  };

  const readLiteral = (): Bytes => {
    i++; // (
    const out: number[] = [];
    let depth = 1;
    while (i < n) {
      const c = data[i++];
      if (c === 0x5c) {
        const d = data[i++];
        if (d === undefined) break;
        if (d === 0x6e) out.push(10); else if (d === 0x72) out.push(13); else if (d === 0x74) out.push(9); else if (d === 0x62) out.push(8); else if (d === 0x66) out.push(12);
        else if (d >= 0x30 && d <= 0x37) {
          let v = d - 0x30;
          for (let k = 0; k < 2 && data[i] >= 0x30 && data[i] <= 0x37; k++) v = v * 8 + (data[i++] - 0x30);
          out.push(v & 0xff);
        } else if (d === 13) { if (data[i] === 10) i++; }
        else if (d === 10) { /* line continuation */ }
        else out.push(d);
      } else if (c === 0x28) { depth++; out.push(c); }
      else if (c === 0x29) { depth--; if (depth === 0) return new Bytes(Uint8Array.from(out)); out.push(c); }
      else out.push(c);
    }
    throw new LexError("unterminated string");
  };

  const readHex = (): Bytes => {
    i++; // <
    const digits: number[] = [];
    while (i < n && data[i] !== 0x3e) {
      const c = data[i++];
      if (WS.has(c)) continue;
      const v = c >= 0x30 && c <= 0x39 ? c - 0x30 : c >= 0x41 && c <= 0x46 ? c - 55 : c >= 0x61 && c <= 0x66 ? c - 87 : -1;
      if (v < 0) throw new LexError("bad hex");
      digits.push(v);
    }
    if (i >= n) throw new LexError("unterminated hex");
    i++;
    if (digits.length % 2) digits.push(0);
    const out = new Uint8Array(digits.length / 2);
    for (let k = 0; k < out.length; k++) out[k] = digits[2 * k] * 16 + digits[2 * k + 1];
    return new Bytes(out);
  };

  const readName = (): Name => {
    i++;
    let s = "";
    while (i < n && isRegular(data[i])) {
      if (data[i] === 0x23 && i + 2 < n) { s += String.fromCharCode(parseInt(String.fromCharCode(data[i + 1], data[i + 2]), 16)); i += 3; }
      else s += String.fromCharCode(data[i++]);
    }
    return new Name(s);
  };

  const readWord = (): string => {
    const s0 = i;
    while (i < n && isRegular(data[i])) i++;
    return String.fromCharCode(...data.subarray(s0, i));
  };

  // Reads one object; returns undefined at "]" or ">>" (handled by callers) or an operator word as {word}.
  type Read = { value: Operand } | { word: string } | { close: "]" | ">>" };
  const read = (): Read | undefined => {
    skipWs();
    if (i >= n) return undefined;
    const c = data[i];
    if (c === 0x28) return { value: readLiteral() };
    if (c === 0x3c) {
      if (data[i + 1] === 0x3c) { i += 2; return { value: readDict() }; }
      return { value: readHex() };
    }
    if (c === 0x3e) { if (data[i + 1] === 0x3e) { i += 2; return { close: ">>" }; } throw new LexError("stray >"); }
    if (c === 0x5b) { i++; return { value: readArray() }; }
    if (c === 0x5d) { i++; return { close: "]" }; }
    if (c === 0x2f) return { value: readName() };
    if (c === 0x7b || c === 0x7d) { i++; return { word: String.fromCharCode(c) }; }
    if (c === 0x29) throw new LexError("stray )");
    const w = readWord();
    if (w === "") throw new LexError("empty token");
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w)) return { value: Number(w) };
    if (/^[+-]?[\d.]+$/.test(w)) return { value: Number.parseFloat(w.replace(/^([+-]?)\.*/, "$1")) || 0 }; // tolerate "1.2.3" / "--1" style junk as numbers
    if (w === "true") return { value: true };
    if (w === "false") return { value: false };
    if (w === "null") return { value: null };
    return { word: w };
  };

  const readArray = (): Operand[] => {
    const out: Operand[] = [];
    for (;;) {
      const r = read();
      if (!r) throw new LexError("unterminated array");
      if ("close" in r) { if (r.close === "]") return out; throw new LexError("bad array"); }
      if ("word" in r) throw new LexError("operator in array");
      out.push(r.value);
    }
  };

  const readDict = (): { [key: string]: Operand } => {
    const out: { [key: string]: Operand } = {};
    for (;;) {
      const k = read();
      if (!k) throw new LexError("unterminated dict");
      if ("close" in k) { if (k.close === ">>") return out; throw new LexError("bad dict"); }
      if (!("value" in k) || !(k.value instanceof Name)) throw new LexError("dict key");
      const v = read();
      if (!v || !("value" in v)) throw new LexError("dict value");
      out[k.value.name] = v.value;
    }
  };

  for (;;) {
    skipWs();
    if (i >= n) break;
    const at = i;
    const r = read();
    if (!r) break;
    if ("close" in r) throw new LexError("stray close");
    if (opStart < 0) opStart = at;
    if ("value" in r) { stack.push(r.value); continue; }
    if (r.word === "BI") {
      // Inline image: key/value pairs until ID, one white-space byte, then data until a white-space + EI + white-space/delimiter/end.
      const dict: { [key: string]: Operand } = {};
      for (;;) {
        const k = read();
        if (!k) throw new LexError("unterminated inline image");
        if ("word" in k && k.word === "ID") break;
        if (!("value" in k) || !(k.value instanceof Name)) throw new LexError("inline image key");
        const v = read();
        if (!v || !("value" in v)) throw new LexError("inline image value");
        dict[k.value.name] = v.value;
      }
      i++; // the single white-space byte after ID
      let found = -1;
      for (let k = i; k + 1 < n; k++) {
        if (data[k] === 0x45 && data[k + 1] === 0x49 && (k === i || WS.has(data[k - 1])) && (k + 2 >= n || WS.has(data[k + 2]) || DELIM.has(data[k + 2]))) { found = k; break; }
      }
      if (found < 0) throw new LexError("inline image without EI");
      i = found + 2;
      ops.push({ op: "BI", args: [dict], start: opStart, end: i });
      stack = []; opStart = -1;
      continue;
    }
    ops.push({ op: r.word, args: stack, start: opStart, end: i });
    stack = []; opStart = -1;
  }
  return ops;
}
