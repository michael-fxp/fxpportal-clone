import assert from "node:assert/strict";
import test from "node:test";
import { POST as decision } from "../src/app/api/player/cv/decision/route";
import { POST as reviewUpload } from "../src/app/api/cv-review/[id]/file/route";
import { POST as replaceCv } from "../src/app/api/cv-review/[id]/update-request/replace/route";
import { POST as reviewRegenerate } from "../src/app/api/cv-review/[id]/regenerate/route";
import { POST as reviewStatus } from "../src/app/api/cv-review/[id]/status/route";
import { createAccountAuth } from "../src/server/account-auth";
import { CV_UPLOAD_FIRST, cvPdfRef } from "../src/server/cv";
import { CV_NOTICES, CV_TAB_PATH, cvEventKey, cvNoticeId, cvPlayerNotice, cvReviewPath } from "../src/server/cv-notices";
import { regenerateCvForApprovedVideo } from "../src/server/cv-versions";
import { resetFieldCache } from "../src/server/ghl";
import { hashPassword } from "../src/server/password";
import { listNotifications, markGuardianNoticesRead } from "../src/server/notifications";
import { PLAYER_ONLY_NOTICE_KINDS } from "../src/lib/portal-context";
import { readCvAnswers } from "../src/lib/cv-answers";
import { openPortalDb, carryOverPasswords, TEST_SECRET } from "./portal-db";

/*
 * Issue #269: in-app notices for CV moves, through the real route handlers on a local D1 and R2. GHL is a read-only stub and Resend the fake mailer, both answered by a fake fetch: nothing
 * leaves the process. Each move writes its notice once; a retried move (409) or a replayed notice write adds nothing; the emails that existed before still go.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", STUB = "http://127.0.0.1:9", PASSWORD = "cv-notice-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");
const ENV = { APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "test-token", GHL_LOCATION_ID: "loc", GHL_API_BASE: STUB, APP_ENV: "production", BETTER_AUTH_SECRET: TEST_SECRET, RESEND_API_KEY: "test-key", RESEND_MAIL_FROM: "portal@example.test" };
const PDF = new TextEncoder().encode("%PDF-1.7 sample");

const contacts: Record<string, Record<string, unknown>> = {};
const realFetch = globalThis.fetch, mails: { to: string[]; subject: string; html?: string; text?: string }[] = [];
test.before(() => {
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    if (url === "https://api.resend.com/emails") { mails.push(JSON.parse(String(init?.body)) as typeof mails[number]); return Response.json({ id: "m1" }); }
    if (!url.startsWith(STUB)) throw new Error("Network is off in tests.");
    const path = url.slice(STUB.length);
    if (path.startsWith("/locations/")) return Response.json({ customFields: [{ id: "cvf", name: "CV Link" }] });
    const contact = contacts[decodeURIComponent(path.replace("/contacts/", ""))];
    return contact ? Response.json({ contact }) : new Response("missing", { status: 400 });
  }) as typeof fetch;
});
test.after(() => { globalThis.fetch = realFetch; });

async function signedIn(database: D1Database, id: string, role: string) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,?,'active',1,?,0,0)").bind(id, id, `${id}@example.test`, role, await hashPassword(PASSWORD)).run();
  await carryOverPasswords(database);
  const login = await createAccountAuth(database, { APP_URL: LOCAL }).handler(new Request(`${LOCAL}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: `${id}@example.test`, password: PASSWORD }) }));
  assert.equal(login.status, 200, `${id} signs in`);
  return login.headers.get("set-cookie")!.split(";")[0];
}
async function player(database: D1Database, id: string) {
  const cookie = await signedIn(database, id, "player"), at = "2026-09-01T10:00:00.000Z";
  contacts[`c-${id}`] = { id: `c-${id}`, type: "customer", contactName: `Player ${id}`, email: `${id}@example.test`, tags: [] };
  await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id) VALUES (?,?,?,?,?,?,'{}','[]','approved',?)").bind(`s-${id}`, at, at, at, `${id}@example.test`, `c-${id}`, id).run();
  return cookie;
}
const headers = (cookie: string, extra: Record<string, string> = {}) => ({ host: "portal.test", origin: ORIGIN, ...(cookie ? { cookie } : {}), ...extra });
const post = (path: string, cookie: string, body?: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: headers(cookie, body === undefined ? {} : { "content-type": "application/json" }), body: body === undefined ? undefined : JSON.stringify(body) });
async function multipart(path: string, cookie: string) {
  const form = new FormData();
  form.append("file", new File([PDF], "made.pdf", { type: "application/pdf" }));
  const probe = new Response(form), body = await probe.arrayBuffer();
  return new Request(`${ORIGIN}${path}`, { method: "POST", headers: headers(cookie, { "content-type": probe.headers.get("content-type")!, "content-length": String(body.byteLength) }), body });
}
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const pdfRefOf = async (database: D1Database, id: string) => cvPdfRef((await database.prepare("SELECT file_key FROM player_cvs WHERE contact_id = ?").bind(id).first<{ file_key: string }>())!.file_key);
const decide = async (database: D1Database, cookie: string, id: string, body: Record<string, unknown>) => decision(post("/api/player/cv/decision", cookie, { ...body, pdfRef: await pdfRefOf(database, id) }));
type Row = { account_id: string; kind: string; title: string; body: string | null; href: string | null };
const notices = async (database: D1Database, kind?: string) => (await database.prepare(`SELECT account_id, kind, title, body, href FROM notifications ${kind ? "WHERE kind = ?" : ""} ORDER BY account_id, created_at, rowid`).bind(...(kind ? [kind] : [])).all<Row>()).results;
/** The time of the newest move of this contact to `to`, which is the notice's event key time. */
const lastMove = async (database: D1Database, id: string, to: string) => (await database.prepare("SELECT from_status, created_at FROM player_cv_events WHERE contact_id = ? AND to_status = ? ORDER BY rowid DESC LIMIT 1").bind(id, to).first<{ from_status: string; created_at: string }>())!;

