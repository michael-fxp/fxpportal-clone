import assert from "node:assert/strict";
import test from "node:test";
import { POST as choice } from "../src/app/api/player/cv/choice/route";
import { POST as decision } from "../src/app/api/player/cv/decision/route";
import { GET as ownFile } from "../src/app/api/player/cv/file/route";
import { POST as upload } from "../src/app/api/player/cv/upload/route";
import { GET as reviewFile, POST as reviewUpload } from "../src/app/api/cv-review/[id]/file/route";
import { POST as reviewStatus } from "../src/app/api/cv-review/[id]/status/route";
import { createAccountAuth } from "../src/server/account-auth";
import { resetFieldCache } from "../src/server/ghl";
import { hashPassword } from "../src/server/password";
import { getOwnPlayerDetail, getPlayerDetail } from "../src/server/player-detail";
import { cvPdfRef, readCvReview } from "../src/server/cv";
import { journeyAssets } from "../src/server/journey-assets";
import { ghlConfig } from "../src/server/ghl";
import { openPortalDb, carryOverPasswords, TEST_SECRET } from "./portal-db";
import { SAMPLE_CV_ROWS, imagePdf, pdfFile, textPdf } from "./cv-import-pdfs";
import { GET as uploadedFile } from "../src/app/api/cv-review/[id]/upload/route";
import { GET as answersGet } from "../src/app/api/player/cv/answers/route";
import { GET as hostedFile } from "../src/app/cv/[slug]/file/route";
import { CV_IMPORT_MESSAGES } from "../src/lib/cv-import";
import { serveCvFile } from "../src/server/cv-files";
import { CV_UPLOAD_KEY } from "../src/server/cv-import";

/*
 * Plan 0075 through the real route handlers, with real session cookies from a local D1 and a local R2. GHL is a stub on the loopback address and Resend is the fake mailer: both are answered by a fake
 * global fetch, which records every request, so the tests prove that GHL is only read and how many emails went. Nothing leaves the process. The form address is a made-up one.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", STUB = "http://127.0.0.1:9", PASSWORD = "cv-test-password-1", FORM = "https://forms.example.test/cv";
const CONTEXT = Symbol.for("__cloudflare-context__");
const ENV = { APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "test-token", GHL_LOCATION_ID: "loc", GHL_API_BASE: STUB, APP_ENV: "production", BETTER_AUTH_SECRET: TEST_SECRET, RESEND_API_KEY: "test-key", RESEND_MAIL_FROM: "portal@example.test" };
const PDF = new TextEncoder().encode("%PDF-1.7 sample");

const contacts: Record<string, Record<string, unknown>> = {};
const realFetch = globalThis.fetch, requests: { method: string; url: string }[] = [], mails: { to: string[]; subject: string; html: string }[] = [];
let mailDown = false;
test.before(() => {
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input), method = init?.method ?? "GET";
    requests.push({ method, url });
    if (url === "https://api.resend.com/emails") { if (mailDown) return new Response("down", { status: 500 }); mails.push(JSON.parse(String(init?.body)) as typeof mails[number]); return Response.json({ id: "m1" }); }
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
/** A signed-in player linked to a contact. `email` differs from the account's for the mismatch case. */
async function player(database: D1Database, id: string, extra: Record<string, unknown> = {}, email = `${id}@example.test`) {
  const cookie = await signedIn(database, id, "player"), at = "2026-09-01T10:00:00.000Z";
  contacts[`c-${id}`] = { id: `c-${id}`, type: "customer", contactName: `Player ${id}`, email, tags: [], ...extra };
  await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id) VALUES (?,?,?,?,?,?,'{}','[]','approved',?)").bind(`s-${id}`, at, at, at, email, `c-${id}`, id).run();
  return cookie;
}
const headers = (cookie: string, extra: Record<string, string> = {}) => ({ host: "portal.test", origin: ORIGIN, ...(cookie ? { cookie } : {}), ...extra });
const post = (path: string, cookie: string, body?: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: headers(cookie, body === undefined ? {} : { "content-type": "application/json" }), body: body === undefined ? undefined : JSON.stringify(body) });
const get = (path: string, cookie: string) => new Request(`${ORIGIN}${path}`, { headers: headers(cookie) });
/** A multipart request with a real length, as a browser sends it. */
async function multipart(path: string, cookie: string, file: File) {
  const form = new FormData();
  form.append("file", file);
  const probe = new Response(form), body = await probe.arrayBuffer();
  return new Request(`${ORIGIN}${path}`, { method: "POST", headers: headers(cookie, { "content-type": probe.headers.get("content-type")!, "content-length": String(body.byteLength) }), body });
}
const pdf = (name = "cv.pdf") => new File([PDF], name, { type: "application/pdf" });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const status = async (database: D1Database, id: string) => (await database.prepare("SELECT status FROM player_cvs WHERE contact_id = ?").bind(id).first<{ status: string }>())?.status;
/** Issue #164: the decision names the PDF the player was shown. */
const pdfRefOf = async (database: D1Database, id: string) => cvPdfRef((await database.prepare("SELECT file_key FROM player_cvs WHERE contact_id = ?").bind(id).first<{ file_key: string }>())!.file_key);
const decide = async (database: D1Database, cookie: string, id: string, body: Record<string, unknown>) => decision(post("/api/player/cv/decision", cookie, { ...body, pdfRef: await pdfRefOf(database, id) }));
/** A player in `form_sent` from before the release (issue #164): the GHL form, no portal answers row. The admin's manual For Review move is for these only. */
async function legacyFormSent(database: D1Database, cookie: string, id: string) {
  assert.equal((await choice(post("/api/player/cv/choice", cookie))).status, 200);
  await database.prepare("DELETE FROM player_cv_answers WHERE contact_id = ?").bind(id).run();
}
const events = async (database: D1Database, id: string) => (await database.prepare("SELECT from_status, to_status FROM player_cv_events WHERE contact_id = ? ORDER BY rowid").bind(id).all<{ from_status: string; to_status: string }>()).results.map(row => `${row.from_status}>${row.to_status}`);

