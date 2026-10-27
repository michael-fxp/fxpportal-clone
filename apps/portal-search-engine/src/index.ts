import { app } from "./app";
import { handleBatch, startRun } from "./indexer";
import type { Env, IndexMessage } from "./types";

/** The Worker: the Hono app (called by the portal through a service binding), the hourly Cron Trigger and the queue consumer. */
export default {
  fetch: app.fetch,
  async scheduled(_controller, env) {
    try { console.log(JSON.stringify({ event: (await startRun(env, "cron")) ? "cron_started" : "cron_skipped" })); }
    catch (error) { console.error(JSON.stringify({ event: "cron_failed" })); throw error; }
  },
  queue: (batch, env) => handleBatch(batch, env),
} satisfies ExportedHandler<Env, IndexMessage>;
