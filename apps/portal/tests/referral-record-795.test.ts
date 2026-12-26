import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { referralPhone } from "../src/lib/referral";
import { POST as webhookRoute } from "../src/app/api/webhooks/ghl/referral-application/route";
import type { GhlConfig } from "../src/server/ghl";
import { resetFieldCache } from "../src/server/ghl";
import { runPlayerWorkflow } from "../src/server/player-workflow";
import { anonymisePlayer, exportPlayerData } from "../src/server/privacy";
import { REFERRAL_NOTICES_PER_HOUR, REFERRAL_SECRET_HEADER, referralApplicationWebhook } from "../src/server/referral-webhook";
import { referralLink } from "../src/server/referrals";
import { openPortalDb } from "./portal-db";

/*
 * Issue #795, the risk review of PR #800. #796 pays money on these rows, so a row says what the friend submitted and when, however late, often or out of order GHL's notice arrives.
 * Every application goes through the webhook. Local D1, a stub GHL with its form submissions, a fixed clock, made-up people.
 */
const NOW = Date.parse("2026-12-26T10:00:00Z"), MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR, OLD = "2026-01-01T00:00:00.000Z", BASE = "https://portal.test", FORM = "https://forms.example.test/widget/form/abc";
const SECRET = "test-referral-secret", LOCATION = "loc-1", FIELD = { id: "f-ref", name: "Referral Code", fieldKey: "contact.referral_code", dataType: "TEXT" };
const iso = (ms: number) => new Date(ms).toISOString();

type Submission = { id: string; contactId: string; createdAt: string; formId: string; name: string; email: string; others: Record<string, unknown> };
type Friend = { email?: string; phone?: string; addedAt?: number };
/** A portal with a stub GHL. `submit` is the friend sending the form (GHL then overwrites the contact's field); `deliver` is the workflow's notice, now or later. */
async function world() {
  const opened = await openPortalDb(), { database } = opened, contacts = new Map<string, Record<string, unknown>>(), submissions: Submission[] = [], calls: string[] = [];
  let clock = NOW;
  resetFieldCache();
  const fetchImpl = (async (input: unknown) => {
    const url = new URL(String(input)); calls.push(url.pathname);
    if (url.pathname.endsWith("/customFields")) return Response.json({ customFields: [FIELD] });
    if (url.pathname === "/forms/submissions") {
      const day = (name: string) => url.searchParams.get(name)!, q = url.searchParams.get("q");
      return Response.json({ submissions: submissions.filter(row => row.contactId === q && row.createdAt.slice(0, 10) >= day("startAt") && row.createdAt.slice(0, 10) <= day("endAt")).reverse(), meta: { total: submissions.length } });
    }
    const contact = contacts.get(decodeURIComponent(url.pathname.split("/").pop()!));
    return contact ? Response.json({ contact }) : Response.json({ message: "Contact not found" }, { status: 404 });
  }) as typeof fetch;
  const deps = { secret: SECRET, form: FORM, config: async (): Promise<GhlConfig> => ({ token: "t", locationId: LOCATION, contactType: "customer", fetchImpl, readOnly: true, once: true }), database: async () => database, now: () => clock };
  const submit = (contactId: string, code: string | null, at: number, friend: Friend = {}) => {
    const email = friend.email ?? `${contactId}@example.test`, phone = friend.phone ?? "";
    contacts.set(contactId, { id: contactId, locationId: LOCATION, email, phone, dateAdded: iso(friend.addedAt ?? (contacts.has(contactId) ? Date.parse(contacts.get(contactId)!.dateAdded as string) : at - 1000)), customFields: code ? [{ id: FIELD.id, value: code }] : [] });
    submissions.push({ id: `s${submissions.length}`, contactId, createdAt: iso(at), formId: "abc", name: "Friend", email, others: { ...(code ? { [FIELD.id]: code } : {}), phone, email } });
  };
  const request = (body: unknown) => new Request(`${BASE}/api/webhooks/ghl/referral-application`, { method: "POST", headers: { "content-type": "application/json", [REFERRAL_SECRET_HEADER]: SECRET }, body: JSON.stringify(body) });
  const current = (contactId: string) => (contacts.get(contactId)?.customFields as { value: string }[] | undefined)?.[0]?.value ?? "";
  const deliver = (contactId: string, at = clock) => { clock = at; return referralApplicationWebhook(request({ contact_id: contactId, referral_code: current(contactId) }), deps); };
  const reasons = async () => (await database.prepare("SELECT ghl_contact_id, code, applied_at, rejected_reason FROM referral_applications ORDER BY applied_at, rowid").all<{ ghl_contact_id: string; code: string; applied_at: string; rejected_reason: string | null }>()).results
    .map(row => [row.ghl_contact_id, row.code, row.applied_at, row.rejected_reason]);
  const card = (id: string) => referralLink({ database, baseUrl: BASE, today: "2026-12-26", now: iso(clock) }, { id });
  return { ...opened, contacts, submissions, calls, deps, submit, deliver, request, reasons, card };
}
type World = Awaited<ReturnType<typeof world>>;