async function withPortal(run: (portal: { database: D1Database; files: R2Bucket; env: Record<string, unknown> }) => Promise<void>, env: Record<string, unknown> = {}) {
  const { proxy, database, files } = await openPortalDb(), global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  const bindings = { DB: database, PORTAL_FILES: files, ...ENV, ...env };
  global[CONTEXT] = { env: bindings, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  requests.length = 0; mails.length = 0; mailDown = false; resetFieldCache();
  try { await run({ database, files, env: bindings }); } finally { global[CONTEXT] = previous; await proxy.dispose(); }
}

async function seedOwnCheck(database: D1Database, files: R2Bucket, contactId: string, accountId: string, playerName: string) {
  const at = "2026-09-01T10:00:00.000Z", key = `cv/${contactId}/0123456789abcdef0123456789abcdef.pdf`;
  await files.put(key, PDF, { httpMetadata: { contentType: "application/pdf" } });
  await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES (?,?,?,'own','own_check',?,'cv.pdf',?,?)").bind(contactId, accountId, playerName, key, at, at).run();
  await database.prepare("INSERT INTO player_cv_events(contact_id,actor_account_id,from_status,to_status,note,created_at) VALUES (?,?,'not_started','own_check',NULL,?)").bind(contactId, accountId, at).run();
  return key;
}

test("issue #182 and #235: an uploaded own CV only prefills the form and writes no CV record; legacy own_check rows can still be opened and approved by admin", async () => {
  await withPortal(async ({ database, files }) => {
    const ann = await player(database, "ann"), admin = await signedIn(database, "admin-a", "admin");
    const read = await upload(await multipart("/api/player/cv/upload", ann, pdfFile(await textPdf(SAMPLE_CV_ROWS))));
    assert.equal(read.status, 200, "a readable PDF is read");
    assert.ok((await read.json() as { found: string[] }).found.includes("dob"));
    assert.equal(await status(database, "c-ann"), undefined, "no record: the upload is not the CV");
    assert.equal((await files.list({ prefix: "cv/c-ann/" })).objects.length, 0, "nothing under the CV folder");
    assert.equal((await ownFile(get("/api/player/cv/file", ann))).status, 404, "nothing to show yet");
    await seedOwnCheck(database, files, "c-ann", "ann", "Player ann");
    const opened = await reviewFile(get("/api/cv-review/c-ann/file", admin), params("c-ann"));
    assert.equal(opened.status, 200);
    assert.equal(opened.headers.get("content-type"), "application/pdf"); assert.equal(opened.headers.get("cache-control"), "private, no-store"); assert.equal(opened.headers.get("x-content-type-options"), "nosniff");
    assert.match(opened.headers.get("x-robots-tag")!, /noindex/); assert.match(opened.headers.get("content-disposition")!, /^inline/);
    await opened.body?.cancel();
    assert.equal((await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "approved" }), params("c-ann"))).status, 200);
    assert.equal(await status(database, "c-ann"), "approved");
    const mine = await ownFile(get("/api/player/cv/file", ann));
    assert.equal(mine.status, 200); await mine.body?.cancel();
    const account = { id: "ann", email: "ann@example.test", name: "ann" };
    const own = await getOwnPlayerDetail(await ghlConfig(), database, account);
    assert.ok(own.status === "ready"); assert.equal(own.detail.cv?.status, "approved");
    assert.notEqual(own.detail.nextAction.title, "Add your CV");
    assert.deepEqual(mails.map(mail => mail.subject), ["Your CV is approved"], "issue #337 (PR C): an admin's approval sends email 20 once");
  });
});

