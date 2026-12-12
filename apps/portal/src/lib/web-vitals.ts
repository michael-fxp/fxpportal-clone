/**
 * Issue #536 (PRD #535, decision 12): web-vitals from real page loads, kept in D1 as route pattern, metric, value and time only (no user, account, session, IP or URL).
 * Shared by the browser reporter and POST /api/web-vitals. Everything a client sends is checked here against fixed lists, so the table cannot fill with free text.
 */

/** The 10 pages of PRD #535 (decision 5). Only these are reported; any other path is dropped in the browser and refused by the route. */
export const VITALS_ROUTES = [
  "/players/[id]", "/player/home", "/player/profile", "/player/market", "/player/opportunities",
  "/onboarding", "/settings", "/players", "/approvals", "/messages",
] as const;
export type VitalsRoute = (typeof VITALS_ROUTES)[number];

/** Core Web Vitals plus INP. FCP, LCP, TTFB and INP are milliseconds; CLS has no unit. */
export const VITALS_METRICS = ["FCP", "LCP", "CLS", "TTFB", "INP"] as const;
export type VitalsMetric = (typeof VITALS_METRICS)[number];

/** Highest value kept: 10 minutes for a time, 50 for CLS. A larger value is a broken or made-up report and is refused. */
const MAX_VALUE: Record<VitalsMetric, number> = { FCP: 600_000, LCP: 600_000, TTFB: 600_000, INP: 600_000, CLS: 50 };
/** The request body limit: one route and at most one value per metric is a few hundred bytes. */
export const VITALS_BODY_LIMIT = 1024;

// `/players/<id>` where the id is a player id, not another page under /players (import, field-check).
const PLAYER_ID = /^\/players\/(?!import$|field-check$)[A-Za-z0-9_-]{1,64}$/;

/** The route pattern of a path, or null when it is not one of the 10 pages. A trailing slash is ignored; a query or hash must be removed first. */
export function vitalsRoute(pathname: string): VitalsRoute | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (PLAYER_ID.test(path)) return "/players/[id]";
  return (VITALS_ROUTES as readonly string[]).includes(path) && path !== "/players/[id]" ? (path as VitalsRoute) : null;
}

export type VitalsSample = { metric: VitalsMetric; value: number };
export type VitalsReport = { route: VitalsRoute; samples: VitalsSample[] };

/** A value as stored: milliseconds to 0.1 ms, CLS to 4 decimals. */
export const roundVital = (metric: VitalsMetric, value: number) => metric === "CLS" ? Math.round(value * 10_000) / 10_000 : Math.round(value * 10) / 10;

/**
 * Checks a report body `{ route, samples: [{ metric, value }] }`. Null when anything is wrong: an unknown route or metric, a value that is not a finite number in range,
 * the same metric twice, more samples than metrics, or any other key. Nothing is guessed or repaired.
 */
export function parseVitalsReport(body: unknown): VitalsReport | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const { route, samples, ...rest } = body as Record<string, unknown>;
  if (Object.keys(rest).length || typeof route !== "string" || !(VITALS_ROUTES as readonly string[]).includes(route)) return null;
  if (!Array.isArray(samples) || samples.length < 1 || samples.length > VITALS_METRICS.length) return null;
  const seen = new Set<string>(), parsed: VitalsSample[] = [];
  for (const sample of samples) {
    if (!sample || typeof sample !== "object" || Array.isArray(sample)) return null;
    const { metric, value, ...extra } = sample as Record<string, unknown>;
    if (Object.keys(extra).length || typeof metric !== "string" || !(VITALS_METRICS as readonly string[]).includes(metric) || seen.has(metric)) return null;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > MAX_VALUE[metric as VitalsMetric]) return null;
    seen.add(metric);
    parsed.push({ metric: metric as VitalsMetric, value: roundVital(metric as VitalsMetric, value) });
  }
  return { route: route as VitalsRoute, samples: parsed };
}
