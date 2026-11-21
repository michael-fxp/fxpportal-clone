import type { ContactValue } from "./contract";

/**
 * The matcher (plan 0113 "Worker contract"). Works on text lines (one line = glyphs on one baseline, split at wide gaps, ordered along the baseline); `next` is the index
 * of the line right below (or -1). Returns, per line, the [start, end) character ranges to remove. The same function re-checks the redacted output.
 */
/** next: the line below; right: the next segment on the same baseline (a form value after its label), -1 when none. */
export type Line = { text: string; next: number; right?: number };
export type Ranges = [number, number][][];

const LABEL_PHONE = /\b(phone|mobile|tel|telephone|cell|cellphone|whatsapp|contact)\b/i;
const LABEL_ADDRESS = /\b(home\s+)?address\b\s*[:\-–]?\s*/i;
const EMAIL = /[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}/g;
const SOCIAL = /(?<![A-Za-z0-9])(?:https?:\/\/)?(?:www\.)?(?:instagram\.com|instagr\.am|facebook\.com|fb\.com|tiktok\.com|twitter\.com|x\.com|linkedin\.com)\/\S*/gi;
const HANDLE = /(?<![A-Za-z0-9._%+\-])@[A-Za-z0-9._]{2,30}/g;
// A run of digits joined by single separators (space, -, ., brackets), optionally starting with +.
const DIGIT_RUN = /\+?\(?\d(?:[ \-.()]{0,2}\d)*\)?/g;
const DATE = [/^\d{1,2}[./\-]\d{1,2}[./\-]\d{2,4}$/, /^\d{4}[./\-]\d{1,2}[./\-]\d{1,2}$/, /^\d{4}\s?[\-–/]\s?\d{2,4}$/];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const digits = (s: string) => s.replace(/\D/g, "");
const stripZeros = (s: string) => s.replace(/^0+/, "");

type Prepared = { emails: RegExp[]; phones: string[]; addresses: RegExp[]; postals: RegExp[]; handles: RegExp[] };

