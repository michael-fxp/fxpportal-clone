import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { newReferralCode, provenAdult, referralCode, referralFormUrl, referralWhatsappUrl } from "../src/lib/referral";
import { ReferralCard } from "../src/components/referral-card";
import { playerAdminSlots } from "../src/components/player-admin-slots";
import { GET as shortLink } from "../src/app/r/[code]/route";
import { POST as webhookRoute } from "../src/app/api/webhooks/ghl/referral-application/route";
import type { GhlConfig } from "../src/server/ghl";
import { resetFieldCache } from "../src/server/ghl";
import { REFERRAL_SECRET_HEADER, referralApplicationWebhook } from "../src/server/referral-webhook";
import { LEAD_GRACE_MS, adminReferral, recordReferredApplication, referralLink, referralOfSubmission } from "../src/server/referrals";
import { anonymisePlayer, exportPlayerData } from "../src/server/privacy";
import { seedContactId, seedEmail, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";

/*
 * Issue #795: the personal referral link. Who gets it (status, age, guardian), the short link, the GHL notification (secret, read back, nothing while not set up), what is
 * attributed and what is kept with a reason, the referral behind a friend's registration, and who may see the referrer. Local D1, a stub GHL, a fixed clock, made-up people.
 */
Object.assign(globalThis, { React });
const NOW = Date.parse("2026-12-26T10:00:00Z"), AT = new Date(NOW).toISOString(), TODAY = "2026-12-26", BASE = "https://portal.test", FORM = "https://forms.example.test/widget/form/abc?notrack=true";
const SECRET = "test-referral-secret", LOCATION = "loc-1", FIELD = { id: "f-ref", name: "Referral Code", fieldKey: "contact.referral_code", dataType: "TEXT" };
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const error = console.error; console.error = () => undefined; try { return await work(); } finally { console.error = error; } };

type PlayerInput = { id: string; status: string; born?: string | null; phone?: string; email?: string };
async function addPlayer(database: D1Database, { id, status, born = "2000-01-01", phone = "", email = `${id}@example.test` }: PlayerInput) {
  await database.batch([
    database.prepare("INSERT INTO account(id, name, email, emailVerified, role, status, password_reset_required, must_change_password) VALUES (?, ?, ?, 1, 'player', 'active', 0, 0)").bind(id, `${id} Player`, email),
    database.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_at, created_by) VALUES (?, ?, ?, 'test')").bind(id, `c-${id}`, AT),
    database.prepare("INSERT INTO player_contacts(contact_id, first_name, last_name, email, status, contact_json, contact_copied_at, added_by, created_at, updated_at) VALUES (?, ?, 'Player', ?, ?, ?, ?, 'test', ?, ?)")
      .bind(`c-${id}`, id, email, status, JSON.stringify({ id: `c-${id}`, email, phone, ...(born ? { dateOfBirth: born } : {}) }), AT, AT, AT),
  ]);
}
async function addGuardian(database: D1Database, id: string, childId: string) {
  await database.batch([
    database.prepare("INSERT INTO account(id, name, email, emailVerified, role, status, password_reset_required, must_change_password) VALUES (?, ?, ?, 1, 'parent', 'active', 0, 0)").bind(id, id, `${id}@example.test`),
    database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES (?, ?)").bind(id, childId),
  ]);
}
const link = (database: D1Database, id: string, actorId = id) => referralLink({ database, baseUrl: BASE, today: TODAY, now: AT }, { id, actorId });
const codeOf = async (database: D1Database, id: string, actorId = id) => (await link(database, id, actorId))!.url.split("/r/")[1];
type Row = { code: string; referrer_account_id: string | null; ghl_contact_id: string; email: string | null; phone: string | null; applied_at: string; rejected_reason: string | null };
const rows = async (database: D1Database) => (await database.prepare("SELECT code, referrer_account_id, ghl_contact_id, email, phone, applied_at, rejected_reason FROM referral_applications ORDER BY rowid").all<Row>()).results;
const apply = (database: D1Database, code: string, contactId: string, friend: { email?: string; phone?: string; addedAt?: string } = {}, now = NOW) =>
  recordReferredApplication(database, { id: `${contactId}:${code}:${now}`, contactId, code, email: friend.email ?? `${contactId}@example.test`, phone: friend.phone ?? null, addedAt: friend.addedAt ?? new Date(now - 5000).toISOString(), submittedAt: new Date(now).toISOString(), appliedBefore: false });
