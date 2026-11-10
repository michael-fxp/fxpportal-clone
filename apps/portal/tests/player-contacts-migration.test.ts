import assert from "node:assert/strict";
import test from "node:test";
import { applyMigrationFile, openPortalDb } from "./portal-db";

/* Migration 0025 (plan 0083): additive tables for Players in D1, the seed marker and the sync runs, with their rules held in the database. */
test("migration 0025 adds player_contacts, player_seed and ghl_sync_runs and leaves the older tables alone", async () => {
  const { proxy, database } = await openPortalDb("0024_account_last_active.sql");
  try {
    const before = (await database.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' ORDER BY name").all<{ name: string; sql: string }>()).results;
    await applyMigrationFile(database, "0025_player_contacts.sql");
    const after = (await database.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' ORDER BY name").all<{ name: string; sql: string }>()).results;
    assert.deepEqual(after.filter(table => !before.some(old => old.name === table.name)).map(table => table.name), ["ghl_sync_runs", "player_contacts", "player_seed"]);
    for (const table of before) assert.equal(after.find(entry => entry.name === table.name)?.sql, table.sql, `${table.name} unchanged`);
    const indexes = (await database.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name IN ('player_contacts', 'ghl_sync_runs') AND name NOT LIKE 'sqlite_%' ORDER BY name").all<{ name: string }>()).results.map(row => row.name);
    assert.deepEqual(indexes, ["idx_ghl_sync_runs_finished", "idx_player_contacts_added_by", "idx_player_contacts_status"]);
  } finally { await proxy.dispose(); }
});

test("the rules: four statuses, one seed row with id 1, a run's trigger and status from their lists", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const player = (id: string, status: string) => database.prepare("INSERT INTO player_contacts (contact_id, status, added_by, created_at, updated_at) VALUES (?, ?, 'apply-1', 't', 't')").bind(id, status).run();
    for (const status of ["onboarding", "active", "paused", "completed"]) await player(`c-${status}`, status);
    await assert.rejects(player("c-x", "pending"), "an unknown status");
    await assert.rejects(player("c-active", "active"), "one row per contact");
    const row = await database.prepare("SELECT first_name, email, list_json, last_write_id FROM player_contacts WHERE contact_id = 'c-active'").first();
    assert.deepEqual(row, { first_name: "", email: "", list_json: "{}", last_write_id: null });
    const seed = (id: number) => database.prepare("INSERT INTO player_seed (id, apply_id, applied_by, applied_at) VALUES (?, 'a', 'u', 't')").bind(id).run();
    await assert.rejects(seed(2), "only id 1");
    await seed(1);
    await assert.rejects(seed(1), "a second seed hits the primary key");
    const run = (trigger: string, status: string) => database.prepare(`INSERT INTO ghl_sync_runs (id, "trigger", started_at, finished_at, status) VALUES (?, ?, 't', 't', ?)`).bind(crypto.randomUUID(), trigger, status).run();
    await run("cron", "done"); await run("manual", "skipped"); await run("cron", "failed");
    await assert.rejects(run("hourly", "done"));
    await assert.rejects(run("cron", "running"));
    assert.deepEqual(await database.prepare("SELECT seen, added, skipped, error FROM ghl_sync_runs LIMIT 1").first(), { seen: 0, added: 0, skipped: 0, error: null });
  } finally { await proxy.dispose(); }
});
