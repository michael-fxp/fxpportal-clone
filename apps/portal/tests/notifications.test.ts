import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { groupNotificationsByDay, NotificationBell, NotificationItems, notificationCount, relativeTime } from "@fxp/design-system";
import { noticeLook, noticesForTab, NotificationsView } from "../src/components/notifications";
import { listNotifications, markNotificationsRead, notifyVideoMove } from "../src/server/notifications";
import { assignEditor, decidePlayerVideo, finalCheck, markFilesMissing, seedVideoSql, startEditing, submitFinal, submitPlayerVideo } from "../src/server/videos";
import type { VideoActor } from "../src/lib/video";
import { GET as list } from "../src/app/api/notifications/route";
import { POST as read } from "../src/app/api/notifications/read/route";
import { POST as saveSettings } from "../src/app/api/notifications/settings/route";
import { approvedCv, openPortalDb, sessionCookieFor } from "./portal-db";
import { attachItems } from "./video-items";

Object.assign(globalThis, { React });

/* Issue #89: notifications written next to each Video Highlights move, for the right accounts and never the actor; own-only reads and marks; the bell and the page as markup. */
const LOCAL = "http://localhost:3000", CONTEXT = Symbol.for("__cloudflare-context__");
const admin = (id: string): VideoActor => ({ kind: "admin", id }), editor: VideoActor = { kind: "editor", id: "ed" }, player: VideoActor = { kind: "player", id: "pl" };
const VIDEO = "seed-n-admin_review";

async function run(body: (database: D1Database) => Promise<void>) {
  const { proxy, database, files } = await openPortalDb();
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env: { APP_URL: LOCAL, DB: database, PORTAL_FILES: files }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  try {
    const account = (id: string, role: string, status = "active") => database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES (?,?,?,?,?,1,0,0)").bind(id, `Name ${id}`, `${id}@example.test`, role, status).run();
    for (const [id, role, status] of [["a1", "admin"], ["a2", "admin"], ["a3", "admin", "disabled"], ["ed", "staff"], ["pl", "player"], ["other", "player"], ["closer", "closer"], ["closer2", "closer"], ["cr", "staff"]] as const) await account(id, role, status);
    await database.prepare("INSERT INTO user_hub_access(user_id,hub) VALUES ('ed','highlight_editors'),('cr','creatives')").run();
    await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id) VALUES ('s','2026-09-01','2026-09-01','2026-09-01','pl@example.test','c1','{}','[]','approved','pl')").run();
    await database.exec(seedVideoSql({ statuses: ["admin_review"], contactId: "c1", suffix: "n", playerName: "Pia" }).replaceAll("\n", " "));
    await body(database);
  } finally { global[CONTEXT] = previous; await proxy.dispose(); }
}
const kinds = async (database: D1Database, account: string) => (await database.prepare("SELECT kind FROM notifications WHERE account_id = ? ORDER BY created_at, rowid").bind(account).all<{ kind: string }>()).results.map(row => row.kind);
const at = (minute: number) => `2026-11-12T10:${String(minute).padStart(2, "0")}:00.000Z`;

