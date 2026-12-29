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
import { LINK_LATER_HELP, NEW_VIDEO_LINK, savedLine } from "../src/lib/shortlist-form";
import type { ShortlistView, TeamSees } from "../src/lib/shortlist-form";
import { CV_NOT_APPROVED, CV_TEAM_APPROVED } from "../src/lib/video";
import type { VideoSubmission } from "../src/lib/video";
import { FOOTAGE_FILE_PATH } from "../src/lib/video-files";
import { activityPage, playerActivity } from "../src/server/activity-log";
import { CvReviewDetail } from "../src/components/cv-review-detail";
import { CV_RECORD_APPROVAL, CV_RECORD_NOT_NEEDED, CV_RECORD_STALE } from "../src/lib/cv-player-approval";
import { approvedCv, cvPdfRef, listCvQueue, moveCvAsAdmin, readCvReview, replaceApprovedCv } from "../src/server/cv";
import { attachApprovedCv } from "../src/server/cv-ghl-import";
import { readPlayerApproval, recordPlayerApprovalRoute } from "../src/server/cv-player-approval";
import { readPartnerSection } from "../src/server/cv-redact";
import { dashboardSummary } from "../src/server/dashboard";
import { copiedProfile } from "../src/server/ghl-copy";
import type { GhlConfig } from "../src/server/ghl";
import { journeyAssets } from "../src/server/journey-assets";
import { fundsReceivedShortlistNotice, notifyVideoMove } from "../src/server/notifications";
import type { OwnContact } from "../src/server/own-contact";
import { evidenceRows, planAction, planReview } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { getPlayerDetail } from "../src/server/player-detail";
import { anonymisePlayer } from "../src/server/privacy";
import { videoStatuses } from "../src/server/player-list-extras";
import { logPlayerMailProblem } from "../src/server/player-mail-evidence";
import { PLAYER_CHANGED, VIDEO_FIRST, adminShortlistForm, adminShortlistFormRoute, playerShortlistDraftRoute, playerShortlistRoute, shortlistCard } from "../src/server/shortlist-form";
import { adminShortlist, youtubeLinksFor } from "../src/server/shortlist";
import { ShortlistAdminCard } from "../src/components/shortlist-admin-card";
import { EDIT_AFTER_FUNDS } from "../src/lib/shortlist-form";
import { accountReadiness } from "../src/server/staff-readiness";
import { editTarget, footageKeyFor } from "../src/server/video-files";
import { footageReceivedMails } from "../src/server/video-mails";
import { mediaCheck } from "../src/server/video-media-zip";
import { assignEditor, decideVideoLabel, finalCheck, listAdminVideos, listEditingVideos, listVideoActivity, markFilesMissing, readPlayerVideo, startEditing, submitPlayerVideo } from "../src/server/videos";
import { withdrawPlayerVideo } from "../src/server/withdrawals";
import { openPortalDb } from "./portal-db";
import { PDFDocument } from "pdf-lib";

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
  /** The CV becomes approved: by the player from Sent to Player, or by staff from `from`. */
  const approveCv = (from = "ready_for_player") => database.batch([
    database.prepare("INSERT INTO player_cv_events(contact_id, actor_account_id, from_status, to_status, created_at) VALUES (?, ?, ?, 'approved', ?)").bind(CONTACT, from === "ready_for_player" ? ACCOUNT : "lore", from, AT),
    database.prepare("UPDATE player_cvs SET status = 'approved' WHERE contact_id = ?").bind(CONTACT),
  ]);
  /** A copy of the player's registration, its plan and its invoice details, with other values. */
  const copyRegistration = async (id: string, registration: Record<string, unknown>, plan: Record<string, unknown> = {}) => {
    const copy = async (table: string, key: string, values: Record<string, unknown>) => {
      const row = (await database.prepare(`SELECT * FROM ${table} WHERE ${key} = ?`).bind(SUBMISSION).first<Record<string, unknown>>())!;
      const unique = { ...(row.idempotency_key ? { idempotency_key: id } : {}), ...(row.reference ? { reference: `FXP-${id}` } : {}), ...(row.public_code ? { public_code: "COPY22" } : {}) }, next = { ...row, ...unique, ...values, [key]: id };
      await database.prepare(`INSERT INTO ${table}(${Object.keys(next).join(", ")}) VALUES (${Object.keys(next).map(() => "?").join(", ")})`).bind(...Object.values(next)).run();
    };
    await copy("onboarding_submissions", "id", registration);
    await copy("payment_plans", "submission_id", plan);
    await copy("invoice_details", "submission_id", {});
  };
  /** A newer registration of the same player whose proof is in and not confirmed. */
  const registerAgain = () => copyRegistration("sub-again", { status: "proof_uploaded", submitted_at: LATER }, { funds_received_at: null });
  return { ...opened, database, copyRegistration, registerAgain, sent, act, land, send, videoId, alerts, setVideo, approveCv };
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
    // Direct requests for the hidden footage.
    await assert.rejects(assignEditor(s.database, id, ADMIN), refused(404));
    await assert.rejects(markFilesMissing(s.database, id, ADMIN, "Add a photo."), refused(404));
    assert.deepEqual(await listEditingVideos(s.database, EDITOR), []);
    assert.equal(await footageKeyFor(s.database, EDITOR, FILE), undefined);
    await assert.rejects(editTarget(s.database, id, EDITOR), refused(404));
    await assert.rejects(mediaCheck(s.database, undefined, id, EDITOR), refused(404));
    // The player's own page is unchanged.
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
    const clips = [{ url: "https://youtu.be/dQw4w9WgXcQ", title: "", timestamps: "", durationSeconds: 60, linkKind: "single" as const }], input = { contactId: CONTACT, accountId: ACCOUNT, videoId: await s.videoId(), clips };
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
    assert.equal(await flag(), "player");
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

    // The video can be approved only after the funds.
    await s.database.prepare("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = ?").bind(SUBMISSION).run();
    await s.setVideo("done");
    const asked = await card(), needs = await view();
    assert.equal(asked?.newVideo, true);
    assert.ok(html(createElement(ShortlistFormCard, asked!)).includes(NEW_VIDEO_LINK));
    assert.deepEqual([needs.newVideo, needs.linkLater, needs.answers.currentClub], [{ previousLink: "" }, undefined, "FC Madeup"]);
    assert.ok(form(needs).includes(NEW_VIDEO_LINK) && !form(needs).includes("old link"));
    assert.equal((await route("PUT", { ...FORM, formKey: needs.formKey })).status, 400, "now the link is required");
    // An admin can still correct the other answers, and the player is still asked for the link.
    const edit = (await adminShortlistForm(s.database, CONTACT, ACCOUNT)).edit!;
    assert.equal((await adminShortlistFormRoute(json(`/api/players/${CONTACT}/shortlist`, "PUT", { ...FORM, currentClub: "FC Fixed", formKey: edit.formKey, version: edit.version }), deps, { id: "lore", role: "admin", status: "active" }, CONTACT)).status, 200);
    assert.equal((await card())?.newVideo, true);
    assert.equal((await route("PUT", { ...FORM, videoHighlight: LINK, formKey: needs.formKey })).status, 200);
    assert.equal((await card())?.newVideo, undefined);
    assert.equal((await s.database.prepare("SELECT url FROM player_video_youtube WHERE video_id = ?").bind(await s.videoId()).first<{ url: string }>())?.url, LINK);
  } finally { await s.proxy.dispose(); }
});