async function withPortal(run: (portal: { database: D1Database; files: R2Bucket }) => Promise<void>) {
  const { proxy, database, files } = await openPortalDb(), global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env: { DB: database, PORTAL_FILES: files, ...ENV }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  mails.length = 0; resetFieldCache();
  try { await run({ database, files }); } finally { global[CONTEXT] = previous; await proxy.dispose(); }
}

/** A CV row in `status`, with a stored PDF, as an older flow left it; no portal answers row (a legacy CV), so every admin move in the table is open. */
async function seedCv(database: D1Database, files: R2Bucket, contactId: string, accountId: string, status: string, source = "own") {
  const at = "2026-09-01T10:00:00.000Z", key = `cv/${contactId}/0123456789abcdef0123456789abcdef.pdf`;
  await files.put(key, PDF, { httpMetadata: { contentType: "application/pdf" } });
  await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES (?,?,?,?,?,?,'cv.pdf',?,?)").bind(contactId, accountId, `Player ${accountId}`, source, status, key, at, at).run();
  await database.prepare("INSERT INTO player_cv_events(contact_id,actor_account_id,from_status,to_status,note,created_at) VALUES (?,?,'not_started',?,NULL,?)").bind(contactId, accountId, status, at).run();
}

/** Replays the player notice of the newest move to `to`, as a retried write would: same kind, same event key, same recipient. */
async function replayPlayerNotice(database: D1Database, contactId: string, accountId: string, to: string, kind: Parameters<typeof cvPlayerNotice>[1]["kind"]) {
  const move = await lastMove(database, contactId, to);
  await (await cvPlayerNotice(database, { kind, eventKey: cvEventKey(contactId, move.from_status, to, move.created_at), accountId, at: move.created_at })).run();
}

test("the notice ID is fixed per kind, event and recipient, and fits the read route's 64 characters", async () => {
  const one = await cvNoticeId("cv_ready", "c-1|for_review>ready_for_player|t", "ann");
  assert.equal(one, await cvNoticeId("cv_ready", "c-1|for_review>ready_for_player|t", "ann"));
  assert.match(one, /^cv-[0-9a-f]{40}$/);
  assert.notEqual(one, await cvNoticeId("cv_ready", "c-1|for_review>ready_for_player|t", "bob"), "per recipient");
  assert.notEqual(one, await cvNoticeId("cv_revised", "c-1|for_review>ready_for_player|t", "ann"), "per kind");
  assert.notEqual(one, await cvNoticeId("cv_ready", "c-1|for_review>ready_for_player|u", "ann"), "per event");
  assert.equal(cvReviewPath("c 1"), "/cv-review/c%201");
});