test("each video move tells the right accounts and never the actor", () => run(async database => {
  await markFilesMissing(database, VIDEO, admin("a1"), "Blurred photo", at(1));
  await submitPlayerVideo(database, { contactId: "c1", name: "Pia", cvUrl: "", videoUrl: "" }, player, { photos: [{ url: "https://example.com/p.jpg", fileKey: null }], clips: [{ url: "https://example.com/c.mp4", title: "Goal", timestamps: "", durationSeconds: null, fileKey: null }], onScreenLabel: "Goal", clipNote: "9" }, at(2));
  await approvedCv(database, "c1");
  await assignEditor(database, VIDEO, admin("a1"), {}, at(3));
  await startEditing(database, VIDEO, editor, at(4));
  await attachItems(database, VIDEO);
  await submitFinal(database, VIDEO, editor, { finalUrl: "https://example.com/f1.mp4", capcutUrl: "https://example.com/capcut" }, at(5));
  await finalCheck(database, VIDEO, admin("a1"), { decision: "pass" }, at(6));
  await decidePlayerVideo(database, "c1", player, { decision: "revise", note: "Shorter intro" }, at(7));
  await submitFinal(database, VIDEO, editor, { finalUrl: "https://example.com/f2.mp4" }, at(8));
  await finalCheck(database, VIDEO, admin("a2"), { decision: "return", note: "Wrong clip" }, at(9));
  await submitFinal(database, VIDEO, admin("a1"), { finalUrl: "https://example.com/f3.mp4" }, at(10));
  await finalCheck(database, VIDEO, admin("a2"), { decision: "pass" }, at(11));
  await decidePlayerVideo(database, "c1", player, { decision: "approve" }, at(12));

  assert.deepEqual(await kinds(database, "pl"), ["video_files_missing", "video_ready", "video_revision", "video_ready"]);
  assert.deepEqual(await kinds(database, "a1"), ["video_submitted", "video_final_check", "video_revision_requested", "video_final_check", "video_approved"]);
  assert.deepEqual(await kinds(database, "a2"), ["video_submitted", "video_final_check", "video_revision_requested", "video_final_check", "video_final_check", "video_approved"]);
  assert.deepEqual(await kinds(database, "ed"), ["video_revision_editor"], "the assigned editor hears of the player's revision only, not of the admin's return (plan 0094)");
  const editorNotice = (await listNotifications(database, "ed")).items[0];
  assert.equal(editorNotice.title, "Pia (admin_review) asked for changes");
  assert.match(editorNotice.href ?? "", /^\/video\/editing\?video=[^&]+$/, "issue #139: the editor's link opens that video's modal");
  for (const nobody of ["a3", "other", "closer", "closer2"]) assert.deepEqual(await kinds(database, nobody), [], `${nobody} is told nothing`);
  const first = (await listNotifications(database, "a1")).items.at(-1)!;
  assert.equal(first.title, "New footage from Pia (admin_review)", "the seed names the player with its status");
  assert.equal(first.href, `/video?video=${VIDEO}`, "issue #139: the admin's link opens that video's modal");
  assert.equal((await listNotifications(database, "pl")).items[0].href, "/player/home?step=video");
}));

test("a player account moved to another contact is not told about its old contact's video (sol-loop S1)", () => run(async database => {
  // "other" has an old stored link to c1, but its newest submission now points at c2: its current contact is c2, as on the player's own page.
  await database.prepare("INSERT INTO player_account_contacts(account_id,contact_id,created_by) VALUES ('other','c1','a1')").run();
  await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id) VALUES ('s2','2026-10-01','2026-10-01','2026-10-01','other@example.test','c2','{}','[]','approved','other')").run();
  await markFilesMissing(database, VIDEO, admin("a1"), "Blurred photo", at(1));
  assert.deepEqual(await kinds(database, "pl"), ["video_files_missing"]);
  assert.deepEqual(await kinds(database, "other"), []);
}));

test("a notification failure never fails the move", () => run(async database => {
  await database.exec("DROP TABLE notifications");
  const error = console.error; console.error = () => undefined;
  try {
    await markFilesMissing(database, VIDEO, admin("a1"), "Blurred photo", at(1));
    await notifyVideoMove(database, VIDEO, "done", player, at(2));
  } finally { console.error = error; }
  assert.equal((await database.prepare("SELECT status FROM player_videos WHERE id = ?").bind(VIDEO).first<{ status: string }>())?.status, "files_missing");
}));

test("lists and counts are own only, and marking read changes only own rows", () => run(async database => {
  await markFilesMissing(database, VIDEO, admin("a1"), "Blurred photo", at(1));
  await database.prepare("INSERT INTO notifications(id,account_id,kind,title,created_at) VALUES ('x1','a1','k','A',?),('x2','a1','k','B',?)").bind(at(2), at(3)).run();
  const own = await listNotifications(database, "a1");
  assert.equal(own.unread, 2);
  assert.deepEqual(own.items.map(item => item.id), ["x2", "x1"], "newest first");
  assert.equal(await markNotificationsRead(database, "pl", { ids: ["x1"] }), 0, "another account's id changes nothing");
  assert.equal(await markNotificationsRead(database, "a1", { ids: ["x1"] }, at(4)), 1);
  assert.equal((await listNotifications(database, "a1")).unread, 1);
  assert.equal((await listNotifications(database, "pl")).unread, 1);
  assert.equal(await markNotificationsRead(database, "a1", { all: true }), 1);
  assert.equal((await listNotifications(database, "a1")).unread, 0);
  assert.equal((await listNotifications(database, "pl")).unread, 1, "the player's row is untouched");
  assert.equal((await listNotifications(database, "a1", 1)).items.length, 1);
}));