/** The player's own Shortlist form requests in `world()`. */
async function formOf(s: Awaited<ReturnType<typeof world>>, now = NOW + 1000) {
  const deps = { database: s.database, zone: "UTC", now: () => now }, user = { id: ACCOUNT, role: "player", status: "active" };
  const own: OwnContact = { status: "ready", contactId: CONTACT, copiedAt: AT, ...(await copiedProfile(s.database, CONTACT))! };
  const route = (method: string, body?: unknown) => playerShortlistRoute(json("/api/player/shortlist", method, body), { ...deps, own: async () => own }, user);
  const formKey = async () => ((await (await route("GET")).json()) as { view: ShortlistView }).view.formKey;
  return {
    submit: async (answers: object) => (await route("PUT", { ...FORM, ...answers, formKey: await formKey() })).status,
    draft: async (answers: object) => (await playerShortlistDraftRoute(json("/api/player/shortlist/draft", "PUT", { formKey: await formKey(), writer: "tab", seq: 1, answers: { ...FORM, ...answers } }), { ...deps, own: async () => CONTACT }, user)).status,
    staff: () => adminShortlistForm(s.database, CONTACT, ACCOUNT),
    adminSave: async (edit: ShortlistView | null, answers: object) => {
      const response = await adminShortlistFormRoute(json(`/api/players/${CONTACT}/shortlist`, "PUT", { ...edit?.answers, ...answers, formKey: edit?.formKey, version: edit?.version }), deps, { id: "lore", role: "admin", status: "active" }, CONTACT);
      return [response.status, ((await response.json()) as { error?: string }).error];
    },
  };
}

test("#824: a save tells the player that the team can see the answers only once the first funds are confirmed; an admin's save never carries it", async () => {
  const s = await world();
  try {
    await s.send();
    const own: OwnContact = { status: "ready", contactId: CONTACT, copiedAt: AT, ...(await copiedProfile(s.database, CONTACT))! }, deps = { database: s.database, zone: "UTC", now: () => NOW + 1000 };
    const route = (method: string, body?: unknown) => playerShortlistRoute(json("/api/player/shortlist", method, body), { ...deps, own: async () => own }, { id: ACCOUNT, role: "player", status: "active" });
    const save = async () => {
      const { view } = (await (await route("GET")).json()) as { view: ShortlistView }, response = await route("PUT", { ...FORM, formKey: view.formKey });
      return [response.status, ((await response.json()) as { teamSees?: TeamSees }).teamSees];
    };
    const staffAnswers = async () => (await adminShortlistForm(s.database, CONTACT, ACCOUNT)).answers?.currentClub;
    assert.deepEqual([await save(), await staffAnswers()], [[200, "none"], undefined], "the first submit");
    assert.deepEqual([await save(), await staffAnswers()], [[200, "none"], undefined], "an edit");
    assert.equal((await s.land()).status, 200);
    assert.deepEqual([await save(), await staffAnswers()], [[200, "all"], "FC Madeup"]);
    const edit = (await adminShortlistForm(s.database, CONTACT, ACCOUNT)).edit!;
    const admin = await adminShortlistFormRoute(json(`/api/players/${CONTACT}/shortlist`, "PUT", { ...FORM, formKey: edit.formKey, version: edit.version }), deps, { id: "lore", role: "admin", status: "active" }, CONTACT);
    assert.deepEqual([admin.status, "teamSees" in ((await admin.json()) as object)], [200, false]);
  } finally { await s.proxy.dispose(); }
});

