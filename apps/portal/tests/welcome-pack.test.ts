import assert from "node:assert/strict";
import test from "node:test";
import { packFileRoute, packListRoute, packUploadRoute } from "../src/server/welcome-pack";
import { packResendRoute } from "../src/server/welcome-pack-route";
import { loginAction } from "../src/server/login-link-route";
import { planReview, setupParent, welcome } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { activityPage } from "../src/server/activity-log";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { PARENT_PACK_LINE, WELCOME_PACK_SUBJECT } from "../src/lib/payment-flow-mail";
import { PARENT_INVITE_SUBJECT } from "../src/lib/player-invite-mail";
import { WELCOME_PACK_FILE_NAME, checkLabel, checkPackFile, isPdfBytes, packFileName } from "../src/lib/welcome-pack";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";
import { captureMailer } from "../src/server/approval-notice";
import { TEST_PACK, seedWelcomePack } from "./welcome-pack-fixtures";

/** Issue #307 (plan 0114): the Welcome Pack upload, its admin-only file route, the parent's pack after Funds received, the no-version case and Resend. Fake mailer only. */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z");
const ID = seedSubmissionId("funds_received"), PLAYER_EMAIL = "pay-funds-received@example.test";
const ADMIN = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
const CLOSER = { id: "closer-1", role: "closer", status: "active", mustChangePassword: false };
const STAFF = { id: "staff-1", role: "staff", status: "active", mustChangePassword: false, hubs: ["recruitment"] };
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };

