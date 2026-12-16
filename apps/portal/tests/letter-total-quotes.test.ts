import assert from "node:assert/strict";
import test from "node:test";
import { letterMail } from "../src/lib/payment-flow-mail";
import type { LetterInput } from "../src/lib/payment-flow-mail";
import { paymentSection } from "../src/lib/letter-header";
import { quoteMinor } from "../src/lib/payment-plan";
import { letterAmounts, loadPlan } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";

/*
 * The letter email's Total is the payments' own quotes added: the same sum as the rows under it and as the letter PDF's "You pay". Converting the euro total in one step could
 * differ by a few units (each payment is rounded up to 5 units, or has its own fixed price).
 */
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const ID = seedSubmissionId("awaiting_payment_split");
const FIRST = 160000, SECOND = 100000;

async function plan(rates: { perEur: Record<string, string>; fixed?: Record<string, Record<string, number>> }) {
  const opened = await openPortalDb(), { database } = opened;
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(database, seedPlayerSql("awaiting_payment_split", { passwordHash: "hash", now: "2026-11-01T00:00:00Z", offerExpiresOn: "2026-12-01" }));
  await database.prepare("UPDATE payment_plans SET settlement_currency = 'USD', payment_option = 'split', bt_price_minor = ?, split_first_minor = ?, split_second_minor = ?, fx_rates_json = ? WHERE submission_id = ?")
    .bind(FIRST + SECOND, FIRST, SECOND, JSON.stringify({ rates: rates.perEur, perEur: rates.perEur, takenAt: "2026-11-01T00:00:00Z", source: "test", ...(rates.fixed ? { fixed: rates.fixed, modes: { USD: "fixed" }, live: {} } : {}) }), ID).run();
  return { ...opened, row: (await loadPlan(database, ID))! };
}
/** The numbers in the email's rows, as the player reads them ("$1,850.00" to 185000). */
const cents = (text: string) => Math.round(Number(text.replace(/[^0-9.]/g, "")) * 100);
const rowValue = (text: string, label: string) => text.split("\n").find(line => line.startsWith(`${label}: `))!.slice(label.length + 2);

async function check(rates: { perEur: Record<string, string>; fixed?: Record<string, Record<string, number>> }, expectPdf: boolean) {
  const { proxy, database, row } = await plan(rates);
  try {
    const input: LetterInput = { paymentOption: "split", btPriceMinor: FIRST + SECOND, standardPriceMinor: FIRST + SECOND, savingMinor: 0, splitFirstMinor: FIRST, splitSecondMinor: SECOND, splitDueDate: "2026-12-20", firstFundsOn: null, schedule: null, pickRequired: false,
      playerName: "Ana Player", package: row.package, windows: row.windows, offerExpiresOn: "2026-12-01", reference: row.reference, ...(await letterAmounts(database, row)) };
    const mail = letterMail({ ...input, to: "ana@example.test", copy: false, baseUrl: "https://portal.test" });
    const first = cents(rowValue(mail.text, "First payment")), second = cents(rowValue(mail.text, "Second payment").match(/[$€][\d,.]+/)![0]), total = cents(rowValue(mail.text, "Total"));
    assert.equal(total, first + second, mail.text);
    const quotes = [FIRST, SECOND].map(minor => quoteMinor(minor, "USD", rates.perEur, rates.fixed));
    assert.equal(total, quotes[0]! + quotes[1]!);
    const section = paymentSection({ pathway: "x", plan: { kind: "split", lines: [{ minor: FIRST, when: "" }, { minor: SECOND, when: "later" }] }, currency: "USD", perEur: rates.perEur, rateOn: "01/11/2026", payBy: "2026-12-01", fixed: rates.fixed })!;
    if (expectPdf) assert.equal(cents(section.payment.youPay), total, "the PDF's You pay equals the email's Total");
    else assert.equal(section.payment.youPay, "", "a fixed price has no You pay line; its plan line carries the amounts");
    return { total, mail };
  } finally { await proxy.dispose(); }
}

test("fixed-price currency: the email Total is the sum of the fixed prices of each payment, not the euro total converted", async () => {
  const fixed = { USD: { "160000": 185000, "100000": 116000 } };
  const { total } = await check({ perEur: { USD: "1.1725" }, fixed }, false);
  assert.equal(total, 301000);
});

test("live rate: the email Total equals the rows and the PDF's You pay", async () => {
  // 1,600 x 1.1721 = 1,875.36 and 1,000 x 1.1721 = 1,172.10, each rounded up to 5 units (1,880 and 1,175); the euro total in one step would round to 3,050.
  const { total } = await check({ perEur: { USD: "1.1721" } }, true);
  assert.equal(total, 305500);
});