test("#824: a player with a form sent under a paid registration who registers again is told what is true: the team sees each edit now, and a new video link only with the new funds", async () => {
  let now = NOW + 1000;
  const s = await world(), match = "https://youtu.be/dQw4w9WgXcQ";
  try {
    await s.send();
    assert.equal((await s.land()).status, 200);
    await s.setVideo("done");
    const own: OwnContact = { status: "ready", contactId: CONTACT, copiedAt: AT, ...(await copiedProfile(s.database, CONTACT))! }, deps = { database: s.database, zone: "UTC", now: () => now };
    const route = (method: string, body?: unknown) => playerShortlistRoute(json("/api/player/shortlist", method, body), { ...deps, own: async () => own }, { id: ACCOUNT, role: "player", status: "active" });
    /** What the player is told after a save, and what staff then read of it. */
    const save = async (answers: object) => {
      const { view } = (await (await route("GET")).json()) as { view: ShortlistView }, response = await route("PUT", { ...FORM, videoHighlight: LINK, ...answers, formKey: view.formKey });
      assert.equal(response.status, 200);
      const staff = (await adminShortlistForm(s.database, CONTACT, ACCOUNT)).answers;
      return [savedLine(((await response.json()) as { teamSees?: TeamSees }).teamSees), staff?.currentClub, staff?.videoHighlight, staff?.fullMatch];
    };
    const all = "Saved. The team can see your answers.", some = "Saved. The team can see your answers. Video links may stay hidden until your payment is confirmed.";
    assert.deepEqual(await save({}), [all, "FC Madeup", LINK, ""]);
    await s.registerAgain();
    now = NOW + 120_000;
    assert.deepEqual(await save({ currentClub: "FC Edited" }), [some, "FC Edited", LINK, ""], "the old link kept, no optional link");
    assert.deepEqual(await save({ currentClub: "FC Again", fullMatch: match }), [some, "FC Again", LINK, ""], "a new link stays hidden");
    await s.database.prepare("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = 'sub-again'").run();
    assert.deepEqual(await save({ currentClub: "FC Paid", fullMatch: match }), [all, "FC Paid", LINK, match]);
  } finally { await s.proxy.dispose(); }
});

/**
 * Every staff read of the Shortlist form and what it shows. The table of the second review: Player Detail's Shortlist card (status, answers, draft, links, log, Edit) as data and as
 * drawn, the YouTube link of the Players list, the player's activity, the /activity page, the registration's log and email alerts, the evidence export and the bell.
 */
async function formReads(s: Awaited<ReturnType<typeof world>>, submission = SUBMISSION) {
  const form = await adminShortlistForm(s.database, CONTACT, ACCOUNT), summary = (await adminShortlist({ database: s.database, zone: "UTC", now: () => NOW }, CONTACT))!;
  const review = (await planReview(s.database, submission, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: NOW }))!;
  const evidence = (await Promise.all([SUBMISSION, submission].map(id => evidenceRows(s.database, id)))).flatMap(rows => rows!.map(row => `${row.kind} ${row.detail}`));
  return {
    cardStatus: { form: summary.form, shortlisted: summary.shortlisted, youtube: summary.youtubeUrl },
    // Not shown anywhere, and changed by every save: when, and the opaque keys the Edit window sends back.
    cardForm: { ...form, updatedAt: undefined, edit: form.edit && { ...form.edit, updatedAt: undefined, formKey: undefined, version: undefined } },
    cardDrawn: html(createElement(ShortlistAdminCard, { contactId: CONTACT, data: summary, manage: true, form })).replaceAll("&#x27;", "'"),
    playersList: await youtubeLinksFor(s.database, [CONTACT]),
    playerActivity: (await playerActivity(s.database, CONTACT, [SUBMISSION, submission])).map(entry => entry.title),
    activityPage: (await activityPage(s.database, { page: 1, size: 200 } as never, "UTC")).entries.map(entry => entry.title),
    registration: { events: review.events.map(event => event.kind), alerts: review.emailAlerts },
    evidence,
    bell: await s.alerts("shortlist_submitted"),
  };
}

test("review 2.3, 2.4: before the first funds land no staff read of the Shortlist form changes with a draft, a submit, an edit or a withdrawal; the player reads theirs as sent; with the funds each one shows it", async () => {
  const s = await world(), clip = "https://www.youtube.com/watch?v=dQw4w9WgXcQ", match = "https://youtu.be/dQw4w9WgXcQ", links = { videoHighlight: clip, fullMatch: match };
  try {
    const nothing = await formReads(s);
    assert.deepEqual([nothing.cardStatus.form, nothing.cardForm.state, nothing.cardForm.answers, nothing.cardForm.edit, nothing.cardForm.events], [null, null, null, null, []]);
    assert.ok(nothing.cardDrawn.includes("Not submitted") && nothing.cardDrawn.includes(EDIT_AFTER_FUNDS) && !nothing.cardDrawn.includes("Edit answers"));
    await s.send();
    const form = await formOf(s), same = async (step: string) => assert.deepEqual(await formReads(s), nothing, step);
    await same("footage sent");
    // An admin's edit is refused with a hidden form or none, in the same words.
    assert.deepEqual(await form.adminSave(null, FORM), [409, EDIT_AFTER_FUNDS]);
    assert.equal(await form.draft(links), 200);
    await same("draft");
    assert.equal(await form.submit(links), 200);
    await same("submitted");
    assert.deepEqual(await form.adminSave(null, FORM), [409, EDIT_AFTER_FUNDS]);
    assert.equal(await form.submit({ ...links, currentClub: "FC Edited" }), 200);
    await same("edited");
    const card = await shortlistCard({ database: s.database, zone: "UTC", now: () => NOW }, ACCOUNT, CONTACT);
    assert.ok(card?.form?.submittedAt, "the player's own card says submitted");
    await withdrawPlayerVideo(s.database, undefined as never, CONTACT, PLAYER, { id: await s.videoId() });
    await same("withdrawn");

    const again = `${"b".repeat(32)}.jpg`;
    await submitPlayerVideo(s.database, { contactId: CONTACT, name: "Made Up", cvUrl: "", videoUrl: "" }, PLAYER, { ...FOOTAGE, photos: [{ url: FOOTAGE_FILE_PATH + again, fileKey: `videos/${CONTACT}/${again}`, fileName: "me.jpg" }] } as never, LATER);
    assert.equal((await s.land()).status, 200);
    const after = await formReads(s), href = `/players/${CONTACT}?open=shortlist#shortlist`, both = [{ account_id: "ada", href }, { account_id: "lore", href }];
    assert.ok(after.cardStatus.form?.submittedAt && after.cardForm.edit);
    assert.deepEqual([after.cardForm.answers?.currentClub, after.cardForm.answers?.videoHighlight, after.cardForm.answers?.fullMatch], ["FC Edited", clip, match]);
    assert.deepEqual(after.cardForm.events.map(event => event.kind), ["edited", "submitted"]);
    assert.deepEqual(after.bell, both, "each admin is told once");
    assert.match((await s.database.prepare("SELECT title FROM notifications WHERE kind = 'shortlist_submitted' LIMIT 1").first<{ title: string }>())!.title, /^\S.* submitted the Shortlist form$/);
    assert.equal((await form.adminSave((await form.staff()).edit, { currentClub: "FC Fixed" }))[0], 200, "Edit opens with the funds");
    assert.equal(await form.submit({ ...links, currentClub: "FC Later" }), 200);
    assert.deepEqual(await s.alerts("shortlist_submitted"), both, "a later edit alerts nobody");
  } finally { await s.proxy.dispose(); }
});