async function player({ database }: World, id: string, { status = "active", code, phone = "", email = `${id}@example.test` }: { status?: string; code?: string; phone?: string; email?: string } = {}) {
  await database.batch([
    database.prepare("INSERT INTO account(id, name, email, emailVerified, role, status, password_reset_required, must_change_password, createdAt) VALUES (?, ?, ?, 1, 'player', 'active', 0, 0, ?)").bind(id, `${id} Player`, email, OLD),
    database.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_at, created_by) VALUES (?, ?, ?, 'test')").bind(id, `c-${id}`, OLD),
    contactRow(database, `c-${id}`, { status, email, phone }),
    ...(code ? [database.prepare("INSERT INTO referral_codes(account_id, code, created_at) VALUES (?, ?, ?)").bind(id, code, OLD)] : []),
  ]);
}
const contactRow = (database: D1Database, contactId: string, { status = "active", email = "", phone = "" }: { status?: string; email?: string; phone?: string } = {}) =>
  database.prepare("INSERT INTO player_contacts(contact_id, first_name, last_name, email, status, contact_json, contact_copied_at, added_by, created_at, updated_at) VALUES (?, 'P', 'Player', ?, ?, ?, ?, 'test', ?, ?)")
    .bind(contactId, email, status, JSON.stringify({ id: contactId, email, phone, dateOfBirth: "2000-01-01" }), OLD, OLD, OLD);
const registration = (database: D1Database, id: string, accountId: string | null, { contactId = null, email, at = OLD, answers = {} }: { contactId?: string | null; email: string; at?: string; answers?: object }) =>
  database.prepare("INSERT INTO onboarding_submissions (id, created_at, submitted_at, updated_at, player_email, answers_json, files_json, status, version, submitted_by_email, player_account_id, ghl_contact_id, flow_version) VALUES (?1, ?2, ?2, ?2, ?3, ?4, '[]', ?7, 1, 'seed', ?5, ?6, 1)")
    .bind(id, at, email, JSON.stringify(answers), accountId, contactId, contactId ? "approved" : "pending_review");
const setStatus = (database: D1Database, contactId: string, from: string, to: string, at: string, source: "portal" | "ghl") => database.batch([
  database.prepare("UPDATE player_contacts SET status = ? WHERE contact_id = ?").bind(to, contactId),
  source === "ghl" ? database.prepare("INSERT INTO player_status_events(id, contact_id, from_status, to_status, source, created_at) VALUES (?, ?, ?, ?, 'ghl', ?)").bind(crypto.randomUUID(), contactId, from, to, at)
    : database.prepare("INSERT INTO audit_events(id, actor_user_id, action, affected_user_id, metadata_json, created_at) VALUES (?, 'staff', ?, 'staff', ?, ?)").bind(crypto.randomUUID(), to === "paused" ? "player.pause" : "player.unpause", JSON.stringify({ contactId, from, to }), at.replace("T", " ").slice(0, 19)),
]);
const staff = (database: D1Database) => database.prepare("INSERT INTO account(id, name, email, emailVerified, role, status, password_reset_required, must_change_password) VALUES ('staff', 'Ada', 'ada@example.test', 1, 'admin', 'active', 0, 0)").run();
async function logs<T>(work: () => Promise<T>): Promise<{ value: T; lines: string[] }> {
  const lines: string[] = [], saved = { log: console.log, warn: console.warn, error: console.error }, keep = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); };
  Object.assign(console, { log: keep, warn: keep, error: keep });
  try { return { value: await work(), lines }; } finally { Object.assign(console, saved); }
}
const A = "aaaaaaaaaa", B = "bbbbbbbbbb";
const within = (work: (w: World) => Promise<void>) => async () => { const w = await world(); try { await work(w); } finally { resetFieldCache(); await w.proxy.dispose(); } };

