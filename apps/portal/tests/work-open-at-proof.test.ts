import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CV_WAITING_FOR_FUNDS, listCvQueue, moveCvAsAdmin, readCvReview, readStaffCv } from "../src/server/cv";
import { VIDEO_WAITING_FOR_FUNDS, assignEditor, listAdminVideos, markFilesMissing } from "../src/server/videos";
import { isHeld, waitingForFunds } from "../src/server/held-players";
import { workOpenFor } from "../src/server/invoice-details";
import { WAITING_FOR_FUNDS, WORK_LOCKED_MESSAGE, workOpen } from "../src/lib/invoice";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { VideoDetail } from "../src/components/video-card-modal";
import type { AdminVideo } from "../src/lib/video";
import { openPortalDb } from "./portal-db";
import { seedTestPriceList } from "./onboarding-fixtures";

/*
 * Issue #366 (R2 §6.4): the CV and footage open at Proof uploaded once the invoice details are in; staff see the work at once, but CV approval and Send to editor wait for the funds,
 * on the server as well as on the button. A rejected proof keeps the saved work and locks new sends.
 */
Object.assign(globalThis, { React });

const STATE: SeedState = "proof_uploaded", CONTACT = seedContactId(STATE), SUBMISSION = seedSubmissionId(STATE), ACCOUNT = `seed-pay-${STATE}`;
const AT = "2026-11-20T10:00:00.000Z";
const ADMIN = { kind: "admin", id: "admin-1" } as const;
type Db = D1Database;
const run = (database: Db, sql: string, ...binds: unknown[]) => database.prepare(sql).bind(...binds).run();
const quietly = async <T>(work: () => Promise<T>) => { const error = console.error; console.error = () => undefined; try { return await work(); } finally { console.error = error; } };
const noMail = () => Promise.reject(new Error("no mail in this test"));

/** The seeded Proof uploaded player (invoice details in), with a portal CV in For Review, footage in Admin review, an admin and one eligible editor. */
async function world() {
  const opened = await openPortalDb(), { database } = opened;
  await seedTestPriceList(database);
  const batch = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await batch(seedSettingsSql("2026-11-01T00:00:00Z"));
  await batch(seedPlayerSql(STATE, { passwordHash: "hash", now: "2026-11-18T02:00:00Z", offerExpiresOn: "2026-11-27" }));
  for (const [id, role] of [[ADMIN.id, "admin"], ["editor-1", "staff"]] as const) await run(database, "INSERT INTO account(id,name,email,role,status,emailVerified) VALUES (?,?,?,?,'active',1)", id, `Name ${id}`, `${id}@example.test`, role);
  await run(database, "INSERT INTO user_hub_access(user_id, hub) VALUES ('editor-1', 'highlight_editors')");
  await run(database, "INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES (?,?,?,'generated','for_review',?,'made.pdf',?,?)", CONTACT, ACCOUNT, "Seed Player", `cvs/${CONTACT}/made.pdf`, AT, AT);
  await run(database, "INSERT INTO player_cv_answers(contact_id,answers,revision,submitted_answers,submitted_revision,submission_id,portal_flow,submitted_at,updated_at) VALUES (?,'{}',1,NULL,1,'sub-1',1,?,?)", CONTACT, AT, AT);
  await run(database, "INSERT INTO player_videos(id,ghl_contact_id,player_name,status,created_at,updated_at) VALUES ('v-1',?,'Seed Player','admin_review',?,?)", CONTACT, AT, AT);
  return opened;
}
const funds = (database: Db) => run(database, "UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = ?", SUBMISSION);
const cvStatus = async (database: Db) => (await database.prepare("SELECT status FROM player_cvs WHERE contact_id = ?").bind(CONTACT).first<{ status: string }>())?.status;
const videoRow = async (database: Db) => database.prepare("SELECT status, assigned_editor_id FROM player_videos WHERE id = 'v-1'").first<{ status: string; assigned_editor_id: string | null }>();

