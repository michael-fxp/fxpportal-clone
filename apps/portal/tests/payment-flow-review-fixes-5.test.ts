import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { paymentScreen, planAction, uploadProof } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { moveCvAsAdmin, readCvReview, readStaffCv, uploadCvAsAdmin } from "../src/server/cv";
import { assignEditor, listVideoActivity, markFilesMissing } from "../src/server/videos";
import { editTarget, footageKeyFor } from "../src/server/video-files";
import { nextActionFor } from "../src/lib/player-detail";
import { CvAdminSummary } from "../src/components/cv-card";
import { openPortalDb } from "./portal-db";
import { receiptFile } from "./onboarding-fixtures";
import { TERMS_VERSION } from "../src/lib/payment-plan";

/*
 * Plan 0108, review fixes round 5 of PR #150 (items 1 and 2), against a local D1 with a recording mailer and no network.
 */
Object.assign(globalThis, { React });
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z"), AT = "2026-11-18T00:00:00.000Z";
const LORE = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const jsonRequest = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error, warn = console.warn; console.log = console.error = console.warn = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; console.warn = warn; } };
async function proofRequest() {
  const file = receiptFile(), form = new FormData(); form.set("proof", file, file.name); form.set("terms", TERMS_VERSION);
  const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
  return new Request(`${ORIGIN}/api/player/payment/proof`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } });
}
const rejects = async (work: () => Promise<unknown>, status: number) => { await assert.rejects(work, (error: { status?: number }) => error.status === status); };

