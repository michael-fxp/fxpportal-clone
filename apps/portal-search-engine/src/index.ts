import { app } from "./app";
import { cronMode, handleBatch, startRun } from "./indexer";
import type { Env, IndexMessage } from "./types";

/** The Worker: the Hono app (called by the portal through a service binding), the hourly Cron Trigger and the queue consumer. */
export default {
  fetch: app.fetch,
  async scheduled(controller, env) {
    const mode = cronMode(controller.scheduledTime);
    try { console.log(JSON.stringify({ event: (await startRun(env, "cron", Date.now(), mode)) ? "cron_started" : "cron_skipped", mode })); }
    catch (error) { console.error(JSON.stringify({ event: "cron_failed" })); throw error; }
  },
  queue: (batch, env) => handleBatch(batch, env),
} satisfies ExportedHandler<Env, IndexMessage>;