test("admin uploads the PDF: the player gets one 'ready' notice linking to the CV tab and the email; a change request notifies each admin once; the revised PDF is 'revised'; retries add nothing", async () => {
  await withPortal(async ({ database, files }) => {
    const ann = await player(database, "ann"), admin = await signedIn(database, "admin-a", "admin");
    await signedIn(database, "admin-b", "admin");
    await seedCv(database, files, "c-ann", "ann", "for_review", "generated");

    const sent = await reviewUpload(await multipart("/api/cv-review/c-ann/file", admin), params("c-ann"));
    assert.equal(sent.status, 200); assert.equal((await sent.json() as { mail: string }).mail, "sent");
    assert.equal(mails.length, 1, "the email still goes"); assert.deepEqual(mails[0].to, ["ann@example.test"]);
    assert.deepEqual(await notices(database), [{ account_id: "ann", kind: "cv_ready", ...CV_NOTICES.cv_ready, href: CV_TAB_PATH }], "one notice, to the player only");
    await replayPlayerNotice(database, "c-ann", "ann", "ready_for_player", "cv_ready");
    assert.equal((await notices(database, "cv_ready")).length, 1, "a replayed write is ignored");
    assert.equal((await reviewUpload(await multipart("/api/cv-review/c-ann/file", admin), params("c-ann"))).status, 409, "a retried upload is stale");
    assert.equal((await notices(database)).length, 1, "and writes nothing"); assert.equal(mails.length, 1);

    assert.equal((await decide(database, ann, "c-ann", { action: "revise", note: "Fix my height." })).status, 200);
    const asks = await notices(database, "cv_change_request");
    assert.deepEqual(asks.map(row => [row.account_id, row.title, row.href]), [["admin-a", "Player ann asked for changes to their CV", "/cv-review/c-ann"], ["admin-b", "Player ann asked for changes to their CV", "/cv-review/c-ann"]], "one per admin, linking to CV Review");
    assert.ok(asks.every(row => !row.body?.includes("height")), "the note stays on the review page");
    assert.equal(mails.length, 1, "no email for a change request, as before");
    assert.equal((await decide(database, ann, "c-ann", { action: "revise", note: "Again." })).status, 409, "a retried decision is stale");
    assert.equal((await notices(database, "cv_change_request")).length, 2, "and writes nothing");

    const resent = await reviewUpload(await multipart("/api/cv-review/c-ann/file", admin), params("c-ann"));
    assert.equal(resent.status, 200); assert.equal(mails.length, 2, "the email for the revised PDF still goes");
    assert.deepEqual((await notices(database, "cv_revised")).map(row => [row.account_id, row.title, row.href]), [["ann", CV_NOTICES.cv_revised.title, CV_TAB_PATH]]);
    await replayPlayerNotice(database, "c-ann", "ann", "ready_for_player", "cv_revised");
    assert.equal((await notices(database, "cv_revised")).length, 1, "a replayed write is ignored");
    assert.equal((await notices(database, "cv_ready")).length, 1, "the first notice is unchanged");

    assert.equal((await decide(database, ann, "c-ann", { action: "approve" })).status, 200);
    assert.equal((await notices(database)).length, 4, "the player's own approval tells nobody in-app");
    assert.deepEqual(mails.slice(2).map(mail => [mail.to, mail.subject]), [[["ann@example.test"], "Your CV is approved"]], "email 20 follows the player's own approval too (issue #653 review)");
    assert.equal((await decide(database, ann, "c-ann", { action: "approve" })).status, 409, "a retried approval is stale");
    assert.equal(mails.length, 3, "and sends nothing more");
    const bell = await listNotifications(database, "ann");
    assert.equal(bell.unread, 2, "the player's bell counts the CV notices");
  });
});

