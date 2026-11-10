import { setting } from "./env";
import { tick } from "./tick";

/** The Worker's bindings (wrangler.jsonc). */
interface Env {
  /** Service binding to the portal: portal (local), portal-staging, portal-production. */
  PORTAL: Fetcher;
  /** Opens the embedded, encrypted .env.<environment> (SYNC_CRON_SECRET, shared with the portal). A Worker secret uploaded by `pnpm secrets:upload`. */
  DOTENV_PRIVATE_KEY?: string;
  /** Optional plain binding; it wins over the embedded value, as in the search engine (src/env.ts). */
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
      // Inside the try: a missing or wrong DOTENV_PRIVATE_KEY throws here and the run fails without a retry, like any other failed run.
      await tick(env.PORTAL, setting(env, "SYNC_CRON_SECRET"));
    } catch (error) {
      // No retry by the runtime: a failed run shows in the logs and the next night's run is the retry.
      controller.noRetry();
      throw error;
    }
  },
} satisfies ExportedHandler<Env>;