async function setup() {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('admin-2','Ada','ada@example.test','admin','active',1)"),
  ]);
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(database, seedPlayerSql("funds_received", { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-30" }));
  // The welcome is not sent yet; Funds received just now.
  await database.prepare("UPDATE payment_plans SET welcome_sent_at = NULL, funds_received_at = ? WHERE submission_id = ?").bind(new Date(NOW).toISOString(), ID).run();
  let clock = NOW;
  const flow: FlowDeps = { database, files: opened.files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock, flowEnabled: async () => true };
  const sends = async () => (await database.prepare("SELECT recipient || ':' || kind || ':' || status AS v FROM welcome_pack_sends WHERE submission_id = ? ORDER BY sent_at, rowid").bind(ID).all<{ v: string }>()).results.map(row => row.v);
  return { ...opened, sent, flow, sends, setClock: (ms: number) => { clock = ms; } };
}

async function uploadRequest(input: { bytes?: Uint8Array; type?: string; name?: string; label?: string | null; origin?: string }) {
  const form = new FormData();
  if (input.bytes) form.set("file", new File([input.bytes as Uint8Array<ArrayBuffer>], input.name ?? "FXP Welcome Pack.pdf", { type: input.type ?? "application/pdf" }));
  if (input.label !== null) form.set("label", input.label ?? "1.0");
  const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
  return new Request(`${ORIGIN}/api/welcome-pack`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, origin: input.origin ?? ORIGIN, host: "portal.test" } });
}
const resendRequest = (recipient: unknown, origin = ORIGIN) => new Request(`${ORIGIN}/api/approvals/${ID}/welcome-pack/resend`, { method: "POST", headers: { origin, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify({ recipient }) });

test("pure checks: PDF bytes and type, size, label, stored file name", () => {
  assert.ok(isPdfBytes(TEST_PACK)); assert.ok(!isPdfBytes(new TextEncoder().encode("%PNG-")));
  assert.equal(checkPackFile({ name: "a.pdf", type: "application/pdf", size: TEST_PACK.length }, TEST_PACK), null);
  assert.ok(checkPackFile({ name: "a.pdf", type: "image/png", size: TEST_PACK.length }, TEST_PACK));
  assert.ok(checkPackFile({ name: "a.pdf", type: "application/pdf", size: 0 }, new Uint8Array()));
  assert.ok(checkPackFile({ name: "a.pdf", type: "application/pdf", size: 10 * 1024 * 1024 + 1 }, TEST_PACK));
  assert.deepEqual(checkLabel("  1.0  "), { label: "1.0" });
  assert.ok("error" in checkLabel("")); assert.ok("error" in checkLabel("x".repeat(41))); assert.deepEqual(checkLabel("x".repeat(40)), { label: "x".repeat(40) });
  assert.equal(packFileName("C:\\fakepath\\FXP Welcome Pack.pdf"), "FXP Welcome Pack.pdf");
  assert.equal(packFileName("<script>"), "script.pdf");
  assert.equal(packFileName(""), WELCOME_PACK_FILE_NAME);
});

test("upload: admins only; refuses a non-PDF, a fake PDF, over 10 MB and a missing label without changing anything; stores welcome-pack/<id>.pdf; the newest is current; activity row", async () => {
  const { proxy, database, files } = await setup();
  try {
    let n = 0;
    const deps = { database, files, now: () => NOW + n * 60_000, newId: () => `v${++n}` };
    const count = async () => (await database.prepare("SELECT COUNT(*) AS n FROM welcome_pack_versions").first<{ n: number }>())?.n;
    for (const user of [CLOSER, STAFF, null]) assert.equal((await packUploadRoute(await uploadRequest({ bytes: TEST_PACK }), deps, user)).status, user ? 403 : 401);
    assert.equal((await packUploadRoute(await uploadRequest({ bytes: TEST_PACK, origin: "https://evil.test" }), deps, ADMIN)).status, 403, "same origin only");
    assert.equal((await packUploadRoute(await uploadRequest({ bytes: TEST_PACK, type: "image/png", name: "a.png" }), deps, ADMIN)).status, 400);
    assert.equal((await packUploadRoute(await uploadRequest({ bytes: new TextEncoder().encode("not a pdf") }), deps, ADMIN)).status, 400, "the first bytes must be %PDF-");
    assert.equal((await packUploadRoute(await uploadRequest({ bytes: TEST_PACK, label: null }), deps, ADMIN)).status, 400);
    assert.equal((await packUploadRoute(await uploadRequest({ bytes: TEST_PACK, label: "x".repeat(41) }), deps, ADMIN)).status, 400);
    const big = new Uint8Array(10 * 1024 * 1024 + 1); big.set(TEST_PACK);
    assert.equal((await packUploadRoute(await uploadRequest({ bytes: big }), deps, ADMIN)).status, 413);
    assert.equal(await count(), 0, "a refused upload changes nothing");
    assert.equal((await files.list({ prefix: "welcome-pack/" })).objects.length, 0);

    const first = await packUploadRoute(await uploadRequest({ bytes: TEST_PACK, label: "1.0" }), deps, ADMIN);
    assert.equal(first.status, 200, await first.clone().text());
    const second = await (await packUploadRoute(await uploadRequest({ bytes: TEST_PACK, label: "1.1", name: "Pack v1.1.pdf" }), deps, ADMIN)).json() as { versions: { id: string; label: string; uploadedBy: string | null; fileName: string }[] };
    assert.deepEqual(second.versions.map(version => version.label), ["1.1", "1.0"], "newest first: the current one is the newest");
    assert.equal(second.versions[0]!.uploadedBy, "Lore"); assert.equal(second.versions[0]!.fileName, "Pack v1.1.pdf");
    const row = await database.prepare("SELECT r2_key, size_bytes, sha256 FROM welcome_pack_versions WHERE id = ?").bind(second.versions[0]!.id).first<{ r2_key: string; size_bytes: number; sha256: string }>();
    assert.equal(row?.r2_key, `welcome-pack/${second.versions[0]!.id}.pdf`); assert.equal(row?.size_bytes, TEST_PACK.length); assert.match(row?.sha256 ?? "", /^[0-9a-f]{64}$/);
    assert.ok(await files.get(row!.r2_key), "the file is stored; old versions stay");
    assert.equal((await files.list({ prefix: "welcome-pack/" })).objects.length, 2);
    const list = await (await packListRoute(new Request(`${ORIGIN}/api/welcome-pack`), deps, ADMIN)).json() as { versions: unknown[] };
    assert.equal(list.versions.length, 2);
    assert.equal((await packListRoute(new Request(`${ORIGIN}/api/welcome-pack`), deps, CLOSER)).status, 403);

    // The activity log: source welcome_pack, /activity only.
    const page = await activityPage(database, { page: 1, size: 50 }, "UTC");
    assert.ok(page.entries.some(entry => entry.title === "Welcome Pack v1.1 uploaded"), JSON.stringify(page.entries.map(entry => entry.title)));
  } finally { await proxy.dispose(); }
});

test("file route: admins get the stored version inline or as a download (private, nosniff); anyone else and unknown ids get 404; the public /welcome/ prefix never holds it", async () => {
  const { proxy, database, files } = await setup();
  try {
    const id = await seedWelcomePack(database, files);
    const get = (user: typeof ADMIN | typeof CLOSER | null, query = "", versionId = id) => packFileRoute(new Request(`${ORIGIN}/api/welcome-pack/${versionId}${query}`), { database, files }, user, versionId);
    const inline = await get(ADMIN);
    assert.equal(inline.status, 200); assert.match(inline.headers.get("content-disposition") ?? "", /^inline;/);
    assert.equal(inline.headers.get("cache-control"), "private, no-store"); assert.equal(inline.headers.get("x-content-type-options"), "nosniff");
    assert.equal(Buffer.from(await inline.arrayBuffer()).toString("latin1"), Buffer.from(TEST_PACK).toString("latin1"));
    assert.match((await get(ADMIN, "?download=1")).headers.get("content-disposition") ?? "", /^attachment;/);
    for (const user of [CLOSER, STAFF, null]) assert.equal((await get(user as typeof ADMIN | null)).status, 404);
    assert.equal((await get(ADMIN, "", "nope")).status, 404);
    assert.equal((await files.list({ prefix: "welcome/" })).objects.length, 0);
  } finally { await proxy.dispose(); }
});

test("no version uploaded (decision D2): the welcome goes at once without the pack; a missing row per recipient, one event, a notice to each admin; the review shows the warning", async () => {
  const { proxy, database, sent, flow, sends } = await setup();
  try {
    await quietly(() => setupParent(flow, ID, null, { email: "gina@example.test", name: "Gina" }));
    sent.length = 0;
    // The parent was linked before the welcome here; the welcome sends both.
    await database.prepare("DELETE FROM welcome_pack_sends").run();
    assert.equal(await quietly(() => welcome(flow, ID)), true);
    const player = sent.find(mail => mail.to === PLAYER_EMAIL)!, parent = sent.find(mail => mail.to === "gina@example.test")!;
    assert.equal(player.attachments, undefined); assert.equal(parent.attachments, undefined);
    assert.doesNotMatch(parent.text, new RegExp(PARENT_PACK_LINE), "no 'attached' line without the pack");
    assert.deepEqual(await sends(), ["player:welcome:missing", "parent:welcome:missing"]);
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM plan_events WHERE submission_id = ? AND kind = 'welcome_pack_missing'").bind(ID).first<{ n: number }>())?.n, 1);
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM notifications WHERE kind = 'welcome_pack_missing'").first<{ n: number }>())?.n, 2, "both active admins");
    const review = (await planReview(database, ID, { id: "lore", reviewer: true, admin: true, welcomePack: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))!;
    assert.equal(review.welcomePack.missing, true); assert.equal(review.welcomePack.noVersion, true); assert.equal(review.welcomePack.canResend, true); assert.equal(review.welcomePack.parent, true);
    assert.equal((await planReview(database, ID, { id: "lore", reviewer: true, admin: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))!.welcomePack.canResend, false, "only welcomePack.manage may resend");
  } finally { await proxy.dispose(); }
});

test("a parent invited after Funds received gets the pack on the set-password email (kind parent_invite), once; the You're in parent step then sends no second pack", async () => {
  const { proxy, database, sent, flow, files, sends } = await setup();
  try {
    await seedWelcomePack(database, files);
    // The welcome went to the player first (no parent yet).
    assert.equal(await quietly(() => welcome(flow, ID)), true);
    sent.length = 0;
    await database.prepare("UPDATE payment_plans SET welcome_sent_at = NULL WHERE submission_id = ?").bind(ID).run();
    const { outcome } = await quietly(() => setupParent(flow, ID, "lore", { email: "gina@example.test", name: "Gina" }));
    assert.equal(outcome, "link_sent");
    const invite = sent.find(mail => mail.to === "gina@example.test")!;
    assert.equal(invite.subject, PARENT_INVITE_SUBJECT);
    assert.deepEqual(invite.attachments?.map(file => file.filename), [WELCOME_PACK_FILE_NAME]);
    assert.match(invite.text, /Gina, your parent login is ready\./); assert.match(invite.text, /Welcome Pack is attached\./); assert.doesNotMatch(invite.text, /your child|Hi Gina/);
    assert.deepEqual(await sends(), ["player:welcome:attached", "parent:parent_invite:attached"]);
    // A welcome retry that now finds the parent: the parent's You're in goes without a second pack.
    sent.length = 0;
    await database.prepare("DELETE FROM scheduled_sends WHERE key LIKE 'welcome:%'").run();
    assert.equal(await quietly(() => welcome(flow, ID)), true);
    const youreIn = sent.find(mail => mail.to === "gina@example.test")!;
    assert.equal(youreIn.attachments, undefined, "the unique index: one automatic pack per recipient");
    assert.equal((await sends()).length, 2);
  } finally { await proxy.dispose(); }
});

test("spec 6.3: the Welcome Pack goes attached to You're in (player, parent) and the parent set-password email, once each; the stand-alone Welcome Pack emails never send", async () => {
  const { proxy, database, sent, flow, files, sends } = await setup();
  try {
    await seedWelcomePack(database, files);
    // A parent linked before Funds received is invited by the letter flow; here the parent is linked after it: set-password email with the pack.
    assert.equal(await quietly(() => welcome(flow, ID)), true);
    assert.equal((await quietly(() => setupParent(flow, ID, "lore", { email: "gina@example.test", name: "Gina" }))).outcome, "link_sent");
    // The welcome retries and the parent setup is asked again: still one pack per recipient.
    await database.prepare("UPDATE payment_plans SET welcome_sent_at = NULL WHERE submission_id = ?").bind(ID).run();
    await database.prepare("DELETE FROM scheduled_sends WHERE key LIKE 'welcome:%'").run();
    await quietly(() => welcome(flow, ID));
    await quietly(() => setupParent(flow, ID, "lore", { email: "gina@example.test", name: "Gina" }));
    assert.ok(!sent.some(mail => mail.subject === WELCOME_PACK_SUBJECT), "no stand-alone Welcome Pack email");
    const packed = sent.filter(mail => mail.attachments?.some(file => file.filename === WELCOME_PACK_FILE_NAME));
    assert.deepEqual(packed.map(mail => mail.to).sort(), [PLAYER_EMAIL, "gina@example.test"].sort(), "one pack per recipient");
    assert.equal(packed.find(mail => mail.to === PLAYER_EMAIL)!.subject.includes("in"), true);
    assert.deepEqual(await sends(), ["player:welcome:attached", "parent:parent_invite:attached"]);
  } finally { await proxy.dispose(); }
});

test("decision D4: a parent already active when linked after Funds received gets their You're in with the pack attached once (no stand-alone Welcome Pack email, spec 6.3)", async () => {
  const { proxy, database, sent, flow, files, sends } = await setup();
  try {
    await seedWelcomePack(database, files);
    await database.prepare("INSERT INTO account(id,name,email,role,status) VALUES ('pa','Pat Active','active.parent@example.test','parent','active')").run();
    const { outcome } = await quietly(() => setupParent(flow, ID, "lore", { email: "active.parent@example.test", name: "Pat" }));
    assert.equal(outcome, "linked_pack_sent");
    const mails = sent.filter(mail => mail.to === "active.parent@example.test");
    assert.equal(mails.length, 1); assert.match(mails[0]!.subject, / is in$/); assert.notEqual(mails[0]!.subject, WELCOME_PACK_SUBJECT); assert.match(mails[0]!.text, /Welcome Pack is attached/);
    assert.deepEqual(mails[0]!.attachments?.map(file => file.filename), [WELCOME_PACK_FILE_NAME]);
    assert.deepEqual(await sends(), ["parent:parent_invite:attached"]);
    assert.equal((await quietly(() => setupParent(flow, ID, "lore", { email: "active.parent@example.test", name: "Pat" }))).outcome, "linked", "already sent: no pack email due");
    assert.equal(sent.filter(mail => mail.to === "active.parent@example.test").length, 1, "once");
  } finally { await proxy.dispose(); }
});

test("QA #316: Invite parent's message for an already-active parent says what happened to the Welcome Pack in each case", async () => {
  const { proxy, database, sent, flow, files } = await setup();
  try {
    await database.prepare("INSERT INTO account(id,name,email,role,status) VALUES ('pa','Pat Active','active.parent@example.test','parent','active')").run();
    const invite = async () => {
      const response = await quietly(() => loginAction(new Request(`${ORIGIN}/api/approvals/${ID}/login`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify({ action: "invite_parent", email: "active.parent@example.test", name: "Pat" }) }), flow, ADMIN, ID));
      return { status: response.status, message: (await response.json() as { message: string }).message };
    };
    const remove = () => quietly(() => loginAction(new Request(`${ORIGIN}/api/approvals/${ID}/login`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify({ action: "remove_parent" }) }), flow, ADMIN, ID));
    const LINKED = "The parent was linked. They already have a login, so no email was sent.";
    // Before Funds received: no pack email is due, the old text.
    await database.prepare("UPDATE payment_plans SET funds_received_at = NULL WHERE submission_id = ?").bind(ID).run();
    assert.deepEqual(await invite(), { status: 200, message: LINKED });
    await remove();
    await database.prepare("UPDATE payment_plans SET funds_received_at = ? WHERE submission_id = ?").bind(new Date(NOW).toISOString(), ID).run();
    // After Funds received, no version uploaded: nothing sent, and the message says so.
    assert.deepEqual(await invite(), { status: 200, message: "The parent was linked. They already have a login. No Welcome Pack is uploaded, so nothing was sent: upload one in Settings, then use Resend Welcome Pack." });
    assert.equal(sent.filter(mail => mail.to === "active.parent@example.test").length, 0);
    await remove(); await database.prepare("DELETE FROM welcome_pack_sends").run();
    // A version whose file cannot be read: not sent, Resend suggested.
    await seedWelcomePack(database, files, { id: "lost" }); await files.delete("welcome-pack/lost.pdf");
    assert.match((await invite()).message, /could not be sent\. Use Resend Welcome Pack/);
    await remove(); await database.prepare("DELETE FROM welcome_pack_sends").run();
    // A readable version: the pack email went.
    await seedWelcomePack(database, files, { id: "v2", at: "2026-11-02T00:00:00.000Z" });
    assert.deepEqual(await invite(), { status: 200, message: "The parent was linked. They already have a login, so we sent them the Welcome Pack." });
    assert.equal(sent.filter(mail => mail.to === "active.parent@example.test" && mail.attachments?.length === 1 && / is in$/.test(mail.subject)).length, 1);
    // Linked again after it was sent: no second email, the old text.
    await remove();
    assert.deepEqual(await invite(), { status: 200, message: LINKED });
    assert.equal(sent.filter(mail => mail.to === "active.parent@example.test").length, 1);
  } finally { await proxy.dispose(); }
});

test("resend: admins only, after Funds received; the current pack attached through the logged send; a resend row and event; 409 without a pack; the payer is never a recipient", async () => {
  const { proxy, database, sent, flow, files, sends } = await setup();
  try {
    const call = (user: typeof ADMIN | null, recipient: unknown = "player", origin?: string) => quietly(() => packResendRoute(resendRequest(recipient, origin), flow, user, ID));
    assert.equal((await call(ADMIN)).status, 409, "no pack uploaded");
    await seedWelcomePack(database, files);
    for (const user of [CLOSER, STAFF]) assert.equal((await call(user as typeof ADMIN)).status, 403);
    assert.equal((await call(null)).status, 401);
    assert.equal((await call(ADMIN, "player", "https://evil.test")).status, 403);
    assert.equal((await call(ADMIN, "payer")).status, 400);
    assert.equal((await call(ADMIN, "parent")).status, 409, "no parent linked");
    const answer = await call(ADMIN);
    assert.equal(answer.status, 200, await answer.clone().text());
    const body = await answer.json() as { message: string; review: { welcomePack: { sends: unknown[] } } };
    assert.equal(body.review.welcomePack.sends.length, 1);
    const mail = sent.find(item => item.to === PLAYER_EMAIL)!;
    assert.notEqual(mail.subject, WELCOME_PACK_SUBJECT, "spec 6.3: no stand-alone Welcome Pack email"); assert.match(mail.text, /Your Welcome Pack is attached\./);
    assert.deepEqual(mail.attachments?.map(file => file.filename), [WELCOME_PACK_FILE_NAME]);
    assert.deepEqual(await sends(), ["player:resend:attached"]);
    const event = await database.prepare("SELECT actor_user_id, detail_json FROM plan_events WHERE submission_id = ? AND kind = 'welcome_pack_resent'").bind(ID).first<{ actor_user_id: string; detail_json: string }>();
    assert.equal(event?.actor_user_id, "lore"); assert.equal((JSON.parse(event!.detail_json) as { recipient: string }).recipient, "player");
    const evidence = await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = 'email_sent' AND json_extract(detail_json, '$.template') = 'welcome_pack_resend'").bind(ID).first<{ detail_json: string }>();
    assert.deepEqual((JSON.parse(evidence!.detail_json) as { attachments: string[] }).attachments, [WELCOME_PACK_FILE_NAME]);
    // A second resend is allowed (resends are not limited).
    assert.equal((await call(ADMIN)).status, 200);
    // Before Funds received: 409.
    await database.prepare("UPDATE payment_plans SET funds_received_at = NULL WHERE submission_id = ?").bind(ID).run();
    assert.equal((await call(ADMIN)).status, 409);
    // The mail guard: a refused address is a 422 and writes no row.
    await database.prepare("UPDATE payment_plans SET funds_received_at = ? WHERE submission_id = ?").bind(new Date(NOW).toISOString(), ID).run();
    const staging: FlowDeps = { ...flow, environment: "staging", testRecipients: [] };
    assert.equal((await quietly(() => packResendRoute(resendRequest("player"), staging, ADMIN, ID))).status, 422);
    assert.equal((await sends()).length, 2);
  } finally { await proxy.dispose(); }
});

test("local QA capture mailer: keeps the guard, prints only the subject and attachment names, refuses production", async () => {
  const lines: string[] = [];
  const mailer = captureMailer("local", ["delivered@resend.dev"], line => lines.push(line));
  await mailer({ to: "delivered+qa@resend.dev", subject: "Hi", html: "<p>secret body</p>", text: "secret body", attachments: [{ filename: WELCOME_PACK_FILE_NAME, content: "eA==" }] });
  assert.deepEqual(JSON.parse(lines[0]!), { event: "local_mail_captured", subject: "[local] Hi", attachments: [WELCOME_PACK_FILE_NAME] });
  await assert.rejects(mailer({ to: "someone@example.test", subject: "x", html: "", text: "" }));
  assert.throws(() => captureMailer("production", []));
});