/** A portal CV (a submitted answers row with the portal flow on) in `status`, with a stored PDF. */
async function seedPortalCv(database: D1Database, files: R2Bucket, contactId: string, accountId: string, status: string) {
  await seedCv(database, files, contactId, accountId, status, "generated");
  const answers = JSON.stringify({ ...readCvAnswers("{}"), name: `Player ${accountId}` }), at = "2026-09-01T10:00:00.000Z";
  await database.prepare("INSERT INTO player_cv_answers(contact_id,answers,revision,submitted_answers,submitted_revision,submission_id,portal_flow,submitted_at,updated_at) VALUES (?,?,1,?,1,'sub-1',1,?,?)").bind(contactId, answers, answers, at, at).run();
}

test("a portal CV in For Review: the admin cannot approve it before an upload (issue #653); the upload writes one 'ready' notice and one email, and a double click adds nothing", async () => {
  await withPortal(async ({ database, files }) => {
    await player(database, "ann"); const admin = await signedIn(database, "admin-a", "admin");
    await seedPortalCv(database, files, "c-ann", "ann", "for_review");

    const refused = await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "approved" }), params("c-ann"));
    assert.equal(refused.status, 409); assert.equal((await refused.json() as { error: string }).error, CV_UPLOAD_FIRST);
    assert.deepEqual(await notices(database), [], "a refused move tells nobody"); assert.equal(mails.length, 0);
    assert.equal((await database.prepare("SELECT status FROM player_cvs WHERE contact_id = 'c-ann'").first<{ status: string }>())?.status, "for_review");

    const first = await reviewUpload(await multipart("/api/cv-review/c-ann/file?submission=sub-1&heightChecked=1", admin), params("c-ann"));
    assert.equal(first.status, 200); assert.equal((await first.json() as { mail: string }).mail, "sent");
    assert.deepEqual(await notices(database), [{ account_id: "ann", kind: "cv_ready", ...CV_NOTICES.cv_ready, href: CV_TAB_PATH }], "one notice, to the player");
    assert.equal(mails.length, 1);
    const second = await reviewUpload(await multipart("/api/cv-review/c-ann/file?submission=sub-1&heightChecked=1", admin), params("c-ann"));
    assert.equal(second.status, 409, "the second click is stale");
    assert.equal((await notices(database)).length, 1, "and adds no notice"); assert.equal(mails.length, 1, "and no second email");
    assert.equal((await database.prepare("SELECT status FROM player_cvs WHERE contact_id = 'c-ann'").first<{ status: string }>())?.status, "ready_for_player");
  });
});

test("a portal change request is a note (issue #654): the admin is told once, the admin's upload moves it on with one 'revised' notice and one email, none of them mention the form, and a double click adds nothing", async () => {
  await withPortal(async ({ database, files }) => {
    const ann = await player(database, "ann"); const admin = await signedIn(database, "admin-a", "admin");
    await seedPortalCv(database, files, "c-ann", "ann", "ready_for_player");

    assert.equal((await decide(database, ann, "c-ann", { action: "revise", note: "Change my position to LB." })).status, 200);
    assert.deepEqual((await notices(database, "cv_change_request")).map(row => [row.account_id, row.href]), [["admin-a", "/cv-review/c-ann"]], "the admin hears of the note once");
    assert.equal(mails.length, 0);

    const first = await reviewUpload(await multipart("/api/cv-review/c-ann/file?submission=sub-1&heightChecked=1", admin), params("c-ann"));
    assert.equal(first.status, 200); assert.equal((await first.json() as { mail: string }).mail, "sent");
    assert.equal((await database.prepare("SELECT status FROM player_cvs WHERE contact_id = 'c-ann'").first<{ status: string }>())?.status, "ready_for_player");
    assert.deepEqual((await notices(database, "cv_revised")).map(row => [row.account_id, row.title, row.body, row.href]), [["ann", CV_NOTICES.cv_revised.title, CV_NOTICES.cv_revised.body, CV_TAB_PATH]]);
    assert.equal(mails.length, 1, "one email");
    const second = await reviewUpload(await multipart("/api/cv-review/c-ann/file?submission=sub-1&heightChecked=1", admin), params("c-ann"));
    assert.equal(second.status, 409, "the second click is stale");
    assert.equal((await notices(database, "cv_revised")).length, 1); assert.equal(mails.length, 1);

    const words = [CV_NOTICES.cv_revised.title, CV_NOTICES.cv_revised.body, CV_NOTICES.cv_changes_requested.title, CV_NOTICES.cv_changes_requested.body, mails[0].subject, mails[0].text ?? "", (mails[0].html ?? "").replace(/<[^>]*>/g, " ")].join(" ");
    assert.match(words, /Approve it or ask for another change/); assert.match(words, /check every detail/i, "the email's words are in what was checked");
    assert.doesNotMatch(words, /\bform\b|send (it|them) again|resubmit/i, "neither the notices nor the email send the player back to the form");
  });
});