test("review 2.4: with a finished video and a newer registration that waits for funds, the form from before stays, and no link or change given since shows, also after a withdrawal and on the finished video", async () => {
  const s = await world(), clip = "https://www.youtube.com/watch?v=aaaaaaaaaaa", leak = /aaaaaaaaaaa/;
  try {
    await s.send();
    assert.equal((await s.land()).status, 200);
    const first = await s.videoId();
    await s.setVideo("done");
    assert.equal(await (await formOf(s)).submit({ videoHighlight: LINK }), 200);
    await s.registerAgain();
    const earlier = await formReads(s, "sub-again"), form = await formOf(s, NOW + 120_000), same = async (step: string) => assert.deepEqual(await formReads(s, "sub-again"), earlier, step);
    assert.ok(earlier.cardStatus.form?.submittedAt, "the form sent under the paid registration");
    assert.deepEqual([earlier.cardForm.answers?.currentClub, earlier.cardForm.answers?.videoHighlight, earlier.cardStatus.youtube, earlier.playersList[CONTACT]], ["FC Madeup", LINK, LINK, LINK]);
    assert.ok(earlier.playerActivity.some(title => /YouTube/i.test(title)) && earlier.evidence.some(row => row.startsWith("youtube_link_set")));

    await submitPlayerVideo(s.database, { contactId: CONTACT, name: "Made Up", cvUrl: "", videoUrl: "", update: true }, PLAYER, { ...FOOTAGE, photos: [] } as never, LATER);
    await same("new footage");
    assert.equal(await form.submit({ videoHighlight: clip, fullMatch: "https://youtu.be/aaaaaaaaaaa" }), 200);
    await same("the clip's link in the form");
    // An admin's edit still works on the form they see, keeps the links it does not show and says nothing of the new video.
    const { edit } = await form.staff();
    assert.deepEqual([edit?.answers.videoHighlight, edit?.answers.fullMatch, edit?.linkLater], ["", "", true]);
    assert.deepEqual(await form.adminSave({ ...edit!, formKey: "read-before-the-footage" }, {}), [409, PLAYER_CHANGED]);
    assert.equal((await form.adminSave(edit, { currentClub: "FC Fixed" }))[0], 200);
    const kept = JSON.parse((await s.database.prepare("SELECT answers_json a FROM shortlist_forms").first<{ a: string }>())!.a) as Record<string, string>;
    assert.deepEqual([kept.currentClub, kept.videoHighlight, kept.fullMatch], ["FC Fixed", clip, "https://youtu.be/aaaaaaaaaaa"]);
    assert.doesNotMatch(JSON.stringify(await formReads(s, "sub-again")), leak);

    const second = (await s.database.prepare("SELECT id FROM player_videos WHERE id <> ?").bind(first).first<{ id: string }>())!.id;
    await withdrawPlayerVideo(s.database, undefined as never, CONTACT, PLAYER, { id: second });
    const withdrawn = await formReads(s, "sub-again");
    assert.doesNotMatch(JSON.stringify(withdrawn), leak, "withdrawn");
    assert.deepEqual([withdrawn.cardStatus.youtube, withdrawn.cardForm.answers?.videoHighlight, withdrawn.cardForm.answers?.fullMatch], [LINK, LINK, ""]);
    // The player puts the clip's link on the finished video.
    assert.equal(await form.submit({ videoHighlight: clip }), 200);
    const moved = await formReads(s, "sub-again");
    assert.doesNotMatch(JSON.stringify(moved), leak, "on the finished video");
    assert.deepEqual([moved.playerActivity, moved.evidence, moved.registration], [withdrawn.playerActivity, withdrawn.evidence, withdrawn.registration], "no log line either");
    await s.database.prepare("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = 'sub-again'").run();
    const open = await formReads(s, "sub-again");
    assert.deepEqual([open.cardStatus.youtube, open.playersList[CONTACT], open.evidence.filter(row => row.startsWith("youtube_link_set")).length > withdrawn.evidence.filter(row => row.startsWith("youtube_link_set")).length], [clip, clip, true]);
  } finally { await s.proxy.dispose(); }
});