test("the routes read the session's own rows, check the origin and refuse other roles", () => run(async database => {
  await markFilesMissing(database, VIDEO, admin("a1"), "Blurred photo", at(1));
  const pl = await sessionCookieFor(database, "pl"), a1 = await sessionCookieFor(database, "a1"), creative = await sessionCookieFor(database, "cr");
  const get = (cookie?: string) => list(new Request(`${LOCAL}/api/notifications`, { headers: cookie ? { cookie } : {} }));
  const post = (cookie: string, body: unknown, origin = LOCAL) => read(new Request(`${LOCAL}/api/notifications/read`, { method: "POST", headers: { cookie, origin, "content-type": "application/json" }, body: JSON.stringify(body) }));

  assert.equal((await get()).status, 401);
  assert.equal((await get(creative)).status, 403, "Creatives staff still have no notifications (issue #466 widens closers only)");
  assert.equal((await post(creative, { all: true })).status, 403);
  const mine = await (await get(pl)).json() as { unread: number; items: { id: string; kind: string }[] };
  assert.equal(mine.unread, 1);
  assert.deepEqual(mine.items.map(item => item.kind), ["video_files_missing"]);
  assert.deepEqual((await (await get(a1)).json() as { items: unknown[] }).items, []);

  assert.equal((await post(pl, { all: true }, "https://evil.test")).status, 403);
  assert.equal((await post(pl, { ids: [] })).status, 400);
  assert.equal((await post(pl, { ids: ["x"], all: true })).status, 400);
  assert.deepEqual(await (await post(a1, { ids: [mine.items[0].id] })).json(), { ok: true, marked: 0 });
  assert.deepEqual(await (await post(pl, { ids: [mine.items[0].id] })).json(), { ok: true, marked: 1 });
  assert.equal((await (await get(pl)).json() as { unread: number }).unread, 0);
}));

test("issue #139: the sound setting route is strict, same origin, own account only, and GET returns the saved value", () => run(async database => {
  const pl = await sessionCookieFor(database, "pl"), a1 = await sessionCookieFor(database, "a1"), creative = await sessionCookieFor(database, "cr");
  const get = async (cookie: string) => (await (await list(new Request(`${LOCAL}/api/notifications`, { headers: { cookie } }))).json() as { sound: boolean }).sound;
  const post = (cookie: string | undefined, body: unknown, origin = LOCAL) => saveSettings(new Request(`${LOCAL}/api/notifications/settings`, { method: "POST", headers: { ...(cookie ? { cookie } : {}), origin, "content-type": "application/json" }, body: JSON.stringify(body) }));
  assert.equal(await get(pl), true, "on by default");
  assert.equal((await post(undefined, { sound: false })).status, 401);
  assert.equal((await post(creative, { sound: false })).status, 403);
  assert.equal((await post(pl, { sound: false }, "https://evil.test")).status, 403);
  for (const bad of [{ sound: "no" }, { sound: 0 }, {}, { sound: false, extra: 1 }]) assert.equal((await post(pl, bad)).status, 400, JSON.stringify(bad));
  const saved = await post(pl, { sound: false });
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), { sound: false });
  assert.equal(await get(pl), false);
  assert.equal(await get(a1), true, "another account keeps its own");
  assert.deepEqual(await (await post(pl, { sound: true })).json(), { sound: true });
  assert.equal(await get(pl), true);
}));