test("a failed legacy check needs a note, emails the player once without the note, and the player can move to the FXP CV form", async () => {
  await withPortal(async ({ database, files }) => {
    const ann = await player(database, "ann"), admin = await signedIn(database, "admin-a", "admin");
    await seedOwnCheck(database, files, "c-ann", "ann", "Player ann");
    assert.equal((await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "own_failed" }), params("c-ann"))).status, 400);
    assert.equal(await status(database, "c-ann"), "own_check");
    const failed = await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "own_failed", note: "Please add your position." }), params("c-ann"));
    assert.equal(failed.status, 200); assert.equal((await failed.json() as { mail: string }).mail, "sent");
    assert.equal(mails.length, 1); assert.deepEqual(mails[0].to, ["ann@example.test"]);
    assert.ok(mails[0].html.includes(`${LOCAL}/player/home?step=cv`)); assert.ok(!mails[0].html.includes("add your position"), "the note stays in the portal");
    const own = await getOwnPlayerDetail(await ghlConfig(), database, { id: "ann", email: "ann@example.test", name: "ann" });
    assert.ok(own.status === "ready"); assert.equal(own.detail.cv?.note, "Please add your position."); assert.equal(own.detail.nextAction.title, "Your CV needs a change");
    assert.equal((await upload(await multipart("/api/player/cv/upload", ann, pdf()))).status, 422, "an unreadable PDF is refused");
    assert.equal(await status(database, "c-ann"), "own_failed", "an upload moves nothing");
    assert.equal((await choice(post("/api/player/cv/choice", ann))).status, 200);
    assert.equal(await status(database, "c-ann"), "form_sent");
    assert.equal((await ownFile(get("/api/player/cv/file", ann))).status, 404, "the failed upload is no longer served");
  }, { CV_FORM_URL: FORM });
});