test("finding 1: a second link on the same contact before the first notice arrives: the first link is credited, both are kept with their own submission time", within(async w => {
  await player(w, "a", { code: A }); await player(w, "b", { code: B });
  w.submit("f", A, NOW); w.submit("f", B, NOW + 5 * MINUTE);
  assert.equal((await w.deliver("f", NOW + 10 * MINUTE)).status, 200);
  assert.deepEqual(await w.reasons(), [["f", A, iso(NOW), null], ["f", B, iso(NOW + 5 * MINUTE), "earlier_link"]]);
  assert.equal((await w.deliver("f")).status, 200);
  assert.equal((await w.reasons()).length, 2, "the second notice adds nothing");
}));

test("finding 1: two contacts of one person, notices out of order: the link submitted first is credited", within(async w => {
  await player(w, "a", { code: A }); await player(w, "b", { code: B });
  w.submit("f1", A, NOW, { email: "one@example.test", phone: "+639170000001" }); w.submit("f2", B, NOW + MINUTE, { email: "two@example.test", phone: "+63 917 000 0001" });
  await w.deliver("f2", NOW + 2 * MINUTE); await w.deliver("f1", NOW + 3 * MINUTE);
  assert.deepEqual(await w.reasons(), [["f1", A, iso(NOW), null], ["f2", B, iso(NOW + MINUTE), "earlier_link"]]);
}));

test("finding 1: a code on the contact with no submission that carries it fails where the team sees it, and records nothing", within(async w => {
  await player(w, "a", { code: A });
  w.submit("f", A, NOW); w.submissions.length = 0;
  assert.equal((await w.deliver("f")).status, 503);
  w.submit("old", A, NOW - 60 * DAY);
  assert.equal((await w.deliver("old")).status, 503, "submitted before the resend limit");
  assert.deepEqual(await w.reasons(), []);
}));

for (const source of ["portal", "ghl"] as const) test(`finding 2 (${source} change): the referrer's status when the friend submitted decides, not the status when the notice arrives`, within(async w => {
  await staff(w.database); await player(w, "a", { code: A }); await player(w, "b", { code: B, status: "paused" });
  w.submit("while-active", A, NOW); w.submit("while-paused", B, NOW);
  await setStatus(w.database, "c-a", "active", "paused", iso(NOW + HOUR), source); await setStatus(w.database, "c-b", "paused", "active", iso(NOW + HOUR), source);
  w.submit("after-pause", A, NOW + 2 * HOUR); w.submit("after-return", B, NOW + 2 * HOUR);
  for (const id of ["while-active", "while-paused", "after-pause", "after-return"]) await w.deliver(id, NOW + 3 * HOUR);
  assert.deepEqual(new Map((await w.reasons()).map(row => [row[0], row[3]])), new Map([["while-active", null], ["while-paused", "referrer_not_eligible"], ["after-pause", "referrer_not_eligible"], ["after-return", null]]));
}));

test("finding 2: the history is what the real Pause action writes; an account disabled after the application still counts, one disabled before does not", within(async w => {
  const now = Date.now();
  await staff(w.database); for (const [id, code] of [["a", A], ["b", B], ["c", "cccccccccc"]] as const) await player(w, id, { code });
  w.submit("fa", A, now - HOUR); w.submit("fb", B, now - HOUR); w.submit("fc", "cccccccccc", now - HOUR);
  await runPlayerWorkflow(w.database, { id: "staff" }, "c-a", "pause", "Injured");
  const disable = (id: string, at: number) => w.database.batch([w.database.prepare("UPDATE account SET status = 'disabled' WHERE id = ?").bind(id),
    w.database.prepare("INSERT INTO audit_events(id, actor_user_id, action, affected_user_id, metadata_json, created_at) VALUES (?, 'staff', 'user.updated', ?, '{\"status\":\"disabled\"}', ?)").bind(`d-${id}`, id, iso(at).replace("T", " ").slice(0, 19))]);
  await disable("b", now - MINUTE); await disable("c", now - 2 * HOUR);
  for (const id of ["fa", "fb", "fc"]) await w.deliver(id, now);
  assert.deepEqual(new Map((await w.reasons()).map(row => [row[0], row[3]])), new Map([["fa", null], ["fb", null], ["fc", "referrer_not_eligible"]]));
}));

