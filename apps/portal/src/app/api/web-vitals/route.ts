import { parseVitalsReport, VITALS_BODY_LIMIT } from "@/lib/web-vitals";
import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { readCapped, withinRateLimit } from "@/server/onboarding";
import { sameOrigin } from "@/server/onboarding-contacts";
import { recordVitals, VITALS_RATE_LIMIT } from "@/server/web-vitals";

/**
 * Issue #536 (PRD #535, decision 12): one page load's web-vitals from the portal's own reporter (src/components/web-vitals-reporter.tsx), sent with `sendBeacon`.
 * Only a signed-in user's same-origin report is taken, at most VITALS_RATE_LIMIT an hour each, under 1 KB, with a known route, known metrics and values in range
 * (`parseVitalsReport`). The row holds route pattern, metric, value and time only: the user is checked for the limit and never stored with the values.
 * Answers 204 when stored; 400, 401, 403, 413 or 429 otherwise, with no body (the beacon does not read it).
 */
const status = (code: number) => new Response(null, { status: code, headers: { "cache-control": "no-store" } });

export async function POST(request: Request) {
  try {
    if (!sameOrigin(request)) return status(403);
    const declared = Number(request.headers.get("content-length") ?? 0);
    if (declared > VITALS_BODY_LIMIT) return status(413);
    // Issue #605: a guardian sees the player's frame, so their page loads report too (route, metric and value only).
    const current = await (await getAuth()).api.getSession({ headers: request.headers, allowParent: true });
    if (!current?.user || current.user.status === "disabled") return status(401);
    const bytes = await readCapped(request, VITALS_BODY_LIMIT);
    if (!bytes) return status(413);
    let body: unknown;
    try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { return status(400); }
    const report = parseVitalsReport(body);
    if (!report) return status(400);
    const database = await db();
    if (!(await withinRateLimit(database, current.user.id, Date.now(), "web-vitals", VITALS_RATE_LIMIT))) return status(429);
    await recordVitals(database, report);
    return status(204);
  } catch {
    console.error(JSON.stringify({ event: "web_vitals_failed" }));
    return status(500);
  }
}
