import assert from "node:assert/strict";
import test from "node:test";
import { POST as choice } from "../src/app/api/player/cv/choice/route";
import { POST as decision } from "../src/app/api/player/cv/decision/route";
import { GET as ownFile } from "../src/app/api/player/cv/file/route";
import { GET as loadAnswers, PUT as saveAnswers } from "../src/app/api/player/cv/answers/route";
import { POST as submitAnswers } from "../src/app/api/player/cv/answers/submit/route";
import { POST as uploadPhoto } from "../src/app/api/player/cv/photo/route";
import { GET as ownPhoto } from "../src/app/api/player/cv/photo/[id]/route";
import { POST as reviewUpload } from "../src/app/api/cv-review/[id]/file/route";
import { POST as reviewStatus } from "../src/app/api/cv-review/[id]/status/route";
import { GET as publicPhoto } from "../src/app/cv-photos/[file]/route";
import { GET as videoCard, POST as videoSubmit } from "../src/app/api/player/video/route";
import { POST as videoUpload } from "../src/app/api/player/video/upload/route";
import { createAccountAuth } from "../src/server/account-auth";
import { cvSummary, cvPdfRef, readCvReview } from "../src/server/cv";
import { fundsReceivedCvNotice } from "../src/server/cv-answers";
import { readGeneratorLink } from "../src/server/cv-generator-link";
import { anonymisePlayer } from "../src/server/privacy";
import { resetFieldCache } from "../src/server/ghl";
import { hashPassword } from "../src/server/password";
import type { CvAnswers } from "../src/lib/cv-answers";
import { openPortalDb, carryOverPasswords, TEST_SECRET } from "./portal-db";

