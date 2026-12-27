import assert from "node:assert/strict";
import test from "node:test";
import { handleOnboarding } from "../src/server/onboarding";
import type { OnboardingActor } from "../src/server/onboarding";
import { activatePlan, setOfferExpiry } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { runPaymentJobs } from "../src/server/payment-flow-jobs";
import { handleCaseStudyChoices, handlePlayingLevelLookup } from "../src/server/onboarding-contacts";
import type { GhlConfig } from "../src/server/ghl";
import { namedLetterSubject, playerLetterSubject } from "../src/lib/payment-flow-mail";
import { PLAYING_LEVEL_FIELD_ID } from "../src/lib/intake-fields";
import type { LetterSnapshot, LetterValues } from "../src/lib/letter-fields";
import type { Mail } from "../src/lib/approval-notice";
import { applyMigrationFile, openPortalDb } from "./portal-db";
import { seedPlayerSql, seedSettingsSql } from "../src/server/payment-flow-seed";
import { LETTER_SETUP, validAnswers, seedTestPriceList } from "./onboarding-fixtures";

/*
 * Issue #152 end to end on a local D1: the setup saves the letter fields and the chosen story, the letter goes out with the Worker's PDF from the snapshot, copies wait for the
 * player letter and read the frozen snapshot, an expired offer holds the letter until it is extended, and the two setup lookups (playing level, case studies).
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z");
const CLOSER: OnboardingActor = { id: "closer-1", email: "closer@example.test", role: "closer", status: "active", mustChangePassword: false, name: "Cara Closer" };
const setup = (patch: Record<string, string> = {}) => ({
  package: "two_window", windows: "Summer 2027", paymentOption: "full", priceRowId: "pr-test-two", splitFirst: "", splitSecond: "", splitDueDate: "", offerExpiresOn: "2026-11-30", country: "GB",
  payerName: "Pat Parent", payerEmail: "parent@example.test", payerPhoneCountry: "us", payerWhatsappNational: "202 555 0148", ...LETTER_SETUP,
  // Issue #173: the offer ends at 23:59 in the player's country (GB: Europe/London), whatever time or zone a browser sends.
  route: "north_america_to_oceania", caseStudy: "story-robert", offerExpiresTime: "18:00", offerZone: "Asia/Tokyo", ...patch,
});
async function onboard(deps: Parameters<typeof handleOnboarding>[1], email: string, setupPatch: Record<string, string> = {}) {
  const form = new FormData();
  form.set("answers", JSON.stringify(validAnswers({ playerEmail: email, firstName: "Daniel", program: "" })));
  form.set("setup", JSON.stringify(setup(setupPatch)));
  const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
  return handleOnboarding(new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } }), deps);
}
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };

async function world(options: { failMail?: (mail: Mail) => boolean } = {}) {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [], rendered: LetterValues[] = [];
  await seedTestPriceList(database);
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)").run();
  await database.prepare("INSERT INTO case_studies(id, route_key, package, name, text, url, is_default, created_at, updated_at) VALUES ('story-robert','north_america_to_oceania','two_window','Robert','Canada to the top division in New Zealand.','https://stories.example/robert',0,'x','x'), ('story-other','uk_to_europe','two_window','Ola','UK to Norway.','https://stories.example/ola',0,'x','x')").run();
  // Issue #178: the letter's How to pay reads the offer currency's bank details from the settings (fake details).
  await database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES ('bank:EUR', ?, 'x', 'test')")
    .bind(JSON.stringify({ accountName: "Example Payee Ltd", bankName: "Example Bank", accountNumber: "XX00 TEST 0000", routing: "TESTXX00", address: "" })).run();
  let clock = NOW;
  const flow: FlowDeps = {
    database, files: opened.files, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "Asia/Manila", now: () => clock,
    mailer: async mail => { if (options.failMail?.(mail)) throw new Error("mail down"); sent.push(mail); },
    letterPdf: async values => { rendered.push(values); return new TextEncoder().encode(`%PDF-1.7 worker ${values.heldUntil}`); },
  };
  const deps = { database, session: async () => CLOSER, newFlow: true, flowDeps: async () => flow, zone: "Asia/Manila", now: () => clock };
  return { ...opened, sent, rendered, flow, deps, setClock: (ms: number) => { clock = ms; } };
}

test("setup saves the letter fields, the UTC deadline with its zone and the chosen story; a story outside the allowed choices is refused", async () => {
  const w = await world();
  try {
    const refused = await quietly(() => onboard(w.deps, "ana@example.test", { caseStudy: "story-other" }));
    assert.equal(refused.status, 400); assert.ok(((await refused.json()) as { fields: Record<string, string> }).fields.caseStudy);
    const badRoute = await quietly(() => onboard(w.deps, "ana@example.test", { route: "nowhere", caseStudy: "none" }));
    assert.equal(badRoute.status, 400, "the route is checked even with no story");
    const blank = await quietly(() => onboard(w.deps, "ana@example.test", { pathway: "   " }));
    assert.ok(((await blank.json()) as { fields: Record<string, string> }).fields.pathway, "a blank pathway override is rejected");
    const saved = await quietly(() => onboard(w.deps, "ana@example.test"));
    assert.equal(saved.status, 200, await saved.clone().text());
    const { id } = await saved.json() as { id: string };
    const row = await w.database.prepare("SELECT * FROM payment_plans WHERE submission_id = ?").bind(id).first<Record<string, unknown>>();
    assert.equal(row?.offer_deadline_at, "2026-11-30T23:59:00.000Z"); assert.equal(row?.offer_zone, "Europe/London"); assert.equal(row?.offer_expires_time, "23:59");
    assert.deepEqual([row?.case_study_choice, row?.case_study_name, row?.case_study_url, row?.case_study_match], ["story-robert", "Robert", "https://stories.example/robert", 1]);
    assert.equal(row?.letter_goal, "Move abroad for the first time"); assert.equal(row?.playing_level_detail, null); assert.equal(row?.first_move, null);
    assert.deepEqual([row?.target_country, row?.target_level, row?.goal_key, row?.eu_home, row?.expiry_preset], [null, "Nordics", "first_abroad", "no", "custom"]);
    assert.equal(row?.vat_state, "none", "the closer answered No and the offer's country is outside the EU");
    // A later library edit does not change the plan's copy.
    await w.database.prepare("UPDATE case_studies SET name = 'Changed' WHERE id = 'story-robert'").run();
    assert.equal((await w.database.prepare("SELECT case_study_name FROM payment_plans WHERE submission_id = ?").bind(id).first<{ case_study_name: string }>())?.case_study_name, "Robert");
    // The letter: the Worker's PDF from the snapshot, the issue date saved, the deadline in "your time" for the player and with the zone name for the payer's copy.
    assert.deepEqual(w.sent.map(mail => mail.subject), [playerLetterSubject("Daniel"), namedLetterSubject("Daniel")]);
    // Issue #225: the letter is the same for every reader (section 8 names the day), so it is drawn once and the payer's copy attaches the stored PDF.
    assert.deepEqual(w.rendered.map(values => values.heldUntil), ["30/11/2026, 23:59 your time"]);
    assert.equal(w.sent[1].attachments![0].content, w.sent[0].attachments![0].content, "the copy carries the stored letter");
    assert.equal(w.rendered[0].headlineName, "Daniel"); assert.equal(w.rendered[0].pay?.bank.bankName, "Example Bank"); assert.equal(w.rendered[0].caseStudy?.sameRoute, true);
    assert.equal(Buffer.from(w.sent[0].attachments![0].content, "base64").toString().startsWith("%PDF-1.7 worker"), true);
    // Issue #177: the email summary shows the deadline as a date only (DD/MM/YYYY); the exact time and zone stay in the attached letter. Issue #595 (R3 5.1): the link line says "until 30/11/2026, 23:59 your time".
    assert.match(w.sent[1].text, /Place held until: 30\/11\/2026/); assert.doesNotMatch(w.sent[0].text, /Place held until: .*23:59/);
    assert.match(w.sent[0].text, /This link works until 30\/11\/2026, 23:59 your time\./);
    const stored = await w.database.prepare("SELECT letter_issued_on, letter_snapshot_json FROM payment_plans WHERE submission_id = ?").bind(id).first<{ letter_issued_on: string; letter_snapshot_json: string }>();
    assert.equal(stored?.letter_issued_on, "2026-11-18");
    assert.equal((JSON.parse(stored!.letter_snapshot_json) as LetterSnapshot).deadlineAt, "2026-11-30T23:59:00.000Z");
  } finally { await w.proxy.dispose(); }
});

test("order and freeze: the payer's copy waits for the player letter, then renders from the frozen snapshot even after an extension", async () => {
  let playerDown = true;
  const w = await world({ failMail: mail => playerDown && mail.subject === playerLetterSubject("Daniel") });
  try {
    const saved = await quietly(() => onboard(w.deps, "bo@example.test"));
    const { id } = await saved.json() as { id: string };
    assert.deepEqual(w.sent.map(mail => mail.subject), [], "the player letter failed, so no copy went out");
    playerDown = false;
    assert.equal(await quietly(() => activatePlan(w.flow, id)), "activated");
    assert.deepEqual(w.sent.map(mail => mail.subject), [playerLetterSubject("Daniel"), namedLetterSubject("Daniel")]);
    const frozen = (await w.database.prepare("SELECT letter_snapshot_json FROM payment_plans WHERE submission_id = ?").bind(id).first<{ letter_snapshot_json: string }>())!.letter_snapshot_json;
    // An extension after the letter changes live data, never the snapshot.
    const extended = await setOfferExpiry(new Request(`${ORIGIN}/api/approvals/${id}/expiry`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify({ offerExpiresOn: "2026-12-05", offerExpiresTime: "12:00", offerZone: "Europe/London" }) }),
      w.flow, { id: "closer-1", role: "closer", status: "active" }, id);
    assert.equal(extended.status, 200, await extended.clone().text());
    assert.equal((await w.database.prepare("SELECT offer_deadline_at FROM payment_plans WHERE submission_id = ?").bind(id).first<{ offer_deadline_at: string }>())?.offer_deadline_at, "2026-12-05T12:00:00.000Z");
    assert.equal((await w.database.prepare("SELECT letter_snapshot_json FROM payment_plans WHERE submission_id = ?").bind(id).first<{ letter_snapshot_json: string }>())!.letter_snapshot_json, frozen);
    const notice = await w.database.prepare("SELECT body FROM notifications WHERE kind = 'payment_offer'").first<{ body: string }>();
    // Issue #447 (R2 section 4): the zone label and DD/MM/YYYY, never the IANA name.
    assert.equal(notice?.body, "Your offer is now open until 05/12/2026, 12:00 London time.");
  } finally { await w.proxy.dispose(); }
});

test("held letter: an offer that expired before the player letter went out is not sent and uses no retry; an extension releases it with a rebuilt snapshot", async () => {
  let down = true;
  const w = await world({ failMail: () => down });
  try {
    const saved = await quietly(() => onboard(w.deps, "cy@example.test", { offerExpiresOn: "2026-11-19" }));
    const { id } = await saved.json() as { id: string };
    down = false;
    w.setClock(Date.parse("2026-11-20T00:00:00Z"));
    await quietly(() => runPaymentJobs(w.flow));
    const attempts = await w.database.prepare("SELECT activation_attempts, activated_at FROM payment_plans WHERE submission_id = ?").bind(id).first<{ activation_attempts: number; activated_at: string | null }>();
    assert.equal(attempts?.activation_attempts, 0, "held plans are not picked and use no retry"); assert.equal(attempts?.activated_at, null);
    assert.equal(await quietly(() => activatePlan(w.flow, id)), "failed", "the send claim rechecks the deadline");
    assert.deepEqual(w.sent.filter(mail => mail.subject.includes("Acceptance Letter")), []);
    const extended = await setOfferExpiry(new Request(`${ORIGIN}/api/approvals/${id}/expiry`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify({ offerExpiresOn: "2026-11-25" }) }),
      w.flow, { id: "closer-1", role: "closer", status: "active" }, id);
    assert.equal(extended.status, 200, await extended.clone().text());
    assert.equal(await quietly(() => activatePlan(w.flow, id)), "activated");
    assert.equal(w.rendered.at(-1)?.heldUntil, "25/11/2026, 23:59 your time", "the retry carries the new deadline (drawn again: the stored PDF was of the old snapshot)");
  } finally { await w.proxy.dispose(); }
});

test("a timed offer: reminders and the closer flag use the exact time and zone; a same-day time edit opens a new expiry reminder", async () => {
  const w = await world();
  try {
    const saved = await quietly(() => onboard(w.deps, "di@example.test", { offerExpiresOn: "2026-11-25" }));
    const { id } = await saved.json() as { id: string };
    w.sent.length = 0;
    w.setClock(Date.parse("2026-11-25T01:00:00Z"));
    await quietly(() => runPaymentJobs(w.flow));
    const expiry = w.sent.find(mail => mail.subject.startsWith("Your FUTXPERFORM offer ends"));
    assert.ok(expiry, "inside the last 24 hours of the deadline");
    assert.match(expiry!.text, /held until 25\/11\/2026\./, "emails show the date only (issue #173), DD/MM/YYYY (issue #361)");
    const keys = (await w.database.prepare("SELECT key FROM scheduled_sends WHERE key LIKE 'reminder:expiry:%' OR key LIKE 'flag:closer:%'").all<{ key: string }>()).results.map(row => row.key);
    assert.ok(keys.includes(`reminder:expiry:${id}:${Date.parse("2026-11-25T23:59:00Z") / 1000}`), keys.join());
    await w.database.prepare("UPDATE payment_plans SET offer_expires_time = '18:30', offer_deadline_at = '2026-11-25T18:30:00.000Z' WHERE submission_id = ?").bind(id).run();
    w.sent.length = 0;
    await quietly(() => runPaymentJobs(w.flow));
    assert.ok(w.sent.some(mail => mail.subject.startsWith("Your FUTXPERFORM offer ends")), "a new deadline opens a new expiry reminder");
  } finally { await w.proxy.dispose(); }
});

test("a date-only plan from before #152: an old date key and the new epoch key for the same deadline are one reminder", async () => {
  const w = await world();
  try {
    const saved = await quietly(() => onboard(w.deps, "ed@example.test", { offerExpiresOn: "2026-11-25" }));
    const { id } = await saved.json() as { id: string };
    await w.database.prepare("UPDATE payment_plans SET offer_deadline_at = NULL, offer_expires_time = NULL, offer_zone = NULL WHERE submission_id = ?").bind(id).run();
    await w.database.prepare("INSERT INTO scheduled_sends(key, sent_at, completed_at) VALUES (?, 'x', 'x'), (?, 'x', 'x')").bind(`reminder:expiry:${id}:2026-11-25`, `flag:closer:${id}:2026-11-25`).run();
    w.sent.length = 0;
    w.setClock(Date.parse("2026-11-25T03:00:00Z"));
    await quietly(() => runPaymentJobs(w.flow));
    assert.ok(!w.sent.some(mail => mail.subject.startsWith("Your FUTXPERFORM offer ends")), "the date key already fired");
    assert.equal((await w.database.prepare("SELECT COUNT(*) AS n FROM scheduled_sends WHERE key = ?").bind(`reminder:expiry:${id}:${Date.parse("2026-11-25T16:00:00Z") / 1000}`).first<{ n: number }>())?.n, 0);
  } finally { await w.proxy.dispose(); }
});

/* ---------- The setup lookups ---------- */