test("a legacy GHL form CV (issue #164): choosing works with CV_FORM_URL unset and gives no form address; the admin moves the GHL submission to For Review; two revisions, then approved; one email per upload", async () => {
  await withPortal(async ({ database }) => {
    const ann = await player(database, "ann"), admin = await signedIn(database, "admin-a", "admin");
    const chosen = await choice(post("/api/player/cv/choice", ann));
    assert.equal(chosen.status, 200);
    assert.deepEqual(await chosen.json(), { status: "form_sent" }, "no form address: the portal form needs none");
    const account = { id: "ann", email: "ann@example.test", name: "ann" };
    const own = await getOwnPlayerDetail(await ghlConfig(), database, account);
    assert.ok(own.status === "ready"); assert.equal(own.detail.nextAction.title, "Complete your CV form");
    assert.doesNotMatch(JSON.stringify(own.detail), /formUrl|cvForm|forms\.example/, "no GHL form address in the player's data");
    assert.equal((await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "for_review" }), params("c-ann"))).status, 409, "a portal CV is not moved by hand");
    await database.prepare("DELETE FROM player_cv_answers WHERE contact_id = 'c-ann'").run();
    assert.equal((await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "for_review", reviewUrl: "not a link" }), params("c-ann"))).status, 400);
    assert.equal(await status(database, "c-ann"), "form_sent");
    assert.equal((await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "for_review", reviewUrl: "https://example.test/editor" }), params("c-ann"))).status, 200);
    const round = async (expected: number) => {
      const sent = await reviewUpload(await multipart("/api/cv-review/c-ann/file", admin, pdf("made.pdf")), params("c-ann"));
      assert.equal(sent.status, 200); assert.equal((await sent.json() as { mail: string }).mail, "sent");
      assert.equal(await status(database, "c-ann"), "ready_for_player"); assert.equal(mails.length, expected, "one email for this upload");
    };
    await round(1);
    assert.equal((await decide(database, ann, "c-ann", { action: "revise" })).status, 400, "no note");
    assert.equal((await decide(database, ann, "c-ann", { action: "revise", note: "Fix my height." })).status, 200);
    await round(2);
    assert.equal((await decide(database, ann, "c-ann", { action: "revise", note: "And my club." })).status, 200);
    await round(3);
    assert.equal((await decide(database, ann, "c-ann", { action: "approve" })).status, 200);
    assert.deepEqual(await events(database, "c-ann"), ["not_started>form_sent", "form_sent>for_review", "for_review>ready_for_player", "ready_for_player>revision_requested", "revision_requested>ready_for_player", "ready_for_player>revision_requested", "revision_requested>ready_for_player", "ready_for_player>approved"], "every allowed move once");
    const detail = await getOwnPlayerDetail(await ghlConfig(), database, account);
    assert.ok(detail.status === "ready");
    const payload = JSON.stringify(detail.detail);
    assert.doesNotMatch(payload, /example\.test\/editor|admin-a|reviewUrl|contactId/, "no review link, actor or admin ID in the player's data");
    assert.equal((await getPlayerDetail(await ghlConfig(), database, "c-ann"))?.cv?.status, "approved");
  });
});

test("who asked for the change (issue #654): the admin's Request changes is the player's to answer in Messages, the player's own is the team's work, whoever acted", async () => {
  await withPortal(async ({ database }) => {
    const ann = await player(database, "ann"), admin = await signedIn(database, "admin-a", "admin"), account = { id: "ann", email: "ann@example.test", name: "ann" };
    assert.equal((await choice(post("/api/player/cv/choice", ann))).status, 200);
    await database.prepare("DELETE FROM player_cv_answers WHERE contact_id = 'c-ann'").run();
    assert.equal((await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "for_review", reviewUrl: "https://example.test/editor" }), params("c-ann"))).status, 200);
    const own = async () => { const detail = await getOwnPlayerDetail(await ghlConfig(), database, account); assert.ok(detail.status === "ready"); return detail.detail; };
    // The admin asks the player for a change.
    assert.equal((await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "revision_requested", note: "Add your clubs." }), params("c-ann"))).status, 200);
    let detail = await own();
    assert.deepEqual([detail.cv?.status, detail.cv?.revisionBy], ["revision_requested", "admin"]);
    assert.deepEqual([detail.nextAction.title, detail.nextAction.action?.href], ["Reply to the team about your CV", "/player/messages/team"], "the player is asked to reply in Messages");
    assert.equal((await readCvReview(database, "c-ann"))?.revisionBy, "admin");
    assert.equal((await getPlayerDetail(await ghlConfig(), database, "c-ann"))?.cv?.revisionBy, "admin", "staff read the same field");
    assert.deepEqual(await journeyAssets(database, "c-ann"), { cvStatus: "revision_requested", cvRevisionBy: "admin", videoStatus: null }, "and so do the staff progress chips");
    // The team's upload answers it: no request is open, so the card has no author.
    assert.equal((await reviewUpload(await multipart("/api/cv-review/c-ann/file", admin, pdf("changed.pdf")), params("c-ann"))).status, 200);
    detail = await own();
    assert.deepEqual([detail.cv?.status, detail.cv?.revisionBy], ["ready_for_player", undefined]);
    // The player asks for a change: now it is the team's work.
    assert.equal((await decide(database, ann, "c-ann", { action: "revise", note: "Fix my height." })).status, 200);
    detail = await own();
    assert.deepEqual([detail.cv?.status, detail.cv?.revisionBy], ["revision_requested", "player"]);
    assert.notEqual(detail.nextAction.title, "Reply to the team about your CV", "nothing to reply to: the team is making the change");
    assert.equal((await readCvReview(database, "c-ann"))?.revisionBy, "player");
    assert.deepEqual(await journeyAssets(database, "c-ann"), { cvStatus: "revision_requested", cvRevisionBy: "player", videoStatus: null });
    // The status the request left says who asked, not the account that acted: a request from Sent to Player by an admin's account (or a guardian's) is still the player's.
    await database.prepare("INSERT INTO player_cv_events(contact_id,actor_account_id,from_status,to_status,note,created_at) VALUES ('c-ann','admin-a','ready_for_player','revision_requested','On their behalf.','2999-01-01T00:00:00.000Z')").run();
    assert.equal((await readCvReview(database, "c-ann"))?.revisionBy, "player");
  });
});