test("a failed check: one 'needs a change' notice and the email, as before; a retry adds nothing", async () => {
  await withPortal(async ({ database, files }) => {
    await player(database, "ann"); const admin = await signedIn(database, "admin-a", "admin");
    await seedCv(database, files, "c-ann", "ann", "own_check");
    const failed = await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "own_failed", note: "Please add your position." }), params("c-ann"));
    assert.equal(failed.status, 200); assert.equal((await failed.json() as { mail: string }).mail, "sent");
    assert.equal(mails.length, 1, "the email still goes");
    const rows = await notices(database);
    assert.deepEqual(rows, [{ account_id: "ann", kind: "cv_failed", ...CV_NOTICES.cv_failed, href: CV_TAB_PATH }]);
    assert.ok(!rows[0].body?.includes("position"), "the note stays in the portal");
    await replayPlayerNotice(database, "c-ann", "ann", "own_failed", "cv_failed");
    assert.equal((await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "own_failed", note: "Again." }), params("c-ann"))).status, 409);
    assert.equal((await notices(database)).length, 1, "neither a replayed write nor a retried move adds one"); assert.equal(mails.length, 1);
  });
});

test("the admin approves the CV, or asks for changes: the player gets one notice each; only the approval emails (issue #337); a retry adds nothing", async () => {
  await withPortal(async ({ database, files }) => {
    await player(database, "ann"); await player(database, "bob"); const admin = await signedIn(database, "admin-a", "admin");
    await seedCv(database, files, "c-ann", "ann", "for_review", "generated");
    await seedCv(database, files, "c-bob", "bob", "for_review", "generated");

    assert.equal((await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "approved" }), params("c-ann"))).status, 200);
    assert.deepEqual(await notices(database), [{ account_id: "ann", kind: "cv_approved", ...CV_NOTICES.cv_approved, href: CV_TAB_PATH }]);
    await replayPlayerNotice(database, "c-ann", "ann", "approved", "cv_approved");
    assert.equal((await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "approved" }), params("c-ann"))).status, 409);
    assert.equal((await notices(database, "cv_approved")).length, 1, "neither a replayed write nor a retried move adds one");

    assert.equal((await reviewStatus(post("/api/cv-review/c-bob/status", admin, { to: "revision_requested", note: "Add your clubs." }), params("c-bob"))).status, 200);
    const asked = await notices(database, "cv_changes_requested");
    assert.deepEqual(asked, [{ account_id: "bob", kind: "cv_changes_requested", ...CV_NOTICES.cv_changes_requested, href: CV_TAB_PATH }]);
    await replayPlayerNotice(database, "c-bob", "bob", "revision_requested", "cv_changes_requested");
    assert.equal((await notices(database, "cv_changes_requested")).length, 1, "a replayed write is ignored");
    // Issue #337 (PR C): the approval sends email 20 once (the retried move is a 409 and sends nothing more); a change request sends no email, as before.
    assert.deepEqual(mails.map(mail => [mail.to, mail.subject]), [[["ann@example.test"], "Your CV is approved"]]);
  });
});

test("the manual For Review move of a legacy GHL form tells the player nothing, and an inactive player gets no notice", async () => {
  await withPortal(async ({ database, files }) => {
    await player(database, "ann"); await player(database, "bob"); const admin = await signedIn(database, "admin-a", "admin");
    await seedCv(database, files, "c-ann", "ann", "form_sent", "generated");
    assert.equal((await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "for_review" }), params("c-ann"))).status, 200);
    await seedCv(database, files, "c-bob", "bob", "for_review", "generated");
    await database.prepare("UPDATE account SET status = 'disabled' WHERE id = 'bob'").run();
    assert.equal((await reviewStatus(post("/api/cv-review/c-bob/status", admin, { to: "approved" }), params("c-bob"))).status, 200);
    assert.deepEqual(await notices(database), []);
  });
});

