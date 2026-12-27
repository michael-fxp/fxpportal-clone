import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { ShortlistForm } from "../src/components/shortlist-form";
import { ShortlistFormCard } from "../src/components/shortlist-form-card";
import { CvReviewPage } from "../src/components/cv-review-page";
import type { Mail } from "../src/lib/approval-notice";
import { nextOpenStep, openingStep, wizardSteps } from "../src/lib/player-wizard";
import { LINK_LATER_HELP, NEW_VIDEO_LINK } from "../src/lib/shortlist-form";
import type { ShortlistView } from "../src/lib/shortlist-form";
import { CV_NOT_APPROVED } from "../src/lib/video";
import type { VideoSubmission } from "../src/lib/video";
import { FOOTAGE_FILE_PATH } from "../src/lib/video-files";
import { playerActivity } from "../src/server/activity-log";
import { listCvQueue } from "../src/server/cv";
import { dashboardSummary } from "../src/server/dashboard";
import { copiedProfile } from "../src/server/ghl-copy";
import type { GhlConfig } from "../src/server/ghl";
import { journeyAssets } from "../src/server/journey-assets";
import { notifyVideoMove } from "../src/server/notifications";
import type { OwnContact } from "../src/server/own-contact";
import { evidenceRows, planAction, planReview } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { getPlayerDetail } from "../src/server/player-detail";
import { videoStatuses } from "../src/server/player-list-extras";
import { logPlayerMailProblem } from "../src/server/player-mail-evidence";
import { VIDEO_FIRST, adminShortlistForm, adminShortlistFormRoute, playerShortlistRoute, shortlistCard } from "../src/server/shortlist-form";
import { accountReadiness } from "../src/server/staff-readiness";
import { editTarget, footageKeyFor } from "../src/server/video-files";
import { footageReceivedMails } from "../src/server/video-mails";
import { mediaCheck } from "../src/server/video-media-zip";
import { assignEditor, listAdminVideos, listEditingVideos, listVideoActivity, markFilesMissing, readPlayerVideo, submitPlayerVideo } from "../src/server/videos";
import { withdrawPlayerVideo } from "../src/server/withdrawals";
import { openPortalDb } from "./portal-db";

/*
 * Issue #819: a player does the CV, the footage and the Shortlist form in one sitting. The team sees no footage until the first funds are confirmed, hears of it once then, and
 * an editor needs an approved CV.
 */
Object.assign(globalThis, { React });

const STATE = "proof_uploaded" as const, CONTACT = seedContactId(STATE), SUBMISSION = seedSubmissionId(STATE), ACCOUNT = `seed-pay-${STATE}`;
const NOW = Date.parse("2026-11-18T10:00:00Z"), ORIGIN = "http://localhost:3000", AT = new Date(NOW).toISOString(), LATER = new Date(NOW + 60_000).toISOString();
const ADMIN = { kind: "admin", id: "lore" } as const, EDITOR = { kind: "editor", id: "ed" } as const, PLAYER = { kind: "player", id: ACCOUNT } as const;
const LORE = { id: "lore", role: "admin", status: "active", isFundsReviewer: true };
const FILE = `${"a".repeat(32)}.jpg`, LINK = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const CONFIG = { token: "", locationId: "", contactType: "", readOnly: true } as GhlConfig;
const FOOTAGE = {
  photos: [{ url: FOOTAGE_FILE_PATH + FILE, fileKey: `videos/${CONTACT}/${FILE}`, fileName: "me.jpg" }],
  clips: [{ url: "https://youtu.be/dQw4w9WgXcQ", title: "Goal", timestamps: "0:10", durationSeconds: 130, fileKey: null, fileName: null }], clipNote: "Number 9",
} as unknown as VideoSubmission;
const FORM = {
  freeAgent: false, currentClub: "FC Madeup", contractExpiry: "2027-06-30", passports: ["IT"], noVisa: true, visasHeld: "", visaExpiry: "", positions: ["ST"],
  availableDate: "2027-01-15", countryPreferences: ["ES"], videoHighlight: "", fullMatch: "", transfermarkt: "",
};
const batch = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const json = (path: string, method: string, body?: unknown) => new Request(ORIGIN + path, { method, headers: { origin: ORIGIN, host: "localhost:3000", "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
const quietly = async <T>(work: () => Promise<T>) => { const { log, error } = console; console.log = console.error = () => undefined; try { return await work(); } finally { Object.assign(console, { log, error }); } };
const refused = (status: number, message?: string) => (error: Error & { status?: number }) => error.status === status && (!message || error.message === message);
const html = (element: React.ReactElement) => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: { refresh: () => undefined } as never }, element));

