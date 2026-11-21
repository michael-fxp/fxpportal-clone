import type { Run } from "./extract";
import type { Line } from "./match";

/** Builds text lines from runs: same direction, baselines within half the font size, ordered along the baseline, split at gaps wider than 3 font sizes (columns). */
export type BuiltLine = Line & { row: number; owners: (Run | undefined)[]; page: number; baseline: number; a0: number; a1: number; size: number; angle: number };

export function buildLines(runs: Run[]): BuiltLine[] {
  const out: BuiltLine[] = [];
  const pages = new Map<string, Run[]>();
  for (const r of runs) if (r.chars.length) { const k = `${r.page}:${r.angle}`; (pages.get(k) ?? pages.set(k, []).get(k)!).push(r); }
  for (const group of pages.values()) {
    const sorted = [...group].sort((a, b) => b.baseline - a.baseline);
    const rows: { baseline: number; size: number; runs: Run[] }[] = [];
    for (const r of sorted) {
      const row = rows.find(x => Math.abs(x.baseline - r.baseline) <= 0.5 * Math.max(x.size, r.size, 1));
      if (row) { row.runs.push(r); row.size = Math.max(row.size, r.size); } else rows.push({ baseline: r.baseline, size: r.size, runs: [r] });
    }
    rows.sort((a, b) => b.baseline - a.baseline);
    const first = out.length;
    rows.forEach((row, rowIndex) => {
      const chars = row.runs.flatMap(r => r.chars.map(c => ({ ...c, run: r }))).sort((a, b) => Math.min(a.a0, a.a1) - Math.min(b.a0, b.a1));
      let cur: BuiltLine | undefined;
      let prevEnd = -Infinity;
      for (const c of chars) {
        const s = Math.min(c.a0, c.a1), e = Math.max(c.a0, c.a1);
        const gap = s - prevEnd;
        if (!cur || gap > 3 * Math.max(row.size, 1)) {
          cur = { text: "", next: -1, right: -1, row: rowIndex, owners: [], page: c.run.page, baseline: row.baseline, a0: s, a1: e, size: row.size, angle: c.run.angle };
          out.push(cur);
        } else if (gap > 0.2 * Math.max(row.size, 1) && !cur.text.endsWith(" ") && c.ch !== " ") { cur.text += " "; cur.owners.push(undefined); }
        cur.text += c.ch; cur.owners.push(c.run);
        cur.a1 = Math.max(cur.a1, e);
        prevEnd = Math.max(prevEnd, e);
      }
    });
    // next = the closest line below on the same page and direction that overlaps along the baseline (within 3 font sizes vertically).
    for (let i = first; i < out.length; i++) {
      const l = out[i];
      let best = -1, bestGap = Infinity;
      for (let j = first; j < out.length; j++) {
        const o = out[j];
        const gap = l.baseline - o.baseline;
        if (j === i || gap <= 0.5 * l.size || gap > 3 * Math.max(l.size, o.size)) continue;
        if (o.a1 < l.a0 - 2 * l.size || o.a0 > l.a1 + 2 * l.size) continue;
        if (gap < bestGap) { bestGap = gap; best = j; }
      }
      l.next = best;
      // right = the next segment on the same row when it starts within 15 font sizes ("Label:      value" forms).
      const r = out.findIndex((o, j) => j > i && j >= first && o.row === l.row && o.a0 > l.a1 && o.a0 - l.a1 <= 15 * Math.max(l.size, 1));
      l.right = r;
    }
  }
  return out;
}