test("moves out of order answer 409 and change nothing; a player cannot pass their own check and an admin cannot approve for a player", async () => {
  await withPortal(async ({ database, files }) => {
    const ann = await player(database, "ann"), admin = await signedIn(database, "admin-a", "admin");
    await seedOwnCheck(database, files, "c-ann", "ann", "Player ann");
    assert.equal((await decide(database, ann, "c-ann", { action: "approve" })).status, 409, "own check");
    assert.equal((await upload(await multipart("/api/player/cv/upload", ann, pdf()))).status, 409, "the form is not open during an own check");
    assert.equal((await reviewUpload(await multipart("/api/cv-review/c-ann/file", admin, pdf()), params("c-ann"))).status, 409, "the admin's upload is not for an own check");
    assert.equal((await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "approved" }), params("c-ann"))).status, 200);
    assert.equal((await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "approved" }), params("c-ann"))).status, 409, "approving twice");
    assert.equal((await upload(await multipart("/api/player/cv/upload", ann, pdf()))).status, 409, "uploading after approval");
    assert.equal((await reviewUpload(await multipart("/api/cv-review/c-ann/file", admin, pdf()), params("c-ann"))).status, 409);
    assert.deepEqual(await events(database, "c-ann"), ["not_started>own_check", "own_check>approved"]);
    assert.equal((await reviewStatus(post("/api/cv-review/none/status", admin, { to: "approved" }), params("none"))).status, 404);

    const bea = await player(database, "bea");
    await legacyFormSent(database, bea, "c-bea");
    await reviewStatus(post("/api/cv-review/c-bea/status", admin, { to: "for_review" }), params("c-bea"));
    await reviewUpload(await multipart("/api/cv-review/c-bea/file", admin, pdf()), params("c-bea"));
    assert.equal((await reviewStatus(post("/api/cv-review/c-bea/status", admin, { to: "approved" }), params("c-bea"))).status, 409, "an admin cannot approve for a player");
    assert.equal(await status(database, "c-bea"), "ready_for_player");
    const shown = await pdfRefOf(database, "c-bea");
    assert.equal((await decision(post("/api/player/cv/decision", bea, { action: "approve", pdfRef: shown }))).status, 200);
    assert.equal((await decision(post("/api/player/cv/decision", bea, { action: "approve", pdfRef: shown }))).status, 409, "approving from a stale page");
  }, { CV_FORM_URL: FORM });
});