/*
 * Issue #164 (plan 0112), Create CV with us, through the real route handlers with real sessions on a local D1 and R2. GHL is a read-only stub and Resend the fake mailer, both answered by a
 * fake fetch that records every request: GHL is only read and no real mail goes out. Issue #695: the generator is reached by the `?cv=` link, so Send to team makes a public copy of the form photo instead of a PDF; the Shopify page itself is not loaded here.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", STUB = "http://127.0.0.1:9", PASSWORD = "cv-answers-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");
const ENV = { APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "test-token", GHL_LOCATION_ID: "loc", GHL_API_BASE: STUB, APP_ENV: "production", BETTER_AUTH_SECRET: TEST_SECRET, RESEND_API_KEY: "test-key", RESEND_MAIL_FROM: "portal@example.test" };
const PDF = new TextEncoder().encode("%PDF-1.7 sample");
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const PNG_AS_JPEG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]);

const contacts: Record<string, Record<string, unknown>> = {};
/** The location's field list the stub serves; issue #455 PR 3's test adds the CV prefill fields. */
const BASE_FIELDS = [{ id: "cvf", name: "Approved CV Link" }];
let locationFields: Record<string, unknown>[] = BASE_FIELDS;
const realFetch = globalThis.fetch, requests: { method: string; url: string }[] = [], mails: { to: string[]; subject: string }[] = [];
test.before(() => {
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input), method = init?.method ?? "GET";
    requests.push({ method, url });
    if (url === "https://api.resend.com/emails") { mails.push(JSON.parse(String(init?.body)) as typeof mails[number]); return Response.json({ id: "m1" }); }
    if (!url.startsWith(STUB)) throw new Error("Network is off in tests.");
    const path = url.slice(STUB.length);
    if (path.startsWith("/locations/")) return Response.json({ customFields: locationFields });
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
/** A signed-in player linked to their GHL contact (name, email, phone and date of birth for the prefill). `held` makes the registration a new-flow one at Proof uploaded (before Funds received). */
async function player(database: D1Database, id: string, options: { held?: boolean } = {}) {
  const cookie = await signedIn(database, id, "player"), at = "2026-09-01T10:00:00.000Z";
  contacts[`c-${id}`] = { id: `c-${id}`, type: "customer", contactName: `Player ${id}`, email: `${id}@example.test`, phone: "+63 900 111 2222", dateOfBirth: "2008-03-14T00:00:00.000Z", tags: [] };
  await database.prepare(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id${options.held ? ",flow_version" : ""}) VALUES (?,?,?,?,?,?,'{}','[]',?,?${options.held ? ",2" : ""})`)
    .bind(`s-${id}`, at, at, at, `${id}@example.test`, `c-${id}`, options.held ? "proof_uploaded" : "approved", id).run();
  // A new-flow player past the terms reaches their contact during the payment check (plan 0108); issue #366: CV Review shows the record once the invoice details are in.
  if (options.held) await database.prepare(`INSERT INTO payment_plans (submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, offer_expires_on, country, settlement_currency, payer_name, payer_email, payer_whatsapp, terms_accepted_at, created_at, updated_at)
    VALUES (?, ?, ?, 'one_window', '[]', 'full', 250000, 263000, 13000, '2026-12-31', 'PH', 'EUR', 'Payer', ?, '+63900', ?, ?, ?)`).bind(`s-${id}`, id.slice(0, 6).padEnd(6, "x").toUpperCase(), `REF-${id}`, `${id}@example.test`, at, at, at).run();
  // Issue #176: the invoice details are in. Issue #366: so the CV step is open; only the staff approval waits for Funds received.
  if (options.held) await database.prepare("INSERT INTO invoice_details(submission_id, account_id, legal_name, street, city, postcode, country, email, confirm_text, submitted_at) VALUES (?, ?, 'Payer', '1 St', 'Manila', '1000', 'PH', ?, 'x', ?)").bind(`s-${id}`, id, `${id}@example.test`, at).run();
  return cookie;
}
const headers = (cookie: string, extra: Record<string, string> = {}) => ({ host: "portal.test", origin: ORIGIN, ...(cookie ? { cookie } : {}), ...extra });
const json = (method: string, path: string, cookie: string, body?: unknown, extra: Record<string, string> = {}) => new Request(`${ORIGIN}${path}`, { method, headers: headers(cookie, { "content-type": "application/json", ...extra }), body: body === undefined ? undefined : JSON.stringify(body) });
const get = (path: string, cookie: string) => new Request(`${ORIGIN}${path}`, { headers: headers(cookie) });
const photoRequest = (cookie: string, bytes: Uint8Array, type = "image/jpeg") => new Request(`${ORIGIN}/api/player/cv/photo`, { method: "POST", headers: headers(cookie, { "content-type": type, "content-length": String(bytes.byteLength) }), body: bytes });
async function multipart(path: string, cookie: string) {
  const form = new FormData();
  form.append("file", new File([PDF], "made.pdf", { type: "application/pdf" }));
  const probe = new Response(form), body = await probe.arrayBuffer();
  return new Request(`${ORIGIN}${path}`, { method: "POST", headers: headers(cookie, { "content-type": probe.headers.get("content-type")!, "content-length": String(body.byteLength) }), body });
}
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const status = async (database: D1Database, id: string) => (await database.prepare("SELECT status FROM player_cvs WHERE contact_id = ?").bind(id).first<{ status: string }>())?.status;
const notices = async (database: D1Database) => (await database.prepare("SELECT account_id, kind, cv_submission_id FROM notifications WHERE kind = 'cv_submitted' ORDER BY account_id").all<{ account_id: string; kind: string; cv_submission_id: string }>()).results;
const pdfRefOf = async (database: D1Database, id: string) => cvPdfRef((await database.prepare("SELECT file_key FROM player_cvs WHERE contact_id = ?").bind(id).first<{ file_key: string }>())!.file_key);

async function withPortal(run: (portal: { database: D1Database; files: R2Bucket }) => Promise<void>, env: Record<string, unknown> = {}) {
  const { proxy, database, files } = await openPortalDb(), global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env: { DB: database, PORTAL_FILES: files, ...ENV, ...env }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  requests.length = 0; mails.length = 0; resetFieldCache();
  try { await run({ database, files }); } finally { global[CONTEXT] = previous; await proxy.dispose(); }
}

/** Issue #365: About me must be 200 to 400 characters to send. */
const ABOUT = "Strong in the air. Left-footed centre back who wins the first ball, steps into midfield with the ball and organises the back line. Comfortable in a back three or four. Looking for regular senior minutes at semi pro level in Europe.";
/** Loads the draft, applies `change`, saves it at the loaded revision, and answers the save. */
async function edit(cookie: string, change: (answers: CvAnswers) => CvAnswers) {
  const loaded = await (await loadAnswers(get("/api/player/cv/answers", cookie))).json() as { answers: CvAnswers; revision: number };
  return saveAnswers(json("PUT", "/api/player/cv/answers", cookie, { answers: change(loaded.answers), revision: loaded.revision }));
}
const complete = (photoFileId: string) => (answers: CvAnswers): CvAnswers => ({
  ...answers, position: "CB", aboutMe: ABOUT, photoFileId,
  personal: { ...answers.personal, pob: "Manila", passport: "Philippines", height: "1.82 m", weight: "168 lbs", foot: "Right" },
  clubs: [{ name: "FC One", country: "Philippines", years: "2022 to 2024" }], languages: [{ name: "English", level: "Native" }],
});
const revisionOf = async (cookie: string) => ((await (await loadAnswers(get("/api/player/cv/answers", cookie))).json()) as { revision: number }).revision;
const submit = async (cookie: string) => submitAnswers(json("POST", "/api/player/cv/answers/submit", cookie, { revision: await revisionOf(cookie) }));

test("Create CV with us, end to end: the form prefilled, autosave with a revision check, photo, missing fields, send, one notice per admin, the generator handoff, the PDF, a change request, a resubmit and approval, then Video Highlights opens", async () => {
  await withPortal(async ({ database, files }) => {
    const ann = await player(database, "ann"), admin = await signedIn(database, "admin-a", "admin");
    await signedIn(database, "admin-b", "admin");

    // Issue #182: CV form and footage upload open at the same time after payment (no cv_required gate).
    assert.deepEqual(await (await videoCard(get("/api/player/video", ann))).json(), { state: "form", cvUrl: "", label: "Player ann" });
    const footage = await videoUpload(new Request(`${ORIGIN}/api/player/video/upload`, { method: "POST", headers: headers(ann, { "content-type": "image/jpeg", "content-length": String(JPEG.byteLength) }), body: JPEG }));
    assert.equal(footage.status, 200, "footage upload is open alongside the CV form");
    assert.equal((await files.list({ prefix: "videos/" })).objects.length, 1);

    // Acceptance 1: the choice opens the portal form, prefilled from GHL, with no form address.
    const chosen = await choice(json("POST", "/api/player/cv/choice", ann));
    assert.deepEqual(await chosen.json(), { status: "form_sent" });
    const first = await (await loadAnswers(get("/api/player/cv/answers", ann))).json() as { answers: CvAnswers; revision: number; editable: boolean };
    assert.deepEqual([first.answers.name, first.answers.contact.email, first.answers.contact.phone, first.answers.personal.dob, first.revision, first.editable], ["Player ann", "ann@example.test", "+63 900 111 2222", "2008-03-14", 0, true]);
    assert.equal((await reviewStatus(json("POST", "/api/cv-review/c-ann/status", admin, { to: "for_review" }), params("c-ann"))).status, 409, "acceptance 8: the admin cannot move a portal CV by hand");
    const queue = (await readCvReview(database, "c-ann"))!;
    assert.equal(queue.portalFlow, true);

    // Acceptance 2: the draft saves, and a stale revision (another device) gets 409.
    const saved = await saveAnswers(json("PUT", "/api/player/cv/answers", ann, { answers: { ...first.answers, position: "CB" }, revision: 0 }));
    assert.deepEqual(await saved.json(), { revision: 1 });
    assert.equal((await saveAnswers(json("PUT", "/api/player/cv/answers", ann, { answers: first.answers, revision: 0 }))).status, 409, "stale revision");
    assert.equal((await saveAnswers(json("PUT", "/api/player/cv/answers", ann, { answers: { ...first.answers, extra: 1 }, revision: 1 }))).status, 400, "nothing unknown");
    assert.equal((await saveAnswers(json("PUT", "/api/player/cv/answers", ann, { answers: first.answers, revision: 1 }, { origin: "https://evil.test" }))).status, 403, "another origin");

    // The photo uploads at once and previews for its owner only; a PNG sent as JPEG and a PDF are refused.
    assert.equal((await uploadPhoto(photoRequest(ann, PNG_AS_JPEG))).status, 415);
    assert.equal((await uploadPhoto(photoRequest(ann, PDF, "application/pdf"))).status, 415);
    const photo = await uploadPhoto(photoRequest(ann, JPEG));
    assert.equal(photo.status, 200);
    const { id: photoId } = await photo.json() as { id: string };
    assert.match(photoId, /^[0-9a-f]{32}\.jpg$/);
    assert.ok(await files.head(`cvs/c-ann/answers-photo-${photoId}`), "stored under the player's own folder");
    const preview = await ownPhoto(get(`/api/player/cv/photo/${photoId}`, ann), params(photoId));
    assert.equal(preview.status, 200); assert.equal(preview.headers.get("content-type"), "image/jpeg"); await preview.body?.cancel();

    // Acceptance 14: another player's photo id is a 400; their preview is a 404.
    const bea = await player(database, "bea");
    await choice(json("POST", "/api/player/cv/choice", bea));
    assert.equal((await edit(bea, answers => ({ ...answers, photoFileId: photoId }))).status, 400, "another player's photo");
    assert.equal((await ownPhoto(get(`/api/player/cv/photo/${photoId}`, bea), params(photoId))).status, 404);

    // Acceptance 3: missing fields give an error under each, and the status stays.
    const missing = await submit(ann);
    assert.equal(missing.status, 400);
    const { errors } = await missing.json() as { errors: Record<string, string> };
    for (const path of ["photoFileId", "personal.pob", "personal.passport", "personal.height", "personal.weight", "personal.foot"]) assert.ok(errors[path], path);
    assert.equal(await status(database, "c-ann"), "form_sent");
    assert.deepEqual(await notices(database), []);

    // Acceptance 4 and 4a: a stale revision is a 409 with no move; the latest answers go; one notice per admin.
    assert.equal((await edit(ann, complete(photoId))).status, 200);
    const latest = await revisionOf(ann);
    assert.equal((await submitAnswers(json("POST", "/api/player/cv/answers/submit", ann, { revision: latest - 1 }))).status, 409, "stale revision");
    assert.equal(await status(database, "c-ann"), "form_sent");
    const sent = await submitAnswers(json("POST", "/api/player/cv/answers/submit", ann, { revision: latest }));
    assert.equal(sent.status, 200);
    const { submissionId } = await sent.json() as { submissionId: string };
    assert.equal(await status(database, "c-ann"), "for_review");
    assert.deepEqual((await notices(database)).map(row => [row.account_id, row.cv_submission_id]), [["admin-a", submissionId], ["admin-b", submissionId]], "one per admin, none for the player");
    assert.equal((await submitAnswers(json("POST", "/api/player/cv/answers/submit", ann, { revision: latest }))).status, 409, "the form is locked");
    assert.equal((await edit(ann, answers => answers)).status, 409, "no saves in For Review");

    // Acceptance 5: the admin sees the submitted answers. Issue #695: Send to team makes no PDF; it makes a public copy of the form photo, and the CV Generator link points to it.
    const review = (await readCvReview(database, "c-ann"))!;
    assert.equal(review.answers?.position, "CB"); assert.equal(review.submissionId, submissionId);
    // Issue #622: Send to team writes height and weight as "<cm> cm" and "<kg> kg", whatever readable form the draft held (1.82 m, 168 lbs).
    assert.deepEqual([review.answers?.personal.height, review.answers?.personal.weight], ["182 cm", "76 kg"]);
    assert.deepEqual([review.hasFile, review.versions?.length ?? 0], [false, 0], "issue #695: the portal makes no PDF at Send to team");
    assert.equal((await files.list({ prefix: "cv/" })).objects.length, 0, "and stores none");
    const publicKey = (await database.prepare("SELECT public_photo_key FROM player_cv_answers WHERE contact_id = 'c-ann'").first<{ public_photo_key: string | null }>())!.public_photo_key!;
    assert.match(publicKey, /^cv-photos\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/, "a random key under cv-photos, not the player's contact or photo id");
    assert.ok(!publicKey.includes("c-ann") && !publicKey.includes(photoId.slice(0, 32)), "nothing of the player in the key");
    assert.deepEqual(new Uint8Array(await (await files.get(publicKey))!.arrayBuffer()), JPEG, "a copy of the form photo");
    assert.ok(await files.head(`cvs/c-ann/answers-photo-${photoId}`), "the private photo stays where it was");
    // AC: the photo URL in the link loads with no cookie.
    const link = await readGeneratorLink(database, { role: "admin" }, review);
    assert.equal(link?.photo, "form");
    const photoUrl = (JSON.parse(new URL(link!.url).searchParams.get("cv")!) as { personal: { photo: string } }).personal.photo;
    assert.equal(photoUrl, `${LOCAL}/${publicKey}`);
    const publicFile = photoUrl.split("/").pop()!, anonymous = await publicPhoto(new Request(photoUrl), { params: Promise.resolve({ file: publicFile }) });
    assert.equal(anonymous.status, 200); assert.equal(anonymous.headers.get("content-type"), "image/jpeg"); assert.equal(anonymous.headers.get("cache-control"), "no-store");
    assert.deepEqual(new Uint8Array(await anonymous.arrayBuffer()), JPEG);
    for (const other of [`answers-photo-${photoId}`, "0b1f1c4e-6a3c-4a58-9d57-5d6e0f6a1b11.jpg", `${publicFile}/..`, publicFile.replace(".jpg", ".pdf")]) assert.equal((await publicPhoto(new Request(`${ORIGIN}/cv-photos/${other}`), { params: Promise.resolve({ file: other }) })).status, 404, `${other} is not served`);

    // Acceptance 7: a stale submission is a 409 and nothing is sent; the right one sends the existing email.
    assert.equal((await reviewUpload(await multipart("/api/cv-review/c-ann/file?submission=stale", admin), params("c-ann"))).status, 409);
    assert.equal((await reviewUpload(await multipart("/api/cv-review/c-ann/file", admin), params("c-ann"))).status, 409, "a portal CV needs the submission");
    assert.deepEqual(mails, []);
    const made = await reviewUpload(await multipart(`/api/cv-review/c-ann/file?submission=${submissionId}`, admin), params("c-ann"));
    assert.equal(made.status, 200); assert.equal((await made.json() as { mail: string }).mail, "sent");
    assert.equal(await status(database, "c-ann"), "ready_for_player"); assert.equal(mails.length, 1);

    // Acceptance 8 (issue #654): a change request is a note. The player cannot edit or resend the form in For Revision; the admin gets the generator and uploads the changed PDF.
    const shown = await pdfRefOf(database, "c-ann");
    assert.equal((await decision(json("POST", "/api/player/cv/decision", ann, { action: "revise", note: " ", pdfRef: shown }))).status, 400);
    assert.equal((await decision(json("POST", "/api/player/cv/decision", ann, { action: "revise", note: "Change my position.", pdfRef: shown }))).status, 200);
    assert.equal(await status(database, "c-ann"), "revision_requested");
    assert.equal((await edit(ann, answers => ({ ...answers, position: "LB" }))).status, 409, "the player cannot edit the form in For Revision");
    assert.equal((await submit(ann)).status, 409, "and cannot send it again: only the admin's upload moves a portal CV on");
    assert.equal(await status(database, "c-ann"), "revision_requested", "nothing moved");
    assert.equal((await readCvReview(database, "c-ann"))!.answers?.position, "CB"); assert.equal((await readCvReview(database, "c-ann"))!.latestNote, "Change my position.");
    const reopened = await readGeneratorLink(database, { role: "admin" }, (await readCvReview(database, "c-ann"))!);
    assert.equal(reopened?.photo, "form", "the CV Generator link shows in For Revision too");
    assert.equal((JSON.parse(new URL(reopened!.url).searchParams.get("cv")!) as { personal: { primaryPosition: string } }).personal.primaryPosition, "CB", "with the player's submitted answers");
    assert.equal((await reviewUpload(await multipart("/api/cv-review/c-ann/file?submission=stale", admin), params("c-ann"))).status, 409, "a stale submission sends nothing");
    assert.equal(mails.length, 1);
    const revised = await reviewUpload(await multipart(`/api/cv-review/c-ann/file?submission=${submissionId}`, admin), params("c-ann"));
    assert.equal(revised.status, 200); assert.equal((await revised.json() as { mail: string }).mail, "sent");
    assert.equal(await status(database, "c-ann"), "ready_for_player"); assert.equal(mails.length, 2, "the player is emailed once more");
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM notifications WHERE kind = 'cv_revised'").first<{ n: number }>())!.n, 1, "and told in the portal once");
    assert.equal((await reviewUpload(await multipart(`/api/cv-review/c-ann/file?submission=${submissionId}`, admin), params("c-ann"))).status, 409, "a second click is stale");

    // Acceptance 13: an old tab after a replacement PDF gets 409; then approval opens Video Highlights (acceptance 9).
    const current = await pdfRefOf(database, "c-ann");
    assert.equal((await decision(json("POST", "/api/player/cv/decision", ann, { action: "approve", pdfRef: shown }))).status, 409, "the PDF was replaced");
    assert.equal((await ownFile(get(`/api/player/cv/file?ref=${shown}`, ann))).status, 409);
    const file = await ownFile(get(`/api/player/cv/file?ref=${current}`, ann));
    assert.equal(file.status, 200); await file.body?.cancel();
    assert.equal((await decision(json("POST", "/api/player/cv/decision", ann, { action: "approve", pdfRef: current }))).status, 200);
    assert.equal(await status(database, "c-ann"), "approved");
    assert.deepEqual(await (await videoCard(get("/api/player/video", ann))).json(), { state: "form", cvUrl: "/api/player/cv/file", label: "Player ann · CB · 2008" });
    assert.notEqual((await videoSubmit(json("POST", "/api/player/video", ann, {}))).status, 409, "no longer the CV gate");

    assert.deepEqual(requests.filter(item => item.url.startsWith(STUB) && item.method !== "GET"), [], "GHL is only read");
  });
});

test("issue #695: the public photo copy goes when the photo is replaced, when a resubmission makes a newer copy, and when Anonymise runs", async () => {
  await withPortal(async ({ database, files }) => {
    const ann = await player(database, "ann");
    await signedIn(database, "admin-a", "admin");
    await choice(json("POST", "/api/player/cv/choice", ann));
    const upload = async () => ((await (await uploadPhoto(photoRequest(ann, JPEG))).json()) as { id: string }).id;
    const keyOf = async () => (await database.prepare("SELECT public_photo_key FROM player_cv_answers WHERE contact_id = 'c-ann'").first<{ public_photo_key: string | null }>())!.public_photo_key;
    const copies = async () => (await files.list({ prefix: "cv-photos/" })).objects.map(object => object.key);
    // The form closes at Send to team; a test reopens it the way a future "reopen" would, with the status back at Form sent.
    const reopen = () => database.prepare("UPDATE player_cvs SET status = 'form_sent' WHERE contact_id = 'c-ann'").run();

    const photoA = await upload();
    assert.equal((await edit(ann, complete(photoA))).status, 200);
    assert.equal((await submit(ann)).status, 200);
    const first = (await keyOf())!;
    assert.deepEqual(await copies(), [first], "one public copy after Send to team");

    // Saving the same photo again keeps the copy.
    await reopen();
    assert.equal((await edit(ann, complete(photoA))).status, 200);
    assert.deepEqual([await keyOf(), await copies()], [first, [first]], "the same photo keeps its copy");

    // A different photo deletes the copy and clears the key; the player's private photo files stay.
    const photoB = await upload();
    assert.equal((await edit(ann, complete(photoB))).status, 200);
    assert.deepEqual([await keyOf(), await copies()], [null, []], "replacing the photo deletes the public copy");
    assert.ok(await files.head(`cvs/c-ann/answers-photo-${photoA}`) && await files.head(`cvs/c-ann/answers-photo-${photoB}`), "the private photos are not touched");
    assert.equal((await publicPhoto(new Request(`${ORIGIN}/${first}`), { params: Promise.resolve({ file: first.split("/").pop()! }) })).status, 404, "the old link no longer loads");

    // Sending again copies the new photo; sending a third time replaces that copy, so only the newest one is left.
    assert.equal((await submit(ann)).status, 200);
    const second = (await keyOf())!;
    assert.notEqual(second, first);
    assert.deepEqual(await copies(), [second]);
    await reopen();
    assert.equal((await submit(ann)).status, 200);
    const third = (await keyOf())!;
    assert.notEqual(third, second);
    assert.deepEqual(await copies(), [third], "a resubmission replaces the earlier copy");

    // Anonymise deletes the copy and clears the key with the rest of the player's files.
    await database.prepare("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES ('req-1', 'ann', 'open', ?)").bind("2026-09-02T10:00:00.000Z").run();
    await anonymisePlayer({ database, files }, "req-1", { id: "admin-a" });
    assert.deepEqual([await keyOf(), await copies()], [null, []], "Anonymise deletes the public copy");
    assert.equal((await files.list({ prefix: "cvs/c-ann/" })).objects.length, 0, "and the private photos");
  });
});

test("a pre-release form_sent player sees the new form: their first save makes a legacy row, the admin can still move a GHL submission by hand, and whichever goes first wins", async () => {
  await withPortal(async ({ database }) => {
    const cy = await player(database, "cy"), admin = await signedIn(database, "admin-a", "admin");
    await choice(json("POST", "/api/player/cv/choice", cy));
    await database.prepare("DELETE FROM player_cv_answers WHERE contact_id = 'c-cy'").run();
    assert.equal((await edit(cy, answers => ({ ...answers, position: "ST" }))).status, 200);
    assert.equal((await database.prepare("SELECT portal_flow FROM player_cv_answers WHERE contact_id = 'c-cy'").first<{ portal_flow: number }>())!.portal_flow, 0);
    assert.equal((await reviewStatus(json("POST", "/api/cv-review/c-cy/status", admin, { to: "for_review" }), params("c-cy"))).status, 200, "the GHL submission, by hand");
    assert.equal((await submit(cy)).status, 409, "the admin went first");
    assert.equal((await reviewUpload(await multipart("/api/cv-review/c-cy/file", admin), params("c-cy"))).status, 200, "a legacy CV needs no submission id");
    // Issue #182: an own PDF never becomes the CV. Issue #235: the upload only reads a PDF to prefill; this one is not readable (422), and the portal answers row is left intact.
    const dee = await player(database, "dee");
    await choice(json("POST", "/api/player/cv/choice", dee));
    const form = new FormData(); form.append("file", new File([PDF], "cv.pdf", { type: "application/pdf" }));
    const probe = new Response(form), body = await probe.arrayBuffer();
    const { POST: upload } = await import("../src/app/api/player/cv/upload/route");
    assert.equal((await upload(new Request(`${ORIGIN}/api/player/cv/upload`, { method: "POST", headers: headers(dee, { "content-type": probe.headers.get("content-type")!, "content-length": String(body.byteLength) }), body }))).status, 422);
    assert.ok(await database.prepare("SELECT 1 FROM player_cv_answers WHERE contact_id = 'c-dee'").first());
    assert.equal((await database.prepare("SELECT status FROM player_cvs WHERE contact_id = 'c-dee'").first<{ status: string }>())!.status, "form_sent", "the status did not move");
  });
});

test("notifications: a held player cannot send a CV; issue #366: with the invoice details the CV is sent at Proof uploaded and notifies at once; Funds received adds nothing; retries never duplicate", async () => {
  await withPortal(async ({ database, files }) => {
    await signedIn(database, "admin-a", "admin");
    const send = async (cookie: string) => {
      assert.equal((await choice(json("POST", "/api/player/cv/choice", cookie))).status, 200);
      const { id } = await (await uploadPhoto(photoRequest(cookie, JPEG))).json() as { id: string };
      assert.equal((await edit(cookie, complete(id))).status, 200);
      return submit(cookie);
    };
    const funds = async (submission: string) => {
      await database.prepare("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = ?").bind(submission).run();
      await fundsReceivedCvNotice(database, submission, new Date().toISOString()).run();
    };
    // A held player (Proof uploaded, no invoice details yet) cannot open the CV step, so nothing is sent and Funds received has nothing to show.
    const held = await player(database, "held", { held: true });
    await database.prepare("DELETE FROM invoice_details WHERE submission_id = 's-held'").run();
    assert.equal((await choice(json("POST", "/api/player/cv/choice", held))).status, 403);
    await funds("s-held");
    assert.deepEqual(await notices(database), [], "nothing was sent while held");
    // Issue #366: Proof uploaded with the invoice details: the CV is sent during the payment check and the team hears of it at once; Funds received later adds no second notice.
    const early = await player(database, "early", { held: true });
    assert.equal((await send(early)).status, 200);
    assert.equal((await notices(database)).length, 1, "notified at the submit");
    await funds("s-early");
    assert.equal((await notices(database)).length, 1, "Funds received adds nothing");
    // Funds received first: the submit notifies; the Funds received statement run again changes nothing.
    const paid = await player(database, "paid", { held: true });
    await funds("s-paid");
    assert.equal((await send(paid)).status, 200);
    assert.equal((await notices(database)).length, 2);
    await fundsReceivedCvNotice(database, "s-paid", new Date().toISOString()).run();
    assert.equal((await notices(database)).length, 2, "a retry is ignored");
    assert.ok(files);
  });
});

test("issue #727: a player who registers again on the GHL contact of an anonymised player takes the CV record over with their first save, so it no longer reads as removed", async () => {
  await withPortal(async ({ database }) => {
    const at = "2026-09-01T09:00:00.000Z";
    await signedIn(database, "old", "player");
    for (const [id, status, revision] of [["ann", "form_sent", 3], ["bea", "own_failed", 0]] as const) {
      const cookie = await player(database, id), contact = `c-${id}`;
      // What Anonymise leaves of the first account's CV.
      await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES (?,'old','Deleted player','own',?,NULL,NULL,?,?)").bind(contact, status, at, at).run();
      if (revision) await database.prepare("INSERT INTO player_cv_answers(contact_id,answers,revision,portal_flow,updated_at) VALUES (?,'{}',?,1,?)").bind(contact, revision, at).run();
      assert.equal((await cvSummary(database, contact))?.removed, true, status);
      assert.equal((await edit(cookie, answers => ({ ...answers, position: "CB" }))).status, 200, status);
      const summary = await cvSummary(database, contact);
      assert.deepEqual([summary?.status, summary?.hasFile, summary?.removed], ["form_sent", false, undefined], status);
      assert.deepEqual(await database.prepare("SELECT player_name, player_account_id FROM player_cvs WHERE contact_id = ?").bind(contact).first(), { player_name: `Player ${id}`, player_account_id: id }, "their name, and their account gets the CV notices");
    }
  });
});

test("rate limits: Send to team per player", async () => {
  await withPortal(async ({ database }) => {
    const ann = await player(database, "ann");
    await choice(json("POST", "/api/player/cv/choice", ann));
    let last = 0;
    for (let attempt = 0; attempt < 31; attempt++) last = (await submitAnswers(json("POST", "/api/player/cv/answers/submit", ann, { revision: 99 }))).status;
    assert.equal(last, 429, "the 31st submit in an hour");
  });
});

test("issue #360 (moved to the upload by #653): a flagged height needs the tick to upload; the tick is logged on the upload with who and when; the player never sees the flag", async () => {
  await withPortal(async ({ database }) => {
    const dan = await player(database, "dan"), admin = await signedIn(database, "admin-h", "admin"), at = "2026-11-20T10:00:00.000Z";
    const answers = { ...complete("0123456789abcdef0123456789abcdef.jpg")((await (await loadAnswers(get("/api/player/cv/answers", dan))).json() as { answers: CvAnswers }).answers), position: "ST, CAM" };
    answers.personal = { ...answers.personal, height: `5'6"` };
    await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES ('c-dan','dan','Player dan','generated','for_review','cvs/c-dan/made.pdf','made.pdf',?,?)").bind(at, at).run();
    await database.prepare("INSERT INTO player_cv_answers(contact_id,answers,revision,submitted_answers,submitted_revision,submission_id,portal_flow,submitted_at,updated_at) VALUES ('c-dan',?,1,?,1,'sub-dan',1,?,?)")
      .bind(JSON.stringify(answers), JSON.stringify(answers), at, at).run();

    const review = (await readCvReview(database, "c-dan"))!;
    assert.deepEqual([review.heightFlag?.kind, review.heightFlag?.position, review.heightFlag?.heightCm], ["low", "ST", 168], "5'6\" read as 168 cm, under 170 for a striker");
    // Issue #653: an admin no longer approves a portal CV; the flag is checked at the upload, the last thing the team does before the player sees the CV.
    const direct = await reviewStatus(json("POST", "/api/cv-review/c-dan/status", admin, { to: "approved", heightChecked: true }), params("c-dan"));
    assert.equal(direct.status, 409, "no approval from For Review, ticked or not");
    const refused = await reviewUpload(await multipart("/api/cv-review/c-dan/file?submission=sub-dan", admin), params("c-dan"));
    assert.equal(refused.status, 400);
    assert.equal((await refused.json() as { error: string }).error, `Tick "I've checked the height flag" to upload this CV.`);
    assert.equal(await status(database, "c-dan"), "for_review", "nothing moved");
    const uploaded = await reviewUpload(await multipart("/api/cv-review/c-dan/file?submission=sub-dan&heightChecked=1", admin), params("c-dan"));
    assert.equal(uploaded.status, 200);
    assert.equal(await status(database, "c-dan"), "ready_for_player");
    const event = await database.prepare("SELECT actor_account_id, note, height_check, created_at FROM player_cv_events WHERE contact_id = 'c-dan' AND to_status = 'ready_for_player'").first<{ actor_account_id: string; note: string | null; height_check: string; created_at: string }>();
    assert.deepEqual([event?.actor_account_id, event?.note, event?.height_check], ["admin-h", null, "ST at 168 cm"], "who ticked it, and the note (which a player may read) stays empty");
    assert.match(event?.created_at ?? "", /^\d{4}-\d{2}-\d{2}T/);
    const history = (await readCvReview(database, "c-dan"))!.history.find(item => item.to === "ready_for_player");
    assert.deepEqual([history?.actorName, history?.heightCheck], ["admin-h", "ST at 168 cm"]);

    // Staff only: the player's CV JSON has no flag.
    const own = await (await loadAnswers(get("/api/player/cv/answers", dan))).text();
    assert.doesNotMatch(own, /heightFlag|height_check|heightCheck|Height flag|Height missing/);
    const { cvSummary } = await import("../src/server/cv");
    const summary = JSON.stringify(await cvSummary(database, "c-dan"));
    assert.doesNotMatch(summary, /heightFlag|height_check|heightCheck|Height flag|168 cm/);
  });
});

