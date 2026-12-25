import assert from "node:assert/strict";
import test from "node:test";
import { activatePlan, evidenceExport, planReview, welcomeDelivery } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { runPaymentJobs, WELCOME_MAX_ATTEMPTS } from "../src/server/payment-flow-jobs";
import { requestWhatsapp, SEND } from "../src/server/payment-flow-contact";
import type { WhatsappCheck } from "../src/server/payment-flow-contact";
import { resendPlayerInvitation } from "../src/server/player-invite";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { resetFieldCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import { WHATSAPP_FIELDS, WHATSAPP_TEMPLATES, whatsappFieldName, whatsappTag } from "../src/lib/whatsapp-fields";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";
import { SEED_PAYER_PHONE, SEED_PHONE, WA_FIELDS } from "./whatsapp-ghl-fake";
import { windowsText } from "../src/lib/pathway";

/*
 * Issue #155, part A: the WhatsApp send path (one GHL field per template, the pre-send check right before a one-try tag add, the recipient check), the setup set-password
 * WhatsApp (the letter's link or its recorded renewal, never a link a resend replaced), "You're in" after its email, the letter copy from the frozen snapshot, the WhatsApp-only
 * give-up at the retry bound, and no phone number or link in any log line. Local D1 and a GHL fake only: nothing leaves the machine.
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z"), MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
/** Runs `work` with the console captured; answers its result and every line logged. */
async function captured<T>(work: () => Promise<T>): Promise<{ value: T; lines: string[] }> {
  const lines: string[] = [], log = console.log, error = console.error, warn = console.warn;
  console.log = console.error = console.warn = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); };
  try { return { value: await work(), lines }; } finally { console.log = log; console.error = error; console.warn = warn; }
}
const quietly = async <T>(work: () => Promise<T>) => (await captured(work)).value;
const linkOf = (mail: Mail) => `${mail.text ?? ""}${mail.html ?? ""}`.match(/https:\/\/portal\.test\/accept-invite\?token=[A-Za-z0-9_-]+/)?.[0];

type Call = { method: string; path: string; body: string };
/** A GHL fake: the 9 fields, one contact (`ghl-1`) as the registration has it, switches for writes and the tag add, and a hook run on each field write. */
function fakeGhl(state: SeedState) {
  const s = {
    writes: true, tagAdd: true, fields: WA_FIELDS as { id: string; name: string }[], contact: { id: "ghl-1", email: `pay-${state.replaceAll("_", "-")}@example.test`, phone: SEED_PHONE } as Record<string, string> | null,
    calls: [] as Call[], onPut: undefined as undefined | (() => Promise<void>),
    /** Part B: the contacts the exact-phone search can find; the payer has their own contact by default. */
    others: [{ id: "ghl-payer", email: "payer@example.test", phone: SEED_PAYER_PHONE }] as Record<string, string>[],
  };
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input)), method = (init?.method ?? "GET").toUpperCase(), body = String(init?.body ?? "");
    // Writes refused while GHL is down are not recorded: `calls` holds what GHL accepted (and the failed tag-add tries).
    if (!s.writes && method !== "GET" && url.pathname !== "/contacts/search/duplicate") return new Response("down", { status: 500 });
    s.calls.push({ method, path: url.pathname, body });
    if (url.pathname.endsWith("/customFields")) return Response.json({ customFields: s.fields });
    if (url.pathname === "/contacts/search/duplicate") return Response.json({ contact: { id: "ghl-1" } });
    if (method === "GET" && url.pathname === "/contacts/ghl-1") return s.contact ? Response.json({ contact: s.contact }) : new Response("missing", { status: 404 });
    if (method === "POST" && url.pathname === "/contacts/search") { const all = [...(s.contact ? [s.contact] : []), ...s.others]; return Response.json({ contacts: all, total: all.length }); }
    const other = s.others.find(contact => url.pathname === `/contacts/${contact.id}`);
    if (method === "GET" && other) return Response.json({ contact: other });
    if (method === "PUT" && s.onPut) await s.onPut();
    if (method === "POST" && url.pathname.endsWith("/tags") && body.includes("fxp-wa-") && !s.tagAdd) return new Response("down", { status: 500 });
    return Response.json({});
  }) as typeof fetch;
  const config = async (): Promise<GhlConfig> => ({ token: "t", locationId: "L", contactType: "customer", fetchImpl, baseUrl: "http://127.0.0.1:9" });
  const tagAdds = (template: string) => s.calls.filter(call => call.method === "POST" && call.body.includes(whatsappTag(template as never))).length;
  /** The values written to the template's field (the JSON string GHL stores), one per field write. */
  const fieldWrites = (template: string) => s.calls.filter(call => call.method === "PUT").flatMap(call => (JSON.parse(call.body) as { customFields?: { id: string; field_value: string }[] }).customFields ?? [])
    .filter(field => field.id === `f-${template}`).map(field => field.field_value);
  return { state: s, config, tagAdds, fieldWrites };
}