/** A player whose payment proof is in and not confirmed, with a sent portal CV; two admins and one editor. */
async function world() {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  await database.prepare(`INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1),
    ('ada','Ada','ada@example.test','admin','active',1,0), ('ed','Eddie','ed@example.test','staff','active',1,0)`).run();
  await database.prepare("INSERT INTO user_hub_access(user_id, hub) VALUES ('ed', 'highlight_editors')").run();
  await batch(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  await batch(database, seedPlayerSql(STATE, { passwordHash: "hash", now: AT, offerExpiresOn: "2026-11-30" }));
  await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES (?,?,'Made Up','generated','for_review','cvs/x/cv.pdf','cv.pdf',?,?)").bind(CONTACT, ACCOUNT, AT, AT).run();
  await database.prepare("INSERT INTO portal_settings(key, value, updated_at) VALUES ('shortlist_v1', 'on', ?) ON CONFLICT(key) DO UPDATE SET value = 'on'").bind(AT).run();
  await database.prepare("INSERT INTO ghl_fields(id, field_key, name, data_type, updated_at) VALUES ('f-club', 'contact.current_club', 'Current Club', 'TEXT', ?)").bind(AT).run();
  await database.prepare("UPDATE player_contacts SET contact_json = ?, contact_copied_at = ? WHERE contact_id = ?")
    .bind(JSON.stringify({ id: CONTACT, firstName: "Made", lastName: "Up", email: "made-up@example.test", custom: {} }), AT, CONTACT).run();
  const flow: FlowDeps = { database, files: opened.files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW + 30_000 };
  const act = (body: unknown) => quietly(() => planAction(json(`/api/approvals/${SUBMISSION}/plan`, "POST", body), flow, LORE as never, SUBMISSION));
  /** The real way funds land: the first payment recorded, then Funds received. */
  const land = async () => {
    assert.equal((await act({ action: "record_payment", seq: 1, method: "bank_transfer", amount: "2500", receivedOn: "2026-11-18" })).status, 200);
    return act({ action: "funds_received" });
  };
  const send = (at = AT) => submitPlayerVideo(database, { contactId: CONTACT, name: "Made Up", cvUrl: "", videoUrl: "" }, PLAYER, FOOTAGE as never, at);
  const videoId = async () => (await database.prepare("SELECT id FROM player_videos WHERE ghl_contact_id = ?").bind(CONTACT).first<{ id: string }>())!.id;
  const alerts = async (kind = "video_submitted") => (await database.prepare("SELECT account_id, href FROM notifications WHERE kind = ? ORDER BY account_id").bind(kind).all<{ account_id: string; href: string }>()).results.map(row => ({ ...row }));
  const setVideo = (status: string) => database.prepare("UPDATE player_videos SET status = ? WHERE ghl_contact_id = ?").bind(status, CONTACT).run();
  const approveCv = () => database.prepare("UPDATE player_cvs SET status = 'approved' WHERE contact_id = ?").bind(CONTACT).run();
  return { ...opened, database, sent, act, land, send, videoId, alerts, setVideo, approveCv };
}

/** Every way staff and an editor reach the footage, as what each one shows. */
async function staffReads(database: D1Database, id: string) {
  const answers = async (work: () => Promise<unknown>) => { try { await work(); return true; } catch (error) { assert.equal((error as { status?: number }).status, 404); return false; } };
  const assets = (await dashboardSummary({ database, zone: "UTC", now: () => NOW }, { id: "lore", role: "admin", status: "active" })).assets as { data: { figures: { key: string; value: number }[] } };
  const detail = await quietly(() => getPlayerDetail(CONFIG, database, CONTACT));
  return {
    board: (await listAdminVideos(database)).length, activity: (await answers(() => listVideoActivity(database, id, ADMIN))), file: !!(await footageKeyFor(database, { kind: "admin" }, FILE)),
    archive: await answers(() => mediaCheck(database, { head: async () => ({ size: 1 }) } as never, id, ADMIN)), dashboard: assets.data.figures.find(figure => figure.key === "videos")!.value,
    playersList: Object.keys(await videoStatuses(database, [CONTACT])).length, stepper: (await journeyAssets(database, CONTACT)).videoStatus, detail: detail!.video?.status ?? null,
    readiness: (await accountReadiness(database, ACCOUNT, { contactId: CONTACT, ghlVideo: false }))!.rows.find(row => row.id === "video")!.state,
    log: (await playerActivity(database, CONTACT, [SUBMISSION])).filter(entry => entry.type === "video").length + detail!.activity.filter(entry => /footage|highlight/i.test(entry.title)).length > 0,
  };
}

test("AC2, AC5, AC10: before funds land the footage is in no staff list, page, count, file, archive or alert, and the CV is, marked waiting for funds; the player still sees their own", async () => {
  const s = await world();
  try {
    await s.send();
    const id = await s.videoId();
    const hidden = await staffReads(s.database, id);
    assert.deepEqual(hidden, { board: 0, activity: false, file: false, archive: false, dashboard: 0, playersList: 0, stepper: null, detail: null, readiness: "todo", log: false });
    assert.deepEqual(await s.alerts(), []);
    assert.deepEqual((await listCvQueue(s.database)).map(row => [row.contactId, row.waitingForFunds]), [[CONTACT, true]]);
    assert.match(html(createElement(CvReviewPage, { rows: await listCvQueue(s.database), now: NOW })), /Waiting for funds/);
    // Direct requests for the hidden footage: the actions of an admin, and an editor who has it from before.
    await assert.rejects(assignEditor(s.database, id, ADMIN), refused(404));
    await assert.rejects(markFilesMissing(s.database, id, ADMIN, "Add a photo."), refused(404));
    await s.database.prepare("UPDATE player_videos SET assigned_editor_id = 'ed', status = 'editing' WHERE id = ?").bind(id).run();
    assert.deepEqual(await listEditingVideos(s.database, EDITOR), []);
    assert.equal(await footageKeyFor(s.database, EDITOR, FILE), undefined);
    await assert.rejects(editTarget(s.database, id, EDITOR), refused(404));
    await assert.rejects(mediaCheck(s.database, undefined, id, EDITOR), refused(404));
    // The player's own page is unchanged.
    await s.database.prepare("UPDATE player_videos SET assigned_editor_id = NULL, status = 'admin_review' WHERE id = ?").bind(id).run();
    assert.equal((await readPlayerVideo(s.database, CONTACT, ACCOUNT))?.status, "admin_review");
    assert.equal(await footageKeyFor(s.database, { kind: "player", contactId: CONTACT }, FILE), `videos/${CONTACT}/${FILE}`);
    // Admins still check the payment proof.
    const review = await planReview(s.database, SUBMISSION, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: NOW });
    assert.ok(review?.payments[0].uploadedAt);
  } finally { await s.proxy.dispose(); }
});