test("issue #360: a CV with no flag uploads without the tick, as before", async () => {
  await withPortal(async ({ database }) => {
    await player(database, "eve");
    const admin = await signedIn(database, "admin-i", "admin"), at = "2026-11-20T10:00:00.000Z";
    const answers = { ...complete("0123456789abcdef0123456789abcdef.jpg")((await import("../src/lib/cv-answers")).emptyCvAnswers()), position: "CB" };
    await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES ('c-eve','eve','Player eve','generated','for_review','cvs/c-eve/made.pdf','made.pdf',?,?)").bind(at, at).run();
    await database.prepare("INSERT INTO player_cv_answers(contact_id,answers,revision,submitted_answers,submitted_revision,submission_id,portal_flow,submitted_at,updated_at) VALUES ('c-eve',?,1,?,1,'sub-eve',1,?,?)")
      .bind(JSON.stringify(answers), JSON.stringify(answers), at, at).run();
    assert.equal((await readCvReview(database, "c-eve"))!.heightFlag, null, "182 cm centre back");
    assert.equal((await reviewUpload(await multipart("/api/cv-review/c-eve/file?submission=sub-eve", admin), params("c-eve"))).status, 200);
    const event = await database.prepare("SELECT height_check FROM player_cv_events WHERE contact_id = 'c-eve' AND to_status = 'ready_for_player'").first<{ height_check: string | null }>();
    assert.equal(event?.height_check, null);
  });
});

