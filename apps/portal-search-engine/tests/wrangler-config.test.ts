import assert from "node:assert/strict";
import test from "node:test";
import { unstable_readConfig } from "wrangler";
import { DEAD_LETTER_QUEUE } from "../src/indexer";

const config = unstable_readConfig({ config: "wrangler.jsonc" });

test("the Worker is private: no workers.dev address, no preview URLs, no route", () => {
  assert.equal(config.name, "portal-search-engine");
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, false);
  assert.deepEqual(config.routes ?? [], []);
});

test("compatibility settings match the portal's", () => {
  assert.equal(config.compatibility_date, "2026-10-20");
  assert.deepEqual(config.compatibility_flags, ["nodejs_compat"]);
});

test("the cron runs on the hour; the D1 binding is portal-search-engine-db", () => {
  assert.deepEqual(config.triggers.crons, ["0 * * * *"]);
  assert.deepEqual(config.d1_databases.map((database: { binding: string; database_name?: string; database_id?: string }) => ({ binding: database.binding, database_name: database.database_name, database_id: database.database_id })), [{ binding: "DB", database_name: "portal-search-engine-db", database_id: "4ffceffd-aaac-4c99-af3d-505f0753be3a" }]);
});

test("one queue message at a time, 3 retries, a dead-letter queue that this Worker also reads", () => {
  assert.deepEqual(config.queues.producers, [{ binding: "QUEUE", queue: "portal-search-engine-queue" }]);
  const [main, dead] = config.queues.consumers ?? [];
  assert.deepEqual(main, { queue: "portal-search-engine-queue", max_batch_size: 1, max_concurrency: 1, max_retries: 3, dead_letter_queue: DEAD_LETTER_QUEUE });
  assert.equal(dead.queue, DEAD_LETTER_QUEUE, "the handler marks a run failed for what arrives here");
  assert.equal(config.queues.consumers?.length, 2);
});