test("finding 2: a friend who became a player after submitting is not an existing player", within(async w => {
  await player(w, "a", { code: A });
  w.submit("f", A, NOW, { email: "friend@example.test" });
  await w.database.batch([registration(w.database, "reg", null, { contactId: "f", email: "friend@example.test", at: iso(NOW + HOUR) })]);
  await w.deliver("f", NOW + 2 * HOUR);
  assert.deepEqual((await w.reasons()).map(row => row[3]), [null]);
}));

test("finding 3: only the account's current contact makes a referrer: the newest registration's, else the login link, never an older registration's", within(async w => {
  await player(w, "a", { code: A }); await player(w, "b", { code: B });
  await w.database.batch([
    contactRow(w.database, "old-a", { email: "a@example.test" }), registration(w.database, "r1", "a", { contactId: "old-a", email: "a@example.test", at: "2026-02-01T00:00:00.000Z" }),
    contactRow(w.database, "new-a", { email: "a@example.test", status: "paused" }), registration(w.database, "r2", "a", { contactId: "new-a", email: "a@example.test", at: "2026-06-01T00:00:00.000Z" }),
    contactRow(w.database, "old-b", { email: "b@example.test" }), registration(w.database, "r3", "b", { contactId: "old-b", email: "b@example.test", at: "2026-02-01T00:00:00.000Z" }),
    registration(w.database, "r4", "b", { email: "b@example.test", at: "2026-06-01T00:00:00.000Z" }), w.database.prepare("UPDATE player_contacts SET status = 'paused' WHERE contact_id = 'c-b'"),
  ]);
  assert.equal(await w.card("a"), null, "the older Active contact shows no card"); assert.equal(await w.card("b"), null, "the login link decides, not the older registration");
  w.submit("fa", A, NOW); w.submit("fb", B, NOW); await w.deliver("fa"); await w.deliver("fb");
  assert.deepEqual((await w.reasons()).map(row => row[3]), ["referrer_not_eligible", "referrer_not_eligible"]);
  await w.database.prepare("UPDATE player_contacts SET status = 'completed' WHERE contact_id IN ('new-a', 'c-b')").run();
  assert.ok(await w.card("a")); assert.ok(await w.card("b"));
}));

test("finding 4: a lead is known by its age when the form was submitted: 20 minutes before is a lead, and a notice sent again 3 days later still counts", within(async w => {
  await player(w, "a", { code: A });
  w.submit("lead", A, NOW, { addedAt: NOW - 20 * MINUTE }); w.submit("late", A, NOW);
  await w.deliver("lead", NOW + 5000); await w.deliver("late", NOW + 3 * DAY);
  assert.deepEqual(await w.reasons(), [["lead", A, iso(NOW), "existing_lead"], ["late", A, iso(NOW), null]]);
}));

test("finding 5: one phone in any international spelling is one phone, in JS and in SQL", within(async w => {
  const same = ["+447700900123", "00447700900123", "+44 7700 900123", "+44 (7700) 900-123", "+44 (0)7700 900123", "0044 (0) 7700.900.123", "447700900123", "+44\u00a07700\u00a0900\u00a0123"];
  for (const phone of same) assert.equal(referralPhone(phone), "447700900123", phone);
  assert.equal(referralPhone("  "), null);
  await player(w, "a", { code: A, phone: "0044 (0) 7700 900123" });
  for (const [index, phone] of same.entries()) {
    await w.database.prepare("UPDATE player_contacts SET contact_json = json_set(contact_json, '$.phone', ?) WHERE contact_id = 'c-a'").bind(phone).run();
    w.submit(`own-${index}`, A, NOW + index, { phone: "+447700900123" }); await w.deliver(`own-${index}`);
  }
  assert.deepEqual(new Set((await w.reasons()).map(row => row[3])), new Set(["own_link"]));
  await player(w, "b", { code: B });
  await w.database.batch([registration(w.database, "reg", null, { email: "reg@example.test", answers: { phoneCountry: "gb", whatsappNational: "07700 900999" } })]);
  w.submit("registered", B, NOW, { phone: "0044 7700 900999" }); await w.deliver("registered");
  w.submit("x1", B, NOW + HOUR, { phone: "+44 7700 900555" }); w.submit("x2", A, NOW + 2 * HOUR, { phone: "00447700900555" });
  await w.deliver("x1", NOW + 3 * HOUR); await w.deliver("x2");
  const last = new Map((await w.reasons()).map(row => [row[0], row[3]]));
  assert.deepEqual([last.get("registered"), last.get("x1"), last.get("x2")], ["existing_player", null, "earlier_link"]);
}));

