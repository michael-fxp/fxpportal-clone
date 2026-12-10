import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement as h } from "react";
import { renderToStaticMarkup as renderBare } from "react-dom/server";
import type { ReactElement } from "react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { POST as requestRoute } from "../src/app/api/player/cv/update-request/route";
import { POST as replaceRoute } from "../src/app/api/cv-review/[id]/update-request/replace/route";
import { POST as declineRoute } from "../src/app/api/cv-review/[id]/update-request/decline/route";
import { POST as newFootageRoute } from "../src/app/api/player/video/new-footage/route";
import { GET as ownFileRoute } from "../src/app/api/player/cv/file/route";
import { LiveSelfService } from "../src/components/live-self-service";
import { VideoAdminBoardView, VideoEditorBoardView } from "../src/components/video-boards";
import { CvReviewPage } from "../src/components/cv-review-page";
import { CvReviewDetail } from "../src/components/cv-review-detail";
import { CV_UPDATE_OPEN, NEW_FOOTAGE_NOT_READY, NO_SELF_SERVICE, SELF_SERVICE_NOT_LIVE, UPDATE_BADGE, cvUpdateDeclineSchema, cvUpdateRequestSchema, selfServiceActions } from "../src/lib/live-self-service";
import { oldFlowComplete, oldFlowLive } from "../src/lib/player-stage";
import { playerWizardSteps, videoPhase, wizardSteps } from "../src/lib/player-wizard";
import type { AdminVideo } from "../src/lib/video";
import { createApprovedCv, listCvQueue, readCvReview } from "../src/server/cv";
import { readSelfService } from "../src/server/live-self-service";
import { MIGRATED_LOCKS } from "../src/lib/migrated-access";
import { playerIsLive } from "../src/server/player-stage";
import { doneVideoLink, listAdminVideos, listEditingVideos, submitPlayerVideo, videoSummary } from "../src/server/videos";
import { applyImport } from "../src/server/player-import";
import { runSync } from "../src/server/player-sync";
import { GHL_CHANGE_REASON } from "../src/server/player-workflow";
import type { FakeContact } from "./player-import-fixtures";
import { ACTIVE, ONBOARDING, ORIGIN, STUB, configFor, cookieFor, count, fakeGhl, ghlFetch, importWorld, person, routeRequest, withBindings } from "./player-import-fixtures";
import type { FakeGhl } from "./player-import-fixtures";

/*
 * Issue #490 (epic #474 W3): a live player asks for a CV update (staff replace the approved CV or decline) and sends new footage, and stays live throughout.
 * GHL is the fake; no mailer is configured, so no email leaves the process (the claim row proves the email went through the mail guard path). Names are made up.
 */
Object.assign(globalThis, { React });
const PDF = new TextEncoder().encode("%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n%%EOF");
const PDF2 = new TextEncoder().encode("%PDF-1.7\n1 0 obj << /Type /Catalog /V 2 >> endobj\n%%EOF");
const FINAL = "https://example.com/final-v1.mp4";
const ADMIN = { id: "admin-1" };

let ghl: FakeGhl = fakeGhl();
const realFetch = globalThis.fetch;
/** Client components read the app router; a static render gets an empty one. */
const renderToStaticMarkup = (node: ReactElement) => renderBare(h(AppRouterContext.Provider, { value: {} as never }, node));
test.before(() => {
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith(STUB)) return ghlFetch(ghl)(url, init);
    throw new Error("Network is off in tests.");
  }) as typeof fetch;
});
test.after(() => { globalThis.fetch = realFetch; });

const quiet = () => { const errors = console.error, warn = console.warn, lines: string[] = []; console.error = (...a: unknown[]) => { lines.push(a.join(" ")); }; console.warn = (...a: unknown[]) => { lines.push(a.join(" ")); }; return { lines, restore: () => { console.error = errors; console.warn = warn; } }; };
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const pdfFile = (bytes: Uint8Array = PDF, name = "updated.pdf") => new File([bytes], name, { type: "application/pdf" });
async function multipart(path: string, cookie: string, file: File) {
  const form = new FormData();
  form.append("file", file);
  const probe = new Response(form), body = await probe.arrayBuffer();
  return new Request(`${ORIGIN}${path}`, { method: "POST", headers: { host: "portal.test", origin: ORIGIN, ...(cookie ? { cookie } : {}), "content-type": probe.headers.get("content-type")!, "content-length": String(body.byteLength) }, body });
}
const accountOf = async (database: D1Database, contactId: string) => (await database.prepare("SELECT account_id FROM player_account_contacts WHERE contact_id = ?").bind(contactId).first<{ account_id: string }>())!.account_id;