test("one unlock rule: Proof uploaded or Funds received with the invoice details; closed before the payment is sent; old-flow records never locked", () => {
  const rule = (status: string, invoiceDetails: boolean, flowVersion = 2) => workOpen({ flowVersion, status, invoiceDetails });
  assert.equal(rule("proof_uploaded", true), true, "open at Proof uploaded with the details (Q1)");
  assert.equal(rule("funds_received", true), true);
  assert.equal(rule("proof_uploaded", false), false, "the invoice details come first");
  assert.equal(rule("funds_received", false), false);
  for (const status of ["awaiting_payment", "card_requested", "card_link_sent"]) assert.equal(rule(status, true), false, `${status}: closed, even with details kept from a rejected proof (Q2)`);
  assert.equal(rule("awaiting_payment", false, 1), true, "old flow");
  assert.match(WORK_LOCKED_MESSAGE, /payment proof and your invoice details/);
});

test("staff see the work at Proof uploaded: the CV queue, the review page and the Videos board, each marked waiting for funds; a player without details stays held", async () => {
  const { proxy, database } = await world();
  try {
    assert.equal(await isHeld(database, CONTACT), false);
    assert.equal(await waitingForFunds(database, CONTACT), true);
    assert.deepEqual((await listCvQueue(database)).map(row => row.contactId), [CONTACT]);
    assert.ok(await readStaffCv(database, CONTACT));
    assert.equal((await readCvReview(database, CONTACT))?.waitingForFunds, true);
    assert.deepEqual((await listAdminVideos(database)).map(row => [row.id, row.waitingForFunds]), [["v-1", true]]);
    // Without the invoice details the player is still held: off the boards and missing on direct access.
    await run(database, "DELETE FROM invoice_details WHERE submission_id = ?", SUBMISSION);
    assert.equal(await isHeld(database, CONTACT), true);
    assert.deepEqual(await listCvQueue(database), []);
    assert.equal(await readCvReview(database, CONTACT), undefined);
    assert.deepEqual(await listAdminVideos(database), []);
  } finally { await proxy.dispose(); }
});

test("server guard: CV approval is refused before the funds are confirmed (Request changes stays open); after Funds received it goes through with no other action", async () => {
  const { proxy, database } = await world();
  try {
    // Issue #653: an admin approves a legacy (GHL form) CV directly; a portal CV is approved by the player after an upload. This guard is on the admin's approval, so the CV is a legacy one.
    await run(database, "DELETE FROM player_cv_answers WHERE contact_id = ?", CONTACT);
    await assert.rejects(moveCvAsAdmin(database, noMail, CONTACT, ADMIN.id, { to: "approved" }), (error: Error & { status?: number }) => error.status === 409 && error.message === CV_WAITING_FOR_FUNDS);
    assert.ok(CV_WAITING_FOR_FUNDS.startsWith(WAITING_FOR_FUNDS));
    assert.equal(await cvStatus(database), "for_review", "nothing moved");
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM player_cv_events WHERE contact_id = ?").bind(CONTACT).first<{ n: number }>())?.n, 0, "no event written");
    assert.equal((await moveCvAsAdmin(database, noMail, CONTACT, ADMIN.id, { to: "revision_requested", note: "Add your second club." })).status, "revision_requested", "other actions stay open");
    await run(database, "UPDATE player_cvs SET status = 'for_review' WHERE contact_id = ?", CONTACT);
    await funds(database);
    assert.equal((await readCvReview(database, CONTACT))?.waitingForFunds, undefined);
    assert.equal((await quietly(() => moveCvAsAdmin(database, noMail, CONTACT, ADMIN.id, { to: "approved" }))).status, "approved");
    assert.equal(await cvStatus(database), "approved");
  } finally { await proxy.dispose(); }
});

