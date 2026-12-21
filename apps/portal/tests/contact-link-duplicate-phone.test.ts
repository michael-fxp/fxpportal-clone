import assert from "node:assert/strict";
import test from "node:test";
import { activatePlan, planReview } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { runPaymentJobs } from "../src/server/payment-flow-jobs";
import { WHATSAPP_TEMPLATES, requestWhatsapp, whatsappFieldName } from "../src/server/payment-flow-contact";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { resolveOwnContact } from "../src/server/own-contact";
import { workOpenFor } from "../src/server/invoice-details";
import { chooseCvForm } from "../src/server/cv";
import { submitPlayerVideo } from "../src/server/videos";
import { ghlErrorCode, resetFieldCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import { CONTACT_LINK_MAX_TRIES, contactLinkNotice } from "../src/lib/contact-link";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";

/*
 * Issue #355: a paid player whose WhatsApp number is already on another GHL contact (a parent or an agent). GHL refuses that phone on a second contact (400), which used to leave
 * the player unlinked: CV and Video locked, the contacts job retrying forever, no one told. Local D1 and a GHL fake only: nothing leaves the machine.
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z"), MIN = 60_000;
const ID = seedSubmissionId("awaiting_payment"), ACCOUNT = { id: "seed-pay-awaiting_payment", email: "pay-awaiting-payment@example.test", name: "Pay awaiting payment" };
const PHONE_DIGITS = "2025550100", OTHER = "ghl-parent", OTHER_NAME = "Parent Holder";
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const WA_FIELDS = WHATSAPP_TEMPLATES.map(template => ({ id: `f-${template}`, name: whatsappFieldName(template) }));

async function captured<T>(work: () => Promise<T>): Promise<{ value: T; lines: string[] }> {
  const lines: string[] = [], log = console.log, error = console.error, warn = console.warn;
  console.log = console.error = console.warn = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); };
  try { return { value: await work(), lines }; } finally { console.log = log; console.error = error; console.warn = warn; }
}
const quietly = async <T>(work: () => Promise<T>) => (await captured(work)).value;

type Call = { method: string; path: string; body: string };
/** A contact write: the create (`POST /contacts/`) or an update (`PUT /contacts/<id>`); not the search (`POST /contacts/search`). */
const isContactWrite = (method: string, path: string) => (method === "POST" && path === "/contacts/") || (method === "PUT" && /^\/contacts\/(?!search)[^/]+$/.test(path));
/** GHL's answer to a phone that another contact holds (its shape: the other contact's name and ID in `meta`, which must never reach a log line or the evidence). */
const DUPLICATE_PHONE = () => Response.json({ statusCode: 400, message: "This location does not allow duplicated contacts.", meta: { contactName: OTHER_NAME, contactId: OTHER, matchingField: "phone" } }, { status: 400 });

/**
 * A GHL fake. `holder`: the contact the duplicate search finds for the player's number (undefined: none). `emailMatch`: the contact found by the player's email. `refusePhone`:
 * a write with `phone` gets GHL's duplicate-phone 400. `refuseAll`: every contact write gets this status (a 400 that does not name the phone, say).
 */
function fakeGhl(options: { holder?: string; emailMatch?: string; refusePhone?: boolean; refuseAll?: number }) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input)), method = (init?.method ?? "GET").toUpperCase(), body = String(init?.body ?? "");
    calls.push({ method, path: url.pathname, body });
    if (url.pathname.endsWith("/customFields")) return Response.json({ customFields: WA_FIELDS });
    if (url.pathname === "/contacts/search/duplicate") {
      const id = url.searchParams.has("number") ? options.holder : options.emailMatch;
      return Response.json({ contact: id ? { id } : null });
    }
    const write = isContactWrite(method, url.pathname);
    if (write && options.refuseAll) return Response.json({ statusCode: options.refuseAll, message: [`firstName must be shorter than 100 characters, ${ACCOUNT.email}`] }, { status: options.refuseAll });
    if (write && options.refusePhone && JSON.parse(body).phone) return DUPLICATE_PHONE();
    if (method === "POST" && url.pathname === "/contacts/") return Response.json({ contact: { id: "ghl-new" } });
    if (method === "GET" && /^\/contacts\/ghl-/.test(url.pathname)) {
      const id = url.pathname.split("/")[2]!;
      return Response.json({ contact: { id, email: ACCOUNT.email, phone: id === options.holder ? `+1${PHONE_DIGITS}` : "", type: "customer", firstName: "Pay", lastName: "awaiting payment" } });
    }
    return Response.json({});
  }) as typeof fetch;
  const config: GhlConfig = { token: "t", locationId: "L", contactType: "customer", fetchImpl, baseUrl: "http://127.0.0.1:9" };
  const contactWrites = () => calls.filter(call => isContactWrite(call.method, call.path));
  return { calls, config, ghl: async () => config, contactWrites };
}

