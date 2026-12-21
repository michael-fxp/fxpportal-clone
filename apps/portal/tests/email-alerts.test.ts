import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { planReview, sendLoggedResult } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { issueInvitation } from "../src/server/player-invite";
import { withMailEvidence } from "../src/server/player-mail-evidence";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { ConfirmProvider } from "@fxp/design-system";
import { PaymentPlanReview } from "../src/components/payment-plan-review";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";

/* Issue #188: a skipped or failed player-facing email raises the alert on /approvals/[id]; a later email_sent for the same template and recipient clears it. */
Object.assign(globalThis, { React });
const NOW = Date.parse("2026-11-24T02:00:00Z"), ID = seedSubmissionId("awaiting_payment"), EMAIL = "pay-awaiting-payment@example.test";
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };

async function setupDb() {
  const opened = await openPortalDb(), { database } = opened;
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(database, seedPlayerSql("awaiting_payment", { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-30" }));
  let clock = NOW;
  const deps = (over: Partial<FlowDeps>): FlowDeps => ({ database, files: opened.files, mailer: async () => undefined, environment: "production", testRecipients: [], baseUrl: "https://portal.test", zone: "UTC", now: () => (clock += 60_000), ...over });
  const alerts = async () => (await planReview(database, ID, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))!.emailAlerts;
  return { ...opened, deps, alerts };
}
const mail: Mail = { to: EMAIL, subject: "Your offer", text: "Hello" };

test("issue #188: a skipped send (mail guard) raises a test-environment alert; a later send of the same email clears it", async () => {
  const { proxy, deps, alerts } = await setupDb();
  try {
    assert.equal(await quietly(() => sendLoggedResult(deps({ environment: "staging" }), ID, "player", mail, "acceptance_letter")), "skipped");
    const [alert, ...rest] = await alerts();
    assert.equal(rest.length, 0);
    assert.deepEqual({ ...alert, at: undefined }, { template: "acceptance_letter", templateLabel: "Acceptance letter", recipient: "player", address: EMAIL, reason: "Blocked by the mail guard", at: undefined, test: true });
    const review = (await planReview(deps({}).database, ID, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))!;
    const html = renderToStaticMarkup(createElement(ConfirmProvider, null, createElement(PaymentPlanReview, { initial: review, invoicing: true })));
    assert.match(html, /Not sent \(test environment\)/); assert.match(html, /Acceptance letter<\/strong> to Player \(pay-awaiting-payment@example\.test\): Blocked by the mail guard/);
    assert.equal(await quietly(() => sendLoggedResult(deps({ environment: "staging", testRecipients: [EMAIL] }), ID, "player", mail, "acceptance_letter")), "sent");
    assert.deepEqual(await alerts(), []);
  } finally { await proxy.dispose(); }
});

test("issue #188: a failed send (set-password invite, the mailer threw) raises an error alert; a later sent invite clears it", async () => {
  const { proxy, database, deps, alerts } = await setupDb();
  try {
    const account = { id: "seed-pay-awaiting_payment", email: EMAIL, name: "Pay Awaiting" };
    const failing = deps({ mailer: async () => { throw new Error("down"); } });
    assert.equal(await quietly(() => issueInvitation(failing, account, { withPdf: false, newFlow: true })), "failed");
    const [alert] = await alerts();
    assert.equal(alert?.template, "set_password"); assert.equal(alert?.recipient, "player"); assert.equal(alert?.reason, "Send failed"); assert.equal(alert?.test, false);
    const html = renderToStaticMarkup(createElement(ConfirmProvider, null, createElement(PaymentPlanReview, { initial: (await planReview(database, ID, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))!, invoicing: true })));
    assert.match(html, /fxp-alert--error/); assert.match(html, /Email not sent/); assert.match(html, /Set-password link<\/strong> to Player/);
    // The evidence-logging mailer (withMailEvidence, as the payment flow and Users resend use) writes the later email_sent.
    const sent: Mail[] = [];
    assert.equal(await quietly(() => issueInvitation({ ...deps({}), mailer: withMailEvidence(database, async item => { sent.push(item); }, "set_password") }, account, { withPdf: false, newFlow: true })), "sent");
    assert.equal(sent.length, 1);
    assert.deepEqual(await alerts(), []);
  } finally { await proxy.dispose(); }
});