test("issue #466: a closer reads, counts and marks only the offer flags addressed to them, never another user's", () => run(async database => {
  const notice = (id: string, account: string, kind: string, title: string, minute: number) =>
    database.prepare("INSERT INTO notifications(id,account_id,kind,title,body,href,created_at) VALUES (?,?,?,?,?,?,?)").bind(id, account, kind, title, "Body", `/approvals/s-${id}`, at(minute)).run();
  await notice("c-24h", "closer", "payment_flag_closer", "Offer ends in 24 hours: Pia", 1);
  await notice("c-2nd", "closer", "payment_flag_second_expiry", "Offer ended a second time: Pia", 2);
  await notice("o-24h", "closer2", "payment_flag_closer", "Offer ends in 24 hours: Otto", 3);
  await notice("o-2nd", "closer2", "payment_flag_second_expiry", "Offer ended a second time: Otto", 4);
  await notice("a-2nd", "a1", "payment_flag_second_expiry", "Offer ended a second time: Otto", 5);
  const closer = await sessionCookieFor(database, "closer"), closer2 = await sessionCookieFor(database, "closer2");
  const get = async (cookie: string) => {
    const answer = await list(new Request(`${LOCAL}/api/notifications`, { headers: { cookie } }));
    assert.equal(answer.status, 200);
    return await answer.json() as { unread: number; items: { id: string; title: string }[] };
  };
  const post = async (cookie: string, body: unknown) => (await read(new Request(`${LOCAL}/api/notifications/read`, { method: "POST", headers: { cookie, origin: LOCAL, "content-type": "application/json" }, body: JSON.stringify(body) }))).json();

  const mine = await get(closer);
  assert.equal(mine.unread, 2, "the bell count is the closer's own two");
  assert.deepEqual(mine.items.map(item => item.title), ["Offer ended a second time: Pia", "Offer ends in 24 hours: Pia"]);
  assert.deepEqual((await get(closer2)).items.map(item => item.id), ["o-2nd", "o-24h"], "the other closer sees only theirs");

  assert.deepEqual(await post(closer, { ids: ["o-24h", "o-2nd", "a-2nd"] }), { ok: true, marked: 0 }, "another user's notice IDs change nothing");
  assert.equal((await get(closer2)).unread, 2);
  assert.equal((await listNotifications(database, "a1")).unread, 1);
  assert.deepEqual(await post(closer, { all: true }), { ok: true, marked: 2 }, "Mark all as read touches only the closer's rows");
  assert.equal((await get(closer)).unread, 0);
  assert.equal((await get(closer2)).unread, 2, "the other closer's notices stay unread");
  assert.equal((await listNotifications(database, "a1")).unread, 1, "the admin's notice stays unread");
}));

const NOW = new Date(2026, 10, 12, 12, 0);
const local = (day: number, hour: number, minute = 0) => new Date(2026, 10, day, hour, minute).toISOString();
const ITEMS = [
  { id: "n1", title: "Your video is ready for review", body: "Approve it or ask for changes.", href: "/player/home?step=video", createdAt: local(12, 11, 55), readAt: null, ...noticeLook("video_ready") },
  { id: "n2", title: "Some files are missing", body: null, href: "/player/home?step=video", createdAt: local(11, 9), readAt: local(11, 10), ...noticeLook("video_files_missing") },
];

test("each kind has its stage icon and tone, unknown kinds a neutral bell", () => {
  const looks = Object.fromEntries(["video_files_missing", "video_revision_requested", "video_ready", "video_final_check", "video_submitted", "video_done", "video_approved", "other"].map(kind => [kind, noticeLook(kind)]));
  assert.deepEqual(looks, {
    video_files_missing: { icon: "warning", tone: "warning" }, video_revision_requested: { icon: "arrow-u-turn-left", tone: "warning" },
    video_ready: { icon: "eye", tone: "info" }, video_final_check: { icon: "film", tone: "info" }, video_submitted: { icon: "upload", tone: "neutral" },
    video_done: { icon: "check-circle", tone: "success" }, video_approved: { icon: "check-circle", tone: "success" }, other: { icon: "bell", tone: "neutral" },
  });
});

test("relative time: just now, minutes, hours, yesterday, then a short date", () => {
  assert.equal(relativeTime(local(12, 11, 59), NOW), "1 min ago");
  assert.equal(relativeTime(new Date(NOW.getTime() - 30_000).toISOString(), NOW), "Just now");
  assert.equal(relativeTime(local(12, 11, 55), NOW), "5 min ago");
  assert.equal(relativeTime(local(12, 9), NOW), "3 h ago");
  assert.equal(relativeTime(local(11, 9), NOW), "Yesterday");
  assert.equal(relativeTime(local(3, 9), NOW), "Nov 3");
  assert.equal(relativeTime(new Date(2025, 11, 30).toISOString(), NOW), "Dec 30, 2025");
});