test("the CV regenerates after the video is approved: the player gets one notice per approved video, even when the regeneration is retried", async () => {
  await withPortal(async ({ database, files }) => {
    await player(database, "ann"); await signedIn(database, "admin-a", "admin");
    await seedCv(database, files, "c-ann", "ann", "approved", "generated");
    const answers = { ...readCvAnswers("{}"), name: "Player ann" };
    await database.prepare("INSERT INTO player_cv_answers(contact_id,answers,revision,submitted_answers,submitted_revision,submission_id,portal_flow,submitted_at,updated_at) VALUES ('c-ann',?,1,?,1,'sub-1',1,?,?)")
      .bind(JSON.stringify(answers), JSON.stringify(answers), "2026-09-01T10:00:00.000Z", "2026-09-01T10:00:00.000Z").run();
    const now = "2026-11-02T10:00:00.000Z";
    await database.prepare("INSERT INTO player_videos (id, ghl_contact_id, player_name, status, on_screen_label, clip_note, revision_count, created_at, updated_at) VALUES ('vid-1', 'c-ann', 'Player ann', 'player_review', '', '', 0, ?, ?)").bind(now, now).run();
    await database.prepare("INSERT INTO player_video_files (id, video_id, kind, url, created_at) VALUES ('vf-1', 'vid-1', 'final', 'https://youtu.be/fxp-269', ?)").bind(now).run();

    assert.ok(await regenerateCvForApprovedVideo(database, files, "vid-1", "admin-a"), "regenerated");
    assert.deepEqual(await notices(database), [{ account_id: "ann", kind: "cv_regenerated", ...CV_NOTICES.cv_regenerated, href: CV_TAB_PATH }]);
    assert.ok(await regenerateCvForApprovedVideo(database, files, "vid-1", "admin-a"), "a retry regenerates again");
    assert.equal((await notices(database)).length, 1, "but the notice is written once");
    assert.equal(mails.length, 0, "no email, as before");
  });
});

test("a highlight video approved after the admin uploaded the CV leaves the uploaded PDF alone and tells each admin once (issue #653 review)", async () => {
  await withPortal(async ({ database, files }) => {
    await player(database, "ann"); await signedIn(database, "admin-a", "admin"); await signedIn(database, "admin-b", "admin");
    await seedPortalCv(database, files, "c-ann", "ann", "ready_for_player");
    const key = (await database.prepare("SELECT file_key FROM player_cvs WHERE contact_id = 'c-ann'").first<{ file_key: string }>())!.file_key, now = "2026-11-02T10:00:00.000Z";
    await database.prepare("INSERT INTO player_cv_versions (id, contact_id, version_number, file_key, file_name, highlight_video_url, trigger, created_by, created_at) VALUES ('ver-1', 'c-ann', 1, ?, 'made.pdf', NULL, 'admin_upload', 'admin-a', ?)").bind(key, now).run();
    await database.prepare("INSERT INTO player_videos (id, ghl_contact_id, player_name, status, on_screen_label, clip_note, revision_count, created_at, updated_at) VALUES ('vid-1', 'c-ann', 'Player ann', 'player_review', '', '', 0, ?, ?)").bind(now, now).run();
    await database.prepare("INSERT INTO player_video_files (id, video_id, kind, url, created_at) VALUES ('vf-1', 'vid-1', 'final', 'https://youtu.be/fxp-653', ?)").bind(now).run();

    assert.equal(await regenerateCvForApprovedVideo(database, files, "vid-1", "admin-a"), null, "nothing is regenerated");
    assert.equal((await database.prepare("SELECT file_key FROM player_cvs WHERE contact_id = 'c-ann'").first<{ file_key: string }>())!.file_key, key, "the uploaded PDF is still the CV");
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM player_cv_versions WHERE contact_id = 'c-ann'").first<{ n: number }>())!.n, 1, "and no version was added");
    assert.deepEqual((await notices(database, "cv_video_link_needed")).map(row => [row.account_id, row.title, row.href]), [["admin-a", "Player ann's highlight video was approved", "/cv-review/c-ann"], ["admin-b", "Player ann's highlight video was approved", "/cv-review/c-ann"]]);
    assert.equal(await regenerateCvForApprovedVideo(database, files, "vid-1", "admin-a"), null, "a retry");
    assert.equal((await notices(database)).length, 2, "writes no notice twice, and the player is told nothing");
  });
});

