import assert from "node:assert/strict";
import test from "node:test";
import { listCvQueue } from "../src/server/cv";
import { listAdminVideos, listEditingVideos } from "../src/server/videos";
import { playerRedirect } from "../src/server/payment-flow";
import { playerGate } from "../src/lib/payment-plan";
import { seedPlayerSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";

/*
 * Plan 0108, plan 2. Steps 1 to 5 gating and board routing (AC 8, 11, 13; item 18): a new-flow player's CV information and footage stay off the CV Review and Videos boards until
 * Funds received, then show with nothing moved; later items show when sent; the editor assignment is unchanged; old-flow players are never held.
 */
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const AT = "2026-11-18T00:00:00.000Z";

test("Steps 1 to 5: open at Proof uploaded and Funds received, locked in Awaiting payment, Card requested and Card link sent; old flow never redirected", () => {
  const gate = (status: string, flowVersion = 2) => playerGate({ flowVersion, status, invoiceDetails: true });
  for (const status of ["awaiting_payment", "card_requested", "card_link_sent"]) assert.equal(gate(status), "/player/payment", status);
  for (const status of ["proof_uploaded", "funds_received"]) assert.equal(gate(status), null, status);
  // Issue #180: the Terms are accepted with the proof (or never, for a staff-issued card link), so they no longer gate the steps.
  for (const status of ["awaiting_payment", "pending_review", "approved"]) assert.equal(gate(status, 1), null, `old flow ${status}`);
  assert.equal(playerGate(null), null);
});

test("item 18 and issue #366: the CV Review and Videos boards hold a new-flow player's material until their work opens (Proof uploaded with the invoice details); old-flow players and the assignment are unchanged", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('editor-1','Eddie','eddie@example.test','staff','active',1)").run();
    for (const state of ["proof_uploaded", "card_link_sent"] as const) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: AT, offerExpiresOn: "2026-11-30" }));
    // The bank transfer player sent a CV and footage during the check (Steps 1 to 5 are open at Proof uploaded); one link through the login, one through the submission.
    await database.batch([
      database.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_by) VALUES ('seed-pay-proof_uploaded', 'c-new', 'test')"),
      database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = 'c-card' WHERE id = ?").bind(seedSubmissionId("card_link_sent")),
      database.prepare("INSERT INTO onboarding_submissions(id, created_at, submitted_at, updated_at, player_email, answers_json, files_json, status, version, submitted_by_email, ghl_contact_id) VALUES ('old-1', ?, ?, ?, 'old@example.test', '{}', '[]', 'awaiting_payment', 1, 'x', 'c-old')").bind(AT, AT, AT),
      ...["c-new", "c-card", "c-old"].map(contact => database.prepare("INSERT INTO player_cvs(contact_id, player_account_id, player_name, source, status, created_at, updated_at) VALUES (?, ?, ?, 'own', 'own_check', ?, ?)").bind(contact, contact === "c-new" ? "seed-pay-proof_uploaded" : `acct-${contact}`, contact, AT, AT)),
      ...["c-new", "c-card", "c-old"].map(contact => database.prepare("INSERT INTO player_videos(id, ghl_contact_id, player_name, status, assigned_editor_id, assigned_at, created_at, updated_at) VALUES (?, ?, ?, 'editing', 'editor-1', ?, ?, ?)").bind(`v-${contact}`, contact, contact, AT, AT, AT)),
    ]);
    const boards = async () => ({
      cv: (await listCvQueue(database)).map(row => row.contactId).sort(),
      admin: (await listAdminVideos(database)).map(row => row.contactId).sort(),
      editor: (await listEditingVideos(database, { kind: "editor", id: "editor-1" })).map(row => row.playerName).sort(),
    });
    // Issue #366: Proof uploaded with the invoice details: the material shows at once (waiting for funds); the card player (no payment sent) stays held.
    assert.deepEqual(await boards(), { cv: ["c-new", "c-old"], admin: ["c-new", "c-old"], editor: ["c-new", "c-old"] }, "Proof uploaded with details shows; old flow unaffected");
    assert.deepEqual((await listAdminVideos(database)).map(row => [row.contactId, row.waitingForFunds ?? false]).sort(), [["c-new", true], ["c-old", false]]);
    assert.equal(await playerRedirect(database, { id: "seed-pay-proof_uploaded", role: "player", status: "active" }), null, "the player still works on the steps");
    // Without the invoice details the Proof uploaded player is held.
    const details = await database.prepare("SELECT * FROM invoice_details WHERE submission_id = ?").bind(seedSubmissionId("proof_uploaded")).first<Record<string, unknown>>();
    await database.prepare("DELETE FROM invoice_details WHERE submission_id = ?").bind(seedSubmissionId("proof_uploaded")).run();
    assert.deepEqual(await boards(), { cv: ["c-old"], admin: ["c-old"], editor: ["c-old"] }, "held before the invoice details");
    await database.prepare(`INSERT INTO invoice_details(${Object.keys(details!).join(",")}) VALUES (${Object.keys(details!).map(() => "?").join(",")})`).bind(...Object.values(details!)).run();

    // Funds received: the same material, unchanged, with its editor assignment, no longer waiting.
    await database.prepare("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = ?").bind(seedSubmissionId("proof_uploaded")).run();
    assert.deepEqual(await boards(), { cv: ["c-new", "c-old"], admin: ["c-new", "c-old"], editor: ["c-new", "c-old"] });
    assert.deepEqual((await listAdminVideos(database)).map(row => row.waitingForFunds ?? false), [false, false]);
    // The card player is held until their own Funds received.
    await database.prepare("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = ?").bind(seedSubmissionId("card_link_sent")).run();
    assert.deepEqual((await boards()).cv, ["c-card", "c-new", "c-old"]);
    // Back to Awaiting payment with no invoice details sent: held again; the material stays stored. (A rejected proof with the details kept stays shown, waiting for funds: tests/work-open-at-proof.test.ts.)
    await database.prepare("UPDATE onboarding_submissions SET status = 'awaiting_payment' WHERE id = ?").bind(seedSubmissionId("card_link_sent")).run();
    assert.deepEqual((await boards()).cv, ["c-new", "c-old"]);
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM player_cvs").first<{ n: number }>())?.n, 3, "nothing deleted");
  } finally { await proxy.dispose(); }
});