test("AC3, AC12: when funds land the footage shows everywhere and each admin is alerted once, whatever the order of the two; no email or notice is added for the player", async () => {
  const s = await world();
  try {
    await s.send();
    const id = await s.videoId(), href = `/video?video=${id}`, both = [{ account_id: "ada", href }, { account_id: "lore", href }];
    assert.equal((await s.land()).status, 200);
    assert.deepEqual(await s.alerts(), both);
    assert.notEqual((await s.act({ action: "funds_received" })).status, 200, "a second press");
    // The send's own notice, written after the funds landed in between.
    await notifyVideoMove(s.database, id, "admin_review", PLAYER, AT);
    assert.deepEqual(await s.alerts(), both, "still one each");
    const shown = await staffReads(s.database, id);
    assert.deepEqual(shown, { board: 1, activity: true, file: true, archive: true, dashboard: 1, playersList: 1, stepper: "admin_review", detail: "admin_review", readiness: "team", log: true });
    assert.equal((await s.database.prepare("SELECT COUNT(*) n FROM notifications WHERE account_id = ? AND kind LIKE 'video%'").bind(ACCOUNT).first<{ n: number }>())?.n, 0);
    assert.deepEqual(s.sent.filter(mail => /footage|video/i.test(mail.subject)), []);
    // Files marked missing and sent again: a new send, so a new alert.
    await markFilesMissing(s.database, id, ADMIN, "Add a photo.", LATER);
    await s.send(new Date(NOW + 120_000).toISOString());
    assert.equal((await s.alerts()).length, 4);
  } finally { await s.proxy.dispose(); }
});