test("Regenerate follows the table: a portal CV in For Review or Approved regenerates; in Ready for the player or For Revision it is refused with 409 and nothing changes (issue #653 review)", async () => {
  await withPortal(async ({ database, files }) => {
    await player(database, "ann"); const admin = await signedIn(database, "admin-a", "admin");
    await seedPortalCv(database, files, "c-ann", "ann", "for_review");
    const fileKey = async () => (await database.prepare("SELECT file_key FROM player_cvs WHERE contact_id = 'c-ann'").first<{ file_key: string }>())!.file_key, first = await fileKey();
    assert.equal((await reviewRegenerate(post("/api/cv-review/c-ann/regenerate", admin, {}), params("c-ann"))).status, 200, "For Review");
    const second = await fileKey();
    assert.notEqual(second, first, "a new PDF replaced the file");
    for (const status of ["ready_for_player", "revision_requested"]) {
      await database.prepare("UPDATE player_cvs SET status = ? WHERE contact_id = 'c-ann'").bind(status).run();
      assert.equal((await reviewRegenerate(post("/api/cv-review/c-ann/regenerate", admin, {}), params("c-ann"))).status, 409, status);
      assert.equal(await fileKey(), second, `${status}: the PDF is untouched`);
    }
    await database.prepare("UPDATE player_cvs SET status = 'approved', approved_at = '2026-09-02T10:00:00.000Z' WHERE contact_id = 'c-ann'").run();
    assert.equal((await reviewRegenerate(post("/api/cv-review/c-ann/regenerate", admin, {}), params("c-ann"))).status, 200, "Approved");
  });
});

/* ---------- Issue #655: a notice on every admin upload ---------- */

const upload = async (admin: string, id: string, query = "") => reviewUpload(await multipart(`/api/cv-review/${id}/file${query}`, admin), params(id));
const kindsOf = async (database: D1Database, accountId: string) => (await database.prepare("SELECT kind FROM notifications WHERE account_id = ? ORDER BY created_at, rowid").bind(accountId).all<{ kind: string }>()).results.map(row => row.kind);

test("every admin PDF upload tells the player exactly once: ready, revised, and updated on a replaced approved CV; a double click or a retry adds nothing", async () => {
  await withPortal(async ({ database, files }) => {
    const ann = await player(database, "ann"), admin = await signedIn(database, "admin-a", "admin");
    await seedPortalCv(database, files, "c-ann", "ann", "for_review");
    // Two clicks at the same moment: one upload moves the CV, the other is stale.
    const first = await Promise.all([upload(admin, "c-ann", "?submission=sub-1&heightChecked=1"), upload(admin, "c-ann", "?submission=sub-1&heightChecked=1")]);
    assert.deepEqual(first.map(response => response.status).sort(), [200, 409], "one upload lands, the double click is refused");
    assert.deepEqual(await kindsOf(database, "ann"), ["cv_ready"], "one 'ready' notice");
    assert.equal((await upload(admin, "c-ann", "?submission=sub-1&heightChecked=1")).status, 409, "a retry later is stale too");
    assert.deepEqual(await kindsOf(database, "ann"), ["cv_ready"]);

    assert.equal((await decide(database, ann, "c-ann", { action: "revise", note: "Change my position." })).status, 200);
    const second = await Promise.all([upload(admin, "c-ann", "?submission=sub-1&heightChecked=1"), upload(admin, "c-ann", "?submission=sub-1&heightChecked=1")]);
    assert.deepEqual(second.map(response => response.status).sort(), [200, 409]);
    assert.deepEqual(await kindsOf(database, "ann"), ["cv_ready", "cv_revised"], "the revised PDF adds one 'revised' notice");

    assert.equal((await decide(database, ann, "c-ann", { action: "approve" })).status, 200);
    assert.deepEqual(await kindsOf(database, "ann"), ["cv_ready", "cv_revised"], "the player's own approval adds none");
    await database.prepare("INSERT INTO player_cv_update_requests(id, contact_id, account_id, note, status, created_at) VALUES ('req-1', 'c-ann', 'ann', 'New club.', 'open', '2026-10-01T10:00:00.000Z')").run();
    const replaced = await Promise.all([replaceCv(await multipart("/api/cv-review/c-ann/update-request/replace", admin), params("c-ann")), replaceCv(await multipart("/api/cv-review/c-ann/update-request/replace", admin), params("c-ann"))]);
    assert.deepEqual(replaced.map(response => response.status).sort(), [200, 409], "the replacement lands once");
    assert.deepEqual(await kindsOf(database, "ann"), ["cv_ready", "cv_revised", "cv_updated"], "and tells the player once");
    assert.deepEqual((await database.prepare("SELECT kind, href FROM notifications WHERE account_id = 'ann' ORDER BY created_at, rowid").all<{ kind: string; href: string }>()).results.map(row => [row.kind, row.href]),
      [["cv_ready", CV_TAB_PATH], ["cv_revised", CV_TAB_PATH], ["cv_updated", "/player/profile"]], "each links to where the player acts");
  });
});

