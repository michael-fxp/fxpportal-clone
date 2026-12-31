import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EXPORT_RATE_LIMIT, PRIVACY_URL, PRIVACY_VERSION, anonymisedEmail, playerAnswers, receiptNames } from "../src/lib/privacy";
import { RETENTION_RULES, retentionDue, retentionRule } from "../src/lib/retention";
import { emailLayout, emailLogoUrl, emailParagraph, emailText } from "../src/lib/email-layout";
import { breadcrumbsFor, buildNav } from "../src/lib/nav";
import { anonymiseRoute, deletionRequestRoute, exportPlayerData, exportRoute, listDeletionRequests, personalPrefixes } from "../src/server/privacy";
import { runScheduledJobs } from "../src/server/scheduled-jobs";
import { changePlayerPhotoRoute } from "../src/server/player-photo";
import { saveNextWindow } from "../src/server/next-window-admin";
import { handleOnboarding } from "../src/server/onboarding";
import type { OnboardingActor } from "../src/server/onboarding";
import { issuePaymentLink, uploadReceipt } from "../src/server/payment-links";
import type { Mailer } from "../src/server/approval-notice";
import { purgeOnHold } from "../src/server/on-hold-purge";
import { PrivacySettingsCard } from "../src/components/privacy-settings-card";
import { KeptContacts, PrivacyRequestsView } from "../src/components/privacy-requests-page";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId, seedContactId, seedEmail } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { receiptFile, validAnswers } from "./onboarding-fixtures";
import { openPortalDb } from "./portal-db";

/*
 * Issue #279: GDPR basics. The player's export holds only their own data (never another player's, staff notes or internal flags) and only for a signed-in player; the
 * deletion request is one per player, logged and announced to the admins; the admin's "Anonymise player" removes personal fields and R2 files but keeps ledger amounts and
 * invoices; the payment link's consent tick writes a consent row with the current version. Local D1 and R2, a fixed clock, no network.
 */
Object.assign(globalThis, { React });
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-26T10:00:00Z"), AT = new Date(NOW).toISOString();
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = (async (input: unknown) => { throw new Error(`Network is off in tests: ${String(input)}`); }) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const error = console.error; console.error = () => undefined; try { return await work(); } finally { console.error = error; } };
const A: SeedState = "funds_received", B: SeedState = "proof_uploaded";
const player = (state: SeedState) => ({ id: `seed-pay-${state}`, name: `Pay ${state.replaceAll("_", " ")}`, role: "player", status: "active", mustChangePassword: false });
const ADMIN = { id: "admin-1", name: "Ada Admin", role: "admin", status: "active", mustChangePassword: false };
const CLOSER = { id: "closer-1", name: "Kaz Closer", role: "closer", status: "active", mustChangePassword: false };
const count = async (database: D1Database, sql: string, ...values: unknown[]) => (await database.prepare(sql).bind(...values).first<{ n: number }>())!.n;

/** Two players with the same kinds of rows, each tagged with their own marker, so a leak of B into A's export is visible. */
async function seeded() {
  const opened = await openPortalDb(), { database, files } = opened;
  await database.batch([
    database.prepare("INSERT INTO account (id, name, email, emailVerified, role, status, password_reset_required, must_change_password) VALUES ('closer-1', 'Kaz Closer', 'kaz@example.test', 1, 'closer', 'active', 0, 0)"),
    database.prepare("INSERT INTO account (id, name, email, emailVerified, role, status, password_reset_required, must_change_password) VALUES ('admin-1', 'Ada Admin', 'ada@example.test', 1, 'admin', 'active', 0, 0)"),
    database.prepare("INSERT INTO account (id, name, email, emailVerified, role, status, password_reset_required, must_change_password) VALUES ('admin-2', 'Abe Admin', 'abe@example.test', 1, 'admin', 'active', 0, 0)"),
    database.prepare("INSERT INTO account (id, name, email, emailVerified, role, status, password_reset_required, must_change_password) VALUES ('admin-off', 'Old Admin', 'old@example.test', 1, 'admin', 'disabled', 0, 0)"),
  ]);
  await run(database, seedSettingsSql(AT));
  for (const state of [A, B]) {
    await run(database, seedPlayerSql(state, { passwordHash: "hash", now: AT, offerExpiresOn: "2026-11-30", closerEmail: "kaz@example.test" }));
    const sub = seedSubmissionId(state), contact = seedContactId(state), id = `seed-pay-${state}`, marker = `MARK-${state}`;
    const answers = JSON.stringify({ ...validAnswers({ firstName: "Pay", lastName: state, playerEmail: seedEmail(state), paymentNotes: `STAFF-NOTE-${state}` }) });
    await database.batch([
      database.prepare("UPDATE onboarding_submissions SET answers_json = ?, files_json = ?, decision_reason = ? WHERE id = ?").bind(answers, JSON.stringify([{ key: `submissions/${sub}/r.pdf`, name: `receipt-${state}.pdf`, size: 10, type: "application/pdf" }]), `DECISION-${state}`, sub),
      database.prepare("INSERT OR IGNORE INTO player_account_contacts(account_id, contact_id, created_at, created_by) VALUES (?, ?, ?, 'seed')").bind(id, contact, AT),
      database.prepare("INSERT INTO player_cv_answers(contact_id, answers, revision, updated_at) VALUES (?, ?, 1, ?)").bind(contact, JSON.stringify({ club: `${marker}-club` }), AT),
      database.prepare("INSERT INTO player_cvs(contact_id, player_account_id, player_name, source, status, file_key, file_name, created_at, updated_at) VALUES (?, ?, ?, 'own', 'approved', ?, ?, ?, ?)")
        .bind(contact, id, `Pay ${state}`, `cv/${contact}/own.pdf`, `cv-${state}.pdf`, AT, AT),
      database.prepare("INSERT INTO player_cv_events(contact_id, actor_account_id, from_status, to_status, note, created_at) VALUES (?, 'admin-1', 'for_review', 'approved', ?, ?)").bind(contact, `CV-STAFF-NOTE-${state}`, AT),
      database.prepare("INSERT INTO player_videos(id, ghl_contact_id, player_name, status, created_at, updated_at, clip_note) VALUES (?, ?, ?, 'done', ?, ?, ?)").bind(`video-${state}`, contact, `Pay ${state}`, AT, AT, `CLIP-NOTE-${state}`),
      database.prepare("INSERT INTO player_video_files(id, video_id, kind, url, created_at, title, file_key) VALUES (?, ?, 'clip', ?, ?, ?, ?)").bind(`vf-${state}`, `video-${state}`, `https://drive.example.test/${marker}`, AT, `clip-${state}`, `videos/${contact}/clip-1`),
      database.prepare("INSERT INTO contact_log(id, submission_id, player_account_id, kind, body, actor_user_id, at) VALUES (?, ?, ?, 'staff_note', ?, 'admin-1', ?)").bind(`log-${state}`, sub, id, `STAFF-LOG-${state}`, AT),
      database.prepare("INSERT INTO session(id, expiresAt, token, userId) VALUES (?, ?, ?, ?)").bind(`session-${state}`, "2027-01-01T00:00:00Z", `token-${state}`, id),
      database.prepare("INSERT INTO sign_in_sessions(id, account_id, location, device, ip_address, created_at, status) VALUES (?, ?, 'Manila', 'Phone', '203.0.113.9', ?, 'success')").bind(`sis-${state}`, id, AT),
      database.prepare("INSERT INTO player_profiles(id, user_id, date_of_birth) VALUES (?, ?, '2011-01-01')").bind(`profile-${state}`, id),
      database.prepare("INSERT INTO guardian_contacts(id, player_profile_id, name, email, phone, relationship) VALUES (?, ?, ?, ?, '+639171234567', 'Parent')").bind(`guardian-${state}`, `profile-${state}`, `Guardian ${state}`, `guardian-${state}@example.test`),
    ]);
    // One object in every personal folder (receipts, letter, CV, CV upload, redacted CV, CV photo, video), plus an invoice PDF and a payment proof that must stay.
    for (const key of [...personalPrefixes([sub], [contact]).map(prefix => `${prefix}file-1`), `invoices/${sub}/pp-1.pdf`, `plans/${sub}/proof.pdf`]) await files.put(key, marker);
  }
  // A's first payment is recorded (funds received): an issued invoice on it.
  const paymentA = (await database.prepare("SELECT id FROM plan_payments WHERE submission_id = ? ORDER BY seq LIMIT 1").bind(seedSubmissionId(A)).first<{ id: string }>())!.id;
  await database.prepare("INSERT INTO plan_invoices(payment_id, submission_id, seq, status, currency, amount_minor, invoice_number, pdf_key, issued_at, created_at, updated_at) VALUES (?, ?, 1, 'issued', 'EUR', 125000, 'INV-000777', ?, ?, ?, ?)")
    .bind(paymentA, seedSubmissionId(A), `invoices/${seedSubmissionId(A)}/pp-1.pdf`, AT, AT, AT).run();
  return { ...opened, database, files, paymentA };
}