/**
 * Ann: imported Active (a migrated live player). Bo: imported Onboarding with the migrated flag cleared (issue #502 makes every import migrated; clearing it models an old-flow
 * player who is live only once every old step is done). Both active logins with an approved CV.
 */
async function world(contacts: FakeContact[] = [person("c-ann", "Ann", "One", { tags: ACTIVE }), person("c-bo", "Bo", "Two", { tags: ONBOARDING })]) {
  const made = await importWorld();
  const { database, files } = made;
  ghl = fakeGhl(contacts);
  await applyImport(configFor(ghl), database, ADMIN, { seed: true, newRows: contacts.map(contact => ({ contactId: contact.id, status: contact.tags === ONBOARDING ? "onboarding" as const : "active" as const })), refreshIds: [] }, { database, environment: "production", testRecipients: [] });
  await database.prepare("UPDATE account SET status = 'active', password_reset_required = 0, emailVerified = 1 WHERE role = 'player'").run();
  await database.prepare("UPDATE player_contacts SET migrated_live_at = NULL WHERE status = 'onboarding'").run();
  for (const contact of contacts) {
    const key = `cv/${contact.id}/first.pdf`;
    await files.put(key, PDF, { httpMetadata: { contentType: "application/pdf" } });
    await createApprovedCv(database, { contactId: contact.id, accountId: await accountOf(database, contact.id), name: `${contact.firstName} ${contact.lastName}`, actorId: "admin-1", fileKey: key, fileName: "first.pdf", note: "Attached by staff" });
  }
  return made;
}
/** A finished video with its final link, as the board leaves one. */
async function doneVideo(database: D1Database, contactId: string, id = `v-${contactId}-1`) {
  await database.prepare("INSERT INTO player_videos (id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES (?, ?, 'Player', 'done', '2026-11-01T00:00:00.000Z', '2026-11-02T00:00:00.000Z')").bind(id, contactId).run();
  await database.prepare("INSERT INTO player_video_files (id, video_id, kind, url, created_at) VALUES (?, ?, 'final', ?, '2026-11-02T00:00:00.000Z')").bind(`${id}-final`, id, FINAL).run();
}
/** The live check exactly as Home, the nav, Market and Opportunities run it, from the player's own statuses. */
async function liveNow(database: D1Database, contactId: string, videoUrl = "") {
  const [video, cv] = await Promise.all([videoSummary(database, contactId), database.prepare("SELECT status FROM player_cvs WHERE contact_id = ?").bind(contactId).first<{ status: "approved" }>()]);
  const steps = playerWizardSteps({ journey: { onboarding: null, video: video?.status ?? null, videoDoneBefore: !!video?.doneBefore }, cv: cv ? { status: cv.status } : null, player: { videoUrl } });
  return playerIsLive(database, await accountOf(database, contactId), steps);
}
const FOOTAGE = { photos: ["https://example.com/p1.jpg", "https://example.com/p2.jpg"], clips: [{ url: "https://youtu.be/newgoals01", title: "New goals", timestamps: "0:00 - 2:10 Goals", durationSeconds: null }], clipNote: "" };
const stored = { photos: FOOTAGE.photos.map(url => ({ url, fileKey: null })), clips: FOOTAGE.clips.map(clip => ({ ...clip, fileKey: null })), labelSuggestion: "", clipNote: "" };

test("the live rule: a done older video and an open newer one keep the video step done, so an old-flow player stays live", () => {
  const before = wizardSteps({ onboarding: null, cv: "approved", video: "done" });
  assert.equal(oldFlowComplete(before), true, "live with a finished video");
  const naive = wizardSteps({ onboarding: null, cv: "approved", video: "admin_review" });
  assert.equal(oldFlowComplete(naive), false, "reading only the newest video would drop the player");
  const kept = wizardSteps({ onboarding: null, cv: "approved", video: "admin_review", videoDoneBefore: true });
  assert.equal(oldFlowComplete(kept), true);
  assert.equal(oldFlowLive(kept, null), true);
  assert.equal(oldFlowComplete(wizardSteps({ onboarding: null, cv: "approved", video: "editing", ghlVideo: true, videoDoneBefore: true })), true, "a GHL-linked player's new footage");
  for (const status of ["uploaded", "admin_review", "files_missing", "editing", "final_review", "player_review", "revision"] as const) assert.equal(videoPhase(status, false, true), "done", status);
  assert.equal(videoPhase("admin_review", false, false), "waiting", "a first video in progress is unchanged");
});