test("round 5 item 1: a rejected top-up proof keeps Proof uploaded; the player sends a replacement for the rest and the reviewer records it; no card request", async () => {
  const opened = await openPortalDb(), { proxy, database } = opened;
  try {
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)").run();
    await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
    await run(database, seedPlayerSql("proof_uploaded", { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-30" }));
    const flow: FlowDeps = { database, files: opened.files, mailer: async () => undefined, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW };
    const id = seedSubmissionId("proof_uploaded"), payer = { id: "seed-pay-proof_uploaded", role: "player", status: "active" };
    const act = (body: unknown) => planAction(jsonRequest(`/api/approvals/${id}/plan`, body), flow, LORE, id);
    const status = async () => (await database.prepare("SELECT status FROM onboarding_submissions WHERE id = ?").bind(id).first<{ status: string }>())?.status;
    const pendingId = async () => (await database.prepare("SELECT id FROM plan_payments WHERE submission_id = ? AND seq = 1 AND rejected_at IS NULL AND recorded_at IS NULL").bind(id).first<{ id: string }>())?.id;
    const due = Number((await database.prepare("SELECT bt_price_minor AS v FROM payment_plans WHERE submission_id = ?").bind(id).first<{ v: number }>())!.v);
    await paymentScreen(flow, payer);

    // €500 recorded against the first payment, then the player uploads the proof of the rest.
    assert.equal((await act({ action: "record_payment", seq: 1, method: "bank_transfer", amount: "500", receivedOn: "2026-11-18" })).status, 200);
    assert.equal((await quietly(async () => uploadProof(await proofRequest(), flow, payer))).status, 200);
    // The reviewer rejects that top-up proof: the status stays Proof uploaded (part paid, Steps 1 to 5 open), the reason shows.
    const topUp = await pendingId();
    assert.ok(topUp);
    assert.equal((await act({ action: "reject_proof", paymentId: topUp, reason: "Blurry receipt" })).status, 200);
    assert.equal(await status(), "proof_uploaded", "part of the first payment is recorded: not back to Awaiting payment");
    const screen = await paymentScreen(flow, payer);
    assert.equal(screen?.canUpload, true, "a replacement proof of the rest can be sent");
    assert.equal(screen?.rejection, "Blurry receipt");
    // Issue #344, #594: a short payment over the tolerance has its email 28 sent at once, so the balance shows on the player's screen.
    assert.equal(screen?.amountStillDue, "€2,000.00");
    assert.ok(renderToStaticMarkup(createElement((await import("../src/components/payment-screen")).PaymentScreenView, { screen: screen!, playerName: "Pay" })).includes("Pay the rest"));
    // The replacement goes in; the reviewer records the rest and the payment is covered.
    assert.equal((await quietly(async () => uploadProof(await proofRequest(), flow, payer))).status, 200);
    assert.ok(await pendingId());
    assert.equal((await act({ action: "record_payment", seq: 1, method: "bank_transfer", amount: String((due - 50000) / 100), receivedOn: "2026-11-18" })).status, 200);
    assert.equal(await status(), "proof_uploaded");
    assert.equal((await paymentScreen(flow, payer))?.canUpload, false, "covered");

    // Without any recorded part a rejected first proof still goes back to Awaiting payment (AC 8 unchanged).
    await database.prepare("UPDATE plan_payments SET rejected_at = ?, voided_at = ? WHERE submission_id = ? AND recorded_at IS NOT NULL").bind(AT, AT, id).run();
    assert.equal((await quietly(async () => uploadProof(await proofRequest(), flow, payer))).status, 409, "a recorded total of zero is no top-up");
    await database.prepare("INSERT INTO plan_payments(id, submission_id, seq, file_key, file_type, file_size, uploaded_at, created_at) VALUES ('p-fresh', ?, 1, 'k', 'application/pdf', 10, ?, ?)").bind(id, AT, AT).run();
    assert.equal((await act({ action: "reject_proof", paymentId: "p-fresh", reason: "Wrong reference" })).status, 200);
    assert.equal(await status(), "awaiting_payment");
    assert.equal((await paymentScreen(flow, payer))?.canUpload, true);
  } finally { await proxy.dispose(); }
});

test("round 5 item 2: CV Review and Videos direct access is closed for a held player (404) and opens at Funds received (the CV with the invoice details, issue #366); no premature CV Review link", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('editor-1','Eddie','eddie@example.test','staff','active',1)").run();
    await run(database, seedPlayerSql("proof_uploaded", { passwordHash: "hash", now: AT, offerExpiresOn: "2026-11-30" }));
    const fileKey = "videos/c-new/0123456789abcdef0123456789abcdef.jpg";
    await database.batch([
      database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = 'c-new' WHERE id = ?").bind(seedSubmissionId("proof_uploaded")),
      database.prepare("INSERT INTO player_cvs(contact_id, player_account_id, player_name, source, status, created_at, updated_at) VALUES ('c-new', 'seed-pay-proof_uploaded', 'New', 'own', 'own_check', ?, ?)").bind(AT, AT),
      database.prepare("INSERT INTO player_videos(id, ghl_contact_id, player_name, status, assigned_editor_id, assigned_at, created_at, updated_at) VALUES ('v-new', 'c-new', 'New', 'admin_review', NULL, NULL, ?, ?)").bind(AT, AT),
      database.prepare("INSERT INTO player_video_files(id, video_id, kind, url, file_key, created_at) VALUES ('f-1', 'v-new', 'photo', ?, ?, ?)").bind("/api/player/video/files/0123456789abcdef0123456789abcdef.jpg", fileKey, AT),
    ]);
    // Issue #366: a Proof uploaded player is held until the invoice details are in.
    const details = await database.prepare("SELECT * FROM invoice_details WHERE submission_id = ?").bind(seedSubmissionId("proof_uploaded")).first<Record<string, unknown>>();
    await database.prepare("DELETE FROM invoice_details WHERE submission_id = ?").bind(seedSubmissionId("proof_uploaded")).run();
    const admin = { kind: "admin" as const, id: "lore" }, editor = { kind: "editor" as const, id: "editor-1" };
    const mail = async () => { throw new Error("no mail while held"); };
    const pdf = new File([new Uint8Array([37, 80, 68, 70])], "cv.pdf", { type: "application/pdf" });

    // Held: every staff path answers as if the record were missing.
    assert.equal(await readCvReview(database, "c-new"), undefined, "the detail page 404s");
    assert.equal(await readStaffCv(database, "c-new"), null, "the file route 404s");
    await rejects(() => moveCvAsAdmin(database, mail, "c-new", "lore", { to: "approved" }), 404);
    await rejects(() => uploadCvAsAdmin(database, undefined, mail, "c-new", "lore", pdf), 404);
    await rejects(() => markFilesMissing(database, "v-new", admin, "missing"), 404);
    await rejects(() => assignEditor(database, "v-new", admin, { action: "reassign", editorId: "x", expectedEditorId: "editor-1", expectedStatus: "editing" } as never), 404);
    await rejects(() => listVideoActivity(database, "v-new", editor), 404);
    await rejects(() => editTarget(database, "v-new", admin), 404);
    assert.equal(await footageKeyFor(database, { kind: "admin" }, "0123456789abcdef0123456789abcdef.jpg"), undefined);
    assert.equal(await footageKeyFor(database, { kind: "editor", id: "editor-1" }, "0123456789abcdef0123456789abcdef.jpg"), undefined);
    // No CV Review link while held: the Assets card and the next action.
    const held = { status: "own_check" as const, source: "own" as const, note: null, hasFile: true, contactId: "c-new", held: true };
    assert.ok(!renderToStaticMarkup(createElement(CvAdminSummary, { cv: held })).includes("/cv-review/c-new"));
    const next = nextActionFor({ submission: null, payment: "Paid in full" as never, player: { cvUrl: "", videoUrl: "" }, cv: held });
    assert.ok(!JSON.stringify(next).includes("/cv-review/"));
    assert.ok(renderToStaticMarkup(createElement(CvAdminSummary, { cv: { ...held, held: false } })).includes("/cv-review/c-new"));

    // Issue #366: the invoice details sent at Proof uploaded open the CV to staff, waiting for funds; issue #819: not the footage.
    await database.prepare(`INSERT INTO invoice_details(${Object.keys(details!).join(",")}) VALUES (${Object.keys(details!).map(() => "?").join(",")})`).bind(...Object.values(details!)).run();
    assert.equal((await readCvReview(database, "c-new"))?.waitingForFunds, true);
    assert.equal(await footageKeyFor(database, { kind: "admin" }, "0123456789abcdef0123456789abcdef.jpg"), undefined);
    await rejects(() => editTarget(database, "v-new", admin), 404);

    // Funds received: the same record opens, no longer waiting.
    await database.prepare("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = ?").bind(seedSubmissionId("proof_uploaded")).run();
    assert.equal((await readCvReview(database, "c-new"))?.contactId, "c-new");
    assert.ok(await readStaffCv(database, "c-new"));
    await database.prepare("UPDATE player_videos SET status = 'editing', assigned_editor_id = 'editor-1', assigned_at = ? WHERE id = 'v-new'").bind(AT).run();
    assert.equal(await editTarget(database, "v-new", admin), "c-new");
    assert.ok(Array.isArray(await listVideoActivity(database, "v-new", editor)));
    assert.equal(await footageKeyFor(database, { kind: "admin" }, "0123456789abcdef0123456789abcdef.jpg"), fileKey);
    assert.equal((await moveCvAsAdmin(database, mail, "c-new", "lore", { to: "approved" })).status, "approved");
  } finally { await proxy.dispose(); }
});