test("finding 6: two contacts with one email at the same moment: a first link that is not credited still blocks the second", within(async w => {
  await player(w, "a", { code: A, status: "paused" }); await player(w, "b", { code: B });
  const pairs = Array.from({ length: 6 }, (_, index) => index);
  for (const index of pairs) { w.submit(`p${index}-1`, A, NOW + index * MINUTE, { email: `pair${index}@example.test` }); w.submit(`p${index}-2`, B, NOW + index * MINUTE + 1000, { email: `pair${index}@example.test` }); }
  await Promise.all(pairs.flatMap(index => [w.deliver(`p${index}-1`, NOW + HOUR), w.deliver(`p${index}-2`, NOW + HOUR)]));
  assert.deepEqual((await w.reasons()).map(row => row[3]), pairs.flatMap(() => ["referrer_not_eligible", "earlier_link"]));
}));

/** The friend "f" is registered by a closer against the lead they applied as, with a corrected email; "sib" shares the family email and applied as another contact. */
async function family(w: World) {
  await player(w, "a", { code: A }); await staff(w.database);
  await w.database.prepare("INSERT INTO account(id, name, email, emailVerified, role, status, password_reset_required, must_change_password) VALUES ('f', 'Fred', 'corrected@example.test', 1, 'player', 'active', 0, 0)").run();
  w.submit("lead-f", A, NOW, { email: "typo@example.test", phone: "+639170000011" }); w.submit("other", A, NOW, { email: "corrected@example.test", phone: "+639170000022" });
  await w.deliver("lead-f"); await w.deliver("other");
  await w.database.batch([
    contactRow(w.database, "lead-f", { email: "typo@example.test" }), registration(w.database, "reg-f", "f", { contactId: "lead-f", email: "corrected@example.test", at: iso(NOW + HOUR) }),
    w.database.prepare("INSERT INTO payment_plans (submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, offer_expires_on, country, settlement_currency, payer_name, payer_email, payer_whatsapp, lead_contact_id, created_at, updated_at) VALUES ('reg-f', 'PUBCDE', 'FXP-T1', 'one_window', 'Winter 2027', 'full', 1, 1, 0, '2027-01-01', 'US', 'USD', 'P', 'p@example.test', '', 'lead-f', ?1, ?1)").bind(OLD),
  ]);
}
const exportedPhones = async (w: World, id: string) => ((await exportPlayerData(w.database, id, NOW))!.referralApplications as { phone: string }[]).map(row => row.phone);
async function anonymise(w: World, id: string) {
  await w.database.prepare("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES (?, ?, 'open', ?)").bind(`dr-${id}`, id, OLD).run();
  await anonymisePlayer({ database: w.database, files: w.files, now: () => NOW }, `dr-${id}`, { id: "staff" });
}
const phones = async ({ database }: World) => new Map((await database.prepare("SELECT ghl_contact_id, phone FROM referral_applications").all<{ ghl_contact_id: string; phone: string | null }>()).results.map(row => [row.ghl_contact_id, row.phone]));

test("finding 7: the export holds the application of the lead the closer picked, and not another applicant's with the same email", within(async w => {
  await family(w);
  assert.deepEqual(await exportedPhones(w, "f"), ["639170000011"]);
  await anonymise(w, "f");
  assert.deepEqual(await phones(w), new Map([["lead-f", null], ["other", "639170000022"]]));
}));

test("finding 8: anonymising one sibling leaves the application of the contact that is the other sibling's, also when it was picked as the lead", within(async w => {
  await family(w); await player(w, "sib", { email: "sib@example.test" });
  await w.database.prepare("UPDATE player_account_contacts SET contact_id = 'lead-f' WHERE account_id = 'sib'").run();
  assert.deepEqual(await exportedPhones(w, "f"), []);
  assert.deepEqual(await exportedPhones(w, "sib"), ["639170000011"]);
  await anonymise(w, "f");
  assert.deepEqual(await phones(w), new Map([["lead-f", "639170000011"], ["other", "639170000022"]]));
}));

