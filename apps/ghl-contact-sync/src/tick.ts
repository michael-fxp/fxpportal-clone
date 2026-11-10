/**
 * One run of the nightly GHL contact sync (plan 0083, decision 10): ask the portal to run it, through the service binding, and wait for the answer.
 * The sync itself (seed check, GHL read, D1 write, run row) runs inside the portal's request context, which is the only place its settings and database exist.
 * The fetcher is a parameter so the tests can use a fake one. A non-2xx answer, or a 2xx whose `status` is not done or skipped, throws, so the failed run shows in this Worker's logs; the next night retries.
 */
export const CRON_URL = "https://portal.internal/api/players/sync/cron";
export const CRON_HEADER = "x-fxp-cron";

/** The part of a service binding the tick uses. */
export type PortalFetcher = { fetch(request: Request): Promise<Response> };

/** What the portal answers: the run's outcome and counts, no contact data. */
export type RunSummary = { status?: string; seen?: number; added?: number; skipped?: number; error?: string | null };

const log = (fields: Record<string, unknown>) => console.log(JSON.stringify(fields));

export async function tick(portal: PortalFetcher, secret: string | undefined): Promise<RunSummary> {
  if (!secret?.trim()) {
    log({ event: "ghl_contact_sync_unconfigured" });
    throw new Error("SYNC_CRON_SECRET is not set on this Worker.");
  }
  const response = await portal.fetch(new Request(CRON_URL, { method: "POST", headers: { [CRON_HEADER]: secret.trim() } }));
  const summary = await response.json().catch(() => ({})) as RunSummary;
  const { status, seen, added, skipped, error } = summary;
  if (!response.ok) {
    log({ event: "ghl_contact_sync_failed", http: response.status, status, error });
    throw new Error(`The portal answered ${response.status} to the contact sync.`);
  }
  if (status !== "done" && status !== "skipped") {
    log({ event: "ghl_contact_sync_failed", http: response.status, status, error });
    throw new Error(`The portal answered ${response.status} without a run status to the contact sync.`);
  }
  log({ event: "ghl_contact_sync_done", http: response.status, status, seen, added, skipped });
  return summary;
}
