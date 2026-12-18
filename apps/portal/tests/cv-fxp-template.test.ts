import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PDFDict, PDFDocument, PDFName, PDFString } from "pdf-lib";
import { POST as upload } from "../src/app/api/player/cv/upload/route";
import { PUT as saveAnswers } from "../src/app/api/player/cv/answers/route";
import { POST as submitAnswers } from "../src/app/api/player/cv/answers/submit/route";
import { POST as reviewRegenerate } from "../src/app/api/cv-review/[id]/regenerate/route";
import { POST as reviewStatus } from "../src/app/api/cv-review/[id]/status/route";
import { GET as reviewFile, POST as reviewUpload } from "../src/app/api/cv-review/[id]/file/route";
import { POST as decide } from "../src/app/api/player/cv/decision/route";
import { POST as videoCheck } from "../src/app/api/videos/[id]/check/route";
import { GET as hostedFile } from "../src/app/cv/[slug]/file/route";
import { CvCard } from "../src/components/cv-card";
import { CV_IMPORT_MESSAGES } from "../src/lib/cv-import";
import { CV_VIEWER_HEADER, canMoveCv, hostedCvFile, hostedCvPage } from "../src/lib/cv";
import type { CvAnswers } from "../src/lib/cv-answers";
import { FXP_CONTACT_BLOCK, FXP_ENQUIRIES_EMAIL, FXP_FOOTER, FXP_VIDEO_PENDING, buildFxpCvTemplate } from "../src/lib/cv-template";
import { videoUnlocked } from "../src/lib/video-gate";
import { createAccountAuth } from "../src/server/account-auth";
import { CV_UPLOAD_FIRST, CvError, cvPdfRef, readCvReview, uploadCvAsAdmin } from "../src/server/cv";
import { renderFxpCvPdf } from "../src/server/cv-pdf";
import { generateAndStoreFxpCv } from "../src/server/cv-versions";
import { resetFieldCache } from "../src/server/ghl";
import { hashPassword } from "../src/server/password";
import { openPortalDb, carryOverPasswords, TEST_SECRET } from "./portal-db";

