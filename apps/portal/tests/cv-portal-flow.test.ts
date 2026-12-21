import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { POST as upload } from "../src/app/api/player/cv/upload/route";
import { PUT as saveAnswers } from "../src/app/api/player/cv/answers/route";
import { POST as submitAnswers } from "../src/app/api/player/cv/answers/submit/route";
import { POST as reviewStatus } from "../src/app/api/cv-review/[id]/status/route";
import { GET as reviewFile, POST as reviewUpload } from "../src/app/api/cv-review/[id]/file/route";
import { POST as decide } from "../src/app/api/player/cv/decision/route";
import { POST as videoCheck } from "../src/app/api/videos/[id]/check/route";
import { GET as hostedFile } from "../src/app/cv/[slug]/file/route";
import { CvCard } from "../src/components/cv-card";
import { CV_IMPORT_MESSAGES } from "../src/lib/cv-import";
import { CV_VIEWER_HEADER, canMoveCv, hostedCvFile, hostedCvPage } from "../src/lib/cv";
import type { CvAnswers } from "../src/lib/cv-answers";
import { videoUnlocked } from "../src/lib/video-gate";
import { createAccountAuth } from "../src/server/account-auth";
import { CV_UPLOAD_FIRST, CvError, cvPdfRef, readCvReview, uploadCvAsAdmin } from "../src/server/cv";
import * as versionsModule from "../src/server/cv-versions";
import { resetFieldCache } from "../src/server/ghl";
import { hashPassword } from "../src/server/password";
import { openPortalDb, carryOverPasswords, TEST_SECRET } from "./portal-db";