test("AC2: the player's own email about their footage, not sent or sent, shows in no staff log before funds land, and shows after", async () => {
  const s = await world(), other = "cv_failed";
  const templates = (rows: { detail: unknown }[]) => rows.map(row => (typeof row.detail === "string" ? JSON.parse(row.detail) : row.detail) as { template?: string }).flatMap(detail => detail.template ? [detail.template] : []).sort();
  const reads = async () => {
    const review = (await planReview(s.database, SUBMISSION, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: NOW }))!;
    const log = (await playerActivity(s.database, CONTACT, [SUBMISSION])).filter(entry => /footage/i.test(JSON.stringify(entry)));
    return { alerts: review.emailAlerts.map(alert => alert.template).sort(), events: templates(review.events), evidence: templates((await evidenceRows(s.database, SUBMISSION))!.filter(row => row.source === "payment")), log: log.length > 0 };
  };
  try {
    await s.send();
    const clips = [{ durationSeconds: 60 }], input = { contactId: CONTACT, accountId: ACCOUNT, videoId: await s.videoId(), clips };
    await quietly(() => footageReceivedMails(s.database, { mailer: async () => undefined, environment: "staging", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW }, input));
    const to = (await s.database.prepare("SELECT player_email e FROM onboarding_submissions WHERE id = ?").bind(SUBMISSION).first<{ e: string }>())!.e;
    await logPlayerMailProblem(s.database, to, other, "email_failed", undefined, AT);
    assert.deepEqual(await reads(), { alerts: [other], events: [other], evidence: [other], log: false });
    await s.database.prepare("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = ?").bind(SUBMISSION).run();
    const both = [other, "footage_received"];
    assert.deepEqual(await reads(), { alerts: both, events: both, evidence: both, log: true });
  } finally { await s.proxy.dispose(); }
});

test("AC2: footage withdrawn before funds land tells the admins nothing", async () => {
  const s = await world();
  try {
    await s.send();
    await withdrawPlayerVideo(s.database, undefined as never, CONTACT, PLAYER, { id: await s.videoId() });
    assert.deepEqual(await s.alerts("video_withdrawn"), []);
    assert.equal((await quietly(() => getPlayerDetail(CONFIG, s.database, CONTACT)))!.activity.some(entry => /highlight/i.test(entry.title)), false);
    assert.equal((await s.land()).status, 200);
    assert.deepEqual(await s.alerts(), [], "no footage, no alert");
  } finally { await s.proxy.dispose(); }
});

test("AC4, AC9, AC11: an editor needs an approved CV, or a migrated player's CV on file; the editor's card holds no CV and a handover is left alone", async () => {
  const s = await world();
  try {
    await s.send();
    assert.equal((await s.land()).status, 200);
    const id = await s.videoId(), flag = async () => (await listAdminVideos(s.database))[0].cvNotApproved;
    assert.equal(await flag(), true);
    await assert.rejects(assignEditor(s.database, id, ADMIN), refused(409, CV_NOT_APPROVED));
    assert.equal((await listAdminVideos(s.database))[0].status, "admin_review", "nothing moved");
    await s.approveCv();
    assert.equal(await flag(), undefined);
    await quietly(() => assignEditor(s.database, id, ADMIN));
    const [card] = await listEditingVideos(s.database, EDITOR);
    assert.equal(card.id, id);
    assert.deepEqual(Object.keys(card).filter(key => /cv/i.test(key)), []);
    // The CV goes back to review: the video the editor has stays, and can still be handed over.
    await s.database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('ed2','Edda','ed2@example.test','staff','active',1)").run();
    await s.database.prepare("INSERT INTO user_hub_access(user_id, hub) VALUES ('ed2', 'highlight_editors')").run();
    await s.database.prepare("UPDATE player_cvs SET status = 'for_review' WHERE contact_id = ?").bind(CONTACT).run();
    await quietly(() => assignEditor(s.database, id, ADMIN, { action: "reassign", editorId: "ed2", expectedEditorId: "ed", expectedStatus: "ready_for_editing" }));
    assert.equal((await listEditingVideos(s.database, { kind: "editor", id: "ed2" })).length, 1);
    // A migrated member with no portal CV: refused with no CV on file, assigned with the link the portal shows.
    const add = async (contact: string, list: object) => {
      await s.database.prepare("INSERT INTO player_contacts(contact_id, email, status, added_by, migrated_live_at, list_json, created_at, updated_at) VALUES (?, ?, 'active', 'seed', ?, ?, ?, ?)").bind(contact, `${contact}@example.test`, AT, JSON.stringify(list), AT, AT).run();
      await s.database.prepare("INSERT INTO player_videos(id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES (?, ?, 'Old Member', 'admin_review', ?, ?)").bind(`v-${contact}`, contact, AT, AT).run();
    };
    await add("m-none", { cvUrl: "" }); await add("m-link", { cvUrl: "https://example.test/cv.pdf" });
    await assert.rejects(assignEditor(s.database, "v-m-none", ADMIN), refused(409, CV_NOT_APPROVED));
    await quietly(() => assignEditor(s.database, "v-m-link", ADMIN));
  } finally { await s.proxy.dispose(); }
});