const reasonOf = async (database: D1Database, contactId: string) => (await rows(database)).filter(row => row.ghl_contact_id === contactId).map(row => row.rejected_reason);

/** GHL's three reads, from the given contacts, each with one form submission at AT. Counts the calls, so "nothing was asked" can be shown. */
function stubGhl(contacts: Record<string, { customFields?: unknown; [key: string]: unknown }>, fields: unknown[] = [FIELD]) {
  const calls: string[] = [];
  const fetchImpl = (async (input: unknown) => {
    const url = new URL(String(input)), path = url.pathname; calls.push(path);
    if (path === "/forms/submissions") {
      const id = url.searchParams.get("q")!, contact = contacts[id], sent = contact.customFields as { id: string; value: string }[];
      return Response.json({ submissions: [{ id: `s-${id}`, formId: "abc", contactId: id, createdAt: AT, email: contact.email, others: { phone: contact.phone, ...Object.fromEntries(sent.map(field => [field.id, field.value])) } }] });
    }
    if (path.endsWith("/customFields")) return Response.json({ customFields: fields });
    const contact = contacts[decodeURIComponent(path.split("/").pop()!)];
    return contact ? Response.json({ contact }) : Response.json({ message: "Contact not found" }, { status: 400 });
  }) as typeof fetch;
  resetFieldCache();
  return { calls, config: async (): Promise<GhlConfig> => ({ token: "t", locationId: LOCATION, contactType: "customer", fetchImpl, readOnly: true, once: true }) };
}
const ghlContact = (id: string, code: string | null, more: Record<string, unknown> = {}) => ({ id, locationId: LOCATION, type: "lead", firstName: "Friend", email: `${id}@example.test`, phone: "+63 917 000 1111", dateAdded: new Date(NOW - 5000).toISOString(), customFields: code ? [{ id: FIELD.id, value: code }] : [], ...more });
const notice = (body: unknown, secret: string | null = SECRET) => new Request(`${BASE}/api/webhooks/ghl/referral-application`, { method: "POST", headers: { "content-type": "application/json", ...(secret === null ? {} : { [REFERRAL_SECRET_HEADER]: secret }) }, body: typeof body === "string" ? body : JSON.stringify(body) });

test("codes: random, 10 letters with no look-alikes; the form address keeps its own parameters; an unknown age is not an adult", () => {
  const codes = new Set(Array.from({ length: 500 }, newReferralCode));
  assert.equal(codes.size, 500);
  for (const code of codes) assert.match(code, /^[a-hjkmnp-z2-9]{10}$/);
  assert.equal(referralCode("  ABCDEFGHJK "), "abcdefghjk");
  for (const bad of ["", "abc", "abcdefghj0", "abcdefghjk2", "<script>xx", null, 5]) assert.equal(referralCode(bad), null);
  assert.equal(referralFormUrl(FORM, "abcdefghjk"), `${FORM}&referral_code=abcdefghjk`);
  assert.equal(referralFormUrl(FORM, null), FORM);
  assert.equal(provenAdult(["2008-12-26"], TODAY), true, "18 today");
  assert.equal(provenAdult(["2008-12-27"], TODAY), false, "18 tomorrow");
  assert.equal(provenAdult([null, undefined, ""], TODAY), false);
  assert.equal(provenAdult(["2000-01-01", "2010-01-01"], TODAY), false, "one record says under 18");
});