test("access: player A cannot reach B's CV; other roles and signed-out callers are refused, before any body is read; a mismatched contact gets no actions; another origin is refused", async () => {
  await withPortal(async ({ database, files }) => {
    const ann = await player(database, "ann"), bea = await player(database, "bea"), staff = await signedIn(database, "staff-a", "staff"), closer = await signedIn(database, "closer-a", "closer");
    const cy = await player(database, "cy", {}, "guardian@example.test");
    const key = await seedOwnCheck(database, files, "c-ann", "ann", "Player ann");
    assert.ok(await files.head(key), "the file is stored");
    assert.equal((await ownFile(get("/api/player/cv/file", bea))).status, 404, "B has no CV and never gets A's");
    for (const [who, cookie, code] of [["player", ann, 403], ["player B", bea, 403], ["staff", staff, 403], ["closer", closer, 403], ["signed out", "", 401]] as const) {
      assert.equal((await reviewFile(get("/api/cv-review/c-ann/file", cookie), params("c-ann"))).status, code, `${who}: file`);
      assert.equal((await reviewStatus(post("/api/cv-review/c-ann/status", cookie, { to: "approved" }), params("c-ann"))).status, code, `${who}: status`);
      assert.equal((await reviewUpload(post("/api/cv-review/c-ann/file", cookie, {}), params("c-ann"))).status, code, `${who}: upload, with no real multipart body`);
    }
    for (const [who, cookie, code] of [["staff", staff, 403], ["closer", closer, 403], ["signed out", "", 401]] as const) {
      assert.equal((await choice(post("/api/player/cv/choice", cookie))).status, code, who);
      assert.equal((await upload(post("/api/player/cv/upload", cookie, {}))).status, code, who);
      assert.equal((await decision(post("/api/player/cv/decision", cookie, { action: "approve", pdfRef: "0123456789abcdef" }))).status, code, who);
      assert.equal((await ownFile(get("/api/player/cv/file", cookie))).status, code, who);
    }
    for (const call of [choice(post("/api/player/cv/choice", cy)), decision(post("/api/player/cv/decision", cy, { action: "approve", pdfRef: "0123456789abcdef" })), ownFile(get("/api/player/cv/file", cy))]) assert.equal((await call).status, 403, "a guardian's contact");
    assert.equal((await upload(await multipart("/api/player/cv/upload", cy, pdf()))).status, 403, "upload refused for a guardian's contact");
    assert.equal(await status(database, "c-cy"), undefined);
    const foreign = new Request(`${ORIGIN}/api/player/cv/choice`, { method: "POST", headers: { host: "portal.test", origin: "https://evil.test", cookie: ann } });
    assert.equal((await choice(foreign)).status, 403, "another origin");
    assert.equal(await status(database, "c-ann"), "own_check");
  }, { CV_FORM_URL: FORM });
});

test("a failed or refused email does not undo the move, and the admin is told; no CV route writes to GHL", async () => {
  await withPortal(async ({ database }) => {
    const ann = await player(database, "ann"), admin = await signedIn(database, "admin-a", "admin");
    await legacyFormSent(database, ann, "c-ann");
    await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "for_review" }), params("c-ann"));
    mailDown = true;
    const sent = await reviewUpload(await multipart("/api/cv-review/c-ann/file", admin, pdf()), params("c-ann"));
    assert.equal(sent.status, 200); assert.equal((await sent.json() as { mail: string }).mail, "failed");
    assert.equal(await status(database, "c-ann"), "ready_for_player");
    const ghlWrites = requests.filter(item => item.url.startsWith(STUB) && item.method !== "GET");
    assert.deepEqual(ghlWrites, [], "GHL is only read");
  }, { CV_FORM_URL: FORM });
  await withPortal(async ({ database }) => {
    const ann = await player(database, "ann"), admin = await signedIn(database, "admin-a", "admin");
    await legacyFormSent(database, ann, "c-ann");
    await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "for_review" }), params("c-ann"));
    const sent = await reviewUpload(await multipart("/api/cv-review/c-ann/file", admin, pdf()), params("c-ann"));
    assert.equal((await sent.json() as { mail: string }).mail, "refused", "staging's guard");
    assert.deepEqual(mails, []);
    assert.equal(await status(database, "c-ann"), "ready_for_player");
  }, { CV_FORM_URL: FORM, APP_ENV: "staging" });
});

test("an old GHL link with no record: not told the CV is missing; a replacement keeps the link until the new CV is approved", async () => {
  await withPortal(async ({ database }) => {
    const ann = await player(database, "ann", { customFields: [{ id: "cvf", value: "https://example.test/old.pdf" }] });
    const account = { id: "ann", email: "ann@example.test", name: "ann" };
    const before = await getOwnPlayerDetail(await ghlConfig(), database, account);
    assert.ok(before.status === "ready"); assert.equal(before.detail.cv, null); assert.equal(before.detail.player.cvUrl, "https://example.test/old.pdf");
    assert.notEqual(before.detail.nextAction.title, "Add your CV");
    await choice(post("/api/player/cv/choice", ann));
    const during = await getOwnPlayerDetail(await ghlConfig(), database, account);
    assert.ok(during.status === "ready"); assert.equal(during.detail.cv?.status, "form_sent"); assert.equal(during.detail.player.cvUrl, "https://example.test/old.pdf");
  });
});