test("the CV request schema: a note of 1 to 1000 characters, nothing else", () => {
  assert.deepEqual(cvUpdateRequestSchema.parse({ note: "  New club: FC Example  " }), { note: "New club: FC Example" });
  assert.equal(cvUpdateRequestSchema.safeParse({ note: "   " }).success, false);
  assert.equal(cvUpdateRequestSchema.safeParse({ note: "x".repeat(1001) }).success, false);
  assert.equal(cvUpdateRequestSchema.safeParse({ note: "x".repeat(1000) }).success, true);
  assert.equal(cvUpdateRequestSchema.safeParse({ note: "ok", contactId: "c-other" }).success, false, "strict: no contact from the body");
  assert.equal(cvUpdateDeclineSchema.safeParse({ note: "" }).success, false);
});

test("the actions: only a live player sees them; open work shows as open", () => {
  const base = { live: true, cv: "approved" as const, openRequestAt: null, video: { status: "done" as const, isUpdate: false }, ghlVideo: false };
  assert.deepEqual(selfServiceActions({ ...base, live: false }), NO_SELF_SERVICE);
  assert.deepEqual(selfServiceActions(base), { cvUpdate: { state: "available" }, newFootage: { state: "available" } });
  assert.deepEqual(selfServiceActions({ ...base, openRequestAt: "2026-12-09T01:00:00.000Z" }).cvUpdate, { state: "open", requestedAt: "2026-12-09T01:00:00.000Z" });
  assert.equal(selfServiceActions({ ...base, cv: "for_review" }).cvUpdate, null, "no approved CV: no request");
  assert.deepEqual(selfServiceActions({ ...base, video: { status: "editing", isUpdate: true } }).newFootage, { state: "open", status: "editing" });
  assert.equal(selfServiceActions({ ...base, video: { status: "editing", isUpdate: false } }).newFootage, null, "a first video in progress");
  assert.equal(selfServiceActions({ ...base, video: null }).newFootage, null, "no video and no GHL link");
  assert.deepEqual(selfServiceActions({ ...base, video: null, ghlVideo: true }).newFootage, { state: "available" });
});

test("CV update request: one at a time (409), refused when not live (403), staff and signed out refused; admins get the notice; the CV stays approved", async () => {
  const { proxy, database, files } = await world(), log = quiet();
  try {
    const ann = await cookieFor(database, await accountOf(database, "c-ann")), bo = await cookieFor(database, await accountOf(database, "c-bo")), admin = await cookieFor(database, "admin-1");
    const ask = (cookie: string, body: unknown = { note: "Add my new club, FC Example." }) => withBindings(database, files, () => requestRoute(routeRequest("/api/player/cv/update-request", body, cookie)));
    assert.equal((await ask("")).status, 401);
    assert.equal((await ask(admin)).status, 403, "staff never use the player's action");
    assert.equal((await ask(ann, { note: "" })).status, 400);
    const notLive = await ask(bo);
    assert.deepEqual([notLive.status, (await notLive.json() as { error: string }).error], [403, SELF_SERVICE_NOT_LIVE]);
    const cross = await withBindings(database, files, () => requestRoute(routeRequest("/api/player/cv/update-request", { note: "x" }, ann, "POST", "https://evil.example.com")));
    assert.equal(cross.status, 403);
    const ok = await ask(ann);
    assert.equal(ok.status, 200);
    assert.equal((await ok.json() as { status: string }).status, "open");
    const again = await ask(ann);
    assert.deepEqual([again.status, (await again.json() as { error: string }).error], [409, CV_UPDATE_OPEN]);
    assert.equal(await count(database, "player_cv_update_requests WHERE status = 'open'"), 1);
    assert.equal(await count(database, "notifications WHERE kind = 'cv_update_request' AND account_id = 'admin-1'"), 1, "the admin's in-app notice");
    assert.equal((await database.prepare("SELECT status FROM player_cvs WHERE contact_id = 'c-ann'").first<{ status: string }>())?.status, "approved");
    // Staff see it in the queue (Needs an admin) and on the review page.
    const row = (await listCvQueue(database)).find(item => item.contactId === "c-ann");
    assert.equal(row?.updateRequested, true);
    const queue = renderToStaticMarkup(h(CvReviewPage, { rows: await listCvQueue(database), now: Date.now() }));
    assert.ok(queue.includes("Update requested"));
    assert.ok(queue.includes("Needs an admin (1)"), "the approved CV with an open request waits on an admin");
    const review = await readCvReview(database, "c-ann");
    assert.equal(review?.updateRequest?.note, "Add my new club, FC Example.");
    const page = renderToStaticMarkup(h(CvReviewDetail, { review: review!, now: Date.now() }));
    assert.ok(page.includes("Replace approved CV") && page.includes("Decline") && page.includes("Add my new club, FC Example."));
    // Me: the request shows as open.
    const me = await readSelfService(database, await accountOf(database, "c-ann"), "c-ann", false, true);
    assert.equal(me.cvUpdate?.state, "open");
    assert.doesNotMatch(log.lines.join("\n"), /@example\.test|FC Example/, "logs carry event names only");
  } finally { log.restore(); await proxy.dispose(); }
});