test("AC1 to AC4: Active and Completed adults get one lasting link; Onboarding and Paused get none; under 18 or no date of birth only the guardian; the link holds nothing personal", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    for (const status of ["active", "completed", "onboarding", "paused"]) await addPlayer(database, { id: `adult-${status}`, status });
    for (const status of ["active", "completed"]) {
      const first = await link(database, `adult-${status}`);
      assert.equal(first?.audience, "player");
      assert.match(first!.url, /^https:\/\/portal\.test\/r\/[a-z2-9]{10}$/);
      assert.deepEqual(await link(database, `adult-${status}`), first, "the same link every time");
    }
    for (const status of ["onboarding", "paused"]) assert.equal(await link(database, `adult-${status}`), null, status);

    await addPlayer(database, { id: "child", status: "active", born: "2011-05-05" });
    await addPlayer(database, { id: "alone", status: "completed", born: "2011-05-05" });
    await addPlayer(database, { id: "ageless", status: "active", born: null });
    await addGuardian(database, "mum", "child"); await addGuardian(database, "dad", "ageless"); await addGuardian(database, "aunt", "adult-active");
    for (const id of ["child", "alone", "ageless"]) assert.equal(await link(database, id), null, `${id} sees nothing`);
    assert.equal((await database.prepare("SELECT count(*) AS n FROM referral_codes WHERE account_id IN ('child','alone','ageless')").first<{ n: number }>())!.n, 0, "no code is even made");
    assert.equal((await link(database, "child", "mum"))?.audience, "guardian");
    assert.equal((await link(database, "ageless", "dad"))?.audience, "guardian");
    assert.equal((await link(database, "adult-active", "aunt"))?.audience, "adult_child");
    assert.equal(await link(database, "child"), null, "still nothing for the child after the guardian opened it");
    await addGuardian(database, "gran", "alone");
    assert.equal((await link(database, "alone", "gran"))?.audience, "guardian", "the guardian of a completed player under 18");
    assert.equal(await link(database, "alone"), null, "and the completed child still sees nothing");

    // A date of birth on the profile that says under 18, or the guardian mark, also counts.
    await database.batch([
      database.prepare("INSERT INTO player_profiles(id, user_id, date_of_birth, guardian_required) VALUES ('p1', 'adult-completed', '2000-01-01', 1)"),
    ]);
    assert.equal(await link(database, "adult-completed"), null, "marked as needing a guardian");
    await database.prepare("UPDATE account SET status = 'disabled' WHERE id = 'adult-active'").run();
    assert.equal(await link(database, "adult-active", "aunt"), null, "a disabled account");

    const url = `${BASE}/r/abcdefghjk`;
    const html = renderToStaticMarkup(createElement(ReferralCard, { link: { url, audience: "player" }, progress: null, playerName: "Sam Secret" }));
    assert.match(html, /Copy link/); assert.match(html, /Share on WhatsApp/);
    assert.ok(html.includes(`value="${url}"`) && html.includes(referralWhatsappUrl(url)));
    assert.ok(!html.includes("Secret"));
    assert.ok(decodeURIComponent(referralWhatsappUrl(url)).endsWith(url));
  } finally { await proxy.dispose(); }
});

/** `REFERRAL_FORM_URL` for the route, as the Worker's settings give it. */
async function withSettings<T>(env: Record<string, unknown>, work: () => Promise<T>) {
  const key = Symbol.for("__cloudflare-context__"), global = globalThis as unknown as Record<symbol, unknown>, previous = global[key];
  global[key] = { env, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  try { return await work(); } finally { global[key] = previous; }
}

test("AC4 and AC9: the short link forwards any code to the form, reads no database, and is a 404 while the form address is not set", async () => {
  const open = (code: string) => shortLink(new Request(`${BASE}/r/${code}`), { params: Promise.resolve({ code }) });
  await withSettings({ APP_ENV: "production", REFERRAL_FORM_URL: FORM, REFERRAL_WEBHOOK_SECRET: SECRET }, async () => {
    const response = await open("ABCDEFGHJK");
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), `${FORM}&referral_code=abcdefghjk`);
    assert.match(response.headers.get("cache-control")!, /no-store/);
    assert.equal((await open("not a code")).headers.get("location"), FORM, "a broken link still reaches the form");
  });
  await withSettings({ APP_ENV: "production" }, async () => assert.equal((await open("abcdefghjk")).status, 404));
  await withSettings({ APP_ENV: "production", REFERRAL_FORM_URL: FORM.replace("https", "http") }, async () => assert.equal((await open("abcdefghjk")).status, 404, "http is not accepted in production"));
});

