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
 * portal has answered. A Worker entry point may export handlers only (workerd refuses other exports), so the logic lives in tick.ts.
 */
export default {
  async scheduled(_controller, env) {
    await tick(env.PORTAL, env.SYNC_CRON_SECRET);
  },
} satisfies ExportedHandler<Env>;