test("Replace approved CV: the old file kept as a version, status unchanged, request done, player told (bell + email claim); Download CV returns the new file; still live", async () => {
  const { proxy, database, files } = await world(), log = quiet();
  try {
    const annId = await accountOf(database, "c-ann"), ann = await cookieFor(database, annId), admin = await cookieFor(database, "admin-1"), staff = await cookieFor(database, "staff-1");
    const replace = async (cookie: string, file = pdfFile(PDF2)) => withBindings(database, files, async () => replaceRoute(await multipart("/api/cv-review/c-ann/update-request/replace", cookie, file), params("c-ann")));
    assert.equal((await replace(admin)).status, 409, "no open request");
    assert.equal((await withBindings(database, files, () => requestRoute(routeRequest("/api/player/cv/update-request", { note: "New height: 1.85 m" }, ann)))).status, 200);
    assert.equal((await replace(staff)).status, 403);
    assert.equal((await replace(ann)).status, 403, "a player cannot replace");
    const before = await database.prepare("SELECT file_key FROM player_cvs WHERE contact_id = 'c-ann'").first<{ file_key: string }>();
    const ok = await replace(admin);
    assert.deepEqual([ok.status, await ok.json()], [200, { status: "approved" }]);
    const cv = await database.prepare("SELECT status, file_key, file_name FROM player_cvs WHERE contact_id = 'c-ann'").first<{ status: string; file_key: string; file_name: string }>();
    assert.equal(cv?.status, "approved", "the status never leaves approved");
    assert.notEqual(cv?.file_key, before?.file_key);
    assert.equal(cv?.file_name, "updated.pdf");
    const versions = (await database.prepare("SELECT file_key FROM player_cv_versions WHERE contact_id = 'c-ann' ORDER BY version_number").all<{ file_key: string }>()).results.map(row => row.file_key);
    assert.deepEqual(versions, [before!.file_key, cv!.file_key], "the old file is kept, the new one added");
    assert.ok(await files.get(before!.file_key), "the old PDF stays in storage");
    assert.equal((await database.prepare("SELECT status FROM player_cv_update_requests WHERE contact_id = 'c-ann'").first<{ status: string }>())?.status, "done");
    assert.equal(await count(database, `notifications WHERE kind = 'cv_updated' AND account_id = '${annId}'`), 1, "the player's bell notice");
    assert.equal(await count(database, "scheduled_sends WHERE key LIKE 'mail:cv-updated:%'"), 1, "the email went through the once-only claim and the mail guard");
    assert.equal((await replace(admin)).status, 409, "a second replace finds no open request");
    // Download CV returns the new file; Home stays the live Home.
    const own = await withBindings(database, files, async () => ownFileRoute(new Request(`${ORIGIN}/api/player/cv/file?download=1`, { headers: { host: "portal.test", cookie: ann } })));
    assert.equal(own.status, 200);
    assert.deepEqual(new Uint8Array(await own.arrayBuffer()), PDF2);
    assert.equal(await liveNow(database, "c-ann"), true);
    const history = await readCvReview(database, "c-ann");
    assert.equal(history?.history[0].note, "Approved CV replaced after the player's update request");
    assert.equal(history?.updateRequest ?? null, null);
  } finally { log.restore(); await proxy.dispose(); }
});

