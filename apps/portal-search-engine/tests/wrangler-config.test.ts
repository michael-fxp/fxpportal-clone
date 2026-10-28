import assert from "node:assert/strict";
import test from "node:test";
import { unstable_readConfig } from "wrangler";
import { DEAD_LETTER_QUEUE, isDeadLetterQueue } from "../src/indexer";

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

// Plan 0056: the production Worker is portal-search-engine-production with its own database and queues. wrangler gives the env block no inheritance for
// bindings, so every one is repeated; nothing may point at the local development names.
const production = unstable_readConfig({ config: "wrangler.jsonc", env: "production" });

test("the production Worker is private and has its own -production name", () => {
  assert.equal(production.name, "portal-search-engine-production");
  assert.equal(production.workers_dev, false);
  assert.equal(production.preview_urls, false);
  assert.deepEqual(production.routes ?? [], []);
});

test("production has its own database, queues and the hourly cron, shared with no other environment", () => {
  assert.deepEqual(production.triggers.crons, ["0 * * * *"]);
  assert.deepEqual(production.d1_databases.map((database: { binding: string; database_name?: string }) => ({ binding: database.binding, database_name: database.database_name })), [{ binding: "DB", database_name: "portal-search-engine-db-production" }]);
  assert.deepEqual(production.queues.producers, [{ binding: "QUEUE", queue: "portal-search-engine-queue-production" }]);
  const [main, dead] = production.queues.consumers ?? [];
  assert.deepEqual(main, { queue: "portal-search-engine-queue-production", max_batch_size: 1, max_concurrency: 1, max_retries: 3, dead_letter_queue: "portal-search-engine-dlq-production" });
  assert.deepEqual(dead, { queue: "portal-search-engine-dlq-production", max_batch_size: 10 });
  assert.equal(production.queues.consumers?.length, 2);
  assert.notEqual(production.d1_databases[0].database_id, config.d1_databases[0].database_id);
});

// Plan 0055: staging is the production block with the -staging names and no cron. "triggers" is inherited from the top level by wrangler, so staging has to override it.
const staging = unstable_readConfig({ config: "wrangler.jsonc", env: "staging" });

test("the staging Worker is private and has its own -staging name", () => {
  assert.equal(staging.name, "portal-search-engine-staging");
  assert.equal(staging.workers_dev, false);
  assert.equal(staging.preview_urls, false);
  assert.deepEqual(staging.routes ?? [], []);
  assert.deepEqual(staging.observability, production.observability);
  assert.equal(staging.compatibility_date, config.compatibility_date);
  assert.deepEqual(staging.compatibility_flags, config.compatibility_flags);
});

test("staging has its own database, queues and dead-letter queue, with production's limits, and no cron", () => {
  assert.deepEqual(staging.triggers.crons, [], "no cron: staging reads GHL only when the admin presses the seed button");
  assert.deepEqual(staging.d1_databases.map((database: { binding: string; database_name?: string }) => ({ binding: database.binding, database_name: database.database_name })), [{ binding: "DB", database_name: "portal-search-engine-db-staging" }]);
  assert.deepEqual(staging.queues.producers, [{ binding: "QUEUE", queue: "portal-search-engine-queue-staging" }]);
  const [main, dead] = staging.queues.consumers ?? [];
  assert.deepEqual(main, { queue: "portal-search-engine-queue-staging", max_batch_size: 1, max_concurrency: 1, max_retries: 3, dead_letter_queue: "portal-search-engine-dlq-staging" });
  assert.deepEqual(dead, { queue: "portal-search-engine-dlq-staging", max_batch_size: 10 });
  assert.equal(staging.queues.consumers?.length, 2);
  assert.equal(isDeadLetterQueue(dead.queue), true, "the handler reads the staging dead-letter queue as dead letters");
  assert.equal(isDeadLetterQueue(main.queue), false);
});

test("the staging block has no placeholder left, and no environment shares a database id, database name or queue name with another", () => {
  const all = [["default", config], ["production", production], ["staging", staging]] as const;
  const databaseIds = all.map(([, c]) => c.d1_databases[0].database_id as string);
  assert.doesNotMatch(databaseIds.join(" "), /REPLACE|LOCAL/i, "every database id is a real one");
  assert.equal(new Set(databaseIds).size, 3, "three different databases");
  assert.equal(new Set(all.map(([, c]) => c.d1_databases[0].database_name)).size, 3);
  const queues = all.flatMap(([, c]) => [c.queues.producers?.[0]?.queue, ...(c.queues.consumers ?? []).map((consumer: { queue: string }) => consumer.queue)]).filter(Boolean) as string[];
  const perEnvironment = all.map(([, c]) => new Set([c.queues.producers?.[0]?.queue, ...(c.queues.consumers ?? []).map((consumer: { queue: string }) => consumer.queue)]));
  assert.equal(new Set(queues).size, perEnvironment.reduce((total, names) => total + names.size, 0), "no queue name appears in two environments");
  assert.equal(production.triggers.crons.length, 1, "production keeps its hourly cron");
});

test("the handler treats the dead-letter queue of every environment as dead letters, and no other queue", () => {
  for (const name of [DEAD_LETTER_QUEUE, "portal-search-engine-dlq-production", "portal-search-engine-dlq-staging", dead(production)]) assert.equal(isDeadLetterQueue(name), true, name);
  for (const name of ["portal-search-engine-queue", "portal-search-engine-queue-production", "portal-search-engine-queue-dlq-production", "other-queue-dlq", "portal-search-engine-dlq-production-old"]) assert.equal(isDeadLetterQueue(name), false, name);
});

function dead(c: typeof production): string { return c.queues.consumers?.[1]?.queue ?? ""; }