test("review 2.3: a form sent under a registration whose funds never came stays hidden under the next one, and alerts once with its funds; a form sent after the funds alerts at once", async () => {
  const s = await world(), later = await world();
  try {
    await s.send();
    assert.equal(await (await formOf(s)).submit({ videoHighlight: LINK }), 200);
    await s.database.prepare("UPDATE onboarding_submissions SET status = 'rejected', submitted_at = ? WHERE id = ?").bind(new Date(NOW - 60_000).toISOString(), SUBMISSION).run();
    await s.copyRegistration("sub-again", { status: "proof_uploaded", submitted_at: LATER }, { funds_received_at: null });
    const hidden = await formReads(s, "sub-again");
    assert.deepEqual([hidden.cardStatus.form, hidden.cardForm.answers, hidden.cardForm.events, hidden.bell], [null, null, [], []]);
    await s.database.prepare("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = 'sub-again'").run();
    await fundsReceivedShortlistNotice(s.database, "sub-again", LATER).run();
    await fundsReceivedShortlistNotice(s.database, "sub-again", LATER).run();
    assert.equal((await s.alerts("shortlist_submitted")).length, 2);
    await later.send();
    assert.equal((await later.land()).status, 200);
    assert.equal(await (await formOf(later)).submit({}), 200);
    assert.equal((await later.alerts("shortlist_submitted")).length, 2);
  } finally { await s.proxy.dispose(); await later.proxy.dispose(); }
});

test("review 3: an assignment writes nothing when the player was anonymised, the CV left Approved or a newer registration came in after its checks", async () => {
  const cases: [string, (s: Awaited<ReturnType<typeof world>>) => Promise<unknown>, number][] = [
    ["anonymised", async s => {
      await s.database.prepare("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES ('del-1', ?, 'open', ?)").bind(ACCOUNT, AT).run();
      await anonymisePlayer({ database: s.database, files: s.files, now: () => NOW + 90_000 }, "del-1", { id: "lore" });
    }, 409],
    ["CV back in review", s => s.database.prepare("UPDATE player_cvs SET status = 'for_review' WHERE contact_id = ?").bind(CONTACT).run(), 409],
    ["CV replaced by staff", s => s.database.batch([
      s.database.prepare("INSERT INTO player_cv_events(contact_id, actor_account_id, from_status, to_status, created_at) VALUES (?, 'lore', 'approved', 'approved', ?)").bind(CONTACT, LATER),
      s.database.prepare("UPDATE player_cvs SET file_key = 'cvs/x/new.pdf' WHERE contact_id = ?").bind(CONTACT),
    ]), 409],
    ["newer unpaid registration", s => s.registerAgain(), 404],
  ];
  for (const [name, change, status] of cases) {
    const s = await world();
    try {
      await s.send();
      assert.equal((await s.land()).status, 200);
      await s.approveCv();
      const id = await s.videoId();
      let changed = false;
      // The change lands between the checks and the assignment's own batch.
      const racing = new Proxy(s.database, { get: (target, key) => key === "batch"
        ? async (statements: D1PreparedStatement[]) => { if (!changed) { changed = true; await change(s); } return target.batch(statements); }
        : typeof target[key as keyof D1Database] === "function" ? (target[key as keyof D1Database] as () => unknown).bind(target) : target[key as keyof D1Database] });
      await quietly(() => assert.rejects(assignEditor(racing, id, ADMIN), refused(status), name));
      assert.equal(changed, true, name);
      const count = async (sql: string) => (await s.database.prepare(sql).first<{ n: number }>())!.n;
      assert.deepEqual([await count("SELECT COUNT(*) n FROM player_videos WHERE assigned_editor_id IS NOT NULL"), await count("SELECT COUNT(*) n FROM video_ghl_writes"), await count("SELECT COUNT(*) n FROM player_video_events WHERE event_kind = 'assigned'")], [0, 0, 0], name);
    } finally { await s.proxy.dispose(); }
  }
});

test("review 4: a newer registration that waits for funds leaves an assigned or finished video with its editor and the admins, and hides new footage", async () => {
  const s = await world();
  try {
    await s.send();
    assert.equal((await s.land()).status, 200);
    await s.approveCv();
    const id = await s.videoId();
    await quietly(() => assignEditor(s.database, id, ADMIN));
    await s.registerAgain();
    const shown = await staffReads(s.database, id);
    assert.deepEqual(shown, { board: 1, activity: true, file: true, archive: true, dashboard: 0, playersList: 1, stepper: "ready_for_editing", detail: "ready_for_editing", readiness: "team", log: true });
    assert.deepEqual((await listEditingVideos(s.database, EDITOR)).map(card => card.id), [id]);
    assert.ok(await footageKeyFor(s.database, EDITOR, FILE));
    await startEditing(s.database, id, EDITOR);
    assert.equal(await editTarget(s.database, id, EDITOR), CONTACT);
    await s.setVideo("final_review");
    await quietly(() => finalCheck(s.database, id, ADMIN, { decision: "pass" }));
    await s.setVideo("done");
    assert.equal((await listAdminVideos(s.database)).length, 1);
    // New footage under the unpaid registration: hidden, and the finished video still shows.
    await submitPlayerVideo(s.database, { contactId: CONTACT, name: "Made Up", cvUrl: "", videoUrl: "", update: true }, PLAYER, { ...FOOTAGE, photos: [] } as never, LATER);
    assert.deepEqual((await listAdminVideos(s.database)).map(card => [card.id, card.status]), [[id, "done"]]);
    assert.equal((await journeyAssets(s.database, CONTACT)).videoStatus, "done");
    assert.equal((await quietly(() => getPlayerDetail(CONFIG, s.database, CONTACT)))!.video?.status, "done");
    assert.equal((await s.alerts()).length, 2, "only the first send's alerts");
  } finally { await s.proxy.dispose(); }
});