test("Decline: closes the request with the note (player told in-app); the CV does not change", async () => {
  const { proxy, database, files } = await world(), log = quiet();
  try {
    const annId = await accountOf(database, "c-ann"), ann = await cookieFor(database, annId), admin = await cookieFor(database, "admin-1");
    const decline = (body: unknown, cookie = admin) => withBindings(database, files, () => declineRoute(routeRequest("/api/cv-review/c-ann/update-request/decline", body, cookie), params("c-ann")));
    assert.equal((await decline({ note: "x" })).status, 409, "nothing open");
    assert.equal((await withBindings(database, files, () => requestRoute(routeRequest("/api/player/cv/update-request", { note: "Change my position" }, ann)))).status, 200);
    const key = (await database.prepare("SELECT file_key FROM player_cvs WHERE contact_id = 'c-ann'").first<{ file_key: string }>())?.file_key;
    assert.equal((await decline({ note: "" })).status, 400);
    assert.equal((await decline({ note: "Your CV already lists it." }, ann)).status, 403);
    assert.equal((await decline({ note: "Your CV already lists it." })).status, 200);
    const request = await database.prepare("SELECT status, staff_note, closed_by FROM player_cv_update_requests WHERE contact_id = 'c-ann'").first<{ status: string; staff_note: string; closed_by: string }>();
    assert.deepEqual(request, { status: "declined", staff_note: "Your CV already lists it.", closed_by: "admin-1" });
    const notice = await database.prepare("SELECT body FROM notifications WHERE kind = 'cv_update_declined' AND account_id = ?").bind(annId).first<{ body: string }>();
    assert.equal(notice?.body, "Your CV already lists it.");
    assert.equal((await database.prepare("SELECT file_key FROM player_cvs WHERE contact_id = 'c-ann'").first<{ file_key: string }>())?.file_key, key);
    assert.equal((await decline({ note: "again" })).status, 409);
    assert.equal(await count(database, "scheduled_sends"), 0, "no email on a decline");
    // A new request may follow a closed one.
    assert.equal((await withBindings(database, files, () => requestRoute(routeRequest("/api/player/cv/update-request", { note: "Another change" }, ann)))).status, 200);
  } finally { log.restore(); await proxy.dispose(); }
});

test("new footage: refused before a video is done; once done (or GHL-linked) a new video goes to Review with the Update badge; the old final stays public; the player stays live", async () => {
  const { proxy, database, files } = await world([person("c-bo", "Bo", "Two", { tags: ONBOARDING }), person("c-cy", "Cy", "Three", { tags: ONBOARDING })]), log = quiet();
  try {
    const actor = { kind: "player" as const, id: await accountOf(database, "c-bo") }, who = { contactId: "c-bo", name: "Bo Two", cvUrl: "", videoUrl: "", update: true };
    await assert.rejects(submitPlayerVideo(database, who, actor, stored), (error: Error & { status?: number }) => error.status === 409 && error.message === NEW_FOOTAGE_NOT_READY);
    assert.equal(await liveNow(database, "c-bo"), false, "Bo (not migrated) is not live without a finished video");
    const bo = await cookieFor(database, actor.id);
    const send = (cookie: string) => withBindings(database, files, () => newFootageRoute(routeRequest("/api/player/video/new-footage", FOOTAGE, cookie)));
    const refused = await send(bo);
    assert.deepEqual([refused.status, (await refused.json() as { error: string }).error], [403, SELF_SERVICE_NOT_LIVE], "a player who is not live");
    assert.equal((await send(await cookieFor(database, "admin-1"))).status, 403, "staff cannot");
    await doneVideo(database, "c-bo");
    assert.equal(await liveNow(database, "c-bo"), true, "every old step done");
    const ok = await send(bo);
    assert.equal(ok.status, 200, await ok.clone().text());
    const rows = (await database.prepare("SELECT status, is_update FROM player_videos WHERE ghl_contact_id = 'c-bo' ORDER BY created_at").all<{ status: string; is_update: number }>()).results;
    assert.deepEqual(rows, [{ status: "done", is_update: 0 }, { status: "admin_review", is_update: 1 }], "a new video on the normal board; the done one stays");
    assert.equal(await liveNow(database, "c-bo"), true, "the new footage never takes the player off the live Home");
    assert.equal((await videoSummary(database, "c-bo"))?.doneBefore, true);
    assert.equal(await doneVideoLink(database, "c-bo"), FINAL, "the previous final video stays public");
    const second = await send(bo);
    assert.equal(second.status, 409, "one open video at a time");
    const me = await readSelfService(database, actor.id, "c-bo", false, true);
    assert.deepEqual(me.newFootage, { state: "open", status: "admin_review" });
    const card = (await listAdminVideos(database)).find(video => video.contactId === "c-bo" && video.status === "admin_review");
    assert.equal(card?.update, true, "the admin board marks it");
    // The editor works it: assigned and started, it shows on the Editing board with the badge, and the player is still live.
    await database.prepare("UPDATE player_videos SET status = 'editing', assigned_editor_id = 'staff-1', assigned_at = '2026-12-09T00:00:00.000Z' WHERE ghl_contact_id = 'c-bo' AND status = 'admin_review'").run();
    const editing = await listEditingVideos(database, { kind: "editor", id: "staff-1" });
    assert.equal(editing.length, 1);
    assert.equal(editing[0].update, true);
    assert.equal(await liveNow(database, "c-bo"), true);
    // A GHL-linked player with no portal video may send new footage too; without the update flag a GHL link still refuses.
    const cy = { contactId: "c-cy", name: "Cy Three", cvUrl: "", videoUrl: "https://youtu.be/abcdefghijk" }, cyActor = { kind: "player" as const, id: await accountOf(database, "c-cy") };
    await assert.rejects(submitPlayerVideo(database, cy, cyActor, stored), (error: Error & { status?: number }) => error.status === 409);
    await submitPlayerVideo(database, { ...cy, update: true }, cyActor, stored);
    assert.equal(await count(database, "player_videos WHERE ghl_contact_id = 'c-cy' AND is_update = 1"), 1);
    assert.equal(await liveNow(database, "c-cy", cy.videoUrl), true, "a GHL-linked player stays live while the new footage is open");
  } finally { log.restore(); await proxy.dispose(); }
});