test("AC1, AC8: after the CV is sent, Home opens the video step and the CV step has Continue to it, before funds land; a CV the player must answer comes first", () => {
  const tasks = { details: AT, workOpen: true, fundsReceived: false } as never;
  const sent = wizardSteps({ onboarding: "proof_uploaded", cv: "for_review", video: null, tasks });
  assert.deepEqual([openingStep(sent), nextOpenStep(sent, "cv"), sent.find(step => step.state === "current")?.id], ["video", "video", "video"]);
  const both = wizardSteps({ onboarding: "proof_uploaded", cv: "for_review", video: "admin_review", tasks });
  assert.deepEqual([openingStep(both), nextOpenStep(both, "cv")], ["cv", undefined], "both with the team: nothing to continue to");
  const answer = wizardSteps({ onboarding: "funds_received", cv: "ready_for_player", video: null, tasks });
  assert.deepEqual([openingStep(answer), nextOpenStep(answer, "cv")], ["cv", undefined]);
});

test("AC6, AC7: the Shortlist form opens with the footage and is sent with no link; the approved video asks for it, on the card and in the form, and then it is required", async () => {
  const s = await world(), deps = { database: s.database, zone: "UTC", now: () => NOW };
  const profile = await copiedProfile(s.database, CONTACT);
  assert.ok(profile);
  const own: OwnContact = { status: "ready", contactId: CONTACT, copiedAt: AT, ...profile };
  const route = (method: string, body?: unknown) => playerShortlistRoute(json("/api/player/shortlist", method, body), { ...deps, own: async () => own }, { id: ACCOUNT, role: "player", status: "active" });
  const view = async () => ((await (await route("GET")).json()) as { view: ShortlistView }).view;
  const card = () => shortlistCard(deps, ACCOUNT, CONTACT);
  const form = (shown: ShortlistView) => html(createElement(ShortlistForm, { view: shown, endpoint: "/x", audience: "player", submitLabel: "Submit" }));
  try {
    const early = await route("GET");
    assert.deepEqual([early.status, ((await early.json()) as { error: string }).error], [404, VIDEO_FIRST]);
    assert.equal(await card(), null);
    await s.send();
    assert.deepEqual(await card(), { form: null });
    const open = await view();
    assert.equal(open.linkLater, true);
    assert.ok(form(open).includes(LINK_LATER_HELP));
    assert.equal((await route("PUT", { ...FORM, formKey: open.formKey, videoHighlight: "https://vimeo.com/1" })).status, 400, "a link that is typed is still checked");
    assert.equal((await route("PUT", { ...FORM, formKey: open.formKey })).status, 200);
    const event = await s.database.prepare("SELECT detail_json d FROM shortlist_form_events WHERE kind = 'submitted'").first<{ d: string }>();
    assert.equal(event!.d.includes("videoHighlight"), false, "an empty link is no change");
    const submitted = await card();
    assert.ok(submitted?.form?.submittedAt);
    assert.deepEqual([submitted.newVideo, submitted.balance, submitted.owing], [undefined, undefined, undefined]);
    assert.equal((await view()).newVideo, undefined);

    await s.setVideo("done");
    const asked = await card(), needs = await view();
    assert.equal(asked?.newVideo, true);
    assert.ok(html(createElement(ShortlistFormCard, asked!)).includes(NEW_VIDEO_LINK));
    assert.deepEqual([needs.newVideo, needs.linkLater, needs.answers.currentClub], [{ previousLink: "" }, undefined, "FC Madeup"]);
    assert.ok(form(needs).includes(NEW_VIDEO_LINK) && !form(needs).includes("old link"));
    assert.equal((await route("PUT", { ...FORM, formKey: needs.formKey })).status, 400, "now the link is required");
    // An admin can still correct the other answers, and the player is still asked for the link.
    const { edit } = await adminShortlistForm(s.database, CONTACT, ACCOUNT);
    assert.equal((await adminShortlistFormRoute(json(`/api/players/${CONTACT}/shortlist`, "PUT", { ...FORM, currentClub: "FC Fixed", formKey: edit.formKey, version: edit.version }), deps, { id: "lore", role: "admin", status: "active" }, CONTACT)).status, 200);
    assert.equal((await card())?.newVideo, true);
    assert.equal((await route("PUT", { ...FORM, videoHighlight: LINK, formKey: needs.formKey })).status, 200);
    assert.equal((await card())?.newVideo, undefined);
    assert.equal((await s.database.prepare("SELECT url FROM player_video_youtube WHERE video_id = ?").bind(await s.videoId()).first<{ url: string }>())?.url, LINK);
  } finally { await s.proxy.dispose(); }
});
