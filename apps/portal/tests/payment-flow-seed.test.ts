import assert from "node:assert/strict";
import test from "node:test";
import { PLACEHOLDER_INVOICE_URL, SEED_STATES, clearSeedPlayerSql, clearSeedReportSql, seedReportSql, seedEmail, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { newFlowEnabled, playerRedirect, readPaymentSettings } from "../src/server/payment-flow";
import { openPortalDb } from "./portal-db";
import { newFlowSummary } from "../src/server/player-detail";
import { paymentStatusLabel } from "../src/lib/player-detail";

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
    // Plan 2: the card states, with their request rows and the switch to pay in full; the Card link sent player has the placeholder invoice link.
    assert.equal(await redirect("card_requested"), "/player/payment"); assert.equal(await redirect("card_link_sent"), "/player/payment");
    const cards = (await database.prepare("SELECT c.submission_id, c.invoice_url, p.paid_in_full_card FROM card_requests c JOIN payment_plans p ON p.submission_id = c.submission_id WHERE c.closed_at IS NULL ORDER BY c.submission_id").all()).results;
    assert.deepEqual(cards, [
      { submission_id: seedSubmissionId("card_link_sent"), invoice_url: PLACEHOLDER_INVOICE_URL, paid_in_full_card: 1 },
      { submission_id: seedSubmissionId("card_requested"), invoice_url: null, paid_in_full_card: 1 },
    ]);
    assert.ok(SEED_STATES.every(state => /^[A-Za-z0-9-]{1,64}$/.test(seedSubmissionId(state))), "the review page accepts every seeded ID");
    const paymentIds = (await database.prepare("SELECT id FROM plan_payments WHERE id LIKE 'seed-pp-%'").all<{ id: string }>()).results.map(row => row.id);
    assert.ok(paymentIds.length > 0 && paymentIds.every(id => /^[A-Za-z0-9-]{1,64}$/.test(id)), "Proof checked and Reject proof accept every seeded payment ID");
    // The player's Payment label reads the new-flow plan, not the old ledger: Funds received is not "No payment record".
    assert.equal(paymentStatusLabel(await newFlowSummary(database, seedSubmissionId("funds_received"))), "Paid in full");
    assert.equal(paymentStatusLabel(await newFlowSummary(database, seedSubmissionId("awaiting_payment"))), "Awaiting payment");
    assert.equal(paymentStatusLabel(await newFlowSummary(database, seedSubmissionId("funds_received_split"))), "Deposit paid");
    assert.ok(SEED_STATES.every(state => seedEmail(state).endsWith("@example.test")));
    // Phase 3: every seeded player has a portal-only contact and its Players row; the split states have the second payment; the report rows; clear removes all of it.
    const contacts = (await database.prepare("SELECT COUNT(*) n FROM player_contacts WHERE contact_id LIKE 'skipped-seed-%'").first<{ n: number }>())?.n;
    assert.equal(contacts, SEED_STATES.length);
    assert.equal(await redirect("funds_received_split"), null); assert.equal(await redirect("expired"), "/player/payment");
    await run(database, seedReportSql("2026-11-18T00:00:00.000Z")); await run(database, seedReportSql("2026-11-18T00:00:00.000Z"));
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM card_requests WHERE submission_id LIKE 'seed-report-%'").first<{ n: number }>())?.n, 5);
    // Issue #337 PR C: a seeded plan with a Two Window upgrade offer still clears (upgrade_offers references payment_plans).
    await database.prepare("INSERT INTO upgrade_offers (submission_id, video_id, opened_at, closes_at, price_minor, currency) VALUES (?, 'seed-video', '2026-11-18T00:00:00.000Z', '2026-11-21T00:00:00.000Z', 50000, 'EUR')").bind(seedSubmissionId("funds_received")).run();
    await run(database, clearSeedReportSql());
    for (const state of SEED_STATES) await run(database, clearSeedPlayerSql(state));
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM upgrade_offers").first<{ n: number }>())?.n, 0);
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM player_contacts WHERE contact_id LIKE 'skipped-seed-%'").first<{ n: number }>())?.n, 0);
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM onboarding_submissions WHERE flow_version = 2").first<{ n: number }>())?.n, 0);
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM card_requests").first<{ n: number }>())?.n, 0);
  } finally { await proxy.dispose(); }
});