test("Me shows both actions only for a live player; the boards show the Update badge", () => {
  assert.equal(renderToStaticMarkup(h(LiveSelfService, { actions: NO_SELF_SERVICE })), "", "not live: neither action");
  const both = renderToStaticMarkup(h(LiveSelfService, { actions: { cvUpdate: { state: "available" }, newFootage: { state: "available", label: "Bo Two · ST · 2004" } } }));
  assert.ok(both.includes("Request a CV update") && both.includes("Request update"));
  assert.ok(both.includes("Send new footage") && both.includes("Send footage"));
  const open = renderToStaticMarkup(h(LiveSelfService, { actions: { cvUpdate: { state: "open", requestedAt: "2026-12-09T01:00:00.000Z" }, newFootage: { state: "open", status: "editing" } } }));
  assert.ok(open.includes("Requested") && !open.includes("Request update"));
  assert.ok(!open.includes("Send footage"));
  const video = (extra: Partial<AdminVideo> = {}): AdminVideo => ({ id: "v-1", assignedEditorId: "e", contactId: "c-bo", playerName: "Bo Two", status: "editing", editorName: "Carla", assignedAt: "2026-12-09T00:00:00.000Z", cvUrl: "",
    onScreenLabel: "", clipNote: "", missingFilesNote: null, revisionCount: 0, latestNote: null, photos: [], clips: [], finalUrl: "", capcutUrl: "", ...extra });
  const editor = renderToStaticMarkup(h(VideoEditorBoardView, { videos: [video({ update: true })], onChanged: () => undefined }));
  assert.ok(editor.includes(`<li class="ds-task__label">${UPDATE_BADGE}</li>`), "Editing board: Update badge");
  assert.ok(!renderToStaticMarkup(h(VideoEditorBoardView, { videos: [video()], onChanged: () => undefined })).includes(`>${UPDATE_BADGE}<`), "a first video has none");
  assert.ok(renderToStaticMarkup(h(VideoAdminBoardView, { videos: [video({ update: true })], editors: [], onChanged: () => undefined })).includes(`>${UPDATE_BADGE}<`));
});