test("AC5, AC6 and AC14: the notification needs the secret, is read back from GHL, and records code, referrer, email, phone and time; every other request records nothing", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await addPlayer(database, { id: "ref", status: "active" });
    const code = await codeOf(database, "ref");
    const ghl = stubGhl({ friend: ghlContact("friend", code.toUpperCase()), plain: ghlContact("plain", null), elsewhere: ghlContact("elsewhere", code, { locationId: "loc-2" }), nobody: ghlContact("nobody", code, { email: "", phone: "" }) });
    let sent = 0; // Each notice in its own 10-second window.
    const send = (request: Request, secret: string | undefined = SECRET) => referralApplicationWebhook(request, { secret, form: FORM, config: ghl.config, database: async () => database, now: () => NOW + 10_000 * sent++ });

    assert.equal((await send(notice({ contact_id: "friend" }), "")).status, 503, "not set up");
    assert.equal((await send(notice({ contact_id: "friend", referral_code: "" }, null))).status, 401);
    assert.equal((await send(notice({ contact_id: "friend", referral_code: "" }, "wrong"))).status, 401);
    assert.equal((await send(notice("{", "wrong"))).status, 401, "the secret is checked before the body");
    for (const body of ["{", "[]", {}, { contact_id: "" }, { contact_id: "../x" }, { contact_id: 5 }, { contact_id: "friend", pad: "x".repeat(20_000) }]) assert.equal((await send(notice(body))).status, 400);
    assert.deepEqual(ghl.calls, [], "GHL was not asked");
    assert.equal((await withSettings({ APP_ENV: "production", DB: database }, () => webhookRoute(notice({ contact_id: "friend" })))).status, 503, "the real route with no setting");
    assert.equal((await send(notice({ contact_id: "nobody" }))).status, 503, "a code with no email and no phone");
    for (const contactId of ["plain", "elsewhere", "missing"]) assert.deepEqual(await (await quietly(() => send(notice({ contact_id: contactId })))).json(), { status: "ignored" }, contactId);
    assert.deepEqual(await rows(database), []);

    // The body's own claims are not used.
    const response = await send(notice({ contact_id: "friend", email: "forged@example.test", phone: "+1" }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "recorded" }, "nothing about the referrer in the answer");
    const recorded = { code, referrer_account_id: "ref", ghl_contact_id: "friend", email: "friend@example.test", phone: "639170001111", applied_at: AT, rejected_reason: null };
    assert.deepEqual(await rows(database), [recorded]);
    assert.equal((await send(notice({ contact_id: "friend" }))).status, 200);
    assert.deepEqual(await rows(database), [recorded], "GHL sent it twice: still one row, same time");

    const noField = stubGhl({ friend: ghlContact("friend", code) }, []);
    assert.equal((await referralApplicationWebhook(notice({ contact_id: "friend" }), { secret: SECRET, form: FORM, config: noField.config, database: async () => database, now: () => NOW })).status, 503, "the hidden field is missing in GHL");
    const down = async (): Promise<GhlConfig> => ({ token: "t", locationId: LOCATION, contactType: "customer", once: true, fetchImpl: (async () => new Response("", { status: 500 })) as typeof fetch });
    resetFieldCache();
    assert.equal((await quietly(() => referralApplicationWebhook(notice({ contact_id: "friend" }), { secret: SECRET, form: FORM, config: down, database: async () => database, now: () => NOW }))).status, 502);
    resetFieldCache();
  } finally { await proxy.dispose(); }
});