const get = (path: string) => new Request(`${ORIGIN}${path}`, { headers: { host: "portal.test", "sec-fetch-site": "same-origin" } });
function ghl(contacts: { id: string; email: string; level?: string }[], fail = false): GhlConfig {
  const fetchImpl = (async (input: string) => {
    const url = new URL(String(input));
    if (fail) return new Response("no", { status: 403 });
    if (url.pathname.endsWith("/contacts/search")) return Response.json({ contacts: contacts.map(item => ({ id: item.id, email: item.email, type: "customer" })), total: contacts.length });
    if (url.pathname.includes("/customFields")) return Response.json({ customFields: [] });
    const found = contacts.find(item => url.pathname.endsWith(`/contacts/${item.id}`));
    return found ? Response.json({ contact: { id: found.id, email: found.email, type: "customer", customFields: found.level ? [{ id: PLAYING_LEVEL_FIELD_ID, value: found.level }] : [] } }) : new Response("missing", { status: 404 });
  }) as unknown as typeof fetch;
  return { token: "t", locationId: "loc", contactType: "customer", fetchImpl };
}

test("row 7 lookup: one exact match answers its Application Playing Level only; none, several or a GHL error answer blank; the usual checks apply", async () => {
  const { proxy, database } = await openPortalDb();
  await seedTestPriceList(database);
  try {
    const deps = (config: GhlConfig, actor: OnboardingActor | null = CLOSER) => ({ database, session: async () => actor, ghl: async () => config, now: () => NOW });
    const level = async (config: GhlConfig, email = "ana@example.test", actor?: OnboardingActor | null) => {
      const response = await quietly(() => handlePlayingLevelLookup(get(`/api/onboarding/playing-level?email=${encodeURIComponent(email)}`), deps(config, actor === undefined ? CLOSER : actor)));
      return { status: response.status, body: await response.json() as Record<string, unknown> };
    };
    assert.deepEqual(await level(ghl([{ id: "c1", email: "ana@example.test", level: "Semi Pro lower" }])), { status: 200, body: { level: "Semi Pro lower" } });
    assert.deepEqual((await level(ghl([{ id: "c1", email: "ana@example.test", level: "A" }, { id: "c2", email: "ana@example.test", level: "B" }]))).body, { level: "" });
    assert.deepEqual((await level(ghl([]))).body, { level: "" });
    assert.deepEqual((await level(ghl([], true))).body, { level: "" });
    assert.equal((await level(ghl([]), "not-an-email")).status, 400);
    assert.equal((await level(ghl([]), "ana@example.test", null)).status, 401);
    assert.equal((await level(ghl([]), "ana@example.test", { ...CLOSER, mustChangePassword: true })).status, 403);
    assert.equal((await level(ghl([]), "ana@example.test", { ...CLOSER, role: "player" })).status, 403);
  } finally { await proxy.dispose(); }
});