test("issue #502: a Paused or Completed migrated player is read-only: the CV update request and new footage answer 409, Me shows why; Active again opens them", async () => {
  const { proxy, database, files } = await world([person("c-ann", "Ann", "One", { tags: ACTIVE })]), log = quiet();
  try {
    await doneVideo(database, "c-ann");
    const annId = await accountOf(database, "c-ann"), ann = await cookieFor(database, annId);
    const cvRequest = () => withBindings(database, files, () => requestRoute(routeRequest("/api/player/cv/update-request", { note: "New club" }, ann)));
    const footage = () => withBindings(database, files, () => newFootageRoute(routeRequest("/api/player/video/new-footage", FOOTAGE, ann)));
    for (const status of ["paused", "completed"] as const) {
      await database.prepare("UPDATE player_contacts SET status = ? WHERE contact_id = 'c-ann'").bind(status).run();
      const line = MIGRATED_LOCKS[status === "paused" ? "membership_paused" : "membership_completed"].message;
      const cv = await cvRequest(), video = await footage();
      assert.deepEqual([cv.status, (await cv.json() as { error: string }).error], [409, line], `${status}: the CV update request`);
      assert.deepEqual([video.status, (await video.json() as { error: string }).error], [409, line], `${status}: new footage`);
      const actions = await readSelfService(database, annId, "c-ann", false, true);
      assert.deepEqual(actions, { ...NO_SELF_SERVICE, readOnly: line });
      const markup = renderToStaticMarkup(h(LiveSelfService, { actions }));
      assert.ok(markup.includes(line) && markup.includes('href="/player/messages"'), "Me says why and links to Messages");
      assert.ok(!markup.includes("Request update") && !markup.includes("Send footage"));
    }
    assert.equal(await count(database, "player_cv_update_requests"), 0);
    assert.equal(await count(database, "player_videos WHERE is_update = 1"), 0);
    await database.prepare("UPDATE player_contacts SET status = 'active' WHERE contact_id = 'c-ann'").run();
    assert.equal((await cvRequest()).status, 200, "Active again: open");
  } finally { log.restore(); await proxy.dispose(); }
});

test("issue #526 QA fix: a player seeded on this release and synced twice is Paused when GHL moves to Paused in any case ('Changed in GHL'), and the CV update request and new footage are refused", async () => {
  const { proxy, database, files } = await world([person("c-ann", "Ann", "One", { tags: ACTIVE })]), log = quiet();
  try {
    await doneVideo(database, "c-ann");
    const annId = await accountOf(database, "c-ann"), ann = await cookieFor(database, annId);
    const cvRequest = () => withBindings(database, files, () => requestRoute(routeRequest("/api/player/cv/update-request", { note: "New club" }, ann)));
    const footage = () => withBindings(database, files, () => newFootageRoute(routeRequest("/api/player/video/new-footage", FOOTAGE, ann)));
    const sync = async () => assert.equal((await runSync(database, "cron", async () => configFor(ghl))).status, "done");
    const row = () => database.prepare("SELECT status, ghl_status, ghl_status_rule FROM player_contacts WHERE contact_id = 'c-ann'").first<Record<string, unknown>>();
    const pauseReason = async () => (await database.prepare("SELECT reason FROM player_pause WHERE contact_id = 'c-ann' AND resumed_at IS NULL").first<{ reason: string }>())?.reason;
    await sync(); await sync();
    assert.deepEqual(await row(), { status: "active", ghl_status: "active", ghl_status_rule: 1 }, "seeded on this release: marked");
    const line = MIGRATED_LOCKS.membership_paused.message;
    for (const value of ["Paused", "PAUSE", " pause ", "Pause"]) {
      ghl.contacts = [person("c-ann", "Ann", "One", { tags: ACTIVE, ps: value })];
      await sync();
      assert.deepEqual(await row(), { status: "paused", ghl_status: "paused", ghl_status_rule: 1 }, `GHL "${value}": Paused`);
      assert.equal(await pauseReason(), GHL_CHANGE_REASON, `GHL "${value}": Changed in GHL`);
      const cv = await cvRequest(), video = await footage();
      assert.deepEqual([cv.status, (await cv.json() as { error: string }).error], [409, line], `GHL "${value}": the CV update request`);
      assert.deepEqual([video.status, (await video.json() as { error: string }).error], [409, line], `GHL "${value}": new footage`);
      // GHL clears it again: Active, so the next value is a real change too.
      ghl.contacts = [person("c-ann", "Ann", "One", { tags: ACTIVE })];
      await sync();
      assert.equal((await row())?.status, "active", `after "${value}": GHL Active again`);
    }
    assert.equal(await count(database, "player_cv_update_requests"), 0);
    assert.equal(await count(database, "player_videos WHERE is_update = 1"), 0);
  } finally { log.restore(); await proxy.dispose(); }
});