/*
 * Issue #182: Every CV generated from our form on the FXP template, no own CV upload,
 * video unlocked alongside CV form, regeneration on admin video approval with version history,
 * stable hosted link serving the latest version, and single admin accuracy approval.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", STUB = "http://127.0.0.1:9", PASSWORD = "cv-182-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");
const ENV = { APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "test-token", GHL_LOCATION_ID: "loc", GHL_API_BASE: STUB, APP_ENV: "production", BETTER_AUTH_SECRET: TEST_SECRET };

const sampleAnswers = (photoFileId: string | null = "0123456789abcdef0123456789abcdef.jpg"): CvAnswers => ({
  name: "Mateo Silva",
  position: "CM / CAM",
  // Issue #365: 200 to 400 characters to send.
  aboutMe: "Box-to-box midfielder with strong vision and pressing intensity. Wins the ball back high up the pitch, carries it forward and plays the final pass. Comfortable on both feet. Looking for regular senior minutes in Europe.",
  personal: { dob: "2007-05-19", pob: "Lisbon", passport: "Portugal", currentClub: "Sporting Youth", height: "179 cm", weight: "73 kg", foot: "Right" },
  contact: { phone: "+351 912 345 678", email: "mateo.private@example.test" },
  stats: { season: "2025/26", appearances: "28", goals: "9", assists: "14" },
  clubs: [
    { name: "Sporting Youth", country: "Portugal", years: "2024 to 2026" },
    { name: "Benfica Academy", country: "Portugal", years: "2021 to 2024" },
  ],
  languages: [{ name: "Portuguese", level: "Native" }, { name: "English", level: "Fluent" }],
  achievementTitle: "Honours",
  achievements: ["U19 Regional Champion 2025"],
  references: [{ name: "Coach Rui", role: "Head Coach", phone: "+351 999 888 777", email: "coach.rui@example.test" }],
  photoFileId,
});

const contacts: Record<string, Record<string, unknown>> = {};
const realFetch = globalThis.fetch;
test.before(() => {
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    if (!url.startsWith(STUB)) throw new Error("Network is off in tests.");
    const path = url.slice(STUB.length);
    if (path.startsWith("/locations/")) return Response.json({ customFields: [] });
    const contact = contacts[decodeURIComponent(path.replace("/contacts/", ""))];
    return contact ? Response.json({ contact }) : new Response("missing", { status: 400 });
  }) as typeof fetch;
});
test.after(() => { globalThis.fetch = realFetch; });

async function signedIn(database: D1Database, id: string, role: string) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,?,'active',1,?,0,0)")
    .bind(id, id, `${id}@example.test`, role, await hashPassword(PASSWORD)).run();
  await carryOverPasswords(database);
  const login = await createAccountAuth(database, { APP_URL: LOCAL }).handler(new Request(`${LOCAL}/api/auth/sign-in/email`, {
    method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: `${id}@example.test`, password: PASSWORD }),
  }));
  assert.equal(login.status, 200, `${id} signs in`);
  return login.headers.get("set-cookie")!.split(";")[0];
}

async function seedPlayer(database: D1Database, id: string) {
  const cookie = await signedIn(database, id, "player"), at = "2026-11-01T10:00:00.000Z";
  contacts[`c-${id}`] = { id: `c-${id}`, type: "customer", contactName: "Mateo Silva", email: `${id}@example.test`, tags: [] };
  await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id) VALUES (?,?,?,?,?,?,'{}','[]','approved',?)")
    .bind(`s-${id}`, at, at, at, `${id}@example.test`, `c-${id}`, id).run();
  return cookie;
}

const headers = (cookie: string, extra: Record<string, string> = {}) => ({ host: "portal.test", origin: ORIGIN, ...(cookie ? { cookie } : {}), ...extra });
const post = (path: string, cookie: string, body?: unknown) => new Request(`${ORIGIN}${path}`, {
  method: "POST", headers: headers(cookie, body === undefined ? {} : { "content-type": "application/json" }), body: body === undefined ? undefined : JSON.stringify(body),
});
const put = (path: string, cookie: string, body: unknown) => new Request(`${ORIGIN}${path}`, {
  method: "PUT", headers: headers(cookie, { "content-type": "application/json" }), body: JSON.stringify(body),
});
const get = (path: string, cookie: string, extra: Record<string, string> = {}) => new Request(`${ORIGIN}${path}`, { headers: headers(cookie, extra) });

async function withPortal(run: (portal: { database: D1Database; files: R2Bucket }) => Promise<void>) {
  const { proxy, database, files } = await openPortalDb(), global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env: { DB: database, PORTAL_FILES: files, ...ENV }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  resetFieldCache();
  try { await run({ database, files }); } finally { global[CONTEXT] = previous; await proxy.dispose(); }
}

test("issue #182: FXP template includes required fields, enquiries email, footer and video slot, and strips all personal contact details", async () => {
  const answers = sampleAnswers(null);
  const withoutVideo = buildFxpCvTemplate(answers);
  assert.equal(withoutVideo.name, "Mateo Silva");
  assert.equal(withoutVideo.position, "CM / CAM");
  assert.equal(withoutVideo.dob, "19/05/2007");
  assert.equal(withoutVideo.nationality, "Portugal");
  assert.equal(withoutVideo.contactBlock, FXP_CONTACT_BLOCK);
  assert.equal(withoutVideo.enquiriesEmail, FXP_ENQUIRIES_EMAIL);
  assert.equal(withoutVideo.footer, FXP_FOOTER);
  assert.equal(withoutVideo.highlightVideoUrl, "");
  assert.equal(withoutVideo.highlightVideoLabel, FXP_VIDEO_PENDING);
  assert.deepEqual(withoutVideo.references, [{ name: "Coach Rui", role: "Head Coach" }], "reference phone and email are stripped");

  const { bytes, drawn } = await renderFxpCvPdf(answers, { highlightVideoUrl: null });
  const header = new TextDecoder().decode(bytes.subarray(0, 8));
  assert.ok(header.startsWith("%PDF-"), "valid PDF bytes");
  const allText = drawn.map(d => d.text).join("\n");
  assert.ok(allText.includes("FUTXPERFORM"), "FXP branded");
  assert.ok(allText.includes("Mateo Silva"), "player name");
  assert.ok(allText.includes("19/05/2007"), "DOB in DD/MM/YYYY");
  assert.ok(allText.includes("Portugal"), "nationality");
  assert.ok(allText.includes("Sporting Youth"), "club history");
  assert.ok(allText.includes("Portuguese (Native)") && allText.includes("English (Fluent)") && !/Level \d/.test(allText), "issue #365: language levels by name");
  assert.ok(allText.includes("28") && allText.includes("9") && allText.includes("14"), "stats");
  assert.ok(allText.includes(FXP_CONTACT_BLOCK), "FXP enquiries contact block");
  assert.ok(allText.includes(FXP_FOOTER), "FXP footer");
  assert.ok(allText.includes(FXP_VIDEO_PENDING), "highlight video slot present");

  // Strict check: zero personal email, phone/WhatsApp, or reference contact details in drawn text or raw PDF bytes.
  const rawPdf = new TextDecoder("latin1").decode(bytes);
  for (const forbidden of ["mateo.private@example.test", "+351 912 345 678", "912 345 678", "coach.rui@example.test", "+351 999 888 777"]) {
    assert.ok(!allText.includes(forbidden), `drawn text must not contain ${forbidden}`);
    assert.ok(!rawPdf.includes(forbidden), `PDF bytes must not contain ${forbidden}`);
  }

  // With approved highlight video link
  const videoUrl = "https://youtu.be/fxp-highlight-182";
  const withVideo = await renderFxpCvPdf(answers, { highlightVideoUrl: videoUrl });
  const videoText = withVideo.drawn.map(d => d.text).join("\n");
  assert.ok(videoText.includes(videoUrl), "highlight video URL rendered");
  assert.ok(withVideo.drawn.some(d => d.url === videoUrl), "clickable PDF URI annotation attached");
});

test("issue #182: Upload my own CV is removed in UI, rules, and API", async () => {
  Object.assign(globalThis, { React });
  const markup = renderToStaticMarkup(createElement(CvCard, { cv: null, oldLink: "" }));
  assert.doesNotMatch(markup, /Upload my own CV/i, "no Upload my own CV mode in UI");
  assert.doesNotMatch(markup, /Drag your PDF here/i, "no player PDF upload dropzone in UI");
  assert.equal(canMoveCv("player", "not_started", "own_check"), false);
  assert.equal(canMoveCv("player", "form_sent", "own_check"), false);
  assert.equal(canMoveCv("admin", "for_review", "approved", true), false, "issue #653: a portal CV is approved after the admin's upload and the player's check, never from For Review");
  assert.equal(canMoveCv("admin", "for_review", "approved", false), true, "an older GHL-form CV keeps the admin's direct approval");

  await withPortal(async ({ database }) => {
    const cookie = await seedPlayer(database, "p-upload");
    const form = new FormData();
    form.append("file", new File([new TextEncoder().encode("%PDF-1.7 test")], "own.pdf", { type: "application/pdf" }));
    const probe = new Response(form), body = await probe.arrayBuffer();
    const res = await upload(new Request(`${ORIGIN}/api/player/cv/upload`, {
      method: "POST", headers: headers(cookie, { "content-type": probe.headers.get("content-type")!, "content-length": String(body.byteLength) }), body,
    }));
    // Issue #235: the route now reads a PDF only to prefill the form; a file that is not a readable PDF is refused, and it never becomes the CV.
    assert.equal(res.status, 422, "an unreadable PDF is refused");
    const json = await res.json() as { error: string };
    assert.equal(json.error, CV_IMPORT_MESSAGES.unreadable);
    assert.equal(await database.prepare("SELECT status FROM player_cvs WHERE contact_id = 'c-p-upload'").first(), null, "nothing written to D1");
  });
});

test("issue #182: video footage upload opens alongside CV form without waiting for approved CV", () => {
  const none = { videoUrl: "", cvUrl: "" };
  assert.equal(videoUnlocked(none, null, null), "form", "open before CV started");
  assert.equal(videoUnlocked(none, { status: "form_sent" }, null), "form", "open while CV form is in progress");
  assert.equal(videoUnlocked(none, { status: "for_review" }, null), "form", "open while CV is in review");
  assert.equal(videoUnlocked({ videoUrl: "https://example.test/v.mp4", cvUrl: "" }, null, null), "complete");
  assert.equal(videoUnlocked(none, null, { id: "v1" }), "video");
});

test("issue #182: end-to-end submit generates FXP CV, the admin uploads it and the player approves (issue #653), a video approval leaves the admin's upload alone, and Regenerate adds the video link while the admin keeps earlier versions", async () => {
  await withPortal(async ({ database, files }) => {
    const playerCookie = await seedPlayer(database, "p-flow");
    const adminCookie = await signedIn(database, "admin-flow", "admin");
    const contactId = "c-p-flow";
    const answers = sampleAnswers();

    // Put a valid player photo in R2 so submit succeeds
    await files.put(`cvs/${contactId}/answers-photo-${answers.photoFileId}`, new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), { httpMetadata: { contentType: "image/jpeg" } });

    // 1. Player saves answers directly from not_started (no Upload my own CV / mode choice needed) and submits
    const saved = await saveAnswers(put("/api/player/cv/answers", playerCookie, { answers, revision: 0 }));
    assert.equal(saved.status, 200);
    const { revision } = await saved.json() as { revision: number };
    assert.equal(revision, 1);

    const submitted = await submitAnswers(post("/api/player/cv/answers/submit", playerCookie, { revision }));
    assert.equal(submitted.status, 200);

    const reviewAfterSubmit = await readCvReview(database, contactId);
    assert.equal(reviewAfterSubmit?.status, "for_review");
    assert.equal(reviewAfterSubmit?.hasFile, true, "FXP CV PDF generated automatically on submit");
    assert.equal(reviewAfterSubmit?.versions?.length, 1);
    assert.equal(reviewAfterSubmit?.versions?.[0].versionNumber, 1);
    assert.equal(reviewAfterSubmit?.versions?.[0].trigger, "form_submit");
    assert.equal(reviewAfterSubmit?.versions?.[0].highlightVideoUrl, null);
    const v1Id = reviewAfterSubmit!.versions![0].id;

    // 2. Issue #653: the admin cannot approve a portal CV from For Review; the answer names the next step. They upload the PDF made in the CV Generator (here: the generated one's bytes), the player checks it and approves.
    const refused = await reviewStatus(post(`/api/cv-review/${contactId}/status`, adminCookie, { to: "approved" }), { params: Promise.resolve({ id: contactId }) });
    assert.equal(refused.status, 409);
    assert.equal((await refused.json() as { error: string }).error, CV_UPLOAD_FIRST);
    const generated = new Uint8Array(await (await reviewFile(get(`/api/cv-review/${contactId}/file`, adminCookie), { params: Promise.resolve({ id: contactId }) })).arrayBuffer());
    const submission = (await database.prepare("SELECT submission_id FROM player_cv_answers WHERE contact_id = ?").bind(contactId).first<{ submission_id: string }>())!.submission_id;
    const form = new FormData();
    form.append("file", new File([generated], "generated.pdf", { type: "application/pdf" }));
    const probe = new Response(form), body = await probe.arrayBuffer();
    const uploaded = await reviewUpload(new Request(`${ORIGIN}/api/cv-review/${contactId}/file?submission=${submission}`, { method: "POST", headers: headers(adminCookie, { "content-type": probe.headers.get("content-type")!, "content-length": String(body.byteLength) }), body }), { params: Promise.resolve({ id: contactId }) });
    assert.equal(uploaded.status, 200);
    const pdfRef = await cvPdfRef((await database.prepare("SELECT file_key FROM player_cvs WHERE contact_id = ?").bind(contactId).first<{ file_key: string }>())!.file_key);
    const approved = await decide(post("/api/player/cv/decision", playerCookie, { action: "approve", pdfRef }));
    assert.equal(approved.status, 200);
    assert.equal((await readCvReview(database, contactId))?.versions?.length, 2, "the admin's upload is v2");

    // 3. Hosted link serves v1 (and redirects direct opens without viewer header to /cv/<id>)
    assert.equal(hostedCvPage(contactId), `/cv/${contactId}`);
    const direct = await hostedFile(get(hostedCvFile(contactId), ""), { params: Promise.resolve({ slug: contactId }) });
    assert.equal(direct.status, 303);
    const v1Hosted = await hostedFile(get(`${hostedCvFile(contactId)}?viewer=1`, "", { [CV_VIEWER_HEADER]: "1" }), { params: Promise.resolve({ slug: contactId }) });
    assert.equal(v1Hosted.status, 200);
    const v1Bytes = new Uint8Array(await v1Hosted.arrayBuffer());
    assert.ok(v1Bytes.byteLength > 500);

    // 4. Seed a highlight video in final_review, then admin approves it. Issue #653 review: the admin's uploaded PDF is not replaced behind their back; each admin is told to add the link.
    const videoId = "vid-182", videoUrl = "https://youtu.be/fxp-approved-182", now = "2026-11-02T10:00:00.000Z";
    await database.prepare("INSERT INTO player_videos (id, ghl_contact_id, player_name, status, on_screen_label, clip_note, revision_count, created_at, updated_at) VALUES (?, ?, 'Mateo Silva', 'final_review', '', '', 0, ?, ?)")
      .bind(videoId, contactId, now, now).run();
    await database.prepare("INSERT INTO player_video_files (id, video_id, kind, url, created_at) VALUES ('vf-1', ?, 'final', ?, ?)")
      .bind(videoId, videoUrl, now).run();

    const checked = await videoCheck(post(`/api/videos/${videoId}/check`, adminCookie, { decision: "pass" }), { params: Promise.resolve({ id: videoId }) });
    assert.equal(checked.status, 200);
    const afterCheck = await readCvReview(database, contactId);
    assert.equal(afterCheck?.versions?.length, 2, "the uploaded PDF stays the CV: no version was added");
    const stillHosted = await hostedFile(get(`${hostedCvFile(contactId)}?viewer=1`, "", { [CV_VIEWER_HEADER]: "1" }), { params: Promise.resolve({ slug: contactId }) });
    assert.deepEqual(new Uint8Array(await stillHosted.arrayBuffer()), v1Bytes, "the hosted link still serves the admin's upload");

    // 5. The admin regenerates from the menu: v3 carries the approved video link, replaces the file everywhere, and the admin keeps v2 and v1.
    const regenerated = await reviewRegenerate(post(`/api/cv-review/${contactId}/regenerate`, adminCookie, {}), { params: Promise.resolve({ id: contactId }) });
    assert.equal(regenerated.status, 200);
    const reviewAfterVideo = await readCvReview(database, contactId);
    assert.equal(reviewAfterVideo?.status, "approved", "stays approved");
    assert.equal(reviewAfterVideo?.versions?.length, 3, "v3, the admin's upload v2 and v1 kept for admin");
    assert.equal(reviewAfterVideo?.versions?.[0].versionNumber, 3);
    assert.equal(reviewAfterVideo?.versions?.[0].trigger, "admin_regenerate");
    assert.equal(reviewAfterVideo?.versions?.[0].highlightVideoUrl, videoUrl);
    assert.equal(reviewAfterVideo?.versions?.[2].versionNumber, 1);

    // Same hosted link now serves v3 (different bytes, contains video URL in URI annotation)
    const v2Hosted = await hostedFile(get(`${hostedCvFile(contactId)}?viewer=1`, "", { [CV_VIEWER_HEADER]: "1" }), { params: Promise.resolve({ slug: contactId }) });
    assert.equal(v2Hosted.status, 200);
    const v2Bytes = new Uint8Array(await v2Hosted.arrayBuffer());
    assert.notDeepEqual(v2Bytes, v1Bytes, "hosted link serves the newly regenerated v2 PDF");
    const v2Doc = await PDFDocument.load(v2Bytes);
    const annots = v2Doc.getPages()[0].node.Annots();
    const uris: string[] = [];
    if (annots) {
      for (let i = 0; i < annots.size(); i++) {
        const annot = v2Doc.context.lookupMaybe(annots.get(i), PDFDict);
        const action = annot?.lookupMaybe(PDFName.of("A"), PDFDict);
        const uri = action?.get(PDFName.of("URI"));
        if (uri instanceof PDFString) uris.push(uri.decodeText());
      }
    }
    assert.ok(uris.includes(videoUrl), "regenerated PDF contains the approved highlight video URI link");

    // Admin can still open earlier v1 via ?version=<v1Id>
    const adminV1 = await reviewFile(get(`/api/cv-review/${contactId}/file?version=${v1Id}`, adminCookie), { params: Promise.resolve({ id: contactId }) });
    assert.equal(adminV1.status, 200);
    const adminV1Bytes = new Uint8Array(await adminV1.arrayBuffer());
    assert.deepEqual(adminV1Bytes, v1Bytes, "admin can still retrieve earlier version v1");
  });
});

test("a PDF rendered while an admin's upload lands is dropped: the upload stays the CV, no version is added and the render is removed (issue #653 re-check)", async () => {
  await withPortal(async ({ database, files }) => {
    await seedPlayer(database, "p-race");
    const at = "2026-11-01T10:00:00.000Z";
    await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES ('c-p-race','p-race','Mateo Silva','generated','for_review','cv/c-p-race/first.pdf','first.pdf',?,?)").bind(at, at).run();
    let rendered = "";
    // The admin's upload lands after the render and before the render is stored.
    const racing = {
      put: async (key: string, value: Parameters<R2Bucket["put"]>[1], options?: R2PutOptions) => {
        rendered = key;
        await database.prepare("UPDATE player_cvs SET file_key = 'cv/c-p-race/admin-upload.pdf', file_name = 'upload.pdf' WHERE contact_id = 'c-p-race'").run();
        return files.put(key, value, options);
      },
      get: files.get.bind(files), delete: files.delete.bind(files),
    } as unknown as Pick<R2Bucket, "put" | "get" | "delete">;
    const raced = await generateAndStoreFxpCv(database, racing, { contactId: "c-p-race", answers: sampleAnswers(null), actorId: "admin-x", trigger: "admin_regenerate", expectedFileKey: "cv/c-p-race/first.pdf" });
    assert.equal(raced, null, "nothing was replaced");
    assert.equal((await database.prepare("SELECT file_key FROM player_cvs WHERE contact_id = 'c-p-race'").first<{ file_key: string }>())!.file_key, "cv/c-p-race/admin-upload.pdf", "the upload is still the CV");
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM player_cv_versions WHERE contact_id = 'c-p-race'").first<{ n: number }>())!.n, 0, "and no version was added");
    assert.ok(rendered && (await files.head(rendered)) === null, "the render is removed again");
    // A caller whose view is already out of date (it read the CV before the upload landed) gets the same answer, without rendering a second time over the upload.
    const stale = await generateAndStoreFxpCv(database, files, { contactId: "c-p-race", answers: sampleAnswers(null), actorId: "admin-x", trigger: "admin_regenerate", expectedFileKey: "cv/c-p-race/first.pdf" });
    assert.equal(stale, null, "a stale view replaces nothing");
    assert.equal((await database.prepare("SELECT file_key FROM player_cvs WHERE contact_id = 'c-p-race'").first<{ file_key: string }>())!.file_key, "cv/c-p-race/admin-upload.pdf", "the upload is still the CV");
    // With the file the CV has now, the same call replaces it and records the version.
    const plain = await generateAndStoreFxpCv(database, files, { contactId: "c-p-race", answers: sampleAnswers(null), actorId: "admin-x", trigger: "admin_regenerate", expectedFileKey: "cv/c-p-race/admin-upload.pdf" });
    assert.ok(plain, "a plain regeneration still works");
    assert.equal((await database.prepare("SELECT file_key FROM player_cvs WHERE contact_id = 'c-p-race'").first<{ file_key: string }>())!.file_key, plain!.fileKey);
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM player_cv_versions WHERE contact_id = 'c-p-race'").first<{ n: number }>())!.n, 1);
  });
});

test("the admin's upload and its version row are one batch: an upload that loses its race adds no version and keeps no file (issue #654 review)", async () => {
  await withPortal(async ({ database, files }) => {
    await seedPlayer(database, "p-upl");
    const at = "2026-11-01T10:00:00.000Z";
    await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES ('c-p-upl','p-upl','Mateo Silva','generated','for_review','cv/c-p-upl/first.pdf','first.pdf',?,?)").bind(at, at).run();
    let stored = "";
    // The CV leaves For Review (a Request changes lands) after the PDF is stored and before the move is written.
    const racing = {
      put: async (key: string, value: Parameters<R2Bucket["put"]>[1], options?: R2PutOptions) => {
        stored = key;
        const result = await files.put(key, value, options);
        await database.prepare("UPDATE player_cvs SET status = 'revision_requested' WHERE contact_id = 'c-p-upl'").run();
        return result;
      },
      delete: files.delete.bind(files), get: files.get.bind(files), head: files.head.bind(files),
    } as unknown as R2Bucket;
    const generated = new Uint8Array(await (await renderFxpCvPdf(sampleAnswers(null), { highlightVideoUrl: null, photo: null })).bytes);
    const mail = async () => { throw new Error("no email without a move"); };
    await assert.rejects(() => uploadCvAsAdmin(database, racing, mail, "c-p-upl", "admin-x", new File([generated], "late.pdf", { type: "application/pdf" })), (error: unknown) => error instanceof CvError && error.status === 409);
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM player_cv_versions WHERE contact_id = 'c-p-upl'").first<{ n: number }>())!.n, 0, "no version row for a PDF that never became the CV");
    assert.equal((await database.prepare("SELECT file_key FROM player_cvs WHERE contact_id = 'c-p-upl'").first<{ file_key: string }>())!.file_key, "cv/c-p-upl/first.pdf", "the CV keeps its file");
    assert.ok(stored && (await files.head(stored)) === null, "and the stored PDF is removed again");
  });
});