test("day grouping keeps only groups with items, in order", () => {
  const group = (days: number[]) => groupNotificationsByDay(days.map((day, index) => ({ id: String(index), title: "t", createdAt: local(day, 8) })), NOW).map(entry => [entry.day, entry.items.length]);
  assert.deepEqual(group([12, 12, 11, 2]), [["Today", 2], ["Yesterday", 1], ["Earlier", 1]]);
  assert.deepEqual(group([10]), [["Earlier", 1]]);
  assert.deepEqual(group([]), []);
});

test("bell: a labelled button with the unread count capped at 9+", () => {
  const bell = (unread: number) => renderToStaticMarkup(createElement(NotificationBell, { unread, items: ITEMS, seeAllHref: "/notifications" }));
  assert.match(bell(3), /aria-label="Notifications, 3 unread notifications"/);
  assert.match(bell(1), /aria-label="Notifications, 1 unread notification"/);
  assert.match(bell(3), /<span class="fxp-bell__count" aria-hidden="true">3<\/span>/);
  assert.match(bell(120), />9\+<\/span>/);
  assert.deepEqual([notificationCount(9), notificationCount(10)], ["9", "9+"]);
  assert.ok(!bell(0).includes("fxp-bell__count"));
  assert.match(bell(0), /aria-label="Notifications"/);
});

test("list: tone icon, unread marked, relative time with the full date, each links to its href", () => {
  const markup = renderToStaticMarkup(createElement(NotificationItems, { items: ITEMS, now: NOW, compact: true }));
  assert.match(markup, /<ul class="fxp-notices fxp-notices--compact">/);
  assert.match(markup, /<li class="fxp-notices__item is-unread" data-notice-id="n1"><a href="\/player\/home\?step=video" class="fxp-notices__link"><span class="fxp-notices__icon fxp-notices__icon--info" aria-hidden="true">/);
  assert.match(markup, /<li class="fxp-notices__item" data-notice-id="n2">.*fxp-notices__icon--warning/);
  assert.equal(markup.split('<span class="sr-only">Unread: </span>').length - 1, 1);
  assert.match(markup, /<time dateTime="[^"]+" title="[^"]*2026[^"]*">5 min ago<\/time>/);
});

test("empty states: the bell's caught-up note, and the page's per tab", () => {
  assert.match(renderToStaticMarkup(createElement(NotificationItems, { items: [] })), /You&#x27;re all caught up.*Updates about highlight videos show up here\./);
  const page = (tab: "all" | "unread", items = ITEMS) => renderToStaticMarkup(createElement(NotificationsView, { list: { unread: 0, items }, tab, onMarkAll: () => undefined }));
  assert.match(page("all", []), /You&#x27;re all caught up/);
  const read = ITEMS.map(item => ({ ...item, readAt: item.readAt ?? local(12, 11) }));
  assert.match(page("unread", read), /No unread notifications/);
  assert.ok(!page("unread", read).includes("Updates about highlight videos"));
});

test("unread tab shows only unread items", () => {
  assert.deepEqual(noticesForTab(ITEMS, "unread").map(item => item.id), ["n1"]);
  assert.deepEqual(noticesForTab(ITEMS, "all").map(item => item.id), ["n1", "n2"]);
});

test("page: heading, tabs with the unread count, day groups and Mark all as read, off without unread", () => {
  const page = (unread: number, tab: "all" | "unread" = "all") => renderToStaticMarkup(createElement(NotificationsView, { list: { unread, items: ITEMS }, tab, now: NOW, onMarkAll: () => undefined }));
  assert.match(page(1), /<h1>Notifications<\/h1>/);
  assert.match(page(1), /role="tab"[^>]*>All<\/button>.*role="tab"[^>]*>Unread \(1\)<\/button>/);
  assert.match(page(1), /<h2 class="fxp-notices-group__title">Today<\/h2>.*data-notice-id="n1".*<h2 class="fxp-notices-group__title">Yesterday<\/h2>.*data-notice-id="n2"/);
  assert.ok(!page(1).includes(">Earlier<"));
  assert.ok(!page(1, "unread").includes("n2"));
  assert.match(page(1), /<button[^>]*>.*Mark all as read<\/button>/);
  assert.ok(!/<button[^>]*disabled[^>]*>.*Mark all as read/.test(page(1)));
  assert.match(page(0), /<button[^>]*disabled[^>]*>.*Mark all as read/);
});