test("issue #526 QA fix 2: a contact the table skipped at seed and an admin picked Active is Paused or Completed when GHL moves it ('Changed in GHL'), and refused; with GHL unchanged the admin's pick stands", async () => {
  // Eli: pro_pathway + Extended (no list). Ivy: the same, and GHL never changes. Both picked Active at seed.
  const eli = (ps: string, tags = ["pro_pathway"]) => person("c-eli", "Eli", "Extended", { tags, ps }), ivy = person("c-ivy", "Ivy", "Steady", { tags: ["pro_pathway"], ps: "Extended" });
  const { proxy, database, files } = await world([eli("Extended"), ivy]), log = quiet();
  try {
    await doneVideo(database, "c-eli");
    const row = (id: string) => database.prepare("SELECT status, ghl_status, ghl_status_rule FROM player_contacts WHERE contact_id = ?").bind(id).first<Record<string, unknown>>();
    assert.deepEqual(await row("c-eli"), { status: "active", ghl_status: null, ghl_status_rule: 1 }, "seed: the admin's pick, GHL in no list");
    const eliId = await accountOf(database, "c-eli"), cookie = await cookieFor(database, eliId);
    const cvRequest = () => withBindings(database, files, () => requestRoute(routeRequest("/api/player/cv/update-request", { note: "New club" }, cookie)));
    const footage = () => withBindings(database, files, () => newFootageRoute(routeRequest("/api/player/video/new-footage", FOOTAGE, cookie)));
    const sync = async () => assert.equal((await runSync(database, "cron", async () => configFor(ghl))).status, "done");
    const pauseReason = async () => (await database.prepare("SELECT reason FROM player_pause WHERE contact_id = 'c-eli' AND resumed_at IS NULL").first<{ reason: string }>())?.reason;
    await sync(); await sync();
    assert.deepEqual([(await row("c-eli"))?.status, (await row("c-ivy"))?.status], ["active", "active"], "GHL unchanged: the admin's pick stands");
    // GHL pauses Eli.
    ghl.contacts = [eli("Paused"), ivy];
    await sync(); await sync();
    assert.deepEqual(await row("c-eli"), { status: "paused", ghl_status: "paused", ghl_status_rule: 1 }, "no list → Paused is a GHL change");
    assert.equal(await pauseReason(), GHL_CHANGE_REASON);
    const paused = MIGRATED_LOCKS.membership_paused.message, cv = await cvRequest(), video = await footage();
    assert.deepEqual([cv.status, (await cv.json() as { error: string }).error], [409, paused], "the CV update request");
    assert.deepEqual([video.status, (await video.json() as { error: string }).error], [409, paused], "new footage");
    // GHL completes Eli.
    ghl.contacts = [eli("", ["pro_pathway", "program_completed"]), ivy];
    await sync();
    assert.equal((await row("c-eli"))?.status, "completed");
    const done = MIGRATED_LOCKS.membership_completed.message, cv2 = await cvRequest();
    assert.deepEqual([cv2.status, (await cv2.json() as { error: string }).error], [409, done]);
    const events = (await database.prepare("SELECT contact_id, from_status, to_status, source FROM player_status_events ORDER BY created_at, rowid").all()).results;
    assert.deepEqual(events, [{ contact_id: "c-eli", from_status: "active", to_status: "paused", source: "ghl" }, { contact_id: "c-eli", from_status: "paused", to_status: "completed", source: "ghl" }]);
    assert.deepEqual(await row("c-ivy"), { status: "active", ghl_status: null, ghl_status_rule: 1 }, "Ivy: GHL never changed, the admin's pick stands");
  } finally { log.restore(); await proxy.dispose(); }
});

test("issue #526 QA fix 2: a skipped contact picked Active whose GHL moves to Active too: nothing changes, the value is recorded", async () => {
  const { proxy, database } = await world([person("c-eli", "Eli", "Extended", { tags: ["pro_pathway"], ps: "Extended" })]), log = quiet();
  try {
    ghl.contacts = [person("c-eli", "Eli", "Extended", { tags: ["pro_pathway", "shortlist_completed"], ps: "Extended" })];
    assert.equal((await runSync(database, "cron", async () => configFor(ghl))).status, "done");
    const row = await database.prepare("SELECT status, ghl_status FROM player_contacts WHERE contact_id = 'c-eli'").first<Record<string, unknown>>();
    assert.deepEqual(row, { status: "active", ghl_status: "active" });
    assert.equal(await count(database, "player_status_events"), 0);
  } finally { log.restore(); await proxy.dispose(); }
});
