/**
 * Issue #536 (PRD #535, decision 12): the pure parts of the baseline script (scripts/perf-baseline.ts): which page runs as which account, p75, CLS session windows and
 * the result table. Tested in tests/perf-baseline.test.ts.
 */
import { VITALS_ROUTES } from "../../src/lib/web-vitals";
import type { VitalsRoute } from "../../src/lib/web-vitals";

export type PerfRole = "staff" | "player";
export type PerfTarget = "local" | "staging" | "production";
/** One page load. Times in ms from the start of the navigation; `gate` and `total` from the Server-Timing header when the Worker sent one. */
export type PerfRun = { fcp: number | null; lcp: number | null; cls: number; ttfb: number; gate: number | null; total: number | null; finalPath: string };
export type PerfRow = { route: VitalsRoute; path: string; role: PerfRole; runs: PerfRun[]; skipped?: string };

/** Who opens each of the 10 pages: the player pages need a player, the rest a staff account (admin), since onboarding, players and approvals are staff pages. */
export const PAGE_ROLE: Record<VitalsRoute, PerfRole> = {
  "/players/[id]": "staff", "/players": "staff", "/approvals": "staff", "/messages": "staff", "/onboarding": "staff", "/settings": "staff",
  "/player/home": "player", "/player/profile": "player", "/player/market": "player", "/player/opportunities": "player",
};

/** The test accounts the script may sign in as. Production has no default: every value must be given, so a real player is never used by accident. */
export const ACCOUNT_ENV = {
  staff: { email: "PERF_STAFF_EMAIL", password: "PERF_STAFF_PASSWORD" },
  player: { email: "PERF_PLAYER_EMAIL", password: "PERF_PLAYER_PASSWORD" },
} as const;
/** Staging's seeded test accounts (scripts/lib/staging-seed-data.ts), with STAGING_SEED_PASSWORD; and the seeded player's contact id for /players/[id]. */
export const STAGING_DEFAULTS = { staff: "seed-admin@example.test", player: "seed-player-adult@example.test", playerId: "seed-contact-adult" } as const;

export function targetOf(baseUrl: string): PerfTarget {
  const host = new URL(baseUrl).hostname;
  if (["localhost", "127.0.0.1", "[::1]"].includes(host)) return "local";
  return /staging/.test(host) ? "staging" : "production";
}

/** The pages to load, in PRD order: `/players/[id]` becomes `/players/<playerId>`, or is skipped without one. */
export function plan(playerId: string | undefined, only?: string[]): { route: VitalsRoute; path: string | null; role: PerfRole }[] {
  return VITALS_ROUTES.filter(route => !only?.length || only.includes(route)).map(route => ({
    route, role: PAGE_ROLE[route], path: route === "/players/[id]" ? (playerId ? `/players/${encodeURIComponent(playerId)}` : null) : route,
  }));
}

/** 75th percentile, nearest rank (the value at rank ceil(0.75 n)), as the PRD's p75 of 5 runs: the 4th lowest. Null for no values. */
export function p75(values: readonly number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * 0.75) - 1)];
}

/**
 * CLS as web-vitals counts it: shifts without recent input, grouped in session windows (a gap under 1 s, a window under 5 s), and the largest window's sum.
 * `shifts` are layout-shift entries in time order.
 */
export function clsFromShifts(shifts: readonly { startTime: number; value: number; hadRecentInput: boolean }[]): number {
  let best = 0, sum = 0, first = 0, last = 0;
  for (const shift of shifts) {
    if (shift.hadRecentInput) continue;
    if (sum && shift.startTime - last < 1000 && shift.startTime - first < 5000) sum += shift.value;
    else { sum = shift.value; first = shift.startTime; }
    last = shift.startTime;
    best = Math.max(best, sum);
  }
  return best;
}

const ms = (value: number | null) => value === null ? "–" : `${Math.round(value)} ms`;
const cls = (value: number | null) => value === null ? "–" : value.toFixed(3);

/** The result table in Markdown (p75 of each column), as posted on the epic. A redirected page is marked, since it measured another page. */
export function markdownTable(rows: readonly PerfRow[], heading: string): string {
  const lines = [heading, "", "| Page | Runs | FCP p75 | LCP p75 | CLS p75 | TTFB p75 | Server gate p75 | Server total p75 |", "|---|---|---|---|---|---|---|---|"];
  for (const row of rows) {
    if (row.skipped) { lines.push(`| \`${row.route}\` | 0 | skipped: ${row.skipped.split("\n")[0].replace(/\|/g, "\\|")} | | | | | |`); continue; }
    const values = (pick: (run: PerfRun) => number | null) => row.runs.map(pick).filter((value): value is number => value !== null);
    const moved = [...new Set(row.runs.map(run => run.finalPath).filter(path => path !== row.path))];
    const label = `\`${row.route}\`${moved.length ? ` (redirected to ${moved.map(path => `\`${path}\``).join(", ")})` : ""}`;
    lines.push(`| ${label} | ${row.runs.length} | ${ms(p75(values(run => run.fcp)))} | ${ms(p75(values(run => run.lcp)))} | ${cls(p75(values(run => run.cls)))} | ${ms(p75(values(run => run.ttfb)))} | ${ms(p75(values(run => run.gate)))} | ${ms(p75(values(run => run.total)))} |`);
  }
  return lines.join("\n");
}

/** True when no page was measured (every row skipped, for example production without the PERF_* settings): the script then exits with code 1. */
export const nothingMeasured = (rows: readonly PerfRow[]) => rows.every(row => row.skipped !== undefined || !row.runs.length);

/** `gate;dur=12.3, total;dur=45.6` from PerformanceNavigationTiming.serverTiming, as { gate, total }. */
export function serverTimes(entries: readonly { name: string; duration: number }[]): { gate: number | null; total: number | null } {
  const find = (name: string) => entries.find(entry => entry.name === name)?.duration ?? null;
  return { gate: find("gate"), total: find("total") };
}