test("case study choices for the picker: the same rule as the server", async () => {
  const w = await world();
  try {
    const choices = async (query: string) => (await quietly(() => handleCaseStudyChoices(get(`/api/onboarding/case-studies?${query}`), { database: w.database, session: async () => CLOSER }))).json();
    assert.deepEqual(await choices("route=north_america_to_oceania&package=two_window"), { choices: [{ id: "story-robert", name: "Robert", text: "Canada to the top division in New Zealand.", match: true }], preselect: "story-robert" });
    assert.deepEqual(await choices("route=north_america_to_europe&package=one_window"), { choices: [], preselect: "none" });
    assert.deepEqual(await choices("route=bad&package=two_window"), { error: "Choose the package and the route." });
  } finally { await w.proxy.dispose(); }
});

test("migration 0040 on a populated database keeps every plan and its values; old plans read as legacy (new columns NULL); one package default per package", async () => {
  const opened = await openPortalDb("0039_login_link.sql"), { database } = opened;
  try {
    // The seed's issue #176 rows (invoice tables from migration 0046) and issue #186 tables (migration 0054) and issue #198 table (migration 0055) and issue #223 table (migration 0060) and issue #225 table (migration 0061) and issue #233 table (migration 0066) and issue #334 table (migration 0094) are left out: this database stops at 0039.
    const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(statement => statement && !/plan_invoices|invoice_details|is_vat_reviewer|payment_plan_extras|due_date_requests|player_goals|plan_pathway|letter_files|membership_upgrade_requests|upgrade_offers|plan_versions|payment_tasks|airwallex_deposits|is_funds_approver|plan_change_approvals|plan_letter_answers|plan_billing/.test(statement)).map(statement => database.prepare(statement)));
    await run(seedSettingsSql("2026-11-01T00:00:00Z"));
    for (const state of ["awaiting_payment", "funds_received_split"] as const) await run(seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-25" }));
    const before = await database.prepare("SELECT submission_id, reference, bt_price_minor, offer_expires_on, letter_sent_at FROM payment_plans ORDER BY submission_id").all();
    await applyMigrationFile(database, "0040_acceptance_letter_fields.sql");
    assert.deepEqual((await database.prepare("SELECT submission_id, reference, bt_price_minor, offer_expires_on, letter_sent_at FROM payment_plans ORDER BY submission_id").all()).results, before.results);
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM payment_plans WHERE strategy_call_on IS NULL AND offer_deadline_at IS NULL AND letter_snapshot_json IS NULL").first<{ n: number }>())?.n, 2);
    await database.prepare("INSERT INTO case_studies(id, route_key, package, name, text, url, is_default, created_at, updated_at) VALUES ('a','other','two_window','A','A.','https://x.example/a',1,'x','x')").run();
    await assert.rejects(database.prepare("INSERT INTO case_studies(id, route_key, package, name, text, url, is_default, created_at, updated_at) VALUES ('b','other','two_window','B','B.','https://x.example/b',1,'x','x')").run(), "one default per package");
    await assert.rejects(database.prepare("INSERT INTO case_studies(id, route_key, package, name, text, url, is_default, created_at, updated_at) VALUES ('c','other','one_window','C','C.','http://x.example/c',0,'x','x')").run(), "https only");
  } finally { await opened.proxy.dispose(); }
});
