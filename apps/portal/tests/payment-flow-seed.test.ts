import assert from "node:assert/strict";
import test from "node:test";
import { SEED_STATES, clearSeedPlayerSql, seedEmail, seedPlayerSql, seedSettingsSql } from "../src/server/payment-flow-seed";
import { newFlowEnabled, playerRedirect, readPaymentSettings } from "../src/server/payment-flow";
import { openPortalDb } from "./portal-db";

const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));

test("the local seed turns the flow on, stores placeholder banks and puts one player in each state, repeatably; clear removes them", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('admin-1','Ada','ada@example.test','admin','active',1)").run();
    await run(database, seedSettingsSql("2026-11-18T00:00:00Z", "ada@example.test"));
    assert.equal(await newFlowEnabled(database, undefined), true);
    assert.deepEqual(Object.keys((await readPaymentSettings(database)).banks).sort(), ["EUR", "GBP", "USD"]);
    assert.equal((await database.prepare("SELECT is_funds_reviewer FROM account WHERE id = 'admin-1'").first<{ is_funds_reviewer: number }>())?.is_funds_reviewer, 1);
    for (let round = 0; round < 2; round++) for (const state of SEED_STATES) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: "2026-11-18T00:00:00.000Z", offerExpiresOn: "2026-11-25" }));
    const rows = (await database.prepare("SELECT a.email, s.status FROM onboarding_submissions s JOIN account a ON a.id = s.player_account_id WHERE s.flow_version = 2 ORDER BY a.email").all<{ email: string; status: string }>()).results;
    assert.equal(rows.length, SEED_STATES.length);
    const redirect = async (state: (typeof SEED_STATES)[number]) => playerRedirect(database, { id: `seed-pay-${state}`, role: "player", status: "active" });
    assert.equal(await redirect("terms"), "/player/payment"); assert.equal(await redirect("awaiting_payment"), "/player/payment");
    assert.equal(await redirect("proof_uploaded"), null); assert.equal(await redirect("funds_received"), null);
    assert.ok(SEED_STATES.every(state => seedEmail(state).endsWith("@example.test")));
    for (const state of SEED_STATES) await run(database, clearSeedPlayerSql(state));
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM onboarding_submissions WHERE flow_version = 2").first<{ n: number }>())?.n, 0);
  } finally { await proxy.dispose(); }
});
