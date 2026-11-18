import assert from "node:assert/strict";
import test from "node:test";
import { activatePlan } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { requestWhatsapp, whatsappTag } from "../src/server/payment-flow-contact";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { resolveOwnContact } from "../src/server/own-contact";
import { chooseCvForm } from "../src/server/cv";
import { listAdminVideos, submitPlayerVideo } from "../src/server/videos";
import { resetFieldCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";

/*
 * Plan 0108, phase 3: the new-flow player's contact (the phase 2 gap) and the WhatsApp requests through GHL (To confirm items 11 and 24).
 * Outside live GHL the contact is portal-only and WhatsApp is stubbed; with live GHL the contact is found or made and tagged, and each message is a tag the GHL workflow sends.
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z");
const ID = seedSubmissionId("awaiting_payment"), ACCOUNT = { id: "seed-pay-awaiting_payment", email: "pay-awaiting-payment@example.test", name: "Pay awaiting payment" };
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error, warn = console.warn; console.log = console.error = console.warn = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; console.warn = warn; } };

/** A seeded Awaiting payment player put back to just before activation: no contact, nothing sent. */
async function unactivated(ghl?: () => Promise<GhlConfig>) {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(database, seedPlayerSql("awaiting_payment", { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-30" }));
  await database.batch([
    database.prepare("UPDATE payment_plans SET activated_at = NULL WHERE submission_id = ?").bind(ID),
    database.prepare("DELETE FROM player_contacts WHERE contact_id IN (SELECT ghl_contact_id FROM onboarding_submissions WHERE id = ?)").bind(ID),
    database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = NULL WHERE id = ?").bind(ID),
  ]);
  const flow: FlowDeps = { database, files: opened.files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW, ghl };
  const events = async (kind: string) => (await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = ? ORDER BY at, rowid").bind(ID, kind).all<{ detail_json: string }>()).results.map(row => JSON.parse(row.detail_json) as Record<string, unknown>);
  return { ...opened, sent, flow, events };
}

test("phase 2 gap: setup gives a new-flow player a portal-only contact; at Proof uploaded the steps open (CV information, footage) and the boards still hold them", async () => {
  const { proxy, database, flow, events } = await unactivated();
  try {
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    const contact = (await database.prepare("SELECT ghl_contact_id FROM onboarding_submissions WHERE id = ?").bind(ID).first<{ ghl_contact_id: string }>())!.ghl_contact_id;
    assert.match(contact, /^skipped-/, "no GHL: a portal-only contact");
    assert.equal((await database.prepare("SELECT added_by FROM player_contacts WHERE contact_id = ?").bind(contact).first<{ added_by: string }>())?.added_by, "portal-approval");
    assert.deepEqual(await events("contact_linked"), [{ portalOnly: true }]);
    // WhatsApp copy of the Acceptance Letter: requested and stubbed (nothing leaves the portal).
    assert.deepEqual((await events("whatsapp_requested")).map(event => [event.template, event.result]), [["acceptance_letter", "stubbed"]]);

    const config = { token: "", locationId: "", contactType: "customer" } as GhlConfig;
    // Awaiting payment: no contact reaches the player APIs.
    assert.equal((await quietly(() => resolveOwnContact(config, database, ACCOUNT))).status, "not_linked");
    await database.prepare("UPDATE onboarding_submissions SET status = 'proof_uploaded' WHERE id = ?").bind(ID).run();
    const own = await resolveOwnContact(config, database, ACCOUNT);
    assert.equal(own.status, "ready");
    // Step: CV information, and footage.
    assert.equal((await chooseCvForm(config, database, ACCOUNT, "https://forms.example.test/cv")).status, "form_sent");
    await submitPlayerVideo(database, { contactId: contact, name: "Pay", cvUrl: "", videoUrl: "" }, { kind: "player", id: ACCOUNT.id },
      { photos: [{ url: "https://example.test/p.jpg", fileKey: null }], clips: [{ url: "https://example.test/c.mp4", title: "Goal", timestamps: "", durationSeconds: null, fileKey: null }], onScreenLabel: "Goal", clipNote: "9" }, new Date(NOW).toISOString());
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM player_videos WHERE ghl_contact_id = ?").bind(contact).first<{ n: number }>())?.n, 1);
    assert.deepEqual((await listAdminVideos(database)).map(row => row.contactId), [], "held until Funds received");
    await database.prepare("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = ?").bind(ID).run();
    assert.deepEqual((await listAdminVideos(database)).map(row => row.contactId), [contact]);
  } finally { await proxy.dispose(); }
});

test("live GHL: the contact is found by email and tagged; each WhatsApp message re-adds its template tag and fills the message field; read-only GHL sends nothing", async () => {
  const calls: { method: string; path: string; body: string }[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input)), method = (init?.method ?? "GET").toUpperCase();
    calls.push({ method, path: url.pathname, body: String(init?.body ?? "") });
    if (url.pathname.endsWith("/customFields")) return Response.json({ customFields: [{ id: "f-wa", name: "FXP WhatsApp Message" }] });
    if (url.pathname === "/contacts/search/duplicate") return Response.json({ contact: { id: "ghl-1" } });
    return Response.json({});
  }) as typeof fetch;
  const live: GhlConfig = { token: "t", locationId: "L", contactType: "customer", fetchImpl, baseUrl: "http://127.0.0.1:9" };
  resetFieldCache();
  const { proxy, database, flow, events } = await unactivated(async () => live);
  try {
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    assert.equal((await database.prepare("SELECT ghl_contact_id FROM onboarding_submissions WHERE id = ?").bind(ID).first<{ ghl_contact_id: string }>())?.ghl_contact_id, "ghl-1");
    assert.ok(calls.some(call => call.method === "POST" && call.path === "/contacts/ghl-1/tags" && call.body.includes("pro_pathway")));
    const tagged = calls.filter(call => call.method === "POST" && call.path === "/contacts/ghl-1/tags").map(call => call.body);
    assert.ok(tagged.some(body => body.includes(whatsappTag("acceptance_letter"))));
    assert.ok(calls.some(call => call.method === "DELETE" && call.body.includes(whatsappTag("acceptance_letter"))), "the tag is removed first so the workflow fires again");
    assert.ok(calls.some(call => call.method === "PUT" && call.body.includes("f-wa") && call.body.includes("acceptance_letter")));
    assert.deepEqual((await events("whatsapp_requested")).map(event => [event.template, event.result]), [["acceptance_letter", "requested"]]);
    assert.ok(!JSON.stringify(await events("whatsapp_requested")).includes("FXP-"), "no reference in the evidence detail");

    calls.length = 0;
    flow.ghl = async () => ({ ...live, readOnly: true });
    assert.equal(await quietly(() => requestWhatsapp(flow, ID, "reminder_1d", { name: "Pay" })), "stubbed");
    assert.deepEqual(calls, [], "read-only GHL: nothing sent");
  } finally { resetFieldCache(); await proxy.dispose(); }
});
