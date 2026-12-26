import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { referralPhone, samePhone } from "../src/lib/referral";
import { POST as webhookRoute } from "../src/app/api/webhooks/ghl/referral-application/route";
import type { GhlConfig } from "../src/server/ghl";
import { resetFieldCache } from "../src/server/ghl";
import { runPlayerWorkflow } from "../src/server/player-workflow";
import { anonymisePlayer, exportPlayerData } from "../src/server/privacy";
import { REFERRAL_SECRET_HEADER, referralApplicationWebhook } from "../src/server/referral-webhook";
import { GET as shortLink } from "../src/app/r/[code]/route";
import { referralLink, referralOfSubmission } from "../src/server/referrals";
import { openPortalDb } from "./portal-db";

/*
 * Issue #795, the risk reviews of PR #800. #796 pays money on these rows, so a row is one form submission: what the friend submitted and when, however late or often GHL's notice
 * arrives, never changed once written. Every application goes through the webhook. Local D1, a stub GHL with its form submissions, a fixed clock, made-up people.
 */
const NOW = Date.parse("2026-12-26T10:00:00Z"), MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR, OLD = "2026-01-01T00:00:00.000Z", BASE = "https://portal.test", FORM = "https://forms.example.test/widget/form/abc";
const SECRET = "test-referral-secret", LOCATION = "loc-1", FIELD = { id: "f-ref", name: "Referral Code", fieldKey: "contact.referral_code", dataType: "TEXT" };
const iso = (ms: number) => new Date(ms).toISOString();

