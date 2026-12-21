import assert from "node:assert/strict";
import test from "node:test";
import { activatePlan, evidenceExport, planReview } from "../src/server/payment-flow";
import { issueInvitation, resendPlayerInvitation } from "../src/server/player-invite";
import type { FlowDeps } from "../src/server/payment-flow";
import { WHATSAPP_TEMPLATES, requestWhatsapp, whatsappFieldName, whatsappTag } from "../src/server/payment-flow-contact";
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
/** Issue #155: the 9 per-template fields (`f-<template>`), and the linked contact as the registration has it (the seed's email and WhatsApp number). */
const WA_FIELDS = WHATSAPP_TEMPLATES.map(template => ({ id: `f-${template}`, name: whatsappFieldName(template) }));
const PLAYER_CONTACT = { id: "ghl-1", email: ACCOUNT.email, phone: "+12025550100" };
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

test("phase 2 gap: setup gives a new-flow player a portal-only contact; after the invoice details the contact is reachable, CV information and footage open at Proof uploaded (issue #366), and the boards show them from then, waiting for funds", async () => {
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
    // Issue #176: the invoice details screen comes first. Issue #366: then the contact is reachable and CV information opens at once, while the payment is checked.
    assert.equal((await quietly(() => resolveOwnContact(config, database, ACCOUNT))).status, "not_linked");
    await database.prepare("INSERT INTO invoice_details(submission_id, account_id, legal_name, street, city, postcode, country, email, confirm_text, submitted_at) VALUES (?, ?, 'Pay', '1 St', 'Town', '1', 'US', 'pay@example.test', 'x', '2026-11-18')").bind(ID, ACCOUNT.id).run();
    const own = await resolveOwnContact(config, database, ACCOUNT);
    assert.equal(own.status, "ready");
    // Footage sent during the check reaches the boards at once (issue #366), waiting for funds: Send to editor is refused until Funds received.
    await submitPlayerVideo(database, { contactId: contact, name: "Pay", cvUrl: "", videoUrl: "" }, { kind: "player", id: ACCOUNT.id },
      { photos: [{ url: "https://example.test/p.jpg", fileKey: null }], clips: [{ url: "https://example.test/c.mp4", title: "Goal", timestamps: "", durationSeconds: null, fileKey: null }], onScreenLabel: "Goal", clipNote: "9" }, new Date(NOW).toISOString());
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM player_videos WHERE ghl_contact_id = ?").bind(contact).first<{ n: number }>())?.n, 1);
    assert.deepEqual((await listAdminVideos(database)).map(row => [row.contactId, row.waitingForFunds]), [[contact, true]], "shown at Proof uploaded, waiting for funds");
    assert.equal((await chooseCvForm(config, database, ACCOUNT, "https://forms.example.test/cv")).status, "form_sent", "CV information is open at Proof uploaded");
    await database.prepare("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = ?").bind(ID).run();
    assert.deepEqual((await listAdminVideos(database)).map(row => [row.contactId, row.waitingForFunds]), [[contact, undefined]], "Funds received: nothing waits");
  } finally { await proxy.dispose(); }
});

