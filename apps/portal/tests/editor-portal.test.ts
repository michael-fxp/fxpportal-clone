// Editor Portal (portal 0.147.1): the two-item editor sidebar, the editor's landing and breadcrumbs, and the Editor Task Modal's layout at each step.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ConfirmProvider } from "@fxp/design-system";
import { EditorTaskView, editorDetails } from "../src/components/video-card-modal";
import { EDITOR_BOARD_LABEL, EDITOR_HOME, breadcrumbsFor, buildNav, editorLanding } from "../src/lib/nav";
import { isEditorOnly } from "../src/lib/permissions";
import { dashboardRedirect } from "../src/server/dashboard";
import type { EditorVideo } from "../src/lib/video";
import type { Deliverable } from "../src/lib/video-deliverables";

// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

const editorOnly = { role: "staff", hubs: ["highlight_editors"] };
const labels = (user: { role: string; hubs: string[] }, counts = {}) => buildNav(user, counts).map(group => ({ pinned: !!group.pinned, items: group.items.map(item => item.label) }));

test("editor-only staff: exactly Editor's Task Board and Messages, with the unread badge, then the pinned Workspaces and Settings; no Dashboard", () => {
  const groups = buildNav(editorOnly, { unreadMessages: 3, pendingApprovals: 9, paymentTasks: 4 });
  assert.deepEqual(groups[0].items.map(item => [item.label, item.icon, item.href, item.badge]), [[EDITOR_BOARD_LABEL, "scissors", EDITOR_HOME, undefined], ["Messages", "messages", "/messages", 3]]);
  assert.equal(EDITOR_BOARD_LABEL, "Editor's Task Board");
  assert.deepEqual(labels(editorOnly), [{ pinned: false, items: [EDITOR_BOARD_LABEL, "Messages"] }, { pinned: true, items: ["Workspaces", "Settings"] }]);
  assert.ok(!groups.flatMap(group => group.items).some(item => item.href === "/"), "no Dashboard");
  assert.equal(buildNav(editorOnly, { unreadMessages: 0 })[0].items[1].badge, undefined, "no badge at zero");
});

test("admins and multi-hub staff keep their sidebar: Dashboard first and Editing under its old name", () => {
  for (const user of [{ role: "admin", hubs: [] }, { role: "staff", hubs: ["highlight_editors", "creatives"] }, { role: "staff", hubs: ["highlight_editors", "recruitment"] }]) {
    const items = labels(user).flatMap(group => group.items);
    assert.equal(items[0], "Dashboard", user.role);
    assert.ok(items.includes("Editing") && !items.includes(EDITOR_BOARD_LABEL), `${user.role} ${user.hubs.join("+")}`);
  }
  assert.deepEqual(labels({ role: "staff", hubs: ["creatives"] })[0].items, ["Dashboard"], "other single-hub staff are not editors");
  assert.ok(!isEditorOnly({ role: "staff", hubs: [] }) && !isEditorOnly({ role: "admin", hubs: ["highlight_editors"] }) && !isEditorOnly(null) && isEditorOnly(editorOnly));
});

test("editor landing: / sends editor-only staff to the board; everyone else as before", () => {
  assert.equal(editorLanding(editorOnly), EDITOR_HOME);
  assert.equal(dashboardRedirect(editorOnly), "/video/editing");
  assert.equal(dashboardRedirect({ role: "admin", hubs: [] }), null);
  assert.equal(dashboardRedirect({ role: "staff", hubs: ["highlight_editors", "creatives"] }), null);
  assert.equal(dashboardRedirect({ role: "closer" }), "/closers");
});

test("breadcrumbs: the board is Editor's Task Board; an editor-only trail starts at the board and never links to the Dashboard", () => {
  assert.deepEqual(breadcrumbsFor(EDITOR_HOME, "staff", undefined, editorOnly.hubs), [{ label: EDITOR_BOARD_LABEL }]);
  assert.deepEqual(breadcrumbsFor("/", "staff", undefined, editorOnly.hubs), [{ label: EDITOR_BOARD_LABEL }]);
  assert.deepEqual(breadcrumbsFor("/messages", "staff", undefined, editorOnly.hubs), [{ label: EDITOR_BOARD_LABEL, href: EDITOR_HOME }, { label: "Messages" }]);
  assert.deepEqual(breadcrumbsFor("/messages/t1", "staff", "Pia", editorOnly.hubs), [{ label: EDITOR_BOARD_LABEL, href: EDITOR_HOME }, { label: "Messages", href: "/messages" }, { label: "Pia" }]);
  assert.deepEqual(breadcrumbsFor(EDITOR_HOME, "admin", undefined, []), [{ label: "Dashboard", href: "/" }, { label: EDITOR_BOARD_LABEL }]);
  assert.deepEqual(breadcrumbsFor("/messages", "staff", undefined, ["highlight_editors", "creatives"])[0], { label: "Dashboard", href: "/" });
  const shell = readFileSync("src/components/portal-shell.tsx", "utf8");
  assert.ok(shell.includes("breadcrumbsFor(pathname, user.key, crumbTitle, user.hubs)"), "the shell passes the hubs");
});