test("server guard: Send to editor is refused before the funds are confirmed (Mark files missing stays open); after Funds received it goes through with no other action", async () => {
  const { proxy, database } = await world();
  try {
    await assert.rejects(assignEditor(database, "v-1", ADMIN), (error: Error & { status?: number }) => error.status === 409 && error.message === VIDEO_WAITING_FOR_FUNDS);
    assert.ok(VIDEO_WAITING_FOR_FUNDS.startsWith(WAITING_FOR_FUNDS));
    assert.deepEqual({ ...await videoRow(database) }, { status: "admin_review", assigned_editor_id: null }, "nothing moved");
    await markFilesMissing(database, "v-1", ADMIN, "Add a second photo.");
    assert.equal((await videoRow(database))?.status, "files_missing", "the footage check stays open");
    await run(database, "UPDATE player_videos SET status = 'admin_review' WHERE id = 'v-1'");
    await funds(database);
    assert.deepEqual((await listAdminVideos(database)).map(row => row.waitingForFunds), [undefined]);
    await assignEditor(database, "v-1", ADMIN);
    assert.deepEqual({ ...await videoRow(database) }, { status: "ready_for_editing", assigned_editor_id: "editor-1" });
  } finally { await proxy.dispose(); }
});

test("a rejected proof (Q2): the saved CV and footage stay, new sends are locked with a clear message, staff still see them waiting for funds", async () => {
  const { proxy, database } = await world();
  try {
    assert.equal(await workOpenFor(database, ACCOUNT), true);
    await run(database, "UPDATE onboarding_submissions SET status = 'awaiting_payment' WHERE id = ?", SUBMISSION);
    assert.equal(await workOpenFor(database, ACCOUNT), false, "new sends locked until a new proof");
    assert.ok(await database.prepare("SELECT 1 FROM player_cv_answers WHERE contact_id = ?").bind(CONTACT).first(), "the saved answers stay");
    assert.ok(await database.prepare("SELECT 1 FROM player_videos WHERE id = 'v-1'").first(), "the footage stays");
    assert.equal(await isHeld(database, CONTACT), false, "still shown to staff");
    assert.equal(await waitingForFunds(database, CONTACT), true, "Waiting for funds stays");
    await assert.rejects(moveCvAsAdmin(database, noMail, CONTACT, ADMIN.id, { to: "approved" }), (error: Error & { status?: number }) => error.status === 409);
    await assert.rejects(assignEditor(database, "v-1", ADMIN), (error: Error & { status?: number }) => error.status === 409);
    // A new proof opens the steps again.
    await run(database, "UPDATE onboarding_submissions SET status = 'proof_uploaded' WHERE id = ?", SUBMISSION);
    assert.equal(await workOpenFor(database, ACCOUNT), true);
  } finally { await proxy.dispose(); }
});

test("the footage card: Send to editor (Next) reads Waiting for funds and is disabled until the funds are confirmed; Mark files missing stays", () => {
  const video: AdminVideo = {
    id: "v-1", assignedEditorId: null, contactId: CONTACT, playerName: "Seed Player", status: "admin_review", editorName: null, assignedAt: null, cvUrl: "", onScreenLabel: "Goal", clipNote: "9",
    missingFilesNote: null, revisionCount: 0, latestNote: null, photos: [], clips: [], finalUrl: "", capcutUrl: "",
  };
  const render = (item: AdminVideo) => renderToStaticMarkup(createElement(VideoDetail, { view: { kind: "admin", video: item, editors: [{ id: "e", name: "Carla" }] }, onDone: () => undefined }));
  const waiting = render({ ...video, waitingForFunds: true });
  assert.match(waiting, /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Waiting for funds<\/button>/);
  assert.doesNotMatch(waiting, />Next<\/button>/);
  assert.match(waiting, /Mark files missing/);
  const paid = render(video);
  assert.match(paid, />Next<\/button>/);
  assert.doesNotMatch(paid, /Waiting for funds/);
});