/** A player approved while GHL was read-only: the stored contact ID is `skipped-<uuid>`, which GHL never had. */
async function portalOnlyPlayer(database: D1Database, id: string, status = "approved", email = `${id}@example.test`) {
  const cookie = await signedIn(database, id, "player"), at = "2026-09-01T10:00:00.000Z", answers = JSON.stringify({ firstName: "portal", lastName: id, playerEmail: email, program: "Double Window" });
  await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id) VALUES (?,?,?,?,?,?,?,'[]',?,?)")
    .bind(`s-${id}`, at, at, at, email, `skipped-${id}`, answers, status, id).run();
  return cookie;
}

test("a portal-only (skipped-) player uses the CV form: the record is keyed by the stored contact ID, GHL is never asked about that contact; own upload and wrong origins are refused", async () => {
  await withPortal(async ({ database }) => {
    const pia = await portalOnlyPlayer(database, "pia"), bea = await player(database, "bea");
    assert.equal((await upload(await multipart("/api/player/cv/upload", pia, pdf()))).status, 422, "an unreadable PDF is refused");
    assert.equal(await status(database, "skipped-pia"), undefined, "and writes no CV record");
    const foreign = await multipart("/api/player/cv/upload", pia, pdf());
    const evil = new Request(foreign.url, { method: "POST", headers: { ...Object.fromEntries(foreign.headers), origin: "https://evil.test" }, body: await foreign.arrayBuffer() });
    assert.equal((await upload(evil)).status, 403, "another origin");
    assert.equal((await choice(post("/api/player/cv/choice", pia))).status, 200);
    assert.equal(await status(database, "skipped-pia"), "form_sent");
    const row = await database.prepare("SELECT player_name, player_account_id FROM player_cvs WHERE contact_id = 'skipped-pia'").first<{ player_name: string; player_account_id: string }>();
    assert.deepEqual([row!.player_name, row!.player_account_id], ["Portal Pia", "pia"]);
    const { listCvQueue, readCvReview } = await import("../src/server/cv");
    assert.ok((await listCvQueue(database)).some(entry => entry.contactId === "skipped-pia"), "in the admin queue");
    assert.equal((await readCvReview(database, "skipped-pia"))?.playerName, "Portal Pia");
    assert.equal((await ownFile(get("/api/player/cv/file", bea))).status, 404, "another player never gets it");
    assert.equal(await status(database, "c-bea"), undefined);
    const admins = await getPlayerDetail(await ghlConfig(), database, "skipped-pia");
    assert.ok(admins?.portalOnly && !admins.edit, "the admin page shows the portal profile, not editable");
    assert.ok(!requests.some(request => request.url.includes("skipped-")), "GHL is never asked about a skipped contact");
  });
});

/* Issue #235: "Upload my CV" prefills the FXP CV form. The PDF is kept for staff only; it is never the CV, never a partner's and never public. */
const uploads = async (files: R2Bucket, contactId: string) => (await files.list({ prefix: `cv-upload/${contactId}/` })).objects.map(object => object.key);

test("issue #235: a readable CV answers facts only, saves nothing to the form, moves nothing and is kept under cv-upload/ for staff", async () => {
  await withPortal(async ({ database, files }) => {
    const ann = await player(database, "ann");
    const before = await (await answersGet(get("/api/player/cv/answers", ann))).json() as { answers: Record<string, unknown>; revision: number };
    const response = await upload(await multipart("/api/player/cv/upload", ann, pdfFile(await textPdf(SAMPLE_CV_ROWS))));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = await response.json() as { facts: Record<string, unknown>; found: string[] };
    assert.deepEqual(body.found, ["dob", "passport", "currentClub", "height", "foot", "clubs"]);
    assert.deepEqual(Object.keys(body.facts).sort(), ["clubs", "currentClub", "dob", "foot", "height", "passport"], "facts only: no summary, name, position or languages");
    assert.equal(body.facts.dob, "2005-03-14");
    assert.ok(!JSON.stringify(body).includes("commanding"), "the profile paragraph is never returned");
    const after = await (await answersGet(get("/api/player/cv/answers", ann))).json() as { answers: Record<string, unknown>; revision: number };
    assert.deepEqual(after, before, "the form is not saved: the player saves it");
    assert.equal(await database.prepare("SELECT 1 FROM player_cv_answers WHERE contact_id = 'c-ann'").first(), null, "no answers row");
    assert.equal(await status(database, "c-ann"), undefined, "no CV record and no move");
    const kept = await uploads(files, "c-ann");
    assert.equal(kept.length, 1); assert.match(kept[0], CV_UPLOAD_KEY);
    assert.equal((await files.head(kept[0]))?.customMetadata?.fileName, "my-cv.pdf");
  });
});