const getExport = (headers: Record<string, string> = { "sec-fetch-site": "same-origin" }) => new Request(`${ORIGIN}/api/player/privacy/export`, { headers: { host: "portal.test", ...headers } });
const post = (path: string, origin = ORIGIN) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: { host: "portal.test", origin } });

/** A real 8 x 8 PNG. */
const PNG_PICTURE = "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAIEAIAAAAb/fWfAAAAS0lEQVQYV5XQMQ3AMAxE0X9SoLhgAsYBk3IJGZdLulvy4Df+5aTTvbQoHGznXNMJmJZzbXyrtzDC4XlzrmkanMi5JtsQnnNNAJ1rf5Z2EAN0r4K6AAAAAElFTkSuQmCC";
test("the policy module: the published policy on futxperform.com; player answers, receipts and the anonymised address", () => {
  assert.equal(PRIVACY_URL, "https://futxperform.com/pages/privacy-policy");
  assert.equal(PRIVACY_VERSION, "draft");
  assert.deepEqual(playerAnswers(JSON.stringify({ firstName: "Ana", paymentNotes: "internal" })), { firstName: "Ana" }, "the closer's payment notes are not the player's data");
  assert.deepEqual(playerAnswers("not json"), {});
  assert.deepEqual(receiptNames(JSON.stringify([{ key: "submissions/x/a.pdf", name: "a.pdf" }, { key: "k" }])), ["a.pdf"]);
});

test("retention: every period but On hold and the referral applications (no time limit, #787) is to confirm, and a rule with no days is never due, so nothing is removed until the owner sets it", () => {
  assert.equal(retentionRule("on_hold")?.days, 180);
  for (const rule of RETENTION_RULES.filter(rule => rule.key !== "on_hold")) { assert.equal(rule.days, null, rule.key); assert.equal(rule.status, rule.key === "referral_applications" ? "confirmed" : "to confirm", rule.key); }
  assert.equal(retentionDue({ days: null }, "2000-01-01T00:00:00Z", NOW), false);
  assert.equal(retentionDue({ days: 180 }, "2026-01-01T00:00:00Z", NOW), true);
  assert.equal(retentionDue({ days: 180 }, "2026-11-01T00:00:00Z", NOW), false);
});

test("every email footer links the published Privacy Policy, the staff card and the plain-text part too", () => {
  const logoUrl = emailLogoUrl("https://portal.example/pay/abc");
  for (const html of [emailLayout({ preheader: "p", logoUrl, headline: "Hi", blocks: [emailParagraph("Hi")] }), emailLayout({ preheader: "p", logoUrl, headline: "Hi", blocks: [], staff: true })]) {
    assert.match(html, /<a href="https:\/\/futxperform\.com\/pages\/privacy-policy"[^>]*>Privacy Policy<\/a>/);
  }
  assert.ok(emailText({ preheader: "p", logoUrl: "not a url", headline: "Hi", blocks: [] }).endsWith(`Privacy Policy: ${PRIVACY_URL}`));
});

test("the admin nav and breadcrumbs carry Privacy requests; other roles never see it", () => {
  const labels = (role: string) => buildNav({ role, hubs: [] }).flatMap(group => group.items.map(item => item.label));
  assert.ok(labels("admin").includes("Privacy requests"));
  for (const role of ["staff", "closer", "player"]) assert.ok(!labels(role).includes("Privacy requests"), role);
  assert.deepEqual(breadcrumbsFor("/privacy-requests", "admin"), [{ label: "Dashboard", href: "/" }, { label: "Privacy requests" }]);
});