test("review 5: a label decision between the funds alert and the send's own late notice adds no second alert", async () => {
  const s = await world();
  try {
    await submitPlayerVideo(s.database, { contactId: CONTACT, name: "Made Up", cvUrl: "", videoUrl: "" }, PLAYER, { ...FOOTAGE, labelSuggestion: "Made Up 9" } as never, AT);
    const id = await s.videoId();
    assert.equal((await s.land()).status, 200);
    assert.equal((await s.alerts()).length, 2);
    await decideVideoLabel(s.database, id, ADMIN, "approve", LATER);
    await notifyVideoMove(s.database, id, "admin_review", PLAYER, AT);
    assert.equal((await s.alerts()).length, 2);
  } finally { await s.proxy.dispose(); }
});

test("AC2: the footage email logged on another player's plan, whose payer has the same address, is hidden there too", async () => {
  const s = await world();
  try {
    await s.send();
    const address = (await s.database.prepare("SELECT player_email e FROM onboarding_submissions WHERE id = ?").bind(SUBMISSION).first<{ e: string }>())!.e;
    await s.copyRegistration("sub-sibling", { status: "funds_received", player_email: "sibling@example.test", player_account_id: null, ghl_contact_id: "c-sibling" }, { payer_email: address });
    await logPlayerMailProblem(s.database, address, "footage_received", "email_skipped", "mail_guard", AT);
    const logged = async () => (await evidenceRows(s.database, "sub-sibling"))!.filter(event => /footage_received/.test(event.detail)).length;
    assert.equal((await s.database.prepare("SELECT COUNT(*) n FROM plan_events WHERE submission_id = 'sub-sibling' AND kind = 'email_skipped'").first<{ n: number }>())!.n, 1);
    assert.equal(await logged(), 0);
    assert.equal((await s.land()).status, 200);
    assert.equal(await logged(), 1);
  } finally { await s.proxy.dispose(); }
});

/** The admin's record through its route, as `user`; `pdfRef` is the PDF the page showed. */
const record = (database: D1Database, pdfRef: unknown, user: unknown = LORE, contact = CONTACT, origin = ORIGIN) => quietly(async () => {
  const request = new Request(`${ORIGIN}/api/cv-review/${contact}/player-approval`, { method: "POST", headers: { origin, host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ pdfRef }) });
  const response = await recordPlayerApprovalRoute(request, { database: async () => database, now: () => AT }, user as never, contact);
  return [response.status, await response.json()] as [number, { changed?: boolean; error?: string }];
});
const refOf = async (database: D1Database, contact = CONTACT) => { const review = await readCvReview(database, contact); return review ? (await readPlayerApproval(database, review)).pdfRef : null; };
const cvPdf = async (text: string) => { const doc = await PDFDocument.create(); doc.addPage([595, 842]); doc.setTitle(text); return new File([await doc.save() as BlobPart], `${text}.pdf`, { type: "application/pdf" }); };

test("review 2: a CV the team approved is not the player's approval: Next is refused with what to do, an admin records it once with who and when, and nobody is told", async () => {
  const s = await world();
  try {
    await s.send();
    assert.equal((await s.land()).status, 200);
    const id = await s.videoId(), key = "cvs/x/cv.pdf", told = async () => (await s.database.prepare("SELECT COUNT(*) n FROM notifications").first<{ n: number }>())!.n;
    assert.equal(await refOf(s.database), null, "a CV that is not approved has nothing to record");
    assert.deepEqual(await record(s.database, await cvPdfRef(key)), [409, { error: CV_RECORD_STALE }]);
    // The real admin approval of an own CV (the quick check), which no player decided.
    await s.database.prepare("UPDATE player_cvs SET status = 'own_check', source = 'own' WHERE contact_id = ?").bind(CONTACT).run();
    await quietly(() => moveCvAsAdmin(s.database, () => Promise.reject(new Error("no mail")), CONTACT, "lore", { to: "approved" }));
    assert.equal((await listAdminVideos(s.database))[0].cvNotApproved, "team");
    await assert.rejects(assignEditor(s.database, id, ADMIN), refused(409, CV_TEAM_APPROVED));
    assert.ok(CV_TEAM_APPROVED.includes("CV Review") && CV_TEAM_APPROVED.includes(CV_RECORD_APPROVAL));

    // Admins only, on the server: Creatives staff open CV Review and are refused; so are a player, a signed-out request and another origin.
    const ref = await refOf(s.database);
    assert.equal(ref, await cvPdfRef(key));
    for (const [user, status] of [[{ id: "ed", role: "staff", status: "active", hubs: ["creatives"] }, 403], [{ id: ACCOUNT, role: "player", status: "active" }, 403], [{ ...LORE, mustChangePassword: true }, 403], [null, 401]] as const) {
      assert.equal((await record(s.database, ref, user))[0], status);
    }
    assert.equal((await record(s.database, ref, LORE, CONTACT, "https://elsewhere.example"))[0], 403);
    assert.equal((await record(s.database, ref, LORE, "nobody"))[0], 404);
    assert.equal((await record(s.database, "0".repeat(16)))[0], 409, "another PDF than the page showed");
    assert.equal((await record(s.database, undefined))[0], 400);
    await assert.rejects(assignEditor(s.database, id, ADMIN), refused(409, CV_TEAM_APPROVED));

    // The page offers it to an admin only, and shows the record afterwards.
    const page = async (approvalRef: string | null) => html(createElement(CvReviewDetail, { review: (await readCvReview(s.database, CONTACT))!, now: NOW, approvalRef, approvals: (await readPlayerApproval(s.database, (await readCvReview(s.database, CONTACT))!)).records }));
    assert.match(await page(ref), new RegExp(`<button[^>]*>(?:(?!</button>).)*${CV_RECORD_APPROVAL}`));
    assert.ok(!(await page(null)).includes(CV_RECORD_APPROVAL));
    const [before, link, mails] = [await told(), await approvedCv(s.database, CONTACT), s.sent.length];
    assert.deepEqual(await record(s.database, ref), [200, { changed: true }]);
    assert.deepEqual(await record(s.database, ref), [200, { changed: false }], "a second click records nothing");
    assert.deepEqual((await s.database.prepare("SELECT * FROM cv_player_approvals").all()).results.map(row => ({ ...row })), [{ contact_id: CONTACT, file_key: key, recorded_by: "lore", recorded_at: AT }]);
    assert.deepEqual([await told(), await approvedCv(s.database, CONTACT), s.sent.length], [before, link, mails], "no notice, no email, the same link and version");
    assert.equal(await refOf(s.database), null, "nothing left to record");
    assert.ok((await page(await refOf(s.database))).includes("The player&#x27;s approval recorded by Lore"));
    assert.equal((await listAdminVideos(s.database))[0].cvNotApproved, undefined);
    await quietly(() => assignEditor(s.database, id, ADMIN));
    assert.equal((await listAdminVideos(s.database))[0].status, "ready_for_editing");
  } finally { await s.proxy.dispose(); }
});

