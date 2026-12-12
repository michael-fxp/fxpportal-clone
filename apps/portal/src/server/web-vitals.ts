import type { VitalsReport } from "@/lib/web-vitals";

/** Issue #536: how long web-vitals rows are kept. PRD #535 needs a 7-day window (decision 15); 30 days leaves room for a before/after comparison. */
export const VITALS_KEEP_DAYS = 30;
/** Reports one signed-in user may send in an hour: about one per page load, well above real use. Counted in auth_rate_limits under a hashed bucket. */
export const VITALS_RATE_LIMIT = 300;

/** Writes one row per sample (route, metric, value, time; nothing else) and deletes rows older than VITALS_KEEP_DAYS, in one batch. */
export async function recordVitals(database: D1Database, report: VitalsReport, now = Date.now()) {
  const at = new Date(now).toISOString(), cutoff = new Date(now - VITALS_KEEP_DAYS * 86_400_000).toISOString();
  await database.batch([
    ...report.samples.map(sample => database.prepare("INSERT INTO web_vitals(route,metric,value,recorded_at) VALUES (?,?,?,?)").bind(report.route, sample.metric, sample.value, at)),
    database.prepare("DELETE FROM web_vitals WHERE recorded_at < ?").bind(cutoff),
  ]);
}