test("export: player A's file holds A's data and nothing of player B, no staff notes or internal flags; it lists A's files with links to A's own routes", async () => {
  const { proxy, database } = await seeded();
  try {
    const response = await exportRoute(getExport(), { database, now: () => NOW }, player(A));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.match(response.headers.get("content-disposition") ?? "", /attachment; filename="futxperform-my-data-2026-11-26\.json"/);
    const text = await response.text(), data = JSON.parse(text) as Record<string, unknown>;
    for (const own of [`seed-pay-${A}`, seedEmail(A), seedSubmissionId(A), `MARK-${A}-club`, `receipt-${A}.pdf`, `cv-${A}.pdf`, "INV-000777"]) assert.ok(text.includes(own), `A's own ${own}`);
    for (const other of [`seed-pay-${B}`, seedEmail(B), seedSubmissionId(B), seedContactId(B), `MARK-${B}`, `receipt-${B}.pdf`, `cv-${B}.pdf`, `Guardian ${B}`, B.replaceAll("_", " ")]) assert.ok(!text.includes(other), `never B's ${other}`);
    for (const internal of [`STAFF-NOTE-${A}`, `DECISION-${A}`, `CV-STAFF-NOTE-${A}`, `CLIP-NOTE-${A}`, `STAFF-LOG-${A}`, "closer_flag_at", "overdue_flag_at", "password", "token-"]) assert.ok(!text.includes(internal), `no internal ${internal}`);
    assert.equal(data.privacyVersion, PRIVACY_VERSION);
    const fileList = data.files as { name: string; href: string | null }[];
    assert.ok(fileList.some(file => file.href === "/api/player/cv/file"));
    assert.ok(fileList.some(file => file.name === "Invoice INV-000777.pdf" && file.href?.startsWith("/api/player/invoices/")));
    assert.deepEqual((data.guardian as { name: string }).name, `Guardian ${A}`);
    // B's own export is B's alone in the same way.
    const other = JSON.stringify(await exportPlayerData(database, `seed-pay-${B}`, NOW));
    assert.ok(!other.includes(seedSubmissionId(A)) && !other.includes(seedEmail(A)) && !other.includes("INV-000777"));
  } finally { await proxy.dispose(); }
});

