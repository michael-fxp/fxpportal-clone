import { tick } from "./tick";

/** The Worker's bindings (wrangler.jsonc). */
interface Env {
  /** Service binding to the portal: portal (local), portal-staging, portal-production. */
  PORTAL: Fetcher;
  /** Shared with the portal; a Worker secret, set by the owner per environment. */
  SYNC_CRON_SECRET?: string;
}

/**
 * ghl-contact-sync (plan 0083, PR C): a cron Worker with no route. Each scheduled event awaits one tick, so the runtime keeps the Worker alive until the
 * portal has answered. A failed tick calls `noRetry()` and rethrows, so it shows in the logs and nothing retries until the next night.
 * A Worker entry point may export handlers only (workerd refuses other exports), so the logic lives in tick.ts.
 */
export default {
  async scheduled(controller, env) {
    try {
      await tick(env.PORTAL, env.SYNC_CRON_SECRET);
    } catch (error) {
      // No retry by the runtime: a failed run shows in the logs and the next night's run is the retry.
      controller.noRetry();
      throw error;
    }
  },
} satisfies ExportedHandler<Env>;
