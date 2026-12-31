import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { monthlyReport } from "../src/server/payment-flow-report";
import { seedPlayerSql, seedReportSql } from "../src/server/payment-flow-seed";
import { PaymentReportView } from "../src/components/payment-report";
import { openPortalDb } from "./portal-db";

/*
 * Plan 0108, phase 3 (AC19): the monthly report. One country (Nigeria) with many "My bank doesn't allow international transfers" requests shows the right count for that country and
 * reason; approved against declined; the share of players who paid by bank transfer; another month is empty.
 */
// The design-system sources compile with the classic JSX runtime under tsx and look up a global React (as approval-ui.test.ts).
Object.assign(globalThis, { React });
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const NOW = "2026-11-18T02:00:00.000Z";

test("AC19: card requests by reason and by country, approved against declined, and the bank transfer share, per month", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await run(database, seedReportSql(NOW));
    for (const state of ["card_requested", "card_link_sent", "funds_received", "funds_received_split"] as const) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: NOW, offerExpiresOn: "2026-11-30" }));
    // One card player paid this month.
    await run(database, `UPDATE payment_plans SET funds_received_at = '${NOW}' WHERE submission_id = 'seed-sub-card-link-sent';
INSERT INTO plan_payments (id, submission_id, seq, method, amount_minor, received_on, shopify_order, recorded_at, created_at) VALUES ('card-pay', 'seed-sub-card-link-sent', 1, 'card', 263000, '2026-11-18', '1001', '${NOW}', '${NOW}')`);
    const report = await monthlyReport(database, "2026-11");
    assert.equal(report.requests, 7);
    const nigeria = report.byCountry.find(row => row.country === "NG")!;
    assert.equal(nigeria.count, 4);
    assert.equal(nigeria.reasons.find(reason => reason.reason === "no_international")?.count, 3, "the country and reason that call for local account details");
    assert.equal(report.byCountry[0].country, "NG", "the busiest country first");
    assert.equal(report.byReason.find(reason => reason.reason === "no_international")?.count, 3);
    assert.equal(report.byReason.find(reason => reason.reason === "fees")?.count, 3, "one Nigerian and the two seeded card players");
    assert.equal(report.approved, 3, "two seeded approvals and the Card link sent player");
    assert.equal(report.declined, 1);
    // Funds received this month: funds_received (bank, 3 days ago) and the card player; the split's first funds were 38 days ago (October).
    assert.equal(report.paid, 2); assert.equal(report.paidByBankTransfer, 1); assert.equal(report.paidByCard, 1); assert.equal(report.bankTransferShare, 0.5);

    const empty = await monthlyReport(database, "2026-09");
    assert.deepEqual([empty.requests, empty.approved, empty.declined, empty.paid, empty.bankTransferShare], [0, 0, 0, 0, null]);
    await assert.rejects(monthlyReport(database, "2026-13"));

    const html = renderToStaticMarkup(React.createElement(PaymentReportView, { report }));
    for (const text of ["Monthly report: November 2026", "My bank", "Nigeria (4)", "50%", "3 / 1", 'type="month"']) assert.ok(html.includes(text) || html.includes(text.replace("'", "&#x27;")), text);
  } finally { await proxy.dispose(); }
});