/** A seeded Awaiting payment player put back to just before setup (no contact), with two funds reviewers. `activated`: setup ran but the link failed (the stuck player). */
async function player(ghl: () => Promise<GhlConfig>, options: { activated?: boolean } = {}) {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(database, seedPlayerSql("awaiting_payment", { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-30" }));
  await database.batch([
    ...(options.activated ? [] : [database.prepare("UPDATE payment_plans SET activated_at = NULL WHERE submission_id = ?").bind(ID)]),
    database.prepare("DELETE FROM player_contacts WHERE contact_id IN (SELECT ghl_contact_id FROM onboarding_submissions WHERE id = ?)").bind(ID),
    database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = NULL WHERE id = ?").bind(ID),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('jaden','Jaden','jaden@example.test','admin','active',1,1)"),
  ]);
  const flow: FlowDeps = { database, files: opened.files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW, ghl };
  const events = async (kind: string) => (await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = ? ORDER BY at, rowid").bind(ID, kind).all<{ detail_json: string }>()).results.map(row => JSON.parse(row.detail_json) as Record<string, unknown>);
  const linkedId = async () => (await database.prepare("SELECT ghl_contact_id FROM onboarding_submissions WHERE id = ?").bind(ID).first<{ ghl_contact_id: string | null }>())?.ghl_contact_id ?? null;
  const notices = async (kind: string) => (await database.prepare("SELECT account_id, title, body, href FROM notifications WHERE kind = ? ORDER BY account_id").bind(kind).all<{ account_id: string; title: string; body: string; href: string }>()).results;
  return { ...opened, sent, flow, events, linkedId, notices };
}

/** Proof uploaded with the invoice details in: the point where issue #366 opens CV and Video. */
async function proofWithDetails(database: D1Database) {
  await database.prepare("UPDATE onboarding_submissions SET status = 'proof_uploaded' WHERE id = ?").bind(ID).run();
  await database.prepare("INSERT INTO invoice_details(submission_id, account_id, legal_name, street, city, postcode, country, email, confirm_text, submitted_at) VALUES (?, ?, 'Pay', '1 St', 'Town', '1', 'US', 'pay@example.test', 'x', '2026-11-18')").bind(ID, ACCOUNT.id).run();
}

test("issue #355, criteria 1, 6 and 7: the number on another contact: the email contact is linked without the phone, the other contact is never written, WhatsApp is skipped with the reason, the emails go, the reviewers are told once, and CV and Video open", async () => {
  resetFieldCache();
  const fake = fakeGhl({ holder: OTHER, emailMatch: "ghl-1", refusePhone: true });
  const { proxy, database, flow, sent, events, linkedId, notices } = await player(fake.ghl);
  try {
    await database.prepare("UPDATE account SET status = 'invited' WHERE id = ?").bind(ACCOUNT.id).run();
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated", "setup completes");
    assert.equal(await linkedId(), "ghl-1", "linked to the contact with the player's email");
    const writes = fake.contactWrites();
    assert.deepEqual(writes.map(call => `${call.method} ${call.path}`), ["PUT /contacts/ghl-1"], "one write, to the player's contact");
    assert.equal(JSON.parse(writes[0]!.body).phone, undefined, "written without the phone (its own phone is left as it is)");
    assert.ok(!fake.calls.some(call => call.method !== "GET" && call.path.includes(OTHER)), "nothing is written to the contact that holds the number");
    assert.deepEqual((await events("contact_linked")).map(event => [event.portalOnly, event.phoneOnOtherContact]), [[false, true]]);
    // Criterion 7: each player WhatsApp closes as skipped with the reason (no 24-hour give-up, no tag written); the emails still go.
    assert.deepEqual((await events("whatsapp_skipped")).map(event => [event.template, event.reason]).sort(), [["acceptance_letter", "phone_on_other_contact"], ["set_password", "phone_on_other_contact"]]);
    assert.ok(!fake.calls.some(call => call.path.endsWith("/tags") && /fxp-wa-/.test(call.body)), "no WhatsApp tag");
    assert.ok(sent.some(mail => mail.to === ACCOUNT.email), "the setup email went");
    assert.equal(await quietly(() => requestWhatsapp(flow, ID, "youre_in", { name: "Pay" })), "cancelled", "a later player WhatsApp is skipped too");
    // Criterion 6: one notice per funds reviewer, with the reason and the Approvals link; linking again adds none.
    const told = await notices("payment_contact_phone_elsewhere");
    assert.deepEqual(told.map(row => row.account_id), ["jaden", "lore"]);
    assert.ok(told.every(row => row.href === `/approvals/${ID}` && row.title.includes("Pay") && row.body.includes("WhatsApp number is on another GHL contact")));
    await quietly(() => runPaymentJobs(flow));
    assert.equal((await notices("payment_contact_phone_elsewhere")).length, 2, "not one per run");
    const review = await planReview(database, ID, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() });
    assert.equal(review?.contactNotice?.title, "WhatsApp not sent to this player");
    assert.ok(review?.events.some(event => event.kind === "contact_linked" && String(event.detail.summary).includes("WhatsApp number is on another GHL contact")), "the reason is in the evidence log");

    // The player's CV and Video open at Proof uploaded with the invoice details in (issue #366).
    const config = await fake.ghl();
    assert.equal((await quietly(() => resolveOwnContact(config, database, ACCOUNT))).status, "not_linked", "Awaiting payment: still the payment screen only");
    await proofWithDetails(database);
    assert.equal(await workOpenFor(database, ACCOUNT.id), true);
    const own = await quietly(() => resolveOwnContact(config, database, ACCOUNT));
    assert.equal(own.status, "ready", "Home, CV, Video and Profile are no longer 'being set up'");
    assert.equal((await quietly(() => chooseCvForm(config, database, ACCOUNT))).status, "form_sent", "CV opens");
    await submitPlayerVideo(database, { contactId: "ghl-1", name: "Pay", cvUrl: "", videoUrl: "" }, { kind: "player", id: ACCOUNT.id },
      { photos: [{ url: "https://example.test/p.jpg", fileKey: null }], clips: [{ url: "https://example.test/c.mp4", title: "Goal", timestamps: "", durationSeconds: null, fileKey: null }], onScreenLabel: "Goal", clipNote: "9" }, new Date(NOW).toISOString());
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM player_videos WHERE ghl_contact_id = 'ghl-1'").first<{ n: number }>())?.n, 1, "Video opens");
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("issue #355, criterion 2: no lead and no email match, the number on another contact: a contact is created without the phone and linked", async () => {
  resetFieldCache();
  const fake = fakeGhl({ holder: OTHER, refusePhone: true });
  const { proxy, flow, events, linkedId } = await player(fake.ghl);
  try {
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    assert.equal(await linkedId(), "ghl-new");
    const writes = fake.contactWrites();
    assert.deepEqual(writes.map(call => `${call.method} ${call.path}`), ["POST /contacts/"]);
    const body = JSON.parse(writes[0]!.body) as Record<string, unknown>;
    assert.equal(body.phone, undefined); assert.equal(body.email, ACCOUNT.email);
    assert.equal((await events("contact_linked"))[0]?.phoneOnOtherContact, true);
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("issue #355, criteria 3 and 4: a 400 naming the phone gets exactly one retry without it; the log keeps an allowlisted code and no email, phone digits, or the other contact", async () => {
  resetFieldCache();
  // The search does not see the holder (GHL's duplicate rule can match a number the search misses), so the write meets the 400.
  const fake = fakeGhl({ emailMatch: "ghl-1", refusePhone: true });
  const { proxy, database, flow, events, linkedId } = await player(fake.ghl);
  try {
    const { value, lines } = await captured(() => activatePlan(flow, ID));
    assert.equal(value, "activated");
    assert.equal(await linkedId(), "ghl-1");
    const writes = fake.contactWrites();
    assert.equal(writes.length, 2, "the refused write and one retry");
    assert.ok(JSON.parse(writes[0]!.body).phone, "first with the phone");
    assert.equal(JSON.parse(writes[1]!.body).phone, undefined, "the retry without it");
    assert.equal((await events("contact_linked"))[0]?.phoneOnOtherContact, true);
    const failed = lines.filter(line => line.includes("ghl_request_failed"));
    assert.ok(failed.length >= 1 && failed.every(line => JSON.parse(line).code === "duplicate_phone"), "the allowlisted code is logged");
    for (const line of lines) {
      assert.ok(!line.includes(ACCOUNT.email), `no email in: ${line}`);
      assert.ok(!line.replace(/\D/g, " ").split(" ").some(part => part.includes(PHONE_DIGITS)), `no phone digits in: ${line}`);
      assert.ok(!line.includes(OTHER) && !line.includes(OTHER_NAME), `nothing about the other contact in: ${line}`);
    }
    const evidence = (await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ?").bind(ID).all<{ detail_json: string }>()).results.map(row => row.detail_json).join("\n");
    assert.ok(!evidence.includes(OTHER) && !evidence.includes(OTHER_NAME) && !evidence.includes(PHONE_DIGITS), "no other contact or number in the evidence");
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("issue #355, criteria 3, 5 and 6: another 400 is not retried in the run; the job tries at most hourly, stops after 5 tries (6 runs, 5 writes), tells each reviewer once, and the Approvals record shows the reason", async () => {
  resetFieldCache();
  const fake = fakeGhl({ emailMatch: "ghl-1", refuseAll: 400 });
  // The stuck player: setup ran, the link failed, the contact is empty.
  const { proxy, database, flow, events, linkedId, notices } = await player(fake.ghl, { activated: true });
  try {
    const { lines } = await captured(async () => {
      await runPaymentJobs(flow);
      assert.equal(fake.contactWrites().length, 1, "one write: a 400 that does not name the phone is not retried in the same run");
      flow.now = () => NOW + 30 * MIN;
      await runPaymentJobs(flow);
      assert.equal(fake.contactWrites().length, 1, "not again within the hour");
      for (let hour = 1; hour <= 5; hour++) { flow.now = () => NOW + hour * 61 * MIN; await runPaymentJobs(flow); }
    });
    assert.equal(fake.contactWrites().length, CONTACT_LINK_MAX_TRIES, "6 hourly runs (7 in all), 5 GHL writes");
    assert.equal(await linkedId(), null);
    const failed = await events("contact_link_failed");
    assert.deepEqual(failed.map(event => [event.reason, event.status, event.code, event.tries]), [1, 2, 3, 4, 5].map(tries => ["ghl_400", 400, "validation", tries]));
    assert.deepEqual((await events("contact_link_stopped")).map(event => [event.reason, event.tries]), [["ghl_400", 5]]);
    const told = await notices("payment_contact_link_failed");
    assert.deepEqual(told.map(row => row.account_id), ["jaden", "lore"], "one notice per funds reviewer");
    assert.ok(told.every(row => row.body.startsWith("GHL error 400") && row.href === `/approvals/${ID}` && row.title.includes("Pay")));
    flow.now = () => NOW + 10 * 61 * MIN; await quietly(() => runPaymentJobs(flow));
    assert.equal(fake.contactWrites().length, CONTACT_LINK_MAX_TRIES, "stopped: no more writes");
    assert.equal((await notices("payment_contact_link_failed")).length, 2, "and no second notice");
    const review = await planReview(database, ID, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() });
    assert.equal(review?.contactNotice?.tone, "error");
    assert.match(review?.contactNotice?.body ?? "", /^GHL error 400\. The portal stopped trying after 5 tries/);
    assert.ok(review?.events.some(event => event.kind === "contact_link_stopped" && String(event.detail.summary).includes("GHL error 400")), "the reason is in the evidence log");
    assert.ok(!lines.some(line => line.includes(ACCOUNT.email)), "the raw GHL message (with an email) is never logged");
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("issue #355: the stuck player (activated, unlinked) is linked by the contacts job without the phone, and their CV and Video open", async () => {
  resetFieldCache();
  const fake = fakeGhl({ holder: OTHER, emailMatch: "ghl-1", refusePhone: true });
  const { proxy, database, flow, linkedId } = await player(fake.ghl, { activated: true });
  try {
    await proofWithDetails(database);
    const config = await fake.ghl();
    assert.equal((await quietly(() => resolveOwnContact(config, database, ACCOUNT))).status, "not_linked", "before: 'Your profile is being set up'");
    await quietly(() => runPaymentJobs(flow));
    assert.equal(await linkedId(), "ghl-1");
    assert.equal((await quietly(() => resolveOwnContact(config, database, ACCOUNT))).status, "ready");
    assert.equal((await quietly(() => chooseCvForm(config, database, ACCOUNT))).status, "form_sent");
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("issue #355, criterion 8: a contact that holds its own number is linked with the phone and the player's WhatsApp is requested as before", async () => {
  resetFieldCache();
  const fake = fakeGhl({ holder: "ghl-1", emailMatch: "ghl-1" });
  const { proxy, flow, events, linkedId } = await player(fake.ghl);
  try {
    assert.equal(await quietly(() => activatePlan(flow, ID)), "activated");
    assert.equal(await linkedId(), "ghl-1");
    assert.ok(JSON.parse(fake.contactWrites()[0]!.body).phone, "the phone is written");
    assert.deepEqual(await events("contact_linked"), [{ portalOnly: false }]);
    assert.deepEqual(await events("whatsapp_skipped"), []);
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("issue #355, criterion 4: GHL error codes come from an allowlist", () => {
  assert.equal(ghlErrorCode(400, { meta: { matchingField: "phone", contactId: "x" } }), "duplicate_phone");
  assert.equal(ghlErrorCode(400, { meta: { matchingField: "email" } }), "duplicate_email");
  assert.equal(ghlErrorCode(400, { message: "Duplicate contact: phone number already exists" }), "duplicate_phone");
  assert.equal(ghlErrorCode(422, { message: ["email must be an email"] }), "validation");
  assert.equal(ghlErrorCode(400, undefined), "validation");
  assert.equal(ghlErrorCode(500, { message: "boom" }), "other");
});

test("issue #355: the Approvals notice follows the events; a reviewer's retry starts the count again", () => {
  const failed = { at: "2026-11-18T01:00:00Z", kind: "contact_link_failed", detail: { reason: "ghl_400", status: 400 } };
  const stopped = { at: "2026-11-18T05:00:00Z", kind: "contact_link_stopped", detail: { reason: "duplicate_phone", status: 400 } };
  assert.equal(contactLinkNotice([], false), null);
  assert.equal(contactLinkNotice([failed], false)?.tone, "warning");
  assert.match(contactLinkNotice([failed, stopped], false)?.body ?? "", /^WhatsApp number is on another GHL contact\. The portal stopped/);
  assert.equal(contactLinkNotice([failed, stopped, { at: "2026-11-18T06:00:00Z", kind: "activation_retried", detail: {} }], false), null);
  assert.equal(contactLinkNotice([failed, stopped], true), null, "linked: nothing to fix");
  assert.equal(contactLinkNotice([{ at: "2026-11-18T07:00:00Z", kind: "contact_linked", detail: { portalOnly: false, phoneOnOtherContact: true } }], true)?.tone, "neutral");
});