type Submission = { id: string; contactId: string; createdAt: string; formId: string; name: string; email: unknown; others: Record<string, unknown> };
type Friend = { email?: string; phone?: string; addedAt?: number };
/** A portal with a stub GHL. `submit` is the friend sending the form (GHL then overwrites the contact's field); `deliver` is the workflow's notice, now or later. */
async function world() {
  const opened = await openPortalDb(), { database } = opened, contacts = new Map<string, Record<string, unknown>>(), submissions: Submission[] = [], calls: string[] = [], hidden = new Set<string>();
  let clock = NOW, slot = 0;
  resetFieldCache();
  const fetchImpl = (async (input: unknown) => {
    const url = new URL(String(input)); calls.push(url.pathname);
    if (url.pathname.endsWith("/customFields")) return Response.json({ customFields: [FIELD] });
    if (url.pathname === "/forms/submissions") {
      const day = (name: string) => url.searchParams.get(name)!, q = url.searchParams.get("q");
      const formId = url.searchParams.get("formId"), page = Number(url.searchParams.get("page") ?? 1), limit = Number(url.searchParams.get("limit") ?? 20);
      const all = submissions.filter(row => !hidden.has(row.id) && row.contactId === q && (!formId || row.formId === formId) && row.createdAt.slice(0, 10) >= day("startAt") && row.createdAt.slice(0, 10) <= day("endAt")).reverse();
      return Response.json({ submissions: all.slice((page - 1) * limit, page * limit), meta: { total: all.length, currentPage: page, nextPage: page * limit < all.length ? page + 1 : null, prevPage: page > 1 ? page - 1 : null } });
    }
    const contact = contacts.get(decodeURIComponent(url.pathname.split("/").pop()!));
    return contact ? Response.json({ contact }) : Response.json({ message: "Contact not found" }, { status: 404 });
  }) as typeof fetch;
  const deps = { secret: SECRET, form: FORM, config: async (): Promise<GhlConfig> => ({ token: "t", locationId: LOCATION, contactType: "customer", fetchImpl, readOnly: true, once: true }), database: async () => database, now: () => clock };
  const submit = (contactId: string, code: string | null, at: number, friend: Friend = {}): Submission => {
    const email = friend.email ?? `${contactId}@example.test`, phone = friend.phone ?? "";
    contacts.set(contactId, { id: contactId, locationId: LOCATION, email, phone, dateAdded: iso(friend.addedAt ?? (contacts.has(contactId) ? Date.parse(contacts.get(contactId)!.dateAdded as string) : at - 1000)), customFields: code ? [{ id: FIELD.id, value: code }] : [] });
    const submission = { id: `s${submissions.length}`, contactId, createdAt: iso(at), formId: "abc", name: "Friend", email, others: { ...(code ? { [FIELD.id]: code } : {}), phone, email } };
    submissions.push(submission);
    return submission;
  };
  const request = (body: unknown) => new Request(`${BASE}/api/webhooks/ghl/referral-application`, { method: "POST", headers: { "content-type": "application/json", [REFERRAL_SECRET_HEADER]: SECRET }, body: JSON.stringify(body) });
  const current = (contactId: string) => (contacts.get(contactId)?.customFields as { value: string }[] | undefined)?.[0]?.value ?? "";
  /** Each delivery is in its own 10-second window, so only the test of the limit meets it. */
  const deliver = (contactId: string, at = clock) => { clock = at; slot += 1; const now = at + slot * 10_000; return referralApplicationWebhook(request({ contact_id: contactId, referral_code: current(contactId) }), { ...deps, now: () => now }); };
  const reasons = async () => (await database.prepare("SELECT ghl_contact_id, code, applied_at, rejected_reason FROM referral_applications ORDER BY applied_at, rowid").all<{ ghl_contact_id: string; code: string; applied_at: string; rejected_reason: string | null }>()).results
    .map(row => [row.ghl_contact_id, row.code, row.applied_at, row.rejected_reason]);
  const card = (id: string) => referralLink({ database, baseUrl: BASE, today: "2026-12-26", now: iso(clock) }, { id });
  return { ...opened, contacts, submissions, hidden, calls, deps, submit, deliver, request, reasons, card };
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
const quiet = async <T>(work: () => Promise<T>) => (await logs(work)).value;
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

test("credit never moves: an earlier link that arrives later is kept as earlier_link, and the payment still finds the credited one (AC10)", within(async w => {
  await player(w, "a", { code: A }); await player(w, "b", { code: B });
  w.submit("f1", A, NOW, { email: "one@example.test", phone: "+639170000001" }); w.submit("f2", B, NOW + MINUTE, { email: "two@example.test", phone: "+63 917 000 0001" });
  await w.deliver("f2", NOW + 2 * MINUTE);
  await w.database.batch([registration(w.database, "reg", null, { contactId: "f2", email: "two@example.test", at: iso(NOW + HOUR) })]);
  const before = await w.reasons();
  await w.deliver("f1", NOW + 2 * HOUR);
  assert.deepEqual(before, [["f2", B, iso(NOW + MINUTE), null]]);
  assert.deepEqual(await w.reasons(), [["f1", A, iso(NOW), "earlier_link"], ...before]);
  assert.equal((await referralOfSubmission(w.database, "reg"))?.referrerAccountId, "b");
}));

test("an application that nobody is credited for does not beat one that was submitted before it", within(async w => {
  await player(w, "a", { code: A }); await player(w, "b", { code: B, status: "paused" });
  w.submit("f1", A, NOW, { email: "same@example.test" }); w.submit("f2", B, NOW + MINUTE, { email: "same@example.test" });
  await w.deliver("f2", NOW + HOUR); await w.deliver("f1", NOW + HOUR);
  assert.deepEqual((await w.reasons()).map(row => row[3]), [null, "referrer_not_eligible"]);
}));

test("one row for each submission, never changed: the same link twice, a repeated notice, and a submission GHL shows late", within(async w => {
  await player(w, "a", { code: A }); await player(w, "b", { code: B });
  w.submit("f", A, NOW); w.submit("f", A, NOW + MINUTE); const third = w.submit("f", B, NOW + 2 * MINUTE);
  w.hidden.add("s0");
  await w.deliver("f", NOW + HOUR); const first = await w.reasons();
  assert.deepEqual(first, [["f", A, iso(NOW + MINUTE), null], ["f", B, third.createdAt, "earlier_link"]]);
  w.hidden.clear(); await w.deliver("f", NOW + 2 * HOUR); await w.deliver("f", NOW + 3 * HOUR);
  assert.deepEqual(await w.reasons(), [["f", A, iso(NOW), "earlier_link"], ...first], "the late one is read and kept; nothing written before it changed");
}));

test("GHL's pages are read to the end, and past the cap nothing is recorded", within(async w => {
  await player(w, "a", { code: A }); await player(w, "b", { code: B });
  w.submit("f", A, NOW); for (let index = 1; index <= 250; index++) w.submit("f", null, NOW + index * 1000);
  w.submit("f", B, NOW + HOUR); await w.deliver("f", NOW + 2 * HOUR);
  assert.deepEqual((await w.reasons()).map(row => [row[1], row[3]]), [[A, null], [B, "earlier_link"]]);
  w.submit("g", A, NOW); for (let index = 1; index <= 1200; index++) w.submit("g", null, NOW + index * 1000);
  assert.equal((await quiet(() => w.deliver("g"))).status, 503);
  assert.equal((await w.reasons()).filter(row => row[0] === "g").length, 0);
}));

test("only the live form counts: a submission of the team's copy of the form is not an application", within(async w => {
  await player(w, "a", { code: A }); await player(w, "b", { code: B });
  w.submit("f", A, NOW).formId = "copy"; w.submit("f", B, NOW + MINUTE); await w.deliver("f", NOW + HOUR);
  assert.deepEqual((await w.reasons()).map(row => [row[1], row[3]]), [[B, null]]);
}));

const identity = async ({ database }: World, contactId: string) => (await database.prepare("SELECT email, phone FROM referral_applications WHERE ghl_contact_id = ? ORDER BY applied_at").bind(contactId).all()).results;
test("the email and phone are the submitted ones, whatever the contact says now", within(async w => {
  await player(w, "a", { code: A });
  w.submit("national", A, NOW, { phone: "0917 000 0002" }); Object.assign(w.contacts.get("national")!, { phone: "+639170000002", email: "changed@example.test" });
  w.submit("no-email", A, NOW, { phone: "+639170000003" }).email = undefined; Object.assign(w.submissions.at(-1)!.others, { email: undefined });
  for (const id of ["national", "no-email"]) await w.deliver(id, NOW + HOUR);
  assert.deepEqual(await identity(w, "national"), [{ email: "national@example.test", phone: "9170000002" }]);
  assert.deepEqual(await identity(w, "no-email"), [{ email: null, phone: "639170000003" }]);
}));

test("third review 3: a phone typed without its country is the same phone, for an earlier link, the referrer and a player; under 8 digits only an equal one is", within(async w => {
  assert.deepEqual([samePhone("9170000001", "639170000001"), samePhone("639170000001", "9170000001"), samePhone("0000001", "639170000001"), samePhone("5550101", "5550101"), samePhone("9170000001", "639170000002")], [true, true, false, true, false]);
  await player(w, "a", { code: A, phone: "+639170000009" }); await player(w, "b", { code: B });
  await w.database.batch([contactRow(w.database, "c-old", { phone: "0917 000 0008" })]);
  w.submit("n1", A, NOW, { phone: "0917 000 0001" }); w.submit("n2", B, NOW + MINUTE, { phone: "+639170000001" });
  w.submit("i1", A, NOW, { phone: "+639170000005" }); w.submit("i2", B, NOW + MINUTE, { phone: "0917 000 0005" });
  w.submit("s1", A, NOW, { phone: "555 0101" }); w.submit("s2", B, NOW + MINUTE, { phone: "+1 202 555 0101" });
  w.submit("own", A, NOW, { phone: "0917 000 0009" }); w.submit("known", B, NOW, { phone: "+63 917 000 0008" });
  for (const id of ["n1", "n2", "i1", "i2", "s1", "s2", "own", "known"]) await w.deliver(id, NOW + HOUR);
  assert.deepEqual(new Map((await w.reasons()).map(row => [row[0], row[3]])), new Map([["n1", null], ["n2", "earlier_link"], ["i1", null], ["i2", "earlier_link"], ["s1", null], ["s2", null], ["own", "own_link"], ["known", "existing_player"]]));
}));

test("third review 4: a friend who sent the form without a link first is an existing lead; a form sent without a link afterwards changes nothing", within(async w => {
  await player(w, "a", { code: A });
  w.submit("direct", null, NOW); w.submit("direct", A, NOW + MINUTE); w.submit("linked", A, NOW); w.submit("linked", null, NOW + MINUTE);
  await w.deliver("direct", NOW + HOUR); await w.deliver("linked", NOW + HOUR);
  assert.deepEqual(new Map((await w.reasons()).map(row => [row[0], row[3]])), new Map([["direct", "existing_lead"], ["linked", null]]));
}));

test("third review 5: on a shared contact the registration's own email decides; by the contact alone the referral says the email does not match; an own application that did not win gives none", within(async w => {
  await player(w, "a", { code: A }); await player(w, "b", { code: B });
  w.submit("shared", A, NOW, { email: "first@example.test" }); w.submit("shared", B, NOW + MINUTE, { email: "second@example.test" }); w.submit("elsewhere", B, NOW, { email: "third@example.test" });
  await w.deliver("shared", NOW + HOUR); await w.deliver("elsewhere", NOW + HOUR);
  const register = (id: string, email: string) => registration(w.database, id, null, { contactId: "shared", email, at: iso(NOW + HOUR) });
  await w.database.batch([register("r1", "First@example.test"), register("r2", "second@example.test"), register("r3", "third@example.test"), register("r4", "unknown@example.test")]);
  const found = async (id: string) => { const referral = await referralOfSubmission(w.database, id); return referral && [referral.referrerAccountId, referral.emailMatches]; };
  assert.deepEqual([await found("r1"), await found("r2"), await found("r3"), await found("r4")], [["a", true], null, ["b", true], ["a", false]]);
}));

test("a value of the wrong type in one submission does not stop the others, and the notice fails where the team sees it", within(async w => {
  await player(w, "a", { code: A }); await player(w, "b", { code: B });
  const broken = w.submit("f", A, NOW); broken.email = { bad: true }; Object.assign(broken.others, { email: 5, phone: 5 });
  w.submit("f", B, NOW + MINUTE);
  assert.equal((await w.deliver("f", NOW + HOUR)).status, 503);
  assert.deepEqual((await w.reasons()).map(row => row[1]), [B]);
}));

test("a contact with no readable creation date is not called an old lead: 503, and the next notice records it", within(async w => {
  await player(w, "a", { code: A }); w.submit("f", A, NOW);
  for (const dateAdded of [undefined, "soon"]) { w.contacts.get("f")!.dateAdded = dateAdded; assert.equal((await w.deliver("f")).status, 503); }
  assert.deepEqual(await w.reasons(), []);
  w.contacts.get("f")!.dateAdded = iso(NOW - 1000); await w.deliver("f");
  assert.deepEqual((await w.reasons()).map(row => row[3]), [null]);
}));

test("the 30 days are counted from the submission's time, not its day", within(async w => {
  await player(w, "a", { code: A }); const at = Date.parse("2026-12-01T00:01:00Z"); w.submit("f", A, at);
  const send = (now: number) => referralApplicationWebhook(w.request({ contact_id: "f", referral_code: A }), { ...w.deps, now: () => now });
  assert.equal((await send(at + 30 * DAY + MINUTE)).status, 503); assert.deepEqual(await w.reasons(), []);
  assert.equal((await send(at + 30 * DAY - MINUTE)).status, 200); assert.equal((await w.reasons()).length, 1);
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

test("finding 2: a change in the same second as the submission counts as after it, and changes in one second have a fixed order: staff, then GHL", within(async w => {
  const second = Date.parse("2026-12-26T10:00:00Z");
  await staff(w.database); await player(w, "a", { code: A }); await player(w, "b", { code: B }); await player(w, "c", { code: "cccccccccc", status: "paused" });
  w.submit("fa", A, second + 100); await setStatus(w.database, "c-a", "active", "paused", iso(second + 900), "portal");
  w.submit("fb", B, second); await setStatus(w.database, "c-b", "paused", "active", iso(second + 5100), "ghl"); await setStatus(w.database, "c-b", "active", "paused", iso(second + 5900), "portal");
  w.submit("fc", "cccccccccc", second + 900); await setStatus(w.database, "c-c", "paused", "active", iso(second + 100), "ghl");
  for (const id of ["fa", "fb", "fc"]) await w.deliver(id, second + HOUR);
  assert.deepEqual(new Map((await w.reasons()).map(row => [row[0], row[3]])), new Map([["fa", null], ["fb", null], ["fc", "referrer_not_eligible"]]));
}));

test("finding 2: an account disabled when the friend submitted and enabled again before the notice does not count; one never changed does", within(async w => {
  await staff(w.database); await player(w, "a", { code: A }); await player(w, "b", { code: B });
  const audit = (status: string, at: number) => w.database.prepare("INSERT INTO audit_events(id, actor_user_id, action, affected_user_id, metadata_json, created_at) VALUES (?, 'staff', 'user.updated', 'a', ?, ?)").bind(crypto.randomUUID(), JSON.stringify({ status }), iso(at).replace("T", " ").slice(0, 19)).run();
  await audit("disabled", NOW - HOUR); await audit("active", NOW + HOUR);
  w.submit("during", A, NOW); w.submit("after", A, NOW + 2 * HOUR); w.submit("before", A, NOW - 2 * HOUR); w.submit("fb", B, NOW);
  for (const id of ["during", "after", "before", "fb"]) await w.deliver(id, NOW + 3 * HOUR);
  assert.deepEqual(new Map((await w.reasons()).map(row => [row[0], row[3]])), new Map([["during", "referrer_not_eligible"], ["after", null], ["before", null], ["fb", null]]));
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

test("finding 5: one phone in any spelling is one phone, on contacts, registrations and applications", within(async w => {
  const same = ["+447700900123", "00447700900123", "+44 7700 900123", "+44 (7700) 900-123", "+44 (0)7700 900123", "0044 (0) 7700.900.123", "447700900123", "+44\u00a07700\u202f900\u2009123", "+44\u20117700\u2011900123"];
  for (const phone of same) assert.equal(referralPhone(phone), "447700900123", phone);
  assert.equal(referralPhone("  "), null);
  await player(w, "a", { code: A, phone: "0044 (0) 7700 900123" });
  for (const [index, phone] of same.entries()) {
    await w.database.prepare("UPDATE player_contacts SET contact_json = json_set(contact_json, '$.phone', ?) WHERE contact_id = 'c-a'").bind(phone).run();
    w.submit(`own-${index}`, A, NOW + index, { phone: "+447700900123" }); await w.deliver(`own-${index}`);
  }
  assert.deepEqual(new Set((await w.reasons()).map(row => row[3])), new Set(["own_link"]));
  await player(w, "b", { code: B });
  await w.database.batch([registration(w.database, "reg", null, { email: "reg@example.test", answers: { phoneCountry: "gb", whatsappNational: "07700\u202f900999" } })]);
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
  // Either notice may be written first. The first link's row blocks the second; a second link that was credited before it keeps the credit.
  const reasons = (await w.reasons()).map(row => row[3]);
  for (const index of pairs) assert.ok([["referrer_not_eligible", "earlier_link"], ["earlier_link", null]].some(([first, second]) => reasons[index * 2] === first && reasons[index * 2 + 1] === second), JSON.stringify(reasons));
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
async function anonymise(w: World, id: string, at = NOW) {
  await w.database.prepare("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES (?, ?, 'open', ?)").bind(`dr-${id}`, id, OLD).run();
  await anonymisePlayer({ database: w.database, files: w.files, now: () => at }, `dr-${id}`, { id: "staff" });
}
const phones = async ({ database }: World) => new Map((await database.prepare("SELECT ghl_contact_id, phone FROM referral_applications").all<{ ghl_contact_id: string; phone: string | null }>()).results.map(row => [row.ghl_contact_id, row.phone]));

test("finding 7: the export holds the application of the lead the closer picked, and not another player's with the same email", within(async w => {
  await family(w);
  await w.database.batch([registration(w.database, "reg-other", "a", { contactId: "other", email: "corrected@example.test", at: iso(NOW + HOUR) })]);
  assert.deepEqual(await exportedPhones(w, "f"), ["639170000011"]);
  await anonymise(w, "f");
  assert.deepEqual(await phones(w), new Map([["lead-f", null], ["other", "639170000022"]]));
}));

test("finding 8: anonymising one sibling leaves the application of the contact that is the other sibling's, also when it was picked as the lead", within(async w => {
  await family(w); await player(w, "sib", { email: "typo@example.test" });
  await w.database.prepare("UPDATE player_account_contacts SET contact_id = 'lead-f' WHERE account_id = 'sib'").run();
  assert.deepEqual(await exportedPhones(w, "f"), ["639170000022"]);
  assert.deepEqual(await exportedPhones(w, "sib"), ["639170000011"]);
  await anonymise(w, "f");
  assert.deepEqual(await phones(w), new Map([["lead-f", "639170000011"], ["other", null]]));
}));

test("siblings on one GHL contact: each application belongs to the player whose email it has; an application with no email goes with the contact", within(async w => {
  await player(w, "a", { code: A }); await player(w, "b", { code: B }); await staff(w.database); await player(w, "sib1");
  w.submit("c-sib1", A, NOW, { email: "sib1@example.test", phone: "+639170000011" }); w.submit("c-sib1", B, NOW + MINUTE, { email: "sib2@example.test", phone: "+639170000022" });
  await w.deliver("c-sib1", NOW + HOUR);
  assert.deepEqual(await exportedPhones(w, "sib1"), ["639170000011"]);
  await anonymise(w, "sib1");
  assert.deepEqual(await identity(w, "c-sib1"), [{ email: null, phone: null }, { email: "sib2@example.test", phone: "639170000022" }]);
}));

test("third review 6: an application with the player's own email is theirs on whatever contact it is, also one that belongs to a sibling", within(async w => {
  await player(w, "a", { code: A }); await staff(w.database); await player(w, "owner"); await player(w, "sib2");
  w.submit("c-owner", A, NOW, { email: "sib2@example.test", phone: "+639170000022" }); await w.deliver("c-owner", NOW + HOUR);
  await w.database.batch([registration(w.database, "reg-sib2", "sib2", { contactId: "c-owner", email: "sib2@example.test", at: iso(NOW + HOUR) })]);
  assert.deepEqual([await exportedPhones(w, "sib2"), await exportedPhones(w, "owner")], [["639170000022"], []]);
  await anonymise(w, "sib2");
  assert.deepEqual(await identity(w, "c-owner"), [{ email: null, phone: null }]);
}));

test("third review 7: an application sent before the anonymisation arrives after it without email or phone, also on a contact shared with, or since registered by, another player", within(async w => {
  await player(w, "a", { code: A }); await staff(w.database); await player(w, "owner"); await player(w, "gone"); await player(w, "gone2");
  await w.database.batch([registration(w.database, "reg-gone", "gone", { contactId: "c-owner", email: "gone@example.test" })]);
  w.submit("c-owner", A, NOW, { email: "gone@example.test", phone: "+639170000022" }); w.submit("c-gone2", A, NOW, { email: "gone2@example.test", phone: "+639170000033" });
  await anonymise(w, "gone", NOW + HOUR); await anonymise(w, "gone2", NOW + HOUR);
  await w.database.batch([registration(w.database, "reg-new", "owner", { contactId: "c-gone2", email: "owner@example.test", at: iso(NOW + 2 * HOUR) })]);
  w.submit("c-owner", A, NOW + 2 * HOUR, { email: "owner2@example.test", phone: "+639170000044" });
  await w.deliver("c-owner", NOW + 3 * HOUR); await w.deliver("c-gone2", NOW + 3 * HOUR);
  assert.deepEqual(await identity(w, "c-owner"), [{ email: null, phone: null }, { email: "owner2@example.test", phone: "639170000044" }], "a later application on the shared contact is somebody's new one");
  assert.deepEqual(await identity(w, "c-gone2"), [{ email: null, phone: null }]);
}));

test("an application of an anonymised player that arrives later is stored without email or phone; a sibling's kept contact is not", within(async w => {
  await family(w); await player(w, "sib", { email: "sib@example.test" });
  await w.database.batch([registration(w.database, "old", "f", { contactId: "c-sib", email: "corrected@example.test", at: "2026-02-01T00:00:00.000Z" }), contactRow(w.database, "own-f", { email: "corrected@example.test" }),
    w.database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = 'own-f' WHERE id = 'reg-f'")]);
  w.submit("own-f", A, NOW + 5 * MINUTE, { email: "corrected@example.test", phone: "+639170000033" }); w.submit("c-sib", A, NOW + 100 * MINUTE, { email: "sib@example.test", phone: "+639170000044" });
  await anonymise(w, "f", NOW + 90 * MINUTE); await w.deliver("own-f", NOW + 2 * HOUR); await w.deliver("c-sib", NOW + 2 * HOUR);
  assert.deepEqual(await identity(w, "own-f"), [{ email: null, phone: null }]);
  assert.deepEqual(await identity(w, "c-sib"), [{ email: "sib@example.test", phone: "639170000044" }]);
}));

test("finding 9: the documented statements list everybody on the contact, copy and erase one applicant, and reach the database as they are in the file", within(async w => {
  await player(w, "a", { code: A }); await player(w, "b", { code: B });
  const gone = "o'x$HOME`id`@example.test";
  w.submit("f", A, NOW, { email: gone, phone: "+639170000033" }); w.submit("f", B, NOW + 1, { email: "sibling@example.test", phone: "+639170000033" }); w.submit("g", A, NOW + 1, { phone: "+639170000044" }); w.submit("h", A, NOW + 2, { phone: "0917 000 0033" });
  await w.deliver("f"); await w.deliver("g"); await w.deliver("h");
  const document = readFileSync(new URL("../../../docs/1-operations-and-portal-specs/data-retention.md", import.meta.url), "utf8");
  const blocks = [...document.matchAll(/```sql\n([\s\S]*?)```/g)].map(match => match[1].trim()), command = /`(pnpm exec wrangler d1 execute portal-db-production --remote --command .*)`/.exec(document)![1];
  assert.equal(blocks.length, 3);
  // The documented command with `printf` for Wrangler: what the shell hands over.
  const folder = mkdtempSync(join(tmpdir(), "e795-"));
  const run = async (sql: string, id = "") => {
    writeFileSync(join(folder, "applicant.sql"), sql.replaceAll("<EMAIL>", () => gone.replaceAll("'", "''").toUpperCase().replace("$HOME`ID`", "$HOME`id`")).replaceAll("<PHONE>", "639170000033").replaceAll("<ID>", id));
    const sent = execFileSync("sh", ["-c", command.replace("pnpm exec wrangler d1 execute portal-db-production --remote --command", "printf %s")], { cwd: folder, encoding: "utf8" });
    return (await w.database.prepare(sent.trim().replace(/;$/, "")).all<{ id: string; email: string | null }>()).results;
  };
  const listed = await run(blocks[0]);
  assert.deepEqual(new Set(listed.map(row => row.email)), new Set([gone.toLowerCase(), "sibling@example.test", "h@example.test"]), "the sibling on the same contact shows, so nobody deletes that contact; so does the phone typed without its country");
  const id = listed.find(row => row.email === gone.toLowerCase())!.id;
  assert.deepEqual(await run(blocks[1], id), [{ email: gone.toLowerCase(), phone: "639170000033", ghl_contact_id: "f", applied_at: iso(NOW) }], "the copy names no referrer");
  await run(blocks[2], id); await w.deliver("f");
  const rows = (await w.database.prepare("SELECT email, phone, ghl_contact_id FROM referral_applications ORDER BY applied_at, rowid").all()).results;
  assert.deepEqual(rows, [{ email: null, phone: null, ghl_contact_id: `erased-${id}` }, { email: "sibling@example.test", phone: "639170000033", ghl_contact_id: "f" }, { email: "g@example.test", phone: "639170000044", ghl_contact_id: "g" }, { email: "h@example.test", phone: "9170000033", ghl_contact_id: "h" }], "a notice sent again does not bring the person back");
}));

test("finding 10: a body over the limit is not read to its end; the 6th notice in 10 seconds asks GHL nothing; GHL's own limit is passed on", within(async w => {
  await player(w, "a", { code: A });
  let pulled = 0;
  const body = new ReadableStream<Uint8Array>({ pull(controller) { pulled += 1; if (pulled > 200) controller.close(); else controller.enqueue(new Uint8Array(4096).fill(120)); } });
  const big = new Request(`${BASE}/api/webhooks/ghl/referral-application`, { method: "POST", headers: { [REFERRAL_SECRET_HEADER]: SECRET }, body, duplex: "half" } as RequestInit);
  assert.equal((await referralApplicationWebhook(big, w.deps)).status, 400);
  assert.ok(pulled < 20, `stopped early, after ${pulled} chunks`);
  const send = (id: string, now: number) => referralApplicationWebhook(w.request({ contact_id: id, referral_code: "" }), { ...w.deps, now: () => now });
  for (let index = 0; index < 51; index++) w.submit(`n${index}`, A, NOW);
  const answers = await Promise.all(Array.from({ length: 51 }, (_, index) => send(`n${index}`, NOW)));
  assert.deepEqual([answers.filter(answer => answer.status === 200).length, answers.filter(answer => answer.status === 429).length], [5, 46]);
  assert.ok(w.calls.length <= 15, `${w.calls.length} requests to GHL`); assert.ok(Number(answers.find(answer => answer.status === 429)!.headers.get("retry-after")) >= 10);
  assert.equal((await send("n50", NOW + 10_000)).status, 200, "the next window");
  const limited = await quiet(() => referralApplicationWebhook(w.request({ contact_id: "n1", referral_code: "" }), { ...w.deps, now: () => NOW + 20_000, config: async () => ({ token: "t", locationId: LOCATION, contactType: "customer", once: true, fetchImpl: (async () => new Response("{}", { status: 429 })) as typeof fetch }) }));
  assert.equal(limited.status, 429); assert.ok(limited.headers.get("retry-after")); assert.match(await limited.text(), /rate limit/i);
}));

test("the short link: with the form address and no secret it forwards without the code; an address that is not a GHL form is no form", async () => {
  const open = async (env: object) => { const key = Symbol.for("__cloudflare-context__"), global = globalThis as unknown as Record<symbol, unknown>, previous = global[key]; global[key] = { env: { APP_ENV: "production", ...env }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
    try { const response = await shortLink(new Request(`${BASE}/r/${A}`), { params: Promise.resolve({ code: A }) }); return [response.status, response.headers.get("location")]; } finally { global[key] = previous; } };
  assert.deepEqual(await open({ REFERRAL_FORM_URL: FORM, REFERRAL_WEBHOOK_SECRET: SECRET }), [302, `${FORM}?referral_code=${A}`]);
  assert.deepEqual(await open({ REFERRAL_FORM_URL: FORM }), [302, FORM]);
  assert.deepEqual(await open({ REFERRAL_WEBHOOK_SECRET: SECRET }), [404, null]);
  assert.deepEqual(await open({ REFERRAL_FORM_URL: "https://www.example.test/apply", REFERRAL_WEBHOOK_SECRET: SECRET }), [404, null]);
});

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