test("AC8: the first link of an email or phone wins; an own link, an existing player or lead is kept with its reason", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await addPlayer(database, { id: "ref", status: "active", phone: "+63 917 222 3333", born: "2011-01-01" }); await addGuardian(database, "mum", "ref");
    await addPlayer(database, { id: "ref2", status: "completed" });
    await addPlayer(database, { id: "member", status: "paused", phone: "+44 (7700) 900-123" });
    const code = await codeOf(database, "ref", "mum"), code2 = await codeOf(database, "ref2");

    await apply(database, code, "f1", { email: "One@Example.test ", phone: "+63 917 111 0001" });
    await apply(database, code2, "f1", { email: "one@example.test" });
    await apply(database, code2, "f1b", { email: "ONE@example.test" });
    await apply(database, code2, "f1c", { email: "other@example.test", phone: "+639171110001" });
    assert.deepEqual((await rows(database)).map(row => [row.ghl_contact_id, row.referrer_account_id, row.rejected_reason]),
      [["f1", "ref", null], ["f1", "ref2", "earlier_link"], ["f1b", "ref2", "earlier_link"], ["f1c", "ref2", "earlier_link"]]);

    await apply(database, code, "c-ref", { email: "new@example.test" });
    await apply(database, code, "own-email", { email: "ref@example.test" });
    await apply(database, code, "own-phone", { phone: "+639172223333" });
    await apply(database, code, "own-guardian", { email: "mum@example.test" });
    for (const id of ["c-ref", "own-email", "own-phone", "own-guardian"]) assert.deepEqual(await reasonOf(database, id), ["own_link"], id);

    await apply(database, code, "player-email", { email: "member@example.test" });
    await apply(database, code, "player-phone", { phone: "+447700900123" });
    await run(database, seedSettingsSql(AT));
    await run(database, seedPlayerSql("proof_uploaded", { passwordHash: "hash", now: AT, offerExpiresOn: "2026-12-31" }));
    await apply(database, code, "registered-email", { email: seedEmail("proof_uploaded").toUpperCase() });
    await apply(database, code, "registered-phone", { phone: "+1 202 555 0100" });
    for (const id of ["player-email", "player-phone", "registered-email", "registered-phone"]) assert.deepEqual(await reasonOf(database, id), ["existing_player"], id);

    await apply(database, code, "old-lead", { addedAt: new Date(NOW - LEAD_GRACE_MS - 1).toISOString() });
    assert.deepEqual(await reasonOf(database, "old-lead"), ["existing_lead"]);

    await apply(database, "zzzzzzzzzz", "typo");
    assert.deepEqual(await reasonOf(database, "typo"), ["unknown_code"]);
    await apply(database, code, "typo");
    assert.deepEqual(await reasonOf(database, "typo"), ["unknown_code", null], "a code nobody has is not a used link");
  } finally { await proxy.dispose(); }
});

test("AC8: two links of the same person at the same moment: one is attributed", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const ids = ["a", "b", "c", "d"];
    for (const id of ids) await addPlayer(database, { id, status: "active" });
    const codes = await Promise.all(ids.map(id => codeOf(database, id)));
    await Promise.all(codes.map((code, index) => apply(database, code, index < 2 ? "twin" : `twin-${index}`, { email: "twin@example.test", phone: "+639175550000" })));
    const reasons = (await rows(database)).map(row => row.rejected_reason);
    assert.equal(reasons.length, 4);
    assert.deepEqual([reasons.filter(reason => reason === null).length, reasons.filter(reason => reason === "earlier_link").length], [1, 3]);
  } finally { await proxy.dispose(); }
});

test("AC9: only an application made while the referrer was Active or Completed counts, and a later status change does not move it", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await addPlayer(database, { id: "ref", status: "active" });
    const code = await codeOf(database, "ref"), status = (value: string) => database.prepare("UPDATE player_contacts SET status = ? WHERE contact_id = 'c-ref'").bind(value).run();
    await apply(database, code, "while-active");
    await status("paused");
    await apply(database, code, "while-paused");
    assert.equal(await link(database, "ref"), null, "no link while paused");
    await status("completed");
    await apply(database, code, "while-completed");
    assert.equal(await codeOf(database, "ref"), code, "the old link is the link again");
    await status("onboarding");
    assert.deepEqual((await rows(database)).map(row => [row.ghl_contact_id, row.rejected_reason]), [["while-active", null], ["while-paused", "referrer_not_eligible"], ["while-completed", null]]);
  } finally { await proxy.dispose(); }
});

