import assert from "node:assert/strict";
import test from "node:test";
import { applyMigrationFile, openPortalDb } from "./portal-db";

const M0111 = "0111_r3_settings_flags.sql", M0113 = "0113_payment_written_off.sql";

test("migration 0113 adds the written off amount to a payment: the rows it had keep their values and have none, and only a positive euro amount is accepted", async () => {
  const { proxy, database } = await openPortalDb(M0111);
  try {
    await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,answers_json,files_json,status,version) VALUES ('s-1','2026-12-01T00:00:00Z','2026-12-01T00:00:00Z','2026-12-01T00:00:00Z','ana@example.test','{}','[]','pending_review',1)").run();
    await database.prepare("INSERT INTO plan_payments(id,submission_id,seq,method,amount_minor,received_on,recorded_at,created_at) VALUES ('p-old','s-1',1,'bank_transfer',250000,'2026-12-02','2026-12-02T10:00:00Z','2026-12-02T10:00:00Z')").run();
    await applyMigrationFile(database, M0113);
    assert.deepEqual(await database.prepare("SELECT amount_minor, written_off_minor, written_off_currency FROM plan_payments WHERE id = 'p-old'").first(), { amount_minor: 250000, written_off_minor: null, written_off_currency: null });
    await database.prepare("UPDATE plan_payments SET written_off_minor = 1400, written_off_currency = 'EUR' WHERE id = 'p-old'").run();
    assert.deepEqual(await database.prepare("SELECT written_off_minor, written_off_currency FROM plan_payments WHERE id = 'p-old'").first(), { written_off_minor: 1400, written_off_currency: "EUR" });
    await assert.rejects(database.prepare("UPDATE plan_payments SET written_off_minor = 0 WHERE id = 'p-old'").run(), /CHECK/, "nothing written off is NULL, not 0");
    await assert.rejects(database.prepare("UPDATE plan_payments SET written_off_currency = 'USD' WHERE id = 'p-old'").run(), /CHECK/, "the amount is booked in euros");
  } finally { await proxy.dispose(); }
});