/** One seeded player (`state`), its contact linked to the fake's `ghl-1`, with a clock the test moves. */
async function seeded(state: SeedState, ghl?: () => Promise<GhlConfig>) {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [], id = seedSubmissionId(state), accountId = `seed-pay-${state}`;
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-30" }));
  let clock = NOW;
  const flow: FlowDeps = { database, files: opened.files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock, ghl };
  const events = async (kind: string) => (await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = ? ORDER BY at, rowid").bind(id, kind).all<{ detail_json: string }>()).results
    .map(row => JSON.parse(row.detail_json) as Record<string, unknown>);
  const col = async (name: string) => (await database.prepare(`SELECT ${name} AS v FROM payment_plans WHERE submission_id = ?`).bind(id).first<{ v: unknown }>())?.v ?? null;
  await database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = 'ghl-1' WHERE id = ?").bind(id).run();
  return { ...opened, sent, flow, id, accountId, events, col, setClock: (ms: number) => { clock = ms; }, clock: () => clock };
}
/** The Awaiting payment player put back to just before activation, still to set a password. */
async function unactivated(ghl: ReturnType<typeof fakeGhl>) {
  const ctx = await seeded("awaiting_payment", ghl.config);
  await ctx.database.batch([
    ctx.database.prepare("UPDATE payment_plans SET activated_at = NULL, letter_sent_at = NULL, invite_sent_at = NULL WHERE submission_id = ?").bind(ctx.id),
    ctx.database.prepare("UPDATE account SET status = 'invited' WHERE id = ?").bind(ctx.accountId),
  ]);
  return ctx;
}
const playerLinks = (sent: Mail[], to: string) => sent.filter(mail => mail.to === to).map(linkOf).filter(Boolean) as string[];

/* ---------- Item 1: the send path ---------- */

test("issue #155 item 1: one GHL field per template, the config module names all 9, and a missing field fails the request with no tag", async () => {
  assert.deepEqual(WHATSAPP_FIELDS.map(row => row.field), WHATSAPP_TEMPLATES.map(template => `FXP WhatsApp ${template}`));
  assert.equal(new Set(WHATSAPP_FIELDS.map(row => row.tag)).size, 9);
  const ghl = fakeGhl("awaiting_payment"); resetFieldCache();
  const { proxy, flow, id, events } = await seeded("awaiting_payment", ghl.config);
  try {
    assert.equal(await quietly(() => requestWhatsapp(flow, id, "reminder_1d", { name: "Pay" }, { recipient: "payer", payerPhone: SEED_PAYER_PHONE })), "requested");
    assert.equal(await quietly(() => requestWhatsapp(flow, id, "acceptance_letter", { name: "Pay" })), "requested");
    const putCalls = ghl.state.calls.filter(call => call.method === "PUT"), puts = putCalls.map(call => JSON.parse(call.body) as { customFields: { id: string }[] });
    assert.deepEqual(puts.map(put => put.customFields.map(field => field.id)), [["f-reminder_1d"], ["f-acceptance_letter"]], "each template writes its own field only");
    assert.deepEqual(putCalls.map(call => call.path), ["/contacts/ghl-payer", "/contacts/ghl-1"], "the reminder goes to the payer's own contact");
    // A location without the template's field: failed (retried), no field write, no tag.
    ghl.state.fields = WA_FIELDS.filter(field => field.name !== whatsappFieldName("youre_in")); ghl.state.calls.length = 0; resetFieldCache();
    assert.equal(await quietly(() => requestWhatsapp(flow, id, "youre_in", { name: "Pay" })), "failed");
    assert.equal(ghl.tagAdds("youre_in"), 0);
    assert.ok(!ghl.state.calls.some(call => call.method === "PUT"));
    assert.equal((await events("whatsapp_requested")).at(-1)?.result, "failed");
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("issue #155 item 1: the check runs again after the field write; false gives no tag and whatsapp_skipped; the tag add is one try (no GHL retries)", async () => {
  const ghl = fakeGhl("awaiting_payment"); resetFieldCache();
  const { proxy, flow, id, events } = await seeded("awaiting_payment", ghl.config);
  try {
    let valid = true;
    ghl.state.onPut = async () => { valid = false; };
    const check = async (): Promise<WhatsappCheck> => valid ? SEND : { skip: "link_changed" };
    assert.equal(await quietly(() => requestWhatsapp(flow, id, "set_password", { name: "Pay" }, { check })), "cancelled");
    assert.equal(ghl.tagAdds("set_password"), 0, "no tag after the check failed");
    assert.ok(ghl.state.calls.some(call => call.method === "DELETE"), "the field was written and the tag removed first");
    assert.deepEqual(await events("whatsapp_skipped"), [{ template: "set_password", reason: "link_changed" }]);
    // A wait (for example, an expired link) leaves the request pending: nothing recorded as requested, no tag.
    ghl.state.onPut = undefined; ghl.state.calls.length = 0;
    assert.equal(await quietly(() => requestWhatsapp(flow, id, "set_password", { name: "Pay" }, { check: async () => ({ wait: "expired" }) })), "pending");
    assert.deepEqual(ghl.state.calls, [], "a pending check makes no GHL call");
    // The tag add fails: one POST only, failed (the job retries and checks again).
    ghl.state.tagAdd = false;
    assert.equal(await quietly(() => requestWhatsapp(flow, id, "youre_in", { name: "Pay" })), "failed");
    assert.equal(ghl.tagAdds("youre_in"), 1, "GHL's internal retries are off for the tag add");
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("issue #155 item 1: the linked contact must be the registered player: another email or phone gives wrong_recipient before any field write; a missing contact is no_contact", async () => {
  const ghl = fakeGhl("awaiting_payment"); resetFieldCache();
  const { proxy, flow, id, events } = await seeded("awaiting_payment", ghl.config);
  try {
    ghl.state.contact = { id: "ghl-1", email: "someone-else@example.test", phone: SEED_PHONE };
    assert.equal(await quietly(() => requestWhatsapp(flow, id, "acceptance_letter", { name: "Pay" })), "cancelled");
    ghl.state.contact = { id: "ghl-1", email: "pay-awaiting-payment@example.test", phone: "+447700900123" };
    assert.equal(await quietly(() => requestWhatsapp(flow, id, "acceptance_letter", { name: "Pay" })), "cancelled");
    assert.deepEqual(await events("whatsapp_skipped"), [{ template: "acceptance_letter", reason: "wrong_recipient" }, { template: "acceptance_letter", reason: "wrong_recipient" }]);
    assert.ok(!ghl.state.calls.some(call => call.method === "PUT" || call.method === "POST"), "no field write and no tag");
    ghl.state.contact = null;
    assert.equal(await quietly(() => requestWhatsapp(flow, id, "acceptance_letter", { name: "Pay" })), "no_contact");
    // Case and spacing do not matter.
    ghl.state.contact = { id: "ghl-1", email: " PAY-awaiting-payment@example.test ", phone: "+1 (202) 555-0100" };
    assert.equal(await quietly(() => requestWhatsapp(flow, id, "acceptance_letter", { name: "Pay" })), "requested");
  } finally { resetFieldCache(); await proxy.dispose(); }
});

/* ---------- Item 3: the setup set-password WhatsApp ---------- */

test("issue #155 item 3: setup sends the letter's link; the record of that invitation is internal (not in the review payload or the evidence export)", async () => {
  const ghl = fakeGhl("awaiting_payment"); resetFieldCache();
  const { proxy, database, flow, id, sent, events } = await unactivated(ghl);
  try {
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)").run();
    assert.equal(await quietly(() => activatePlan(flow, id)), "activated");
    const [link] = playerLinks(sent, "pay-awaiting-payment@example.test");
    assert.ok(link);
    const writes = ghl.fieldWrites("set_password");
    assert.equal(writes.length, 1); assert.ok(writes[0]!.includes(link!), "the WhatsApp carries the letter's link");
    const recorded = await events("letter_invite");
    assert.equal(recorded.length, 1);
    const invitation = String(recorded[0]!.invitationId);
    assert.ok(await database.prepare("SELECT 1 FROM invitations WHERE id = ? AND sent_at IS NOT NULL").bind(invitation).first(), "the letter marks its invitation sent");
    const reviewer = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
    for (const format of ["json", "csv"]) {
      const body = await (await evidenceExport(new Request(`${ORIGIN}/api/approvals/${id}/evidence?format=${format}`, { headers: { host: "portal.test" } }), flow, reviewer, id)).text();
      assert.ok(body.length > 0 && !body.includes("letter_invite") && !body.includes(invitation), `no internal record in the ${format} export`);
    }
    const review = JSON.stringify(await planReview(database, id, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }));
    assert.ok(!review.includes("letter_invite") && !review.includes(invitation), "no internal record in the review payload");
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("issue #155 item 3: a resend that replaced the letter's link closes the setup WhatsApp as link_changed; only the resend sends the new link", async () => {
  const ghl = fakeGhl("awaiting_payment"); resetFieldCache();
  const { proxy, flow, id, accountId, sent, events, setClock } = await unactivated(ghl);
  try {
    // The setup WhatsApp fails (GHL writes down): the letter went, the WhatsApp step stays open.
    ghl.state.writes = false;
    assert.equal(await quietly(() => activatePlan(flow, id)), "failed_whatsapp");
    // Staff resend the invite: a new link by email and by WhatsApp.
    ghl.state.writes = true; ghl.state.calls.length = 0; resetFieldCache();
    assert.equal(await quietly(() => resendPlayerInvitation({ database: flow.database, mailer: flow.mailer, environment: flow.environment, testRecipients: flow.testRecipients, baseUrl: ORIGIN, now: flow.now, ghl: ghl.config }, accountId)), "sent");
    const [letterLink, resendLink] = playerLinks(sent, "pay-awaiting-payment@example.test");
    assert.ok(letterLink && resendLink && letterLink !== resendLink);
    assert.equal(ghl.fieldWrites("set_password").length, 1); assert.ok(ghl.fieldWrites("set_password")[0]!.includes(resendLink!));
    // The setup retry never re-requests: closed as link_changed, no renewal email.
    ghl.state.calls.length = 0; setClock(NOW + 11 * MIN); resetFieldCache();
    assert.equal(await quietly(() => activatePlan(flow, id)), "activated");
    assert.deepEqual(ghl.fieldWrites("set_password"), []);
    assert.deepEqual((await events("whatsapp_skipped")).filter(row => row.template === "set_password"), [{ template: "set_password", reason: "link_changed" }]);
    assert.equal(playerLinks(sent, "pay-awaiting-payment@example.test").length, 2, "no renewal email");
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("issue #155 item 3: an expired letter link is renewed by email first (a failed renewal email is retried), recorded, then the renewal link goes by WhatsApp once", async () => {
  const ghl = fakeGhl("awaiting_payment"); resetFieldCache();
  const { proxy, database, flow, id, sent, events, setClock } = await unactivated(ghl);
  try {
    ghl.state.writes = false;
    assert.equal(await quietly(() => activatePlan(flow, id)), "failed_whatsapp");
    const [letterLink] = playerLinks(sent, "pay-awaiting-payment@example.test");
    // 31 days later the link has expired. The renewal email fails first: no WhatsApp, the step stays open.
    ghl.state.writes = true; setClock(NOW + 31 * DAY); resetFieldCache();
    const mailer = flow.mailer!;
    flow.mailer = async mail => { if (linkOf(mail)) throw new Error("mail down"); return mailer(mail); };
    assert.notEqual(await quietly(() => activatePlan(flow, id)), "activated");
    assert.deepEqual(ghl.fieldWrites("set_password"), []);
    flow.mailer = mailer; setClock(NOW + 31 * DAY + 11 * MIN); resetFieldCache();
    assert.equal(await quietly(() => activatePlan(flow, id)), "activated");
    const links = playerLinks(sent, "pay-awaiting-payment@example.test");
    assert.equal(links.length, 2); assert.notEqual(links[1], letterLink);
    const writes = ghl.fieldWrites("set_password");
    assert.equal(writes.length, 1); assert.ok(writes[0]!.includes(links[1]!), "the renewal's emailed link");
    const [renewal] = await events("setup_renewal"), [letter] = await events("letter_invite");
    assert.equal(renewal?.replaced, letter?.invitationId);
    assert.ok(await database.prepare("SELECT 1 FROM invitations WHERE id = ? AND sent_at IS NOT NULL AND revoked_at IS NULL").bind(String(renewal?.invitationId)).first());
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("issue #155 item 3: the link expires between the field write and the tag add: no tag, the step stays open, and the next run renews it", async () => {
  const ghl = fakeGhl("awaiting_payment"); resetFieldCache();
  const { proxy, flow, id, sent, setClock, clock } = await unactivated(ghl);
  try {
    ghl.state.writes = false;
    await quietly(() => activatePlan(flow, id));
    ghl.state.writes = true; resetFieldCache();
    // Just before expiry at the start; the field write moves the clock past it.
    const expiry = Date.parse((await flow.database.prepare("SELECT expires_at FROM invitations WHERE revoked_at IS NULL").first<{ expires_at: string }>())!.expires_at.replace(" ", "T") + "Z");
    setClock(expiry - 1000);
    ghl.state.onPut = async () => { setClock(expiry + 1000); };
    assert.notEqual(await quietly(() => activatePlan(flow, id)), "activated");
    assert.equal(ghl.tagAdds("set_password"), 0, "no tag for an expired link");
    ghl.state.onPut = undefined; setClock(clock() + 11 * MIN); resetFieldCache();
    assert.equal(await quietly(() => activatePlan(flow, id)), "activated");
    assert.equal(playerLinks(sent, "pay-awaiting-payment@example.test").length, 2, "renewed by email");
    assert.equal(ghl.tagAdds("set_password"), 1);
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("issue #155 item 3: no live GHL records the readiness without a link and without reading one; a letter skipped after Funds received closes it as no_email", async () => {
  const { proxy, database, flow, id, accountId, events } = await seeded("awaiting_payment");
  try {
    await database.batch([
      database.prepare("UPDATE payment_plans SET activated_at = NULL, letter_sent_at = NULL, invite_sent_at = NULL WHERE submission_id = ?").bind(id),
      database.prepare("UPDATE account SET status = 'invited' WHERE id = ?").bind(accountId),
    ]);
    assert.equal(await quietly(() => activatePlan(flow, id)), "activated");
    assert.deepEqual((await events("whatsapp_requested")).filter(row => row.template === "set_password").map(row => row.result), ["stubbed"]);
  } finally { await proxy.dispose(); }
  const ghl = fakeGhl("awaiting_payment"); resetFieldCache();
  const paid = await unactivated(ghl);
  try {
    await paid.database.prepare("UPDATE payment_plans SET funds_received_at = ? WHERE submission_id = ?").bind(new Date(NOW).toISOString(), paid.id).run();
    assert.equal(await quietly(() => activatePlan(paid.flow, paid.id)), "activated");
    assert.deepEqual(ghl.fieldWrites("set_password"), []);
    assert.deepEqual((await paid.events("whatsapp_skipped")).filter(row => row.template === "set_password"), [{ template: "set_password", reason: "no_email" }]);
  } finally { resetFieldCache(); await paid.proxy.dispose(); }
});

/* ---------- Item 7: the letter-copy WhatsApp ---------- */

test("issue #155 item 7: the letter copy waits for the player letter and sends its frozen snapshot with the zone name; changed terms or an expired offer skip it", async () => {
  const ghl = fakeGhl("awaiting_payment"); resetFieldCache();
  const { proxy, database, flow, id, events, setClock } = await unactivated(ghl);
  try {
    await database.prepare("UPDATE account SET status = 'active' WHERE id = ?").bind(`seed-pay-awaiting_payment`).run();
    // A timed deadline, so the snapshot has a player wording and a parent wording that differ.
    await database.prepare("UPDATE payment_plans SET offer_deadline_at = '2026-12-01T10:00:00.000Z', offer_zone = 'Europe/Lisbon', windows = ? WHERE submission_id = ?").bind(windowsText("one_window", "2027-01", ""), id).run();
    // The letter fails: the copy is not requested.
    const mailer = flow.mailer!;
    flow.mailer = async () => { throw new Error("mail down"); };
    assert.equal(await quietly(() => activatePlan(flow, id)), "failed");
    assert.deepEqual(ghl.fieldWrites("acceptance_letter"), [], "no copy before the letter");
    // The letter goes; the WhatsApp fails; then the price changes: the retry is skipped as terms_changed.
    flow.mailer = mailer; ghl.state.writes = false; setClock(NOW + 11 * MIN); resetFieldCache();
    assert.equal(await quietly(() => activatePlan(flow, id)), "failed_whatsapp");
    await database.prepare("UPDATE payment_plans SET bt_price_minor = bt_price_minor + 10000 WHERE submission_id = ?").bind(id).run();
    ghl.state.writes = true; setClock(NOW + 22 * MIN); resetFieldCache();
    assert.equal(await quietly(() => activatePlan(flow, id)), "activated");
    assert.equal(ghl.tagAdds("acceptance_letter"), 0);
    assert.deepEqual((await events("whatsapp_skipped")).filter(row => row.template === "acceptance_letter"), [{ template: "acceptance_letter", reason: "terms_changed" }]);
    // The payload is the snapshot (its price line and its deadline with the zone name), sent when nothing changed.
    await database.prepare("UPDATE payment_plans SET bt_price_minor = bt_price_minor - 10000 WHERE submission_id = ?").bind(id).run();
    const snapshot = JSON.parse(String(await database.prepare("SELECT letter_snapshot_json AS v FROM payment_plans WHERE submission_id = ?").bind(id).first<{ v: string }>().then(row => row?.v))) as { priceLine: string; heldUntil: string; copyHeldUntil: string };
    await database.prepare("DELETE FROM scheduled_sends WHERE key = ?").bind(`activation:whatsapp_letter:${id}`).run();
    await database.prepare("UPDATE payment_plans SET activated_at = NULL WHERE submission_id = ?").bind(id).run();
    assert.equal(await quietly(() => activatePlan(flow, id)), "activated");
    const [body] = ghl.fieldWrites("acceptance_letter");
    const values = JSON.parse(body!) as Record<string, string>;
    assert.equal(values.price, snapshot.priceLine); assert.equal(values.offerOpenUntil, snapshot.heldUntil);
    assert.equal(values.windows, "Early 2027 (Jan to Mar)", "issue #788: the window label");
    assert.match(values.offerOpenUntil!, /10:00 your time$/, "the player reads their own time, not a parent's wording");
    assert.notEqual(values.offerOpenUntil, snapshot.copyHeldUntil);
    // An expired offer: skipped.
    await database.prepare("DELETE FROM scheduled_sends WHERE key = ?").bind(`activation:whatsapp_letter:${id}`).run();
    await database.prepare("UPDATE payment_plans SET activated_at = NULL WHERE submission_id = ?").bind(id).run();
    setClock(Date.parse("2026-12-02T00:00:00Z"));
    await quietly(() => activatePlan(flow, id));
    assert.equal((await events("whatsapp_skipped")).at(-1)?.reason, "expired");
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("issue #155 item 7: a letter sent with no snapshot (before issue #152) closes the copy as no_snapshot", async () => {
  const ghl = fakeGhl("awaiting_payment"); resetFieldCache();
  const { proxy, database, flow, id, events } = await seeded("awaiting_payment", ghl.config);
  try {
    // The seeded plan's letter was sent (letter_sent_at set, no snapshot); only the copy step is open.
    await database.prepare("UPDATE payment_plans SET activated_at = NULL, letter_snapshot_json = NULL WHERE submission_id = ?").bind(id).run();
    for (const step of ["account", "letter"]) await database.prepare("INSERT INTO scheduled_sends(key, sent_at, completed_at) VALUES (?, ?, ?)").bind(`activation:${step}:${id}`, "2026-11-01T00:00:00Z", "2026-11-01T00:00:00Z").run();
    assert.equal(await quietly(() => activatePlan(flow, id)), "activated");
    assert.equal(ghl.tagAdds("acceptance_letter"), 0);
    assert.deepEqual(await events("whatsapp_skipped"), [{ template: "acceptance_letter", reason: "no_snapshot" }]);
  } finally { resetFieldCache(); await proxy.dispose(); }
});

/* ---------- Item 4: "You're in" ---------- */

async function unwelcomed(ghl: ReturnType<typeof fakeGhl>) {
  const ctx = await seeded("funds_received", ghl.config);
  await ctx.database.prepare("UPDATE payment_plans SET welcome_sent_at = NULL, funds_received_at = '2026-11-15T00:00:00Z' WHERE submission_id = ?").bind(ctx.id).run();
  return ctx;
}

test("issue #155 item 4: You're in waits while its email is open, is requested on the run that sends the email, and links to /player/home", async () => {
  const ghl = fakeGhl("funds_received"); resetFieldCache();
  const { proxy, flow, id, events, setClock } = await unwelcomed(ghl);
  try {
    const mailer = flow.mailer!;
    flow.mailer = async mail => { if (mail.to === "pay-funds-received@example.test") throw new Error("mail down"); return mailer(mail); };
    assert.equal(await quietly(() => welcomeDelivery(flow, id)), "failed");
    assert.equal(ghl.tagAdds("youre_in"), 0, "no WhatsApp before the email");
    assert.deepEqual((await events("whatsapp_requested")).filter(row => row.template === "youre_in"), [], "pending is not recorded as a request");
    assert.deepEqual((await events("whatsapp_skipped")).filter(row => row.template === "youre_in"), [], "and is not closed");
    flow.mailer = mailer; setClock(NOW + 11 * MIN); resetFieldCache();
    assert.equal(await quietly(() => welcomeDelivery(flow, id)), "done");
    const [body] = ghl.fieldWrites("youre_in");
    assert.ok(body?.includes(`${ORIGIN}/player/home`), "the WhatsApp links to Home");
    assert.ok(!body?.includes("/login") && !/welcome-pack|\.pdf/i.test(body ?? ""), "no sign-in link, no Welcome Pack link");
    assert.equal(ghl.tagAdds("youre_in"), 1);
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("issue #155 item 4: no You're in WhatsApp after a skipped email (no_email) or once Funds received is undone (not_funded); a WhatsApp-only retry sends once", async () => {
  const ghl = fakeGhl("funds_received"); resetFieldCache();
  const skipped = await unwelcomed(ghl);
  try {
    // Outside production the mail guard skips the email (a terminal skip).
    assert.equal(await quietly(() => welcomeDelivery({ ...skipped.flow, environment: "staging", testRecipients: ["someone@example.test"] }, skipped.id)), "done");
    assert.equal(ghl.tagAdds("youre_in"), 0);
    assert.deepEqual((await skipped.events("whatsapp_skipped")).filter(row => row.template === "youre_in"), [{ template: "youre_in", reason: "no_email" }]);
  } finally { resetFieldCache(); await skipped.proxy.dispose(); }

  const ghl2 = fakeGhl("funds_received"); resetFieldCache();
  const undone = await unwelcomed(ghl2);
  try {
    // The email goes, the WhatsApp fails; the retry is a WhatsApp-only retry and sends once.
    ghl2.state.tagAdd = false;
    assert.equal(await quietly(() => welcomeDelivery(undone.flow, undone.id)), "failed_whatsapp");
    ghl2.state.tagAdd = true; undone.setClock(NOW + 11 * MIN); resetFieldCache();
    // Funds received is undone while the field is written: the check before the tag add stops it.
    ghl2.state.onPut = async () => { await undone.database.prepare("UPDATE payment_plans SET funds_received_at = NULL WHERE submission_id = ?").bind(undone.id).run(); };
    const before = ghl2.tagAdds("youre_in");
    await quietly(() => welcomeDelivery(undone.flow, undone.id));
    assert.equal(ghl2.tagAdds("youre_in"), before, "no tag once Funds received is undone");
    assert.deepEqual((await undone.events("whatsapp_skipped")).filter(row => row.template === "youre_in"), [{ template: "youre_in", reason: "not_funded" }]);
  } finally { resetFieldCache(); await undone.proxy.dispose(); }

  const ghl3 = fakeGhl("funds_received"); resetFieldCache();
  const retried = await unwelcomed(ghl3);
  try {
    ghl3.state.tagAdd = false;
    assert.equal(await quietly(() => welcomeDelivery(retried.flow, retried.id)), "failed_whatsapp");
    ghl3.state.tagAdd = true; retried.setClock(NOW + 11 * MIN); resetFieldCache();
    const mails = retried.sent.length;
    assert.equal(await quietly(() => welcomeDelivery(retried.flow, retried.id)), "done");
    assert.equal(retried.sent.length, mails, "no email resent");
    assert.equal(ghl3.state.calls.filter(call => call.method === "POST" && call.body.includes(whatsappTag("youre_in"))).length, 2, "one failed try, then one send");
  } finally { resetFieldCache(); await retried.proxy.dispose(); }
});

/* ---------- Item 2: the retry bound ---------- */

test("issue #155 item 2: at the attempt limit with only the WhatsApp open, the welcome completes and the WhatsApp is given up (no welcome failure)", async () => {
  const ghl = fakeGhl("funds_received"); resetFieldCache();
  const { proxy, flow, events, col, setClock } = await unwelcomed(ghl);
  try {
    ghl.state.tagAdd = false;
    for (let attempt = 1; attempt <= WELCOME_MAX_ATTEMPTS; attempt++) { setClock(NOW + attempt * 11 * MIN); resetFieldCache(); await quietly(() => runPaymentJobs(flow)); }
    assert.ok(await col("welcome_sent_at"), "the welcome completes");
    assert.equal(await col("welcome_failed_at"), null);
    assert.deepEqual(await events("whatsapp_given_up"), [{ template: "youre_in", reason: "retries_exhausted" }]);
    assert.deepEqual(await events("welcome_failed"), []);
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("issue #155 item 2: at the attempt limit with only the setup WhatsApp open, the setup completes and the WhatsApp steps are given up", async () => {
  const ghl = fakeGhl("awaiting_payment"); resetFieldCache();
  const { proxy, database, flow, id, events, col, setClock } = await unactivated(ghl);
  try {
    await database.prepare("UPDATE payment_plans SET created_at = '2026-11-01T00:00:00Z' WHERE submission_id = ?").bind(id).run();
    ghl.state.tagAdd = false;
    for (let attempt = 1; attempt <= 5; attempt++) { setClock(NOW + attempt * 11 * MIN); resetFieldCache(); await quietly(() => runPaymentJobs(flow)); }
    assert.ok(await col("activated_at"), "the setup completes");
    assert.equal(await col("activation_failed_at"), null);
    assert.deepEqual((await events("whatsapp_given_up")).map(row => row.template).sort(), ["acceptance_letter", "set_password"]);
  } finally { resetFieldCache(); await proxy.dispose(); }
});

/* ---------- Item 8: logs ---------- */

test("issue #155 item 8: no log line holds a phone number, a link or the message values, even when GHL fails", async () => {
  const ghl = fakeGhl("awaiting_payment"); resetFieldCache();
  const { proxy, flow, id, setClock } = await unactivated(ghl);
  try {
    ghl.state.tagAdd = false;
    const first = await captured(() => activatePlan(flow, id));
    ghl.state.writes = false; setClock(NOW + 11 * MIN); resetFieldCache();
    const second = await captured(() => activatePlan(flow, id));
    ghl.state.fields = []; ghl.state.writes = true; setClock(NOW + 22 * MIN); resetFieldCache();
    const third = await captured(() => requestWhatsapp(flow, id, "reminder_1d", { name: "Pay", to: SEED_PHONE, paymentUrl: `${ORIGIN}/player/payment` }, { recipient: "payer", payerPhone: SEED_PAYER_PHONE }));
    const lines = [...first.lines, ...second.lines, ...third.lines].join("\n");
    assert.ok(lines.length > 0, "something was logged");
    for (const secret of ["2025550100", "+1202", "accept-invite", "token=", "https://", "Pay awaiting"]) assert.ok(!lines.includes(secret), `no ${secret} in the logs`);
  } finally { resetFieldCache(); await proxy.dispose(); }
});