test("finding 9: the documented statements find, copy and erase one applicant who has no account, and nobody else", within(async w => {
  await player(w, "a", { code: A });
  w.submit("f", A, NOW, { email: "gone@example.test", phone: "+639170000033" }); w.submit("g", A, NOW + 1, { phone: "+639170000044" }); await w.deliver("f"); await w.deliver("g");
  const document = readFileSync(new URL("../../../docs/1-operations-and-portal-specs/data-retention.md", import.meta.url), "utf8");
  const blocks = [...document.matchAll(/```sql\n([\s\S]*?)```/g)].map(match => match[1].trim().replace(/;$/, ""));
  assert.equal(blocks.length, 3);
  const fill = (sql: string, id = "") => sql.replaceAll("<EMAIL>", "Gone@Example.test ").replaceAll("<PHONE>", "639170000033").replaceAll("<ID>", id);
  const found = (await w.database.prepare(fill(blocks[0])).all<{ id: string }>()).results;
  assert.equal(found.length, 1);
  const copy = (await w.database.prepare(fill(blocks[1], found[0].id)).all()).results;
  assert.deepEqual(copy, [{ email: "gone@example.test", phone: "639170000033", ghl_contact_id: "f", applied_at: iso(NOW) }], "the copy names no referrer");
  await w.database.prepare(fill(blocks[2], found[0].id)).run();
  const left = JSON.stringify((await w.database.prepare("SELECT * FROM referral_applications").all()).results);
  assert.doesNotMatch(left, /gone@|639170000033|"f"/); assert.match(left, /639170000044/);
  assert.equal((await w.database.prepare(fill(blocks[0])).all()).results.length, 0);
}));

test("finding 10: a body over the limit is not read to its end, a repeated notice and a flood ask GHL nothing", within(async w => {
  await player(w, "a", { code: A });
  let pulled = 0;
  const body = new ReadableStream<Uint8Array>({ pull(controller) { pulled += 1; if (pulled > 200) controller.close(); else controller.enqueue(new Uint8Array(4096).fill(120)); } });
  const big = new Request(`${BASE}/api/webhooks/ghl/referral-application`, { method: "POST", headers: { [REFERRAL_SECRET_HEADER]: SECRET }, body, duplex: "half" } as RequestInit);
  assert.equal((await referralApplicationWebhook(big, w.deps)).status, 400);
  assert.ok(pulled < 20, `stopped early, after ${pulled} chunks`);
  w.submit("f", A, NOW); await w.deliver("f");
  const before = w.calls.length;
  assert.deepEqual(await (await w.deliver("f")).json(), { status: "recorded" });
  assert.equal(w.calls.length, before, "the repeated notice asked GHL nothing");
  await w.database.prepare("UPDATE auth_rate_limits SET attempts = ?").bind(REFERRAL_NOTICES_PER_HOUR).run();
  w.submit("g", A, NOW);
  assert.equal((await w.deliver("g")).status, 429);
  assert.equal(w.calls.length, before, "nor did the notice over the limit");
}));

test("finding 11: with the secret but no form address nothing is asked or recorded, in the handler and in the real route", within(async w => {
  await player(w, "a", { code: A }); w.submit("f", A, NOW);
  assert.equal((await referralApplicationWebhook(w.request({ contact_id: "f", referral_code: A }), { ...w.deps, form: "" })).status, 503);
  const key = Symbol.for("__cloudflare-context__"), global = globalThis as unknown as Record<symbol, unknown>, previous = global[key];
  const route = async (env: object) => { global[key] = { env: { APP_ENV: "production", DB: w.database, REFERRAL_WEBHOOK_SECRET: SECRET, ...env }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } }; try { return (await webhookRoute(w.request({}))).status; } finally { global[key] = previous; } };
  assert.equal(await route({}), 503); assert.equal(await route({ REFERRAL_FORM_URL: FORM }), 400, "with both settings the body is read");
  assert.deepEqual([w.calls, await w.reasons()], [[], []]);
}));

test("finding 12: no log line of a notice holds the contact ID, whatever GHL answers", within(async w => {
  await player(w, "a", { code: A });
  const { value, lines } = await logs(() => w.deliver("secretContact1"));
  assert.deepEqual(await value.json(), { status: "ignored" });
  const failing = (status: number) => ({ ...w.deps, config: async (): Promise<GhlConfig> => ({ token: "t", locationId: LOCATION, contactType: "customer", once: true, fetchImpl: (async (input: unknown) => String(input).includes("customFields") ? Response.json({ customFields: [FIELD] }) : new Response("{}", { status })) as typeof fetch }) });
  for (const status of [400, 401, 429, 500]) lines.push(...(await logs(() => referralApplicationWebhook(w.request({ contact_id: "secretContact1", referral_code: A }), failing(status)))).lines);
  assert.ok(lines.length >= 5); assert.ok(lines.every(line => !line.includes("secretContact1")), lines.join("\n"));
}));