test("issue #235: a scanned or image-only PDF is refused with a clear message and is not kept; the form stays open and empty", async () => {
  await withPortal(async ({ database, files }) => {
    const ann = await player(database, "ann");
    const response = await upload(await multipart("/api/player/cv/upload", ann, pdfFile(await imagePdf(), "scan.pdf")));
    assert.equal(response.status, 422);
    assert.equal((await response.json() as { error: string }).error, CV_IMPORT_MESSAGES.noText);
    assert.deepEqual(await uploads(files, "c-ann"), [], "a refused file is not kept");
    assert.equal(await status(database, "c-ann"), undefined);
    const form = await (await answersGet(get("/api/player/cv/answers", ann))).json() as { editable: boolean; answers: { personal: { passport: string } } };
    assert.equal(form.editable, true, "the player continues with the form");
    assert.equal(form.answers.personal.passport, "");
    assert.equal((await upload(await multipart("/api/player/cv/upload", ann, pdfFile(new TextEncoder().encode("not a pdf"))))).status, 415, "a file that is not a PDF is refused before it is read");
  });
});

test("issue #235: only an admin opens the uploaded CV; the player, another player, other roles and a public request are refused, and no partner or public route serves it", async () => {
  await withPortal(async ({ database, files }) => {
    const ann = await player(database, "ann"), bea = await player(database, "bea"), admin = await signedIn(database, "admin-a", "admin");
    const staff = await signedIn(database, "staff-a", "staff"), closer = await signedIn(database, "closer-a", "closer");
    assert.equal((await upload(await multipart("/api/player/cv/upload", ann, pdfFile(await textPdf(SAMPLE_CV_ROWS))))).status, 200);
    const [key] = await uploads(files, "c-ann");
    const opened = await uploadedFile(get("/api/cv-review/c-ann/upload", admin), params("c-ann"));
    assert.equal(opened.status, 200, "an admin opens it");
    assert.equal(opened.headers.get("content-type"), "application/pdf"); assert.equal(opened.headers.get("cache-control"), "private, no-store");
    assert.match(opened.headers.get("x-robots-tag")!, /noindex/); assert.match(opened.headers.get("content-disposition")!, /^inline/);
    await opened.body?.cancel();
    for (const [who, cookie, code] of [["the player", ann, 403], ["another player", bea, 403], ["staff", staff, 403], ["closer", closer, 403], ["a public request", "", 401]] as const) {
      const refused = await uploadedFile(get("/api/cv-review/c-ann/upload", cookie), params("c-ann"));
      assert.equal(refused.status, code, who);
      assert.notEqual(refused.headers.get("content-type"), "application/pdf", `${who}: no file`);
    }
    assert.equal((await uploadedFile(get("/api/cv-review/c-bea/upload", admin), params("c-bea"))).status, 404, "nothing for a player with no upload");
    assert.equal((await uploadedFile(get("/api/cv-review/..%2Fc-ann/upload", admin), params("../c-ann"))).status, 404, "only a contact ID");
    assert.equal((await ownFile(get("/api/player/cv/file", ann))).status, 404, "the player's CV route does not serve it");
    const hosted = await hostedFile(new Request(`${ORIGIN}/cv/c-ann/file?viewer=1`, { headers: { host: "portal.test", "x-fxp-viewer": "1" } }), { params: Promise.resolve({ slug: "c-ann" }) });
    assert.equal(hosted.status, 404, "the public CV link has nothing to serve");
    assert.equal((await serveCvFile(files, { contact_id: "c-ann", file_key: key, file_name: "cv.pdf" })).status, 404, "the CV and partner file server refuses a cv-upload key");
  });
});