test("issue #760: the export lists the player's video files but never the CapCut one", async () => {
  const { proxy, database } = await seeded();
  try {
    for (const kind of ["final", "capcut", "ig_reel"]) await database.prepare("INSERT INTO player_video_files(id, video_id, kind, url, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(`vf-${kind}`, `video-${A}`, kind, `https://drive.example.test/${kind}`, AT).run();
    const data = await exportPlayerData(database, `seed-pay-${A}`, NOW);
    assert.ok(!JSON.stringify(data).toLowerCase().includes("capcut"));
    assert.deepEqual(data!.files.filter(file => file.kind.startsWith("video ")).map(file => file.kind).sort(), ["video clip", "video final", "video ig_reel"]);
  } finally { await proxy.dispose(); }
});

test("export: signed out 401; admin, closer and a must-change-password player 403; another site or no same-origin signal 403; rate limited per player per hour", async () => {
  const { proxy, database } = await seeded();
  try {
    const deps = { database, now: () => NOW };
    assert.equal((await exportRoute(getExport(), deps, null)).status, 401);
    for (const user of [ADMIN, CLOSER, { ...player(A), mustChangePassword: true }]) assert.equal((await exportRoute(getExport(), deps, user)).status, 403, user.id);
    assert.equal((await exportRoute(getExport({ origin: "https://evil.test" }), deps, player(A))).status, 403);
    assert.equal((await exportRoute(getExport({ "sec-fetch-site": "cross-site" }), deps, player(A))).status, 403);
    assert.equal((await exportRoute(getExport({}), deps, player(A))).status, 403);
    assert.equal((await exportRoute(getExport({ origin: ORIGIN }), deps, player(A))).status, 200, "a same-origin fetch with an Origin header");
    for (let i = 1; i < EXPORT_RATE_LIMIT; i++) assert.equal((await exportRoute(getExport(), deps, player(A))).status, 200);
    const limited = await exportRoute(getExport(), deps, player(A));
    assert.equal(limited.status, 429); assert.equal(limited.headers.get("retry-after"), "3600");
    assert.equal((await exportRoute(getExport(), deps, player(B))).status, 200, "another player has their own count");
    assert.equal((await exportRoute(getExport(), { database, now: () => NOW + 3_600_000 }, player(A))).status, 200, "a new hour starts again");
  } finally { await proxy.dispose(); }
});

test("deletion request: one open request per player, logged on the request and each registration, the active admins told in-app; a second ask changes nothing; others refused", async () => {
  const { proxy, database } = await seeded();
  try {
    const deps = { database, now: () => NOW };
    assert.equal((await deletionRequestRoute(post("/api/player/privacy/deletion"), deps, null)).status, 401);
    for (const user of [ADMIN, CLOSER]) assert.equal((await deletionRequestRoute(post("/api/player/privacy/deletion"), deps, user)).status, 403);
    assert.equal((await deletionRequestRoute(post("/api/player/privacy/deletion", "https://evil.test"), deps, player(A))).status, 403);
    assert.equal(await count(database, "SELECT COUNT(*) n FROM deletion_requests"), 0, "refusals write nothing");

    const first = await deletionRequestRoute(post("/api/player/privacy/deletion"), deps, player(A));
    assert.equal(first.status, 200); assert.deepEqual(await first.json(), { ok: true, requestedAt: AT });
    const again = await deletionRequestRoute(post("/api/player/privacy/deletion"), { database, now: () => NOW + 60_000 }, player(A));
    assert.deepEqual(await again.json(), { ok: true, requestedAt: AT }, "the first request's time");
    assert.equal(await count(database, "SELECT COUNT(*) n FROM deletion_requests WHERE account_id = ? AND status = 'open'", `seed-pay-${A}`), 1);
    assert.equal(await count(database, "SELECT COUNT(*) n FROM deletion_request_events WHERE kind = 'requested'"), 1);
    assert.equal(await count(database, "SELECT COUNT(*) n FROM plan_events WHERE kind = 'privacy_deletion_requested' AND submission_id = ?", seedSubmissionId(A)), 1);
    const notices = (await database.prepare("SELECT account_id, title, href FROM notifications WHERE kind = 'privacy_deletion' ORDER BY account_id").all<{ account_id: string; title: string; href: string }>()).results;
    assert.deepEqual(notices.map(row => row.account_id), ["admin-1", "admin-2"], "active admins only, once");
    assert.ok(notices.every(row => row.href === "/privacy-requests" && row.title === `Pay ${A.replaceAll("_", " ")} asked to delete their account`));
    await assert.rejects(database.prepare("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES ('dup', ?, 'open', ?)").bind(`seed-pay-${A}`, AT).run(), "the index allows one open request");
    const rows = await listDeletionRequests(database);
    assert.deepEqual(rows.map(row => [row.accountId, row.status]), [[`seed-pay-${A}`, "open"]]);
  } finally { await proxy.dispose(); }
});

test("anonymise: admin only after an open request; personal fields and R2 files go, ledger amounts, invoices, proofs and dates stay; the login is revoked; player B is untouched", async () => {
  const { proxy, database, files, paymentA } = await seeded();
  try {
    await deletionRequestRoute(post("/api/player/privacy/deletion"), { database, now: () => NOW }, player(A));
    // Issue #906: each player has a profile photo, in a folder of the account's own.
    const photoOf = (id: string) => ({ url: `/api/player-photos/${id}/${"a".repeat(32)}.jpg`, key: `player-photos/${id}/${"a".repeat(32)}.jpg` });
    for (const id of [`seed-pay-${A}`, `seed-pay-${B}`]) {
      await files.put(photoOf(id).key, "photo"); await database.prepare("UPDATE account SET image = ? WHERE id = ?").bind(photoOf(id).url, id).run();
      assert.deepEqual((await exportPlayerData(database, id, NOW) as unknown as { files: { kind: string; href: string }[] }).files.filter(file => file.kind === "profile photo").map(file => file.href), [photoOf(id).url], "the export links it");
    }
    const request = (await listDeletionRequests(database))[0];
    const deps = { database, files, now: () => NOW + 86_400_000 };
    const path = `/api/privacy-requests/${request.id}/anonymise`;
    const before = (await database.prepare("SELECT seq, amount_minor, received_on, recorded_at FROM plan_payments WHERE submission_id = ? ORDER BY seq").bind(seedSubmissionId(A)).all()).results;
    const planBefore = await database.prepare("SELECT bt_price_minor, standard_price_minor, funds_received_at, reference FROM payment_plans WHERE submission_id = ?").bind(seedSubmissionId(A)).first();
    const bBefore = await exportPlayerData(database, `seed-pay-${B}`, NOW);

    assert.equal((await anonymiseRoute(post(path), deps, null, request.id)).status, 401);
    for (const user of [CLOSER, player(A), { ...ADMIN, mustChangePassword: true }]) assert.equal((await anonymiseRoute(post(path), deps, user, request.id)).status, 403);
    assert.equal((await anonymiseRoute(post(path, "https://evil.test"), deps, ADMIN, request.id)).status, 403);
    assert.equal((await anonymiseRoute(post(path), { ...deps, files: undefined }, ADMIN, request.id)).status, 503, "no bucket: nothing changes");
    assert.equal((await anonymiseRoute(post(path), deps, ADMIN, "missing")).status, 404);
    assert.equal(await count(database, "SELECT COUNT(*) n FROM deletion_requests WHERE status = 'open'"), 1, "refusals change nothing");

    const done = await anonymiseRoute(post(path), deps, ADMIN, request.id);
    assert.equal(done.status, 200);
    const sub = seedSubmissionId(A), contact = seedContactId(A), id = `seed-pay-${A}`;
    const submission = await database.prepare("SELECT answers_json, player_email, guardian_email, files_json, decision_reason, purged_at, status, submitted_at FROM onboarding_submissions WHERE id = ?").bind(sub).first<Record<string, unknown>>();
    assert.deepEqual({ ...submission, submitted_at: undefined, status: undefined }, { answers_json: "{}", player_email: "", guardian_email: null, files_json: "[]", decision_reason: null, purged_at: new Date(NOW + 86_400_000).toISOString(), submitted_at: undefined, status: undefined }, "the On hold soft delete");
    assert.ok(submission?.submitted_at, "dates stay");
    const plan = await database.prepare("SELECT payer_name, payer_email, payer_whatsapp, profile_json, bt_price_minor, standard_price_minor, funds_received_at, reference FROM payment_plans WHERE submission_id = ?").bind(sub).first<Record<string, unknown>>();
    assert.deepEqual([plan?.payer_name, plan?.payer_email, plan?.payer_whatsapp, plan?.profile_json], ["", "", "", null]);
    assert.deepEqual({ bt_price_minor: plan?.bt_price_minor, standard_price_minor: plan?.standard_price_minor, funds_received_at: plan?.funds_received_at, reference: plan?.reference }, planBefore, "prices, dates and the reference stay");
    assert.deepEqual((await database.prepare("SELECT seq, amount_minor, received_on, recorded_at FROM plan_payments WHERE submission_id = ? ORDER BY seq").bind(sub).all()).results, before, "ledger amounts stay");
    assert.ok(before.length > 0 && before.some(row => (row as { amount_minor: number | null }).amount_minor), "the seeded ledger has an amount to keep");
    assert.deepEqual(await database.prepare("SELECT invoice_number, amount_minor, currency, issued_at FROM plan_invoices WHERE payment_id = ?").bind(paymentA).first(), { invoice_number: "INV-000777", amount_minor: 125000, currency: "EUR", issued_at: AT }, "the invoice row stays");
    const account = await database.prepare("SELECT name, email, status FROM account WHERE id = ?").bind(id).first();
    assert.deepEqual(account, { name: "Deleted player", email: anonymisedEmail(id), status: "disabled" });
    for (const [table, column] of [["session", "userId"], ["credential", "userId"], ["sign_in_sessions", "account_id"], ["player_profiles", "user_id"]]) assert.equal(await count(database, `SELECT COUNT(*) n FROM ${table} WHERE ${column} = ?`, id), 0, `${table} cleared`);
    assert.equal(await count(database, "SELECT COUNT(*) n FROM guardian_contacts WHERE id = ?", `guardian-${A}`), 0);
    assert.deepEqual(await database.prepare("SELECT answers FROM player_cv_answers WHERE contact_id = ?").bind(contact).first(), { answers: "{}" });
    assert.deepEqual(await database.prepare("SELECT player_name, file_key, file_name FROM player_cvs WHERE contact_id = ?").bind(contact).first(), { player_name: "Deleted player", file_key: null, file_name: null });
    assert.equal(await count(database, "SELECT COUNT(*) n FROM player_video_files WHERE video_id = ?", `video-${A}`), 0);
    assert.deepEqual(await database.prepare("SELECT first_name, last_name, email FROM player_contacts WHERE contact_id = ?").bind(contact).first(), { first_name: "", last_name: "", email: "" });
    assert.deepEqual(await database.prepare("SELECT body FROM contact_log WHERE id = ?").bind(`log-${A}`).first(), { body: "(removed)" });

    const keys = async (prefix: string) => (await files.list({ prefix })).objects.map(object => object.key);
    for (const prefix of personalPrefixes([sub], [contact])) assert.deepEqual(await keys(prefix), [], `${prefix} emptied`);
    assert.deepEqual([await keys(`player-photos/${id}/`), (await database.prepare("SELECT image FROM account WHERE id = ?").bind(id).first())], [[], { image: null }], "the profile photo is gone");
    assert.deepEqual(await keys("player-photos/"), [photoOf(`seed-pay-${B}`).key], "B's stays");
    assert.deepEqual(await keys(`invoices/${sub}/`), [`invoices/${sub}/pp-1.pdf`], "invoice PDFs stay");
    assert.deepEqual(await keys(`plans/${sub}/`), [`plans/${sub}/proof.pdf`], "payment proofs stay");

    assert.deepEqual(await database.prepare("SELECT status, handled_by FROM deletion_requests WHERE id = ?").bind(request.id).first(), { status: "anonymised", handled_by: "admin-1" });
    assert.deepEqual((await database.prepare("SELECT kind, actor_account_id FROM deletion_request_events WHERE request_id = ? ORDER BY at").bind(request.id).all()).results, [{ kind: "requested", actor_account_id: id }, { kind: "anonymised", actor_account_id: "admin-1" }]);
    assert.equal(await count(database, "SELECT COUNT(*) n FROM plan_events WHERE kind = 'privacy_anonymised' AND submission_id = ?", sub), 1);
    assert.equal(await count(database, "SELECT COUNT(*) n FROM audit_events WHERE action = 'player.anonymised' AND affected_user_id = ?", id), 1);
    assert.equal((await anonymiseRoute(post(path), deps, ADMIN, request.id)).status, 409, "handled once");

    // Player B: every row and file as before.
    assert.deepEqual(await exportPlayerData(database, `seed-pay-${B}`, NOW), bBefore);
    for (const prefix of personalPrefixes([seedSubmissionId(B)], [seedContactId(B)])) assert.equal((await keys(prefix)).length, 1, `B's ${prefix} kept`);
    assert.equal(await count(database, "SELECT COUNT(*) n FROM session WHERE userId = ?", `seed-pay-${B}`), 1);
  } finally { await proxy.dispose(); }
});

test("issue #794: the export holds the player's next-window settings; the anonymise removes them and their values in the edit log, whose rows stay", async () => {
  const { proxy, database, files } = await seeded();
  try {
    const save = (state: SeedState, body: object) => saveNextWindow(new Request(`${ORIGIN}/api/players/x/next-window`, { method: "PUT", headers: { host: "portal.test", origin: ORIGIN }, body: JSON.stringify(body) }), { database, now: () => NOW }, ADMIN, seedContactId(state));
    for (const [state, priceMinor] of [[A, 91_100], [B, 92_200]] as const) assert.equal((await save(state, { placed: "placed", priceMinor })).status, 200);
    await database.prepare("INSERT INTO audit_events(id, actor_user_id, action, affected_user_id, metadata_json) VALUES ('other-edit', 'admin-1', 'player.edited', 'admin-1', ?)").bind(JSON.stringify({ contactId: seedContactId(A), fields: ["Club"], from: "x", to: "y" })).run();
    const settings = async (state: SeedState) => (await exportPlayerData(database, `seed-pay-${state}`, NOW))!.nextWindow;
    assert.deepEqual(await settings(A), { placed: "placed", priceMinor: 91_100, updatedAt: AT });
    const log = async (state: SeedState) => (await database.prepare("SELECT metadata_json FROM audit_events WHERE action = 'player.edited' AND json_extract(metadata_json, '$.contactId') = ? ORDER BY rowid").bind(seedContactId(state)).all<{ metadata_json: string }>())
      .results.map(row => { const { fields, from, to } = JSON.parse(row.metadata_json) as Record<string, unknown>; return { fields, from, to }; });
    const values = (price: number) => [{ fields: ["Next window: placed"], from: "stage", to: "placed" }, { fields: ["Next window: price"], from: null, to: price }];
    assert.deepEqual([await log(A), await log(B)], [[...values(91_100), { fields: ["Club"], from: "x", to: "y" }], values(92_200)]);

    await deletionRequestRoute(post("/api/player/privacy/deletion"), { database, now: () => NOW }, player(A));
    const request = (await listDeletionRequests(database))[0];
    assert.equal((await anonymiseRoute(post(`/api/privacy-requests/${request.id}/anonymise`), { database, files, now: () => NOW }, ADMIN, request.id)).status, 200);
    assert.equal(await settings(A), null);
    const gone = { from: undefined, to: undefined };
    assert.deepEqual(await log(A), [{ fields: ["Next window: placed"], ...gone }, { fields: ["Next window: price"], ...gone }, { fields: ["Club"], from: "x", to: "y" }], "the rows stay");
    assert.deepEqual([await settings(B), await log(B)], [{ placed: "placed", priceMinor: 92_200, updatedAt: AT }, values(92_200)], "player B is untouched");
  } finally { await proxy.dispose(); }
});

// Issue #906, risk review 1.
test("no profile photo outlives an anonymise: one saved while it runs is deleted, one still on its way is refused, and a failed delete keeps the request open", async () => {
  const { proxy, database, files } = await seeded(), id = `seed-pay-${A}`, prefix = `player-photos/${id}/`, png = Buffer.from(PNG_PICTURE, "base64");
  try {
    const user = { ...player(A), name: "A", actorId: id } as never, left = async () => (await files.list({ prefix })).objects.length;
    const upload = () => changePlayerPhotoRoute(new Request(`${ORIGIN}/api/player/photo`, { method: "POST", headers: { host: "portal.test", origin: ORIGIN, "content-type": "image/png", "content-length": String(png.byteLength) }, body: png }), { database, files }, user);
    assert.equal((await upload()).status, 200);
    await deletionRequestRoute(post("/api/player/privacy/deletion"), { database, now: () => NOW }, player(A));
    const request = (await listDeletionRequests(database))[0], run = (bucket: unknown) => anonymiseRoute(post(`/api/privacy-requests/${request.id}/anonymise`), { database, files: bucket as R2Bucket, now: () => NOW }, ADMIN, request.id);

    const broken = await run({ list: files.list.bind(files), delete: async (keys: string[]) => { if ([keys].flat().some(key => key.startsWith(prefix))) throw new Error("R2 is down"); await files.delete(keys); } });
    assert.equal(broken.status, 500);
    assert.deepEqual([(await listDeletionRequests(database))[0].status, await left()], ["open", 1], "the admin can try again");
    await database.prepare("UPDATE account SET status = 'active' WHERE id = ?").bind(id).run();

    // The player saves again at each point where the photo folder is listed or emptied.
    const statuses: number[] = [], late = async () => { statuses.push((await upload()).status); };
    const done = await run({ list: async (options: R2ListOptions) => { const page = await files.list(options); if (options.prefix === prefix) await late(); return page; }, delete: async (keys: string[]) => { await files.delete(keys); if ([keys].flat().some(key => key.startsWith(prefix))) await late(); } });
    assert.equal(done.status, 200);
    assert.ok(statuses.length > 0 && statuses.every(status => status === 409), `refused: ${statuses.join(", ")}`);
    assert.deepEqual([await left(), await database.prepare("SELECT status, image FROM account WHERE id = ?").bind(id).first()], [0, { status: "disabled", image: null }]);
  } finally { await proxy.dispose(); }
});

test("a photo stored after the anonymise closed, whose own cleanup failed, is deleted by the 15-minute cron", async () => {
  const { proxy, database, files } = await seeded(), id = `seed-pay-${A}`, prefix = `player-photos/${id}/`, png = Buffer.from(PNG_PICTURE, "base64");
  const error = console.error; console.error = () => undefined;
  try {
    await deletionRequestRoute(post("/api/player/privacy/deletion"), { database, now: () => NOW }, player(A));
    const request = (await listDeletionRequests(database))[0], anonymise = () => anonymiseRoute(post(`/api/privacy-requests/${request.id}/anonymise`), { database, files, now: () => NOW }, ADMIN, request.id);
    // The upload has listed the folder; the anonymise runs to its end before the file is stored, and the upload's own cleanup fails.
    const slow = { list: files.list.bind(files), put: async (key: string, bytes: Uint8Array) => { assert.equal((await anonymise()).status, 200); return files.put(key, bytes); }, delete: async () => { throw new Error("R2 is down"); } } as unknown as R2Bucket;
    const upload = await changePlayerPhotoRoute(new Request(`${ORIGIN}/api/player/photo`, { method: "POST", headers: { host: "portal.test", origin: ORIGIN, "content-type": "image/png", "content-length": String(png.byteLength) }, body: png }), { database, files: slow }, { ...player(A), name: "A", actorId: id } as never);
    const left = async () => (await files.list({ prefix })).objects.length;
    assert.deepEqual([upload.status, await left(), (await anonymise()).status], [409, 1, 409], "the file stays and the request is closed");
    await runScheduledJobs({ database, files, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC" });
    assert.deepEqual([await left(), await database.prepare("SELECT status, image FROM account WHERE id = ?").bind(id).first()], [0, { status: "disabled", image: null }]);
  } finally { console.error = error; await proxy.dispose(); }
});

// Issue #722. "login link": B owns its contact through the login link. "registration only": no login links (the normal invite and new-flow accounts), so each contact is
// told apart by its email, and B also has an old guardian-matched registration on A's contact. "no account yet": no login links and B's registration has no account (an invite
// not yet accepted).
for (const owner of ["login link", "registration only", "no account yet"] as const) test(`issue #722 (${owner}): A's old guardian-matched registration on B's contact never reaches B's CV, video, contact or files, in the export or the anonymise; A's own contact still goes`, async () => {
  const { proxy, database, files } = await seeded();
  try {
    const contactA = seedContactId(A), contactB = seedContactId(B), photo = (n: number) => `cv-photos/0000000${n}-0000-4000-8000-000000000000.jpg`;
    const oldRegistration = (id: string, state: SeedState, contact: string) => database.prepare(`INSERT INTO onboarding_submissions (id, created_at, submitted_at, updated_at, player_email,
      answers_json, files_json, status, version, submitted_by_email, player_account_id, ghl_contact_id, flow_version) VALUES (?1, ?2, ?2, ?2, ?3, '{}', '[]', 'rejected', 1, 'seed', ?4, ?5, 2)`)
      .bind(id, "2026-01-01T00:00:00Z", seedEmail(state), `seed-pay-${state}`, contact).run();
    await oldRegistration("old-a-on-b", A, contactB);
    if (owner !== "login link") await database.prepare("DELETE FROM player_account_contacts").run();
    if (owner === "registration only") await oldRegistration("old-b-on-a", B, contactA);
    if (owner === "no account yet") await database.prepare("UPDATE onboarding_submissions SET player_account_id = NULL WHERE id = ?").bind(seedSubmissionId(B)).run();
    for (const [contact, n] of [[contactA, 1], [contactB, 2]] as const) {
      await database.prepare("UPDATE player_cv_answers SET public_photo_key = ? WHERE contact_id = ?").bind(photo(n), contact).run();
      await files.put(photo(n), "photo");
    }
    const keys = async (prefix: string) => (await files.list({ prefix })).objects.map(object => object.key);
    const rowsOf = async (contact: string) => ({
      contact: await database.prepare("SELECT first_name, last_name, email FROM player_contacts WHERE contact_id = ?").bind(contact).first(),
      answers: await database.prepare("SELECT answers, public_photo_key FROM player_cv_answers WHERE contact_id = ?").bind(contact).first(),
      cv: await database.prepare("SELECT player_name, file_key, file_name FROM player_cvs WHERE contact_id = ?").bind(contact).first(),
      cvEvents: (await database.prepare("SELECT note FROM player_cv_events WHERE contact_id = ?").bind(contact).all()).results,
      videos: (await database.prepare("SELECT player_name, clip_note FROM player_videos WHERE ghl_contact_id = ?").bind(contact).all()).results,
      videoFiles: (await database.prepare("SELECT f.id FROM player_video_files f JOIN player_videos v ON v.id = f.video_id WHERE v.ghl_contact_id = ?").bind(contact).all()).results,
    });
    const bBefore = await rowsOf(contactB), bFilesBefore = [...(await Promise.all(personalPrefixes([], [contactB]).map(keys))).flat(), ...await keys(photo(2))];
    assert.equal(bFilesBefore.length, 6, "B has a file in each CV and video folder, and a public photo");

    const exported = JSON.stringify(await exportPlayerData(database, `seed-pay-${A}`, NOW));
    assert.ok(exported.includes(`MARK-${A}-club`) && !exported.includes(`MARK-${B}`), "A's export holds A's CV answers and none of B's");

    await deletionRequestRoute(post("/api/player/privacy/deletion"), { database, now: () => NOW }, player(A));
    const request = (await listDeletionRequests(database))[0];
    const done = await anonymiseRoute(post(`/api/privacy-requests/${request.id}/anonymise`), { database, files, now: () => NOW }, ADMIN, request.id);
    assert.equal(done.status, 200);
    assert.deepEqual((await done.json() as { keptContacts: string[] }).keptContacts, [contactB], "the admin is told which contact was left as is");

    assert.deepEqual(await rowsOf(contactB), bBefore, "B's contact, CV answers, CV, CV events, video and video files are unchanged");
    assert.deepEqual([...(await Promise.all(personalPrefixes([], [contactB]).map(keys))).flat(), ...await keys(photo(2))], bFilesBefore, "B's R2 files stay");
    const a = await rowsOf(contactA);
    assert.deepEqual([a.contact, a.answers, a.cv], [{ first_name: "", last_name: "", email: "" }, { answers: "{}", public_photo_key: null }, { player_name: "Deleted player", file_key: null, file_name: null }]);
    assert.deepEqual([a.cvEvents, a.videos, a.videoFiles], [[{ note: null }], [{ player_name: "Deleted player", clip_note: "" }], []], "A's own CV events and video are cleaned");
    assert.deepEqual([...(await Promise.all(personalPrefixes(["old-a-on-b"], [contactA]).map(keys))).flat(), ...await keys(photo(1))], [], "A's own files and public photo are gone");
    assert.deepEqual(await database.prepare("SELECT answers_json, player_email FROM onboarding_submissions WHERE id = 'old-a-on-b'").first(), { answers_json: "{}", player_email: "" }, "A's old registration itself is anonymised");
  } finally { await proxy.dispose(); }
});

test("issue #722: a contact that is not provably A's is left as is, kept on the event and named to the admin; A's own Shortlist row on it is still exported", async () => {
  const { proxy, database, files } = await seeded();
  try {
    // Both siblings registered on the parent's contact, on one with a blank email and on one with no stored copy; only A registered on a sibling's contact that has no
    // account (an imported sibling sharing the parent's email gets none) and on a phone-only contact (blank email).
    const kept = [["parent-contact", "guardian@example.test", [A, B]], ["blank-contact", "", [A, B]], ["no-copy-contact", null, [A, B]], ["sibling-contact", "sibling@example.test", [A]], ["phone-only-contact", "", [A]]] as const;
    for (const [contact, email, states] of kept) {
      if (email !== null) await database.prepare("INSERT INTO player_contacts(contact_id, first_name, last_name, email, status, added_by, created_at, updated_at) VALUES (?1, 'Other', 'Person', ?2, 'active', 'test', ?3, ?3)").bind(contact, email, AT).run();
      await database.prepare("INSERT INTO player_cv_answers(contact_id, answers, revision, updated_at) VALUES (?, '{\"club\":\"KEPT-club\"}', 1, ?)").bind(contact, AT).run();
      await files.put(`cv/${contact}/own.pdf`, "kept");
      for (const state of states) await database.prepare(`INSERT INTO onboarding_submissions (id, created_at, submitted_at, updated_at, player_email, answers_json, files_json, status, version, submitted_by_email,
        player_account_id, ghl_contact_id, flow_version) VALUES (?1, ?2, ?2, ?2, ?3, '{}', '[]', 'rejected', 1, 'seed', ?4, ?5, 2)`).bind(`old-${state}-on-${contact}`, "2026-01-01T00:00:00Z", seedEmail(state), `seed-pay-${state}`, contact).run();
    }
    // Still A's: no stored copy and only A registered on it; no stored copy and a registration with no account yet under A's own email.
    const owned = ["own-no-copy-contact", "own-pending-contact"] as const;
    for (const contact of owned) {
      await database.prepare("INSERT INTO player_cv_answers(contact_id, answers, revision, updated_at) VALUES (?, '{\"club\":\"OWN-club\"}', 1, ?)").bind(contact, AT).run();
      for (const [id, account] of [[`old-a-on-${contact}`, `seed-pay-${A}`], ...(contact === "own-pending-contact" ? [[`pending-on-${contact}`, null]] : [])] as const) await database.prepare(`INSERT INTO onboarding_submissions
        (id, created_at, submitted_at, updated_at, player_email, answers_json, files_json, status, version, submitted_by_email, player_account_id, ghl_contact_id, flow_version)
        VALUES (?1, ?2, ?2, ?2, ?3, '{}', '[]', 'rejected', 1, 'seed', ?4, ?5, 2)`).bind(id, "2026-01-01T00:00:00Z", seedEmail(A), account, contact).run();
    }
    await database.prepare("INSERT INTO shortlist_forms(contact_id, account_id, answers_json, updated_at, updated_by) VALUES ('parent-contact', ?, '{\"currentClub\":\"A-SHORTLIST\"}', 'x', 'x')").bind(`seed-pay-${A}`).run();
    const exported = JSON.stringify(await exportPlayerData(database, `seed-pay-${A}`, NOW));
    assert.ok(exported.includes("A-SHORTLIST") && !exported.includes("KEPT-club"), "A's own Shortlist row is exported; the kept contacts' CV answers are not");

    await deletionRequestRoute(post("/api/player/privacy/deletion"), { database, now: () => NOW }, player(A));
    const request = (await listDeletionRequests(database))[0];
    const done = await anonymiseRoute(post(`/api/privacy-requests/${request.id}/anonymise`), { database, files, now: () => NOW }, ADMIN, request.id);
    const ids = kept.map(([contact]) => contact);
    assert.deepEqual((await done.json() as { keptContacts: string[] }).keptContacts, ids);
    for (const [contact, email] of kept) {
      assert.deepEqual(await database.prepare("SELECT first_name, email FROM player_contacts WHERE contact_id = ?").bind(contact).first(), email === null ? null : { first_name: "Other", email }, `${contact} stays`);
      assert.deepEqual(await database.prepare("SELECT answers FROM player_cv_answers WHERE contact_id = ?").bind(contact).first(), { answers: '{"club":"KEPT-club"}' }, `${contact} CV answers stay`);
      assert.equal((await files.list({ prefix: `cv/${contact}/` })).objects.length, 1, `${contact} CV file stays`);
    }
    for (const contact of [seedContactId(A), ...owned]) assert.deepEqual(await database.prepare("SELECT answers FROM player_cv_answers WHERE contact_id = ?").bind(contact).first(), { answers: "{}" }, `A's own ${contact} is still cleaned`);
    const detail = await database.prepare("SELECT detail_json FROM deletion_request_events WHERE request_id = ? AND kind = 'anonymised'").bind(request.id).first<{ detail_json: string }>();
    assert.deepEqual(JSON.parse(detail!.detail_json), { registrations: 8, contacts: 3, keptContacts: ids }, "GHL contact ids only, no names or emails");
    assert.deepEqual((await listDeletionRequests(database)).find(row => row.id === request.id)?.keptContacts, ids, "the Privacy requests page reads them back");
  } finally { await proxy.dispose(); }
});

test("issue #722: the kept-contacts notice links each contact's Player Detail", () => {
  const html = renderToStaticMarkup(createElement(KeptContacts, { ids: ["parent-contact", "c/2"], requestedAt: AT }));
  assert.match(html, /Contacts left as is/);
  assert.ok(html.includes('href="/players/parent-contact">parent-contact</a>') && html.includes('href="/players/c%2F2">c/2</a>'), html);
});

test("the On hold purge still blanks only old On hold rows through the shared statement", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const old = "2026-01-01T00:00:00.000Z";
    await database.prepare("INSERT INTO onboarding_submissions(id, created_at, submitted_at, updated_at, player_email, answers_json, files_json, status, decided_at) VALUES ('held', ?, ?, ?, 'h@example.test', '{\"a\":1}', '[]', 'rejected', ?)").bind(old, old, old, old).run();
    await files.put("submissions/held/x.pdf", "x");
    assert.equal(await purgeOnHold(database, files, NOW), 1);
    assert.deepEqual(await database.prepare("SELECT answers_json, player_email FROM onboarding_submissions WHERE id = 'held'").first(), { answers_json: "{}", player_email: "" });
    assert.equal((await files.list({ prefix: "submissions/held/" })).objects.length, 0);
  } finally { await proxy.dispose(); }
});

test("consent: a registration writes no consent row (issue #791 removed the closer's tick), also from a form opened before the release that still sends it; the payment link's tick writes one with the current version and the time", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const actor: OnboardingActor = { id: "admin-1", email: "admin@example.com", role: "admin", status: "active", mustChangePassword: false };
    const submit = async (id: string, answers: Record<string, unknown>) => {
      const form = new FormData(); form.set("answers", JSON.stringify(answers));
      const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
      const request = new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } });
      return handleOnboarding(request, { database, session: async () => actor, newId: () => id, now: () => NOW });
    };
    assert.equal((await submit("11111111-2222-3333-4444-555555555555", validAnswers())).status, 200);
    assert.equal((await submit("22222222-2222-3333-4444-555555555555", validAnswers({ playerEmail: "kid@example.com", respondentRole: "guardian", parentName: "Pat Parent", guardianEmail: "pat@example.com" }))).status, 200);
    assert.equal((await submit("33333333-2222-3333-4444-555555555555", { ...validAnswers({ playerEmail: "old.form@example.com" }), consent: true })).status, 200, "the removed tick is accepted and ignored");
    assert.equal(await database.prepare("SELECT json_extract(answers_json, '$.consent') c FROM onboarding_submissions WHERE player_email = 'old.form@example.com'").first("c"), null, "and not stored");
    assert.equal(await count(database, "SELECT COUNT(*) n FROM privacy_consents"), 0);

    // The payment link's receipt form (plan 0067): the tick goes in with the upload.
    const sent: { text: string }[] = [];
    const mailer: Mailer = async mail => { sent.push(mail); return { id: "m1" }; };
    await issuePaymentLink({ database, mailer, environment: "production", testRecipients: [], baseUrl: "https://portal.example", now: () => NOW }, { submissionId: "11111111-2222-3333-4444-555555555555", createdBy: "admin-1", to: "test.player@example.com", firstName: "Test", paymentUrl: null });
    const token = /\/pay\/([a-f0-9]{64})/.exec(sent[0].text)![1];
    const form = new FormData(); form.set("receipt", receiptFile()); form.set("consent", "true");
    const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
    const upload = await quietly(() => uploadReceipt(new Request(`${ORIGIN}/api/pay/${token}`, { method: "POST", body, headers: { host: "portal.test", origin: ORIGIN, "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), "cf-connecting-ip": "203.0.113.70" } }), { database, files, now: () => NOW + 1000 }, token));
    assert.equal(upload.status, 200);
    assert.deepEqual(await database.prepare("SELECT kind, version, accepted_at, actor_account_id, respondent FROM privacy_consents WHERE kind = 'pay_form_tick'").first(),
      { kind: "pay_form_tick", version: PRIVACY_VERSION, accepted_at: new Date(NOW + 1000).toISOString(), actor_account_id: null, respondent: "player" });
  } finally { await proxy.dispose(); }
});

test("the Settings card and the admin page: download and ask buttons, the policy link, Request sent once asked; the anonymise button only on an open request", () => {
  const card = renderToStaticMarkup(createElement(PrivacySettingsCard, { requestedAt: null }));
  assert.match(card, /Download my data/); assert.match(card, /Ask to delete my account/); assert.ok(card.includes(`href="${PRIVACY_URL}"`));
  const sentCard = renderToStaticMarkup(createElement(PrivacySettingsCard, { requestedAt: AT }));
  assert.match(sentCard, /Deletion request sent/); assert.doesNotMatch(sentCard, /Ask to delete my account/);
  const page = renderToStaticMarkup(createElement(PrivacyRequestsView, { onChanged: () => undefined, rows: [
    { id: "r1", accountId: "p1", name: "Ana Player", email: "ana@example.test", status: "open", requestedAt: AT, handledAt: null, handledBy: null, keptContacts: [] },
    { id: "r2", accountId: "p2", name: "Deleted player", email: "deleted-p2@deleted.invalid", status: "anonymised", requestedAt: AT, handledAt: AT, handledBy: "Ada Admin", keptContacts: ["parent-contact"] },
  ] }));
  assert.equal(page.split("Anonymise player").length - 1, 1, "one button, on the open request");
  assert.match(page, /by Ada Admin/);
  assert.equal(page.split("Contacts left as is").length - 1, 1, "issue #722: the kept contacts show on the anonymised request, after a reload too");
  assert.ok(page.indexOf("Contacts left as is") > page.indexOf("</table>"), "under the table, at the card's full width (the table scrolls sideways on a phone)");
});