export function prepare(values: ContactValue[]): Prepared {
  const p: Prepared = { emails: [], phones: [], addresses: [], postals: [], handles: [] };
  for (const { kind, value } of values) {
    const v = value.trim();
    if (!v) continue;
    if (kind === "email") p.emails.push(new RegExp(`(?<![A-Za-z0-9._%+\\-])${escape(v)}(?![A-Za-z0-9_\\-])`, "gi"));
    else if (kind === "phone") { const d = stripZeros(digits(v)); if (d.length >= 7) p.phones.push(d); }
    else if (kind === "address") {
      const parts = [v, ...v.split(/[,\n]/).map(x => x.trim()).filter(x => x.length >= 8)];
      for (const part of parts) { const tokens = part.split(/[\s,]+/).filter(Boolean); if (tokens.length) p.addresses.push(new RegExp(tokens.map(escape).join("[\\s,]+"), "gi")); }
    } else if (kind === "postal") p.postals.push(new RegExp(`(?<![A-Za-z0-9])${v.split(/\s+/).map(escape).join("\\s*")}(?![A-Za-z0-9])`, "gi"));
    else if (kind === "handle") {
      const h = escape(v.replace(/^@/, "").replace(/^https?:\/\/[^/]+\//i, "").replace(/\/+$/, ""));
      if (!h) continue;
      p.handles.push(new RegExp(`(?<![A-Za-z0-9._%+\\-])@${h}(?![A-Za-z0-9._])`, "gi"));
      p.handles.push(new RegExp(`(?:https?://)?(?:www\\.)?[a-z]+\\.(?:com|am)/${h}(?![A-Za-z0-9._])\\S*`, "gi"));
      if (v.replace(/^@/, "").length >= 4) p.handles.push(new RegExp(`(?<![A-Za-z0-9._@])${h}(?![A-Za-z0-9_])`, "gi"));
    }
  }
  return p;
}

const all = (re: RegExp, text: string, out: [number, number][]) => { re.lastIndex = 0; for (const m of text.matchAll(re)) out.push([m.index, m.index + m[0].length]); };

/** Digit runs as groups; returns the [start,end) of windows of consecutive groups that match a known phone (one contains the other, overlap of at least 7 digits). */
function phoneWindows(text: string, phones: string[], out: [number, number][]) {
  if (!phones.length) return;
  DIGIT_RUN.lastIndex = 0;
  for (const m of text.matchAll(DIGIT_RUN)) {
    const groups = [...m[0].matchAll(/\d+/g)].map(g => ({ s: m.index + g.index, e: m.index + g.index + g[0].length, d: g[0] }));
    for (let a = 0; a < groups.length; a++) {
      let d = "";
      for (let b = a; b < groups.length; b++) {
        d += groups[b].d;
        const s = stripZeros(d);
        if (s.length < 7) continue;
        if (phones.some(v => (v.includes(s) || s.includes(v)) && Math.min(v.length, s.length) >= 7)) {
          const start = a === 0 && m[0].startsWith("+") ? m.index : groups[a].s;
          out.push([start, groups[b].e]);
          break;
        }
      }
    }
  }
}

function labelledNumbers(text: string, from: number, out: [number, number][], plusOnly: boolean) {
  DIGIT_RUN.lastIndex = 0;
  for (const m of text.matchAll(DIGIT_RUN)) {
    if (m.index + m[0].length <= from) continue;
    const run = m[0].replace(/^[(]|[)]$/g, "");
    if (digits(run).length < 7) continue;
    if (plusOnly && !run.startsWith("+")) continue;
    if (DATE.some(r => r.test(run.trim()))) continue;
    out.push([m.index, m.index + m[0].length]);
  }
}

export function match(lines: Line[], values: ContactValue[]): Ranges {
  const p = prepare(values);
  const out: Ranges = lines.map(() => []);
  const phoneLabelled = new Set<number>(), addressLines = new Set<number>(), addressNext = new Set<number>();
  lines.forEach((l, i) => {
    if (LABEL_PHONE.test(l.text)) { phoneLabelled.add(i); for (const j of [l.next, l.right ?? -1]) if (j >= 0) phoneLabelled.add(j); }
  });
  lines.forEach((line, i) => {
    const t = line.text, r = out[i];
    all(EMAIL, t, r); all(SOCIAL, t, r); all(HANDLE, t, r);
    for (const re of p.emails) all(re, t, r);
    for (const re of p.handles) all(re, t, r);
    const before = r.length;
    for (const re of p.addresses) all(re, t, r);
    if (r.length > before) addressLines.add(i);
    const label = LABEL_ADDRESS.exec(t);
    if (label) {
      addressLines.add(i);
      const from = label.index + label[0].length;
      if (t.slice(from).trim()) r.push([from, t.length]);
      else { const target = (line.right ?? -1) >= 0 ? line.right! : line.next; if (target >= 0) addressNext.add(target); }
    }
    phoneWindows(t, p.phones, r);
    labelledNumbers(t, 0, r, !phoneLabelled.has(i));
  });
  // The line right below an "Address" label with nothing after it is the address itself.
  lines.forEach((line, i) => {
    if (!addressNext.has(i)) return;
    const emptyLabel = (l: Line) => { const m = LABEL_ADDRESS.exec(l.text); return !!m && !l.text.slice(m.index + m[0].length).trim(); };
    const prev = lines.findIndex(l => emptyLabel(l) && ((l.right ?? -1) >= 0 ? l.right === i : l.next === i));
    // A line that is itself a label ("Instagram:") is not the address.
    if (prev >= 0 && line.text.trim() && !/:\s*$/.test(line.text)) out[i].push([0, line.text.length]);
  });
  for (const i of new Set([...addressLines, ...addressNext])) for (const re of p.postals) all(re, lines[i].text, out[i]);
  return out;
}