test("review 2: with #742, an attached CV with its own partner copy is recorded without touching the copy; a new PDF loses the record, and a record never lands on a PDF swapped in between", async () => {
  const s = await world(), noMail = () => Promise.reject(new Error("no mail"));
  try {
    await s.send();
    assert.equal((await s.land()).status, 200);
    await s.database.prepare("DELETE FROM player_cvs WHERE contact_id = ?").bind(CONTACT).run();
    assert.deepEqual(await quietly(async () => attachApprovedCv(s.database, s.files, { id: "lore" }, CONTACT, await cvPdf("attached"), undefined, await cvPdf("partner"))), { status: "approved", partnerCopy: "stored" });
    const id = await s.videoId(), first = await refOf(s.database);
    const cv = async () => (await s.database.prepare("SELECT * FROM player_cvs WHERE contact_id = ?").bind(CONTACT).first())!;
    const copy = async () => (await readPartnerSection({ DB: s.database, PORTAL_FILES: s.files } as never, await cv() as never, "lore"))!.section;
    const before = await copy();
    assert.equal(before.candidate?.state, "ready");
    await assert.rejects(assignEditor(s.database, id, ADMIN), refused(409, CV_TEAM_APPROVED));

    const replace = async (name: string) => {
      await s.database.prepare("INSERT INTO player_cv_update_requests(id, contact_id, account_id, note, status, created_at) VALUES (?, ?, ?, 'New club.', 'open', ?)").bind(`req-${name}`, CONTACT, ACCOUNT, AT).run();
      await quietly(async () => replaceApprovedCv(s.database, s.files, noMail, CONTACT, "lore", await cvPdf(name)));
    };
    assert.deepEqual(await record(s.database, first), [200, { changed: true }]);
    assert.deepEqual(await copy(), before, "the partner copy is as it was");
    assert.equal((await listAdminVideos(s.database))[0].cvNotApproved, undefined);

    await replace("second");
    const second = await refOf(s.database);
    assert.ok(second && second !== first, "the new PDF needs its own record");
    await assert.rejects(assignEditor(s.database, id, ADMIN), refused(409, CV_TEAM_APPROVED));
    assert.equal((await record(s.database, first))[0], 409, "a page that still shows the old PDF");

    // The PDF is replaced after the route's check and before its write.
    let swapped = false;
    const racing = new Proxy(s.database, { get: (target, key) => key === "prepare"
      ? (sql: string) => {
        const statement = target.prepare(sql);
        if (!sql.startsWith("INSERT INTO cv_player_approvals")) return statement;
        return { bind: (...values: unknown[]) => ({ run: async () => { swapped = true; await replace("third"); return statement.bind(...values).run(); } }) };
      } : typeof target[key as keyof D1Database] === "function" ? (target[key as keyof D1Database] as () => unknown).bind(target) : target[key as keyof D1Database] });
    assert.deepEqual(await record(racing, second), [409, { error: CV_RECORD_NOT_NEEDED }]);
    assert.equal(swapped, true);
    assert.equal((await s.database.prepare("SELECT COUNT(*) n FROM cv_player_approvals").first<{ n: number }>())!.n, 1, "only the first PDF's record");
    await assert.rejects(assignEditor(s.database, id, ADMIN), refused(409, CV_TEAM_APPROVED));
    assert.deepEqual(await record(s.database, await refOf(s.database)), [200, { changed: true }]);
    await quietly(() => assignEditor(s.database, id, ADMIN));
  } finally { await s.proxy.dispose(); }
});