/*
 * Issue #182, changed by issue #695: the portal makes no CV PDF. The player sends the form, the admin makes the PDF in the CV Generator (reached by the `?cv=` link) and uploads it, the player approves it
 * (issue #653), and the hosted link serves the latest upload. PDFs the old renderer made stay in the version history. Own CV uploads are still gone, and footage opens alongside the form.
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

test("issue #695: Send to team makes no PDF; the admin uploads the PDF made in the CV Generator and the player approves it; a highlight video approval leaves the CV alone; PDFs the portal made earlier stay in History", async () => {
  await withPortal(async ({ database, files }) => {
    const playerCookie = await seedPlayer(database, "p-flow");
    const adminCookie = await signedIn(database, "admin-flow", "admin");
    const contactId = "c-p-flow", admin = { params: Promise.resolve({ id: contactId }) };
    const answers = sampleAnswers();

    // A valid player photo in R2, so submit succeeds.
    await files.put(`cvs/${contactId}/answers-photo-${answers.photoFileId}`, new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), { httpMetadata: { contentType: "image/jpeg" } });

    // 1. The player saves answers from not_started and sends them: no PDF is made and no version is recorded.
    const saved = await saveAnswers(put("/api/player/cv/answers", playerCookie, { answers, revision: 0 }));
    assert.equal(saved.status, 200);
    const { revision } = await saved.json() as { revision: number };
    assert.equal((await submitAnswers(post("/api/player/cv/answers/submit", playerCookie, { revision }))).status, 200);
    const sent = await readCvReview(database, contactId);
    assert.equal(sent?.status, "for_review");
    assert.deepEqual([sent?.hasFile, sent?.versions?.length], [false, 0], "no PDF and no version at Send to team");
    assert.equal((await files.list({ prefix: "cv/" })).objects.length, 0, "and nothing stored under cv/");
    assert.equal((await reviewFile(get(`/api/cv-review/${contactId}/file`, adminCookie), admin)).status, 404, "so the admin has no portal PDF to open");

    // An older portal PDF (made by the removed renderer) is still in the history.
    const older = new TextEncoder().encode("%PDF-1.7 made by the old renderer"), at = "2026-10-01T10:00:00.000Z";
    await files.put(`cv/${contactId}/${"0123456789abcdef".repeat(2)}.pdf`, older, { httpMetadata: { contentType: "application/pdf" } });
    await database.prepare("INSERT INTO player_cv_versions (id, contact_id, version_number, file_key, file_name, highlight_video_url, trigger, created_by, created_at) VALUES ('v-old', ?, 1, ?, 'old-generated.pdf', NULL, 'form_submit', 'p-flow', ?)")
      .bind(contactId, `cv/${contactId}/${"0123456789abcdef".repeat(2)}.pdf`, at).run();

    // 2. Issue #653: the admin cannot approve a portal CV from For Review. They upload the PDF made in the CV Generator; the player checks it and approves.
    const refused = await reviewStatus(post(`/api/cv-review/${contactId}/status`, adminCookie, { to: "approved" }), admin);
    assert.equal(refused.status, 409);
    assert.equal((await refused.json() as { error: string }).error, CV_UPLOAD_FIRST);
    const submission = (await database.prepare("SELECT submission_id FROM player_cv_answers WHERE contact_id = ?").bind(contactId).first<{ submission_id: string }>())!.submission_id;
    const made = new TextEncoder().encode("%PDF-1.7 made in the CV Generator"), form = new FormData();
    form.append("file", new File([made], "generated.pdf", { type: "application/pdf" }));
    const probe = new Response(form), body = await probe.arrayBuffer();
    const uploaded = await reviewUpload(new Request(`${ORIGIN}/api/cv-review/${contactId}/file?submission=${submission}`, { method: "POST", headers: headers(adminCookie, { "content-type": probe.headers.get("content-type")!, "content-length": String(body.byteLength) }), body }), admin);
    assert.equal(uploaded.status, 200);
    const fileKey = (await database.prepare("SELECT file_key FROM player_cvs WHERE contact_id = ?").bind(contactId).first<{ file_key: string }>())!.file_key;
    const approved = await decide(post("/api/player/cv/decision", playerCookie, { action: "approve", pdfRef: await cvPdfRef(fileKey) }));
    assert.equal(approved.status, 200);
    const versions = (await readCvReview(database, contactId))?.versions ?? [];
    assert.deepEqual(versions.map(version => [version.versionNumber, version.trigger]), [[2, "admin_upload"], [1, "form_submit"]], "the upload is v2; the older portal PDF is kept as v1");
    const oldOpen = await reviewFile(get(`/api/cv-review/${contactId}/file?version=v-old`, adminCookie), admin);
    assert.equal(oldOpen.status, 200);
    assert.deepEqual(new Uint8Array(await oldOpen.arrayBuffer()), older, "the admin can still open the older version");

    // 3. The hosted link redirects a direct open to /cv/<id> and serves the admin's upload to the viewer.
    assert.equal(hostedCvPage(contactId), `/cv/${contactId}`);
    assert.equal((await hostedFile(get(hostedCvFile(contactId), ""), { params: Promise.resolve({ slug: contactId }) })).status, 303);
    const hosted = () => hostedFile(get(`${hostedCvFile(contactId)}?viewer=1`, "", { [CV_VIEWER_HEADER]: "1" }), { params: Promise.resolve({ slug: contactId }) });
    const first = await hosted();
    assert.equal(first.status, 200);
    assert.deepEqual(new Uint8Array(await first.arrayBuffer()), made);

    // 4. AC: the admin approves a highlight video. The CV file, its versions and the CV notices do not change.
    const videoId = "vid-695", videoUrl = "https://youtu.be/fxp-approved-695", now = "2026-11-02T10:00:00.000Z";
    await database.prepare("INSERT INTO player_videos (id, ghl_contact_id, player_name, status, on_screen_label, clip_note, revision_count, created_at, updated_at) VALUES (?, ?, 'Mateo Silva', 'final_review', '', '', 0, ?, ?)")
      .bind(videoId, contactId, now, now).run();
    await database.prepare("INSERT INTO player_video_files (id, video_id, kind, url, created_at) VALUES ('vf-1', ?, 'final', ?, ?)").bind(videoId, videoUrl, now).run();
    const state = async () => ({
      cv: await database.prepare("SELECT status, file_key, updated_at FROM player_cvs WHERE contact_id = ?").bind(contactId).first(),
      versions: (await database.prepare("SELECT id FROM player_cv_versions WHERE contact_id = ? ORDER BY id").bind(contactId).all()).results,
      stored: (await files.list({ prefix: "cv/" })).objects.map(object => object.key).sort(),
      notices: (await database.prepare("SELECT kind, account_id FROM notifications WHERE kind LIKE 'cv%' ORDER BY id").all()).results,
    });
    const before = await state();
    const checked = await videoCheck(post(`/api/videos/${videoId}/check`, adminCookie, { decision: "pass" }), { params: Promise.resolve({ id: videoId }) });
    assert.equal(checked.status, 200);
    assert.deepEqual(await state(), before, "approving the video changes no CV file, version, status or CV notice");
    assert.deepEqual(new Uint8Array(await (await hosted()).arrayBuffer()), made, "the hosted link still serves the admin's upload");
  });
});

test("issue #695: the portal PDF renderer, the CV template, Regenerate, the token handoff and Download photo are gone", () => {
  const src = new URL("../src/", import.meta.url);
  for (const path of ["server/cv-pdf.ts", "lib/cv-template.ts", "server/cv-generator.ts", "lib/cv-generator-handoff.ts", "app/api/cv-review/[id]/regenerate/route.ts", "app/api/cv-review/[id]/generator-token/route.ts", "app/api/cv-review/[id]/photo/route.ts", "app/api/cv-generator/data/route.ts", "app/api/cv-generator/photo/[id]/route.ts"]) {
    assert.equal(existsSync(new URL(path, src)), false, `${path} is removed`);
  }
  assert.deepEqual(Object.keys(versionsModule).sort(), ["adminUploadVersionStatement", "listCvVersions", "readCvVersion"], "the versions module only records an admin upload and reads versions: nothing generates a PDF");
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
    const generated = new TextEncoder().encode("%PDF-1.7 late upload");
    const mail = async () => { throw new Error("no email without a move"); };
    await assert.rejects(() => uploadCvAsAdmin(database, racing, mail, "c-p-upl", "admin-x", new File([generated], "late.pdf", { type: "application/pdf" })), (error: unknown) => error instanceof CvError && error.status === 409);
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM player_cv_versions WHERE contact_id = 'c-p-upl'").first<{ n: number }>())!.n, 0, "no version row for a PDF that never became the CV");
    assert.equal((await database.prepare("SELECT file_key FROM player_cvs WHERE contact_id = 'c-p-upl'").first<{ file_key: string }>())!.file_key, "cv/c-p-upl/first.pdf", "the CV keeps its file");
    assert.ok(stored && (await files.head(stored)) === null, "and the stored PDF is removed again");
  });
});