test("live GHL: the contact is found by email and tagged; each WhatsApp message re-adds its template tag and fills the message field; read-only GHL sends nothing", async () => {
  const calls: { method: string; path: string; body: string }[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input)), method = (init?.method ?? "GET").toUpperCase();
    calls.push({ method, path: url.pathname, body: String(init?.body ?? "") });
    if (url.pathname.endsWith("/customFields")) return Response.json({ customFields: WA_FIELDS });
    if (url.pathname === "/contacts/ghl-1" && (init?.method ?? "GET").toUpperCase() === "GET") return Response.json({ contact: PLAYER_CONTACT });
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
    assert.ok(calls.some(call => call.method === "PUT" && call.body.includes("f-acceptance_letter") && call.body.includes("acceptance_letter")));
    assert.deepEqual((await events("whatsapp_requested")).map(event => [event.template, event.result]), [["acceptance_letter", "requested"]]);
    assert.ok(!JSON.stringify(await events("whatsapp_requested")).includes("FXP-"), "no reference in the evidence detail");

    calls.length = 0;
    flow.ghl = async () => ({ ...live, readOnly: true });
    assert.equal(await quietly(() => requestWhatsapp(flow, ID, "reminder_1d", { name: "Pay" })), "stubbed");
    assert.deepEqual(calls, [], "read-only GHL: nothing sent");
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("owner decision 19 Nov 2026 (criterion 3): the set-password WhatsApp carries the same link as the email; the evidence never holds the link", async () => {
  const calls: { method: string; body: string }[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push({ method: (init?.method ?? "GET").toUpperCase(), body: String(init?.body ?? "") });
    if (url.pathname.endsWith("/customFields")) return Response.json({ customFields: WA_FIELDS });
    if (url.pathname === "/contacts/ghl-1" && (init?.method ?? "GET").toUpperCase() === "GET") return Response.json({ contact: PLAYER_CONTACT });
    if (url.pathname === "/contacts/search/duplicate") return Response.json({ contact: { id: "ghl-1" } });
    return Response.json({});
  }) as typeof fetch;
  resetFieldCache();
  const { proxy, database, flow, sent } = await unactivated(async () => ({ token: "t", locationId: "L", contactType: "customer", fetchImpl, baseUrl: "http://127.0.0.1:9" }));
  try {
    await database.prepare("UPDATE account SET status = 'invited' WHERE id = ?").bind(ACCOUNT.id).run();
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    const email = sent.find(mail => mail.to === ACCOUNT.email && /accept-invite\?token=/.test(`${mail.text ?? ""}${mail.html ?? ""}`));
    assert.ok(email, "the set-password email went out");
    const link = `${email.text ?? ""}${email.html ?? ""}`.match(/https:\/\/portal\.test\/accept-invite\?token=[A-Za-z0-9_-]+/)?.[0];
    assert.ok(link);
    const field = calls.find(call => call.method === "PUT" && call.body.includes("set_password"));
    assert.ok(field, "the set-password WhatsApp message was written to the GHL field");
    assert.ok(field.body.includes(link), "WhatsApp carries the same link as the email");
    const evidence = (await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ?").bind(ID).all<{ detail_json: string }>()).results.map(row => row.detail_json).join("\n");
    assert.ok(!evidence.includes("token="), "no link in the evidence log");
  } finally { resetFieldCache(); await proxy.dispose(); }
});

/** A live GHL fake whose writes can be switched off, recording the writes it accepted. */
function fakeGhl() {
  const state = { up: true, calls: [] as { method: string; body: string }[] };
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input)), method = (init?.method ?? "GET").toUpperCase();
    if (!state.up) return new Response("down", { status: 500 });
    state.calls.push({ method, body: String(init?.body ?? "") });
    if (url.pathname.endsWith("/customFields")) return Response.json({ customFields: WA_FIELDS });
    if (url.pathname === "/contacts/ghl-1" && (init?.method ?? "GET").toUpperCase() === "GET") return Response.json({ contact: PLAYER_CONTACT });
    if (url.pathname === "/contacts/search/duplicate") return Response.json({ contact: { id: "ghl-1" } });
    return Response.json({});
  }) as typeof fetch;
  return { state, config: async (): Promise<GhlConfig> => ({ token: "t", locationId: "L", contactType: "customer", fetchImpl, baseUrl: "http://127.0.0.1:9" }) };
}
const linksIn = (sent: Mail[]) => sent.filter(mail => mail.to === ACCOUNT.email).map(mail => `${mail.text ?? ""}${mail.html ?? ""}`.match(/https:\/\/portal\.test\/accept-invite\?token=[A-Za-z0-9_-]+/)?.[0]).filter(Boolean) as string[];
const liveInvites = async (database: D1Database) => (await database.prepare("SELECT COUNT(*) AS n FROM invitations WHERE user_id = ? AND revoked_at IS NULL AND accepted_at IS NULL").bind(ACCOUNT.id).first<{ n: number }>())?.n;