const FRIEND: SeedState = "funds_received";
test("AC10: a friend's referral is found from their registration, plan and payment, by contact, by the picked lead or by email", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await addPlayer(database, { id: "ref", status: "active" }); await addPlayer(database, { id: "ref2", status: "active" });
    const code = await codeOf(database, "ref"), code2 = await codeOf(database, "ref2"), submission = seedSubmissionId(FRIEND);
    await apply(database, code, seedContactId(FRIEND), { email: "first-email@example.test" });
    await apply(database, code, "lead-contact", { email: "second-email@example.test" });
    await apply(database, code2, "same-email", { email: seedEmail(FRIEND) });
    await run(database, seedSettingsSql(AT));
    await run(database, seedPlayerSql(FRIEND, { passwordHash: "hash", now: AT, offerExpiresOn: "2026-12-31" }));
    await run(database, seedPlayerSql("proof_uploaded", { passwordHash: "hash", now: AT, offerExpiresOn: "2026-12-31" }));

    const paid = await database.prepare("SELECT submission_id FROM plan_payments WHERE submission_id = ? AND checked_at IS NOT NULL LIMIT 1").bind(submission).first<{ submission_id: string }>();
    assert.ok(paid, "the friend has a confirmed payment");
    const email = (value: string) => database.prepare("UPDATE onboarding_submissions SET player_email = ? WHERE id = ?").bind(value, submission).run();
    await email("corrected@example.test");
    assert.equal((await referralOfSubmission(database, paid.submission_id))?.referrerAccountId, "ref", "by the contact");
    assert.equal((await referralOfSubmission(database, submission))?.appliedAt, AT);
    await database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = NULL WHERE id = ?").bind(submission).run();
    await database.prepare("UPDATE payment_plans SET lead_contact_id = 'lead-contact' WHERE submission_id = ?").bind(submission).run();
    assert.equal((await referralOfSubmission(database, submission))?.referrerAccountId, "ref", "by the lead the closer picked");
    await email(seedEmail(FRIEND));
    assert.equal((await referralOfSubmission(database, submission))?.referrerAccountId, "ref2", "the email comes before the contact");
    assert.equal(await referralOfSubmission(database, seedSubmissionId("proof_uploaded")), null, "nobody referred this one");
  } finally { await proxy.dispose(); }
});

test("AC11: the referrer shows to admins only, and the friend's export does not name them; Anonymise clears the friend's email and phone", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await addPlayer(database, { id: "Rhea", status: "active" });
    const code = await codeOf(database, "Rhea"), id = `seed-pay-${FRIEND}`;
    await apply(database, code, seedContactId(FRIEND), { email: seedEmail(FRIEND), phone: "+639170009999" });
    await run(database, seedSettingsSql(AT));
    await run(database, seedPlayerSql(FRIEND, { passwordHash: "hash", now: AT, offerExpiresOn: "2026-12-31" }));

    const referral = await adminReferral(database, seedContactId(FRIEND));
    assert.deepEqual(referral, { referrer: "Rhea Player", referrerContactId: "c-Rhea", referrerAccountId: "Rhea", appliedAt: AT, emailMatches: true });
    assert.equal(await adminReferral(database, "c-Rhea"), null);
    const slots = (role: string, hubs: string[] = []) => playerAdminSlots({ user: { role, hubs }, contactId: "x", playerName: "Friend", today: TODAY, stage: null, market: null, requests: null, shortlist: null, checkins: null, windows: [], managed: null, referral }).slots;
    assert.match(renderToStaticMarkup(createElement("div", null, slots("admin").referral)), /Referred by.*Rhea Player/);
    for (const [role, hubs] of [["closer", []], ["staff", ["recruitment", "creatives"]], ["player", []]] as const) assert.equal(slots(role, [...hubs]).referral, undefined, role);

    const exported = await exportPlayerData(database, id, NOW);
    assert.deepEqual(exported?.referralApplications, [{ email: seedEmail(FRIEND), phone: "639170009999", appliedAt: AT }]);
    assert.ok(!JSON.stringify(exported).includes("Rhea") && !JSON.stringify(exported).includes(code));

    await database.prepare("INSERT INTO account(id, name, email, emailVerified, role, status, password_reset_required, must_change_password) VALUES ('admin-1', 'Ada', 'ada@example.test', 1, 'admin', 'active', 0, 0)").run();
    await database.prepare("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES ('dr', ?, 'open', ?)").bind(id, AT).run();
    await anonymisePlayer({ database, files, now: () => NOW }, "dr", { id: "admin-1" });
    assert.deepEqual((await rows(database)).map(row => [row.email, row.phone, row.referrer_account_id, row.applied_at]), [[null, null, "Rhea", AT]]);
    assert.equal((await referralOfSubmission(database, seedSubmissionId(FRIEND)))?.referrerAccountId, "Rhea", "the referral still follows the payment");
  } finally { await proxy.dispose(); }
});