test("issue #455 PR 3: a fresh CV fills one club row, the languages (no level) and the achievements, labelled; About me stays blank with read-only notes; saved answers are never overwritten", async () => {
  const keyed = (key: string, name: string) => ({ id: `f-${key}`, name, fieldKey: `contact.${key}`, dataType: "TEXT" });
  locationFields = [...BASE_FIELDS, keyed("previous_club_name", "Previous Club Name"), keyed("previous_country_club", "Previous Country Club"), keyed("inclusive_years", "Inclusive Years"),
    keyed("languages_spoken", "Languages Spoken"), keyed("achievements", "Top 3 Football Achievements"), keyed("how_would_you_describe_your_playing_style", "Playing Style"),
    keyed("what_are_your_strongest_football_qualities", "Strongest Quality"), keyed("what_role_do_you_normally_perform_for_your_team", "Role Played")];
  try {
    await withPortal(async ({ database }) => {
      const ann = await player(database, "ann455");
      contacts["c-ann455"].customFields = Object.entries({ previous_club_name: "FC Stub", previous_country_club: "Spain, Tercera", inclusive_years: "2021 to 2023", languages_spoken: "English, Spanish and Tagalog",
        achievements: "1. League winner 2023\n2. Top scorer\n3. Captain", how_would_you_describe_your_playing_style: "Press high, quick passes", what_are_your_strongest_football_qualities: "Pace",
        what_role_do_you_normally_perform_for_your_team: "Ball-winning midfielder" }).map(([key, value]) => ({ id: `f-${key}`, value }));
      type Answer = { answers: CvAnswers; revision: number; filled?: string[]; notes?: { label: string; text: string }[] };
      const first = await (await loadAnswers(get("/api/player/cv/answers", ann))).json() as Answer;
      assert.deepEqual(first.answers.clubs, [{ name: "FC Stub", country: "Spain, Tercera", years: "2021 to 2023" }]);
      assert.deepEqual(first.answers.languages, [{ name: "English", level: null }, { name: "Spanish", level: null }, { name: "Tagalog", level: null }], "the player picks each level");
      assert.deepEqual(first.answers.achievements, ["League winner 2023", "Top scorer", "Captain"]);
      assert.equal(first.answers.aboutMe, "", "About me stays blank (decision 10)");
      assert.deepEqual(first.filled, ["clubs.0.name", "clubs.0.country", "clubs.0.years", "languages.0.name", "languages.1.name", "languages.2.name", "achievements.0", "achievements.1", "achievements.2"]);
      assert.deepEqual(first.notes, [{ label: "Playing style", text: "Press high, quick passes" }, { label: "Strongest quality", text: "Pace" }, { label: "Role played", text: "Ball-winning midfielder" }]);
      // The notes are never part of the answers, so a save never stores them.
      assert.equal((await saveAnswers(json("PUT", "/api/player/cv/answers", ann, { answers: { ...first.answers, clubs: [{ name: "My Own FC", country: "Philippines", years: "2024" }] }, revision: 0 }))).status, 200);
      const stored = (await database.prepare("SELECT answers FROM player_cv_answers WHERE contact_id = 'c-ann455'").first<{ answers: string }>())!.answers;
      assert.ok(!stored.includes("Press high") && !stored.includes("Ball-winning"), "notes never saved");
      // Saved answers win: GHL changes, the saved draft comes back as saved, with no "from application" labels.
      contacts["c-ann455"].customFields = [{ id: "f-previous_club_name", value: "Other FC" }, { id: "f-languages_spoken", value: "French" }];
      const again = await (await loadAnswers(get("/api/player/cv/answers", ann))).json() as Answer;
      assert.equal(again.revision, 1);
      assert.deepEqual(again.answers.clubs, [{ name: "My Own FC", country: "Philippines", years: "2024" }]);
      assert.deepEqual(again.answers.languages.map(language => language.name), ["English", "Spanish", "Tagalog"]);
      assert.equal(again.filled, undefined);
    });
  } finally { locationFields = BASE_FIELDS; }
});