const ID = (letter: string, ext: string) => `/api/player/video/files/${letter.repeat(32)}.${ext}`;
const video = (status: EditorVideo["status"], extra: Partial<EditorVideo> = {}): EditorVideo => ({
  id: `v-${status}`, playerName: "Tomas Varga", status, editorName: "Dana Reyes", assignedAt: "2026-12-07T08:07:00.000Z", onScreenLabel: "Tomas Varga | ST | 2006", clipNote: "Number 9, white shirt",
  revisionCount: 0, latestNote: null, photos: [ID("a", "jpg"), ID("b", "png")], photoNames: ["warmup-01.jpg", "matchday-02.png"], finalUrl: "", capcutUrl: "", deliverables: [],
  clips: [{ url: ID("c", "mp4"), title: "Second half vs Riverside", timestamps: "0:12 goal", durationSeconds: 7 }, { url: "https://example.test/c2.mp4", title: "Friendly", timestamps: "0:05 header", durationSeconds: null }],
  clipNames: ["goal-angle-1.mp4", ""], ...extra,
});
const ITEMS: Deliverable[] = [
  { item: "final", url: ID("d", "mp4"), fileName: "Tomas Varga_Final video_Rev1.mp4" }, { item: "capcut", url: "https://www.capcut.com/s/abc", fileName: "" },
  { item: "ig_reel", url: ID("e", "mov"), fileName: "Tomas Varga_IG Reel_Rev1.mov" }, { item: "ig_thumbnail", url: ID("f", "png"), fileName: "Tomas Varga_IG Thumbnail_Rev1.png" },
  { item: "yt_cover", url: ID("9", "jpg"), fileName: "Tomas Varga_YouTube Cover_Rev1.jpg" },
];
const view = (item: EditorVideo) => renderToStaticMarkup(createElement(ConfirmProvider, null, createElement(EditorTaskView, { video: item, onDone: () => undefined })));
const section = (html: string, title: string) => { const from = html.indexOf(`<h3 class="modal-section__title">${title}</h3>`); return from < 0 ? "" : html.slice(from, html.indexOf("</section>", from)); };
const footer = (html: string) => { const from = html.indexOf('<div class="modal__footer modal__footer--end">'); return from < 0 ? "" : html.slice(from); };
const titles = (html: string) => [...html.matchAll(/<h3 class="modal-section__title">([^<]*)<\/h3>/g)].map(match => match[1]);
const rows = (html: string) => html.split('<li class="ds-deliverable').slice(1).map(row => ({
  name: row.match(/ds-deliverable__name">([^<]*)</)?.[1], state: row.match(/ds-deliverable__state">([^<]*)</)?.[1], text: row.replace(/^[^>]*>/, "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(),
  buttons: [...row.matchAll(/<(?:button|a)[^>]*aria-label="([^"]*)"/g)].map(match => match[1]),
}));

test("Details: a compact 3-column grid with On-screen label, Editor and Timeline always; Revisions and the note when there are any", () => {
  const details = section(view(video("ready_for_editing")), "Details");
  assert.ok(details.includes('<dl class="ds-detail-grid ds-detail-grid--3" aria-label="Video details">'));
  assert.deepEqual([...details.matchAll(/<dt>([^<]*)<\/dt>/g)].map(match => match[1]), ["On-screen label", "Editor", "Timeline"]);
  assert.ok(!details.includes("ds-properties"), "not the tall property list");
  assert.deepEqual(editorDetails(video("revision", { revisionCount: 2, latestNote: "Trim the intro" })).map(item => item.label), ["On-screen label", "Editor", "Timeline", "Revisions", "Note"]);
  assert.ok(section(view(video("revision", { revisionCount: 2, latestNote: "Trim the intro" })), "Details").includes('ds-detail-grid__item--note"><dt>Note</dt><dd>Trim the intro</dd>'));
  assert.equal(editorDetails(video("editing", { assignedAt: null }))[2].value, "Not assigned yet");
});

test("Media (issue #700, #697): a carousel titled with the image and video counts, Download all before the arrows, a file name under each tile, the length and the timestamps on the clips", () => {
  const html = view(video("editing")), media = section(html, "Media (2 images · 2 videos)");
  assert.ok(media, "the heading counts the images and the videos");
  assert.ok(media.indexOf("Download all") < media.indexOf('aria-label="Previous media"') && media.indexOf('aria-label="Previous media"') < media.indexOf('aria-label="Next media"'), "Download all left of the arrows");
  assert.ok(!media.includes("media.zip"), "a button, not a link to the ZIP: the browser hides why a link was refused (issue #759)");
  assert.ok(media.includes('class="ds-carousel" role="group" aria-roledescription="carousel" aria-label="Photos and clips"'));
  for (const name of ["warmup-01.jpg", "matchday-02.png", "goal-angle-1.mp4"]) assert.ok(media.includes(`title="${name}">${name}</span>`), `${name} under its tile`);
  assert.ok(media.includes(">Clip 2</span>"), "a link has no file name: it is captioned by its number");
  assert.equal(media.split('class="ds-media__play"').length - 1, 2, "a play overlay on each clip");
  assert.ok(media.includes('class="ds-media__duration">0:07</span>') && media.includes("Second half vs Riverside") && media.includes("0:12 goal"));
  assert.ok(!media.includes("CapCut") && !media.includes("Final video"), "the editor's items are Deliverables now, not tiles");
  const none = section(view(video("editing", { photos: [], clips: [], photoNames: [], clipNames: [] })), "Media");
  assert.ok(none.includes("No photos or clips yet.") && !none.includes("Download all") && !none.includes("Previous media"), "no ZIP of nothing");
  assert.ok(section(view(video("editing", { photos: [ID("a", "jpg")], photoNames: ["one.jpg"], clips: [], clipNames: [] })), "Media (1 image · 0 videos)"), "singular");
});

test("To Start: five pending rows with nothing to press; the footer has Cancel and Start editing (primary) on the right", () => {
  const html = view(video("ready_for_editing"));
  assert.deepEqual(titles(html), ["Details", "Media (2 images · 2 videos)", "Deliverables (0/5 required)"]);
  assert.ok(section(html, "Deliverables (0/5 required)").includes("All 5 required for review"));
  const list = rows(section(html, "Deliverables (0/5 required)"));
  assert.deepEqual(list.map(row => [row.name, row.state, row.buttons]), [["Final video", "Pending", []], ["CapCut", "Pending", []], ["IG Reel", "Pending", []], ["IG Thumbnail", "Pending", []], ["YouTube Cover", "Pending", []]]);
  assert.ok(!html.includes('type="file"'), "no file input before editing starts");
  const actions = footer(html);
  assert.ok(actions.startsWith('<div class="modal__footer modal__footer--end"><div class="modal__actions"><button class="btn btn-secondary" type="button">Cancel</button><button class="btn btn-primary" type="button">Start editing</button></div>'));
});

test("Editing and Revision: five rows, the file and link buttons each item takes, Send for final check off until all 5 are attached and a Remove on every delivered row", () => {
  for (const status of ["editing", "revision"] as const) {
    const empty = view(video(status)), list = rows(section(empty, "Deliverables (0/5 required)"));
    assert.deepEqual(titles(empty), ["Details", "Media (2 images · 2 videos)", "Deliverables (0/5 required)"], status);
    assert.deepEqual(list.map(row => row.buttons), [
      ["Link for Final video", "Choose file for Final video"], ["Link for CapCut", "Choose file for CapCut"], ["Choose file for IG Reel"], ["Choose file for IG Thumbnail"], ["Choose file for YouTube Cover"],
    ], `${status}: Link only where a share link will do`);
    assert.deepEqual(list.map(row => row.text.split(" Pending")[0]), ["Final video .mov / .mp4 or share link", "CapCut project file or share link", "IG Reel .mov / .mp4", "IG Thumbnail .png / .jpg", "YouTube Cover .png / .jpg"], "the short formats; the limits are not printed");
    assert.ok(empty.includes('title="MP4 or MOV, up to 2 GB, or a share link"') && empty.includes('title="PNG or JPG, up to 20 MB"'), "the limits are a tooltip");
    assert.equal(empty.split('type="file"').length - 1, 5, "a file input per row");
    assert.ok(empty.includes('accept="image/png,.png,image/jpeg,.jpg,.jpeg"') && empty.includes('accept="application/zip,application/x-zip-compressed,.zip"'));
    assert.ok(footer(empty).includes('<button class="btn btn-primary" disabled="" type="button">Send for final check</button>'), `${status}: off with none`);
    assert.ok(footer(empty).includes(">Cancel</button>") && !empty.includes("Start editing"));
    assert.ok(!empty.includes("Uploading in progress"), "the banner only shows while an upload runs");

    const four = view(video(status, { deliverables: ITEMS.slice(0, 4) }));
    assert.ok(section(four, "Deliverables (4/5 required)") && footer(four).includes('disabled="" type="button">Send for final check'), `${status}: 4 of 5 is not enough`);
    const full = view(video(status, { deliverables: ITEMS })), done = rows(section(full, "Deliverables (5/5 required)"));
    assert.deepEqual(done.map(row => row.state), ["Uploaded", "Uploaded", "Uploaded", "Uploaded", "Uploaded"]);
    assert.deepEqual(done.map(row => row.buttons), [
      ["Link for Final video", "Replace Final video", "Remove Final video"], ["Link for CapCut", "Replace CapCut", "Remove CapCut"], ["Replace IG Reel", "Remove IG Reel"], ["Replace IG Thumbnail", "Remove IG Thumbnail"], ["Replace YouTube Cover", "Remove YouTube Cover"],
    ]);
    assert.ok(done[0].text.includes("Tomas Varga_Final video_Rev1.mp4") && done[1].text.includes("www.capcut.com"), "an uploaded file shows its name, a link its host");
    assert.ok(footer(full).includes('<button class="btn btn-primary" type="button">Send for final check</button>'), `${status}: on with all 5`);
  }
});

test("a revision needs a new final video: the one sent before is Pending again, with its reason, and does not count", () => {
  const html = view(video("revision", { revisionCount: 1, deliverables: ITEMS.map(item => (item.item === "final" ? { ...item, stale: true as const } : item)) }));
  const list = rows(section(html, "Deliverables (4/5 required)"));
  assert.deepEqual([list[0].state, list[0].buttons, list[1].state], ["Pending", ["Link for Final video", "Choose file for Final video"], "Uploaded"]);
  assert.ok(list[0].text.includes("A revised final video is needed"));
  assert.ok(footer(html).includes('disabled="" type="button">Send for final check'));
});

test("Final check, Player review and Done: the delivered items to open or download, no upload control, Close in the footer; Final check keeps its status card", () => {
  for (const status of ["final_review", "player_review", "done"] as const) {
    const html = view(video(status, { deliverables: ITEMS })), list = rows(section(html, "Deliverables (5/5 required)"));
    assert.deepEqual(list.map(row => row.buttons), [["Open Final video", "Download Final video"], ["Open CapCut"], ["Open IG Reel", "Download IG Reel"], ["Open IG Thumbnail", "Download IG Thumbnail"], ["Open YouTube Cover", "Download YouTube Cover"]], status);
    assert.ok(html.includes(`href="${ID("d", "mp4")}?download=1"`), "a download link names the file by the server");
    assert.ok(!html.includes('type="file"') && !html.includes("Replace") && !html.includes("Remove") && !html.includes("Send for final check") && !html.includes("Start editing"), status);
    assert.ok(footer(html).includes('<button class="btn btn-secondary" type="button">Close</button>') && !footer(html).includes("btn-primary"), `${status}: Close only`);
    assert.equal(html.includes("Submitted for final check"), status === "final_review");
  }
  const card = section(view(video("final_review", { deliverables: ITEMS })), "Deliverables (5/5 required)");
  assert.match(card, /<div class="ds-task-status" role="status"><div class="ds-task-status__text"><p class="ds-task-status__title">Submitted for final check<\/p><p class="ds-task-status__description">Waiting for staff approver review.<\/p><\/div><div class="ds-task-status__badge"><span class="fxp-status fxp-status--success">Final check<\/span>/);
  assert.ok(card.indexOf("Submitted for final check") < card.indexOf('<ul class="ds-deliverables"'), "the card sits above the rows");
});

test("the modal: 2xl panel with Editor's Task Board / status, the player as title, the clip note as description, the step's actions in the footer; every way to close goes through the upload guard; Phosphor only", () => {
  const source = readFileSync("src/components/video-card-modal.tsx", "utf8");
  assert.match(source, /<Modal open size="2xl" title=\{video\.playerName\} layout="panel" onClose=\{close\} description=\{video\.clipNote \|\| undefined\} footer=\{editorTaskFooter\(video, task, close\)\} footerAlign="end"/);
  assert.ok(source.includes("close = () => void task.deliverables.requestClose(onClose)"), "X, Escape, the backdrop and Cancel share one guarded close");
  assert.ok(!source.includes("<svg") && !source.includes('className="ph'), "icons through Icon only");
  const rowsSource = readFileSync("src/components/editor-deliverables.tsx", "utf8");
  assert.ok(!rowsSource.includes("<svg") && !rowsSource.includes("window.confirm") && !rowsSource.includes("confirm("), "no hand-drawn icon, no native dialog");
  assert.match(rowsSource, /askConfirm\(\{ title: `Remove the \$\{noun\(item\)\}\?`, body: "You'll need to add it again before review\.", confirmLabel: `Remove \$\{noun\(item\)\}`, tone: "danger" \}\)/);
  assert.match(rowsSource, /askConfirm\(\{ title: CLOSE_UPLOADS_TITLE, body: [^}]*tone: "danger" \}\)/);
  assert.match(rowsSource, /addEventListener\("beforeunload", warn\)/);
});