test("review 2: the player's own approval needs no record, and a staff replacement ends it; a migrated player's attached CV counts and offers nothing to record", async () => {
  const s = await world();
  try {
    await s.approveCv();
    assert.equal(await refOf(s.database), null);
    assert.deepEqual(await record(s.database, await cvPdfRef("cvs/x/cv.pdf")), [409, { error: CV_RECORD_NOT_NEEDED }]);
    await s.database.prepare("INSERT INTO player_cv_events(contact_id, actor_account_id, from_status, to_status, created_at) VALUES (?, 'lore', 'approved', 'approved', ?)").bind(CONTACT, LATER).run();
    assert.ok(await refOf(s.database), "replaced by staff after the player's approval");
    // A migrated member with no GHL link and a CV staff attached: on file, so assigned.
    await s.database.prepare("INSERT INTO player_contacts(contact_id, email, status, added_by, migrated_live_at, list_json, created_at, updated_at) VALUES ('m-att', 'm-att@example.test', 'active', 'seed', ?, '{}', ?, ?)").bind(AT, AT, AT).run();
    await s.database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,created_at,updated_at) VALUES ('m-att','m','Old Member','own','approved','cvs/m/cv.pdf',?,?)").bind(AT, AT).run();
    await s.database.prepare("INSERT INTO player_cv_events(contact_id, actor_account_id, from_status, to_status, created_at) VALUES ('m-att', 'lore', 'not_started', 'approved', ?)").bind(AT).run();
    await s.database.prepare("INSERT INTO player_videos(id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES ('v-m-att', 'm-att', 'Old Member', 'admin_review', ?, ?)").bind(AT, AT).run();
    assert.equal(await refOf(s.database, "m-att"), null);
    await quietly(() => assignEditor(s.database, "v-m-att", ADMIN));
  } finally { await s.proxy.dispose(); }
});

test("review 2.1: the approval is offered and recorded only for the PDF the page was read with: replaced while the page loads, nothing is offered and the server refuses", async () => {
  const s = await world();
  try {
    await s.database.prepare("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = ?").bind(SUBMISSION).run();
    await s.approveCv("for_review");
    const shown = (await readCvReview(s.database, CONTACT))!;
    assert.equal((await readPlayerApproval(s.database, shown)).pdfRef, await cvPdfRef("cvs/x/cv.pdf"));
    await s.database.prepare("UPDATE player_cvs SET file_key = 'cvs/x/second.pdf', file_name = 'second.pdf' WHERE contact_id = ?").bind(CONTACT).run();
    const approval = await readPlayerApproval(s.database, shown);
    assert.equal(approval.pdfRef, null, "the page names the first PDF, so it does not offer the second");
    assert.ok(!html(createElement(CvReviewDetail, { review: shown, now: NOW, approvalRef: approval.pdfRef, approvals: approval.records })).includes(CV_RECORD_APPROVAL));
    assert.deepEqual(await record(s.database, shown.pdfRef), [409, { error: CV_RECORD_STALE }]);
    assert.equal((await s.database.prepare("SELECT COUNT(*) n FROM cv_player_approvals").first<{ n: number }>())!.n, 0);
    assert.equal(await refOf(s.database), await cvPdfRef("cvs/x/second.pdf"), "a page read again offers the second");
  } finally { await s.proxy.dispose(); }
});

test("review 2.2: an approval goes with its PDF: after an anonymisation and a later paid registration the old approval assigns nobody, and neither does a migrated player's approved CV with no PDF; a new PDF counts once approved", async () => {
  const s = await world();
  try {
    await s.approveCv();
    await s.database.prepare("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES ('del-1', ?, 'open', ?)").bind(ACCOUNT, AT).run();
    await quietly(() => anonymisePlayer({ database: s.database, files: s.files, now: () => NOW + 1000 }, "del-1", { id: "lore" }));
    await s.copyRegistration("sub-new", { status: "funds_received", submitted_at: LATER });
    await s.send(LATER);
    const id = await s.videoId(), cv = await s.database.prepare("SELECT status, file_key FROM player_cvs WHERE contact_id = ?").bind(CONTACT).first();
    assert.deepEqual({ ...cv }, { status: "approved", file_key: null }, "what the anonymisation leaves");
    assert.equal((await listAdminVideos(s.database))[0].cvNotApproved, "player");
    await assert.rejects(assignEditor(s.database, id, ADMIN), refused(409, CV_NOT_APPROVED));
    assert.equal(await refOf(s.database), null, "nothing to record without a PDF");
    assert.equal((await record(s.database, await cvPdfRef("")))[0], 409);
    // A new PDF from staff, with its own event: the player's old approval does not carry over, the record does it.
    await s.database.batch([
      s.database.prepare("INSERT INTO player_cv_events(contact_id, actor_account_id, from_status, to_status, created_at) VALUES (?, 'lore', 'approved', 'approved', ?)").bind(CONTACT, LATER),
      s.database.prepare("UPDATE player_cvs SET file_key = 'cvs/x/new.pdf' WHERE contact_id = ?").bind(CONTACT),
    ]);
    await assert.rejects(assignEditor(s.database, id, ADMIN), refused(409, CV_TEAM_APPROVED));
    assert.equal((await record(s.database, await refOf(s.database)))[0], 200);
    await quietly(() => assignEditor(s.database, id, ADMIN));

    // The migrated player's rule needs a CV on file too.
    await s.database.prepare("INSERT INTO player_contacts(contact_id, email, status, added_by, migrated_live_at, list_json, created_at, updated_at) VALUES ('m-gone', 'm-gone@example.test', 'active', 'seed', ?, '{}', ?, ?)").bind(AT, AT, AT).run();
    await s.database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,created_at,updated_at) VALUES ('m-gone','m','Old Member','own','approved',?,?)").bind(AT, AT).run();
    await s.database.prepare("INSERT INTO player_videos(id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES ('v-m-gone', 'm-gone', 'Old Member', 'admin_review', ?, ?)").bind(AT, AT).run();
    await assert.rejects(assignEditor(s.database, "v-m-gone", ADMIN), refused(409, CV_NOT_APPROVED));
    await s.database.prepare("UPDATE player_cvs SET file_key = 'cvs/m/cv.pdf' WHERE contact_id = 'm-gone'").run();
    await quietly(() => assignEditor(s.database, "v-m-gone", ADMIN));
  } finally { await s.proxy.dispose(); }
});