test("a player invited without a password still gets the notice, stored for their first sign-in; a disabled player gets none", async () => {
  await withPortal(async ({ database, files }) => {
    await player(database, "ann"); await player(database, "bob"); const admin = await signedIn(database, "admin-a", "admin");
    await seedCv(database, files, "c-ann", "ann", "for_review", "generated"); await seedCv(database, files, "c-bob", "bob", "for_review", "generated");
    // The shape the invite writes (player-invite.ts): invited, no password yet, reset required, not verified.
    await database.prepare("UPDATE account SET status = 'invited', password_hash = NULL, password_reset_required = 1, must_change_password = 0, emailVerified = 0 WHERE id = 'ann'").run();
    await database.prepare("UPDATE account SET status = 'disabled' WHERE id = 'bob'").run();
    assert.equal((await upload(admin, "c-ann")).status, 200);
    assert.equal((await upload(admin, "c-bob")).status, 200);
    assert.deepEqual(await kindsOf(database, "ann"), ["cv_ready"], "stored for the invited player");
    assert.deepEqual(await kindsOf(database, "bob"), [], "not for a disabled account");
    assert.equal((await upload(admin, "c-ann")).status, 409);
    assert.deepEqual(await kindsOf(database, "ann"), ["cv_ready"], "a retry adds nothing");
    // What the bell shows at the first sign-in: the notice, unread.
    const bell = await listNotifications(database, "ann");
    assert.deepEqual([bell.unread, bell.items.map(item => [item.kind, item.href])], [1, [["cv_ready", CV_TAB_PATH]]]);
  });
});

test("a linked guardian already sees the child's CV notices through the child's bell; none of the CV kinds is player-only (issue #655, with #604 and #605)", async () => {
  assert.deepEqual(Object.keys(CV_NOTICES).filter(kind => PLAYER_ONLY_NOTICE_KINDS.includes(kind)), [], "no CV notice kind is hidden from a guardian");
  await withPortal(async ({ database, files }) => {
    await player(database, "ann"); const admin = await signedIn(database, "admin-a", "admin");
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('parent-pat','Pat Parent','parent-pat@example.test','parent','active',1)").run();
    await database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id, created_at) VALUES ('parent-pat', 'ann', '2026-09-01 00:00:00')").run();
    await seedPortalCv(database, files, "c-ann", "ann", "for_review");
    assert.equal((await upload(admin, "c-ann", "?submission=sub-1&heightChecked=1")).status, 200);
    // A group-chat notice is player-only, so the guardian's list leaves it out while keeping the CV notice.
    await database.prepare("INSERT INTO notifications(id, account_id, kind, title, body, href, created_at) VALUES ('g1', 'ann', 'group_message', 'A group message', NULL, '/player/messages/groups', '2026-12-01T10:00:00.000Z')").run();
    const seen = await listNotifications(database, "ann", 50, { guardian: "parent-pat" });
    assert.deepEqual(seen.items.map(item => item.kind), ["cv_ready"], "the guardian sees the CV notice and not the player-only one");
    assert.equal(seen.unread, 1);
    assert.equal(await markGuardianNoticesRead(database, "parent-pat", "ann", { all: true }), 1);
    assert.equal((await listNotifications(database, "ann", 50, { guardian: "parent-pat" })).unread, 0, "read for the guardian");
    assert.equal((await listNotifications(database, "ann")).unread, 2, "and still unread for the player");
  });
});