test("round 12 (plan 0109): when the setup letter fails, WhatsApp sends nothing; the link is not revoked, and the retry sends that same link by both channels", async () => {
  const ghl = fakeGhl(); resetFieldCache();
  const { proxy, database, flow, sent } = await unactivated(ghl.config);
  try {
    await database.prepare("UPDATE account SET status = 'invited' WHERE id = ?").bind(ACCOUNT.id).run();
    const mailer = flow.mailer!;
    flow.mailer = async mail => { if (mail.to === ACCOUNT.email && /accept-invite/.test(`${mail.text ?? ""}${mail.html ?? ""}`)) throw new Error("mail down"); return mailer(mail); };
    assert.notEqual(await quietly(() => activatePlan(flow, ID)), "activated");
    assert.equal(linksIn(sent).length, 0); assert.equal(await liveInvites(database), 1, "a failed send does not revoke the stored link");
    const stored = (await database.prepare("SELECT invite_link FROM payment_plans WHERE submission_id = ?").bind(ID).first<{ invite_link: string }>())!.invite_link;
    assert.ok(!ghl.state.calls.some(call => call.body.includes("set_password")), "no set-password WhatsApp without an emailed link");
    flow.mailer = mailer; flow.now = () => NOW + 11 * 60_000; resetFieldCache();
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    const links = linksIn(sent);
    assert.deepEqual(links, [stored], "the retry carries the current link, not a new or revoked one");
    assert.ok(ghl.state.calls.some(call => call.method === "PUT" && call.body.includes("set_password") && call.body.includes(links[0]!)));
    assert.equal(await liveInvites(database), 1);
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("round 12: a WhatsApp that cannot deliver sends no stream of set-password emails", async () => {
  const ghl = fakeGhl(); resetFieldCache();
  const { proxy, database, flow, sent } = await unactivated(ghl.config);
  try {
    await database.prepare("UPDATE account SET status = 'invited' WHERE id = ?").bind(ACCOUNT.id).run();
    // The contact links, then GHL goes down before the WhatsApp request.
    await quietly(() => activatePlan({ ...flow, ghl: async () => { const config = await ghl.config(); ghl.state.up = false; return config; } }, ID));
    for (const minutes of [11, 22, 33]) { flow.now = () => NOW + minutes * 60_000; resetFieldCache(); await quietly(() => activatePlan(flow, ID)); }
    assert.equal(linksIn(sent).length, 1, "one set-password email while WhatsApp stays down");
    assert.equal(await liveInvites(database), 1, "and its link stays live");
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("round 12: while another call holds the email step, WhatsApp makes no invitation (no link revoked in flight)", async () => {
  const ghl = fakeGhl(); resetFieldCache();
  const { proxy, database, flow, sent } = await unactivated(ghl.config);
  try {
    await database.prepare("UPDATE account SET status = 'invited' WHERE id = ?").bind(ACCOUNT.id).run();
    // Another activation holds the email step (claimed a moment ago, not completed).
    await database.prepare("INSERT INTO scheduled_sends (key, sent_at) VALUES (?, ?)").bind(`activation:letter:${ID}`, `${new Date(NOW).toISOString()}#other`).run();
    assert.notEqual(await quietly(() => activatePlan(flow, ID)), "activated");
    assert.equal(linksIn(sent).length, 0);
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM invitations WHERE user_id = ?").bind(ACCOUNT.id).first<{ n: number }>())?.n, 0, "no invitation made");
  } finally { resetFieldCache(); await proxy.dispose(); }
});

/* ---------- Round 13: the live set-password link is stored and re-used; every writer holds the account's invitation lock ---------- */

/** A live GHL fake that answers reads but rejects every write while `writes` is false (Sol's repro: the readiness check says "live" from the settings alone). */
function writeRejectingGhl() {
  const state = { writes: false, calls: [] as { method: string; body: string }[] };
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input)), method = (init?.method ?? "GET").toUpperCase();
    if (url.pathname === "/contacts/search/duplicate") return Response.json({ contact: { id: "ghl-1" } });
    if (!state.writes && method !== "GET") return new Response("down", { status: 500 });
    state.calls.push({ method, body: String(init?.body ?? "") });
    if (url.pathname.endsWith("/customFields")) return Response.json({ customFields: WA_FIELDS });
    if (url.pathname === "/contacts/ghl-1" && (init?.method ?? "GET").toUpperCase() === "GET") return Response.json({ contact: PLAYER_CONTACT });
    return Response.json({});
  }) as typeof fetch;
  return { state, config: async (): Promise<GhlConfig> => ({ token: "t", locationId: "L", contactType: "customer", fetchImpl, baseUrl: "http://127.0.0.1:9" }) };
}
const setPasswordWrites = (calls: { method: string; body: string }[]) => calls.filter(call => call.method === "PUT" && call.body.includes("set_password")).map(call => call.body);
const openInvites = async (database: D1Database) => (await database.prepare("SELECT COUNT(*) AS n FROM invitations WHERE user_id = ? AND revoked_at IS NOT NULL").bind(ACCOUNT.id).first<{ n: number }>())?.n;
const inviteDepsOf = (flow: FlowDeps, ghl?: () => Promise<GhlConfig>) => ({ database: flow.database, mailer: flow.mailer, environment: flow.environment, testRecipients: flow.testRecipients, baseUrl: flow.baseUrl, now: flow.now, ghl });

test("round 13 (Sol repro 1): GHL rejects writes across 4 attempts: one set-password email, its link stays live, and WhatsApp later gets that same link", async () => {
  const ghl = writeRejectingGhl(); resetFieldCache();
  const { proxy, database, flow, sent } = await unactivated(ghl.config);
  try {
    await database.prepare("UPDATE account SET status = 'invited' WHERE id = ?").bind(ACCOUNT.id).run();
    for (const minutes of [0, 11, 22, 33]) { flow.now = () => NOW + minutes * 60_000; resetFieldCache(); assert.notEqual(await quietly(() => activatePlan(flow, ID)), "activated"); }
    const links = linksIn(sent);
    assert.equal(links.length, 1, "exactly one set-password email");
    assert.equal(await openInvites(database), 0, "no link revoked");
    assert.equal(await liveInvites(database), 1, "the emailed link is live");
    ghl.state.writes = true; flow.now = () => NOW + 44 * 60_000; resetFieldCache();
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    assert.equal(linksIn(sent).length, 1, "still one email");
    const writes = setPasswordWrites(ghl.state.calls);
    assert.equal(writes.length, 1); assert.ok(writes[0]!.includes(links[0]!), "WhatsApp carries the emailed link");
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("round 13 (Sol repro 2): Users > Resend invite while setup's email is in flight never revokes it, and WhatsApp never gets a revoked link", async () => {
  const ghl = fakeGhl(); resetFieldCache();
  const { proxy, database, flow, sent } = await unactivated(ghl.config);
  try {
    await database.prepare("UPDATE account SET status = 'invited' WHERE id = ?").bind(ACCOUNT.id).run();
    const mailer = flow.mailer!;
    let release!: () => void, paused!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; }), reached = new Promise<void>(resolve => { paused = resolve; });
    let first = true;
    flow.mailer = async mail => { if (first && mail.to === ACCOUNT.email && /accept-invite/.test(`${mail.text ?? ""}${mail.html ?? ""}`)) { first = false; paused(); await gate; } return mailer(mail); };
    const activation = quietly(() => activatePlan(flow, ID));
    await reached;
    const resend = await quietly(() => resendPlayerInvitation(inviteDepsOf({ ...flow, mailer }, ghl.config), ACCOUNT.id));
    assert.equal(resend, "in_progress", "the resend waits for the setup email");
    assert.equal(await openInvites(database), 0, "the link in flight is not revoked");
    release();
    assert.equal(await activation, "activated");
    const links = linksIn(sent), writes = setPasswordWrites(ghl.state.calls);
    assert.equal(links.length, 1);
    assert.ok(writes.length >= 1 && writes.every(body => body.includes(links[0]!)), "WhatsApp carries the live emailed link");
    assert.equal(await liveInvites(database), 1);
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("round 13, issue #155: a writer outside the lock revokes setup's link mid-email: WhatsApp never sends the revoked link and closes as link_changed (never renewed)", async () => {
  const ghl = fakeGhl(); resetFieldCache();
  const { proxy, database, flow, sent, events } = await unactivated(ghl.config);
  try {
    await database.prepare("UPDATE account SET status = 'invited' WHERE id = ?").bind(ACCOUNT.id).run();
    const mailer = flow.mailer!;
    let first = true;
    flow.mailer = async mail => {
      if (first && mail.to === ACCOUNT.email && /accept-invite/.test(`${mail.text ?? ""}${mail.html ?? ""}`)) {
        first = false;
        // Another invitation (no lock: an older path) replaces the link while setup's email is being sent.
        await issueInvitation(inviteDepsOf({ ...flow, mailer }), ACCOUNT, { withPdf: false });
      }
      return mailer(mail);
    };
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    assert.ok((await database.prepare("SELECT 1 FROM invitations WHERE user_id = ? AND revoked_at IS NOT NULL").bind(ACCOUNT.id).first()), "the letter's link was revoked");
    assert.deepEqual(setPasswordWrites(ghl.state.calls), [], "no set-password WhatsApp: the letter's link is revoked");
    assert.deepEqual(await events("whatsapp_skipped"), [{ template: "set_password", reason: "link_changed" }]);
    assert.equal(linksIn(sent).length, 2, "the letter and the other writer's email; no renewal email");
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("round 13: an ordinary Users > Resend invite sends the new link by WhatsApp too", async () => {
  const ghl = fakeGhl(); resetFieldCache();
  const { proxy, database, flow, sent } = await unactivated(ghl.config);
  try {
    await database.prepare("UPDATE account SET status = 'invited' WHERE id = ?").bind(ACCOUNT.id).run();
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    ghl.state.calls.length = 0;
    assert.equal(await quietly(() => resendPlayerInvitation(inviteDepsOf(flow, ghl.config), ACCOUNT.id)), "sent");
    const links = linksIn(sent);
    assert.equal(links.length, 2);
    const writes = setPasswordWrites(ghl.state.calls);
    assert.equal(writes.length, 1); assert.ok(writes[0]!.includes(links[1]!), "WhatsApp carries the resent link"); assert.ok(!writes[0]!.includes(links[0]!));
    assert.equal(await liveInvites(database), 1);
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("round 13: once the player used the link, the WhatsApp retry sends no link and makes no new invitation", async () => {
  const ghl = writeRejectingGhl(); resetFieldCache();
  const { proxy, database, flow, sent, events } = await unactivated(ghl.config);
  try {
    await database.prepare("UPDATE account SET status = 'invited' WHERE id = ?").bind(ACCOUNT.id).run();
    assert.notEqual(await quietly(() => activatePlan(flow, ID)), "activated");
    await database.prepare("UPDATE invitations SET accepted_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL").bind(ACCOUNT.id).run();
    ghl.state.writes = true; flow.now = () => NOW + 11 * 60_000; resetFieldCache();
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    assert.equal(linksIn(sent).length, 1, "no new email");
    assert.deepEqual(setPasswordWrites(ghl.state.calls), [], "no link-bearing WhatsApp");
    assert.deepEqual(await events("whatsapp_skipped"), [{ template: "set_password", reason: "password_set" }]);
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("round 13: the stored link is never in the evidence export or the admin review payload", async () => {
  const ghl = fakeGhl(); resetFieldCache();
  const { proxy, database, flow } = await unactivated(ghl.config);
  try {
    await database.prepare("UPDATE account SET status = 'invited' WHERE id = ?").bind(ACCOUNT.id).run();
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)").run();
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    const stored = (await database.prepare("SELECT invite_link FROM payment_plans WHERE submission_id = ?").bind(ID).first<{ invite_link: string | null }>())?.invite_link;
    assert.ok(stored?.includes("token="), "the link is stored");
    const token = new URL(stored).searchParams.get("token")!;
    const reviewer = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
    for (const format of ["json", "csv"]) {
      const body = await (await evidenceExport(new Request(`${ORIGIN}/api/approvals/${ID}/evidence?format=${format}`, { headers: { host: "portal.test" } }), flow, reviewer, ID)).text();
      assert.ok(body.length > 0 && !body.includes(token) && !body.includes("accept-invite"), `no link in the ${format} export`);
    }
    const review = JSON.stringify(await planReview(database, ID, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }));
    assert.ok(review.length > 2 && !review.includes(token) && !review.includes("accept-invite"), "no link in the review payload");
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("round 14: a failed tag removal fails the WhatsApp request (retried), since re-adding a tag that is still there fires nothing", async () => {
  let deleteUp = false;
  const calls: string[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input)), method = (init?.method ?? "GET").toUpperCase();
    calls.push(method);
    if (method === "DELETE" && !deleteUp) return new Response("down", { status: 500 });
    if (url.pathname.endsWith("/customFields")) return Response.json({ customFields: WA_FIELDS });
    if (url.pathname === "/contacts/ghl-1" && (init?.method ?? "GET").toUpperCase() === "GET") return Response.json({ contact: PLAYER_CONTACT });
    if (url.pathname === "/contacts/search/duplicate") return Response.json({ contact: { id: "ghl-1" } });
    return Response.json({});
  }) as typeof fetch;
  resetFieldCache();
  const { proxy, database, flow } = await unactivated(async () => ({ token: "t", locationId: "L", contactType: "customer", fetchImpl, baseUrl: "http://127.0.0.1:9" }));
  try {
    await database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = 'ghl-1' WHERE id = ?").bind(ID).run();
    assert.equal(await quietly(() => requestWhatsapp(flow, ID, "reminder_expiry", { name: "Pay" })), "failed");
    assert.ok(!calls.includes("POST"), "the tag is not re-added after a failed removal");
    deleteUp = true; resetFieldCache();
    assert.equal(await quietly(() => requestWhatsapp(flow, ID, "reminder_expiry", { name: "Pay" })), "requested");
  } finally { resetFieldCache(); await proxy.dispose(); }
});
