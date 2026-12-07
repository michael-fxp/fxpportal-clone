// Editor Portal (portal 0.147.1): the two-item editor sidebar, the editor's landing and breadcrumbs, and the Editor Task Modal's layout at each step.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EditorTaskView, editorDetails } from "../src/components/video-card-modal";
import { EDITOR_BOARD_LABEL, EDITOR_HOME, breadcrumbsFor, buildNav, editorLanding } from "../src/lib/nav";
import { isEditorOnly } from "../src/lib/permissions";
import { dashboardRedirect } from "../src/server/dashboard";
import type { EditorVideo } from "../src/lib/video";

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

const video = (status: EditorVideo["status"], extra: Partial<EditorVideo> = {}): EditorVideo => ({
  id: `v-${status}`, playerName: "Tomas Varga", status, editorName: "Dana Reyes", assignedAt: "2026-12-07T08:07:00.000Z", onScreenLabel: "Tomas Varga | ST | 2006", clipNote: "Number 9, white shirt",
  revisionCount: 0, latestNote: null, photos: [], finalUrl: "", capcutUrl: "",
  clips: [{ url: "https://example.test/c1.mp4", title: "Second half vs Riverside", timestamps: "0:12 goal", durationSeconds: 7 }, { url: "https://example.test/c2.mp4", title: "Friendly", timestamps: "0:05 header", durationSeconds: 9 }], ...extra,
});
const view = (item: EditorVideo) => renderToStaticMarkup(createElement(EditorTaskView, { video: item, onDone: () => undefined }));
const section = (html: string, title: string) => { const from = html.indexOf(`<h3 class="modal-section__title">${title}</h3>`); return from < 0 ? "" : html.slice(from, html.indexOf("</section>", from)); };
const footer = (html: string) => { const from = html.indexOf('<div class="modal__footer modal__footer--end">'); return from < 0 ? "" : html.slice(from); };
const titles = (html: string) => [...html.matchAll(/<h3 class="modal-section__title">([^<]*)<\/h3>/g)].map(match => match[1]);

test("Details: a compact 3-column grid with On-screen label, Editor and Timeline always; Revisions and the note when there are any", () => {
  const details = section(view(video("ready_for_editing")), "Details");
  assert.ok(details.includes('<dl class="ds-detail-grid ds-detail-grid--3" aria-label="Video details">'));
  assert.deepEqual([...details.matchAll(/<dt>([^<]*)<\/dt>/g)].map(match => match[1]), ["On-screen label", "Editor", "Timeline"]);
  assert.ok(!details.includes("ds-properties"), "not the tall property list");
  assert.deepEqual(editorDetails(video("revision", { revisionCount: 2, latestNote: "Trim the intro" })).map(item => item.label), ["On-screen label", "Editor", "Timeline", "Revisions", "Note"]);
  assert.ok(section(view(video("revision", { revisionCount: 2, latestNote: "Trim the intro" })), "Details").includes('ds-detail-grid__item--note"><dt>Note</dt><dd>Trim the intro</dd>'));
  assert.equal(editorDetails(video("editing", { assignedAt: null }))[2].value, "Not assigned yet");
});

test("Media: a 4-column grid of 16:9 tiles with the play overlay, the length, the title and the timestamps; the CapCut download when uploaded", () => {
  const media = section(view(video("editing")), "Media");
  assert.ok(media.includes('class="ds-media-strip ds-media-strip--grid ds-media-strip--4"'));
  assert.equal(media.split("ds-media--playable").length - 1, 2, "both clips");
  assert.equal(media.split('class="ds-media__play"').length - 1, 2, "a play overlay on each clip");
  assert.ok(media.includes('class="ds-media__duration">0:07</span>') && media.includes("Second half vs Riverside") && media.includes("0:12 goal"));
  const zip = section(view(video("final_review", { capcutUrl: `/api/player/video/files/${"d".repeat(32)}.zip` })), "Media");
  assert.ok(zip.includes("Download CapCut project"));
});

test("To Start: no deliverables; the footer has Start editing (primary) on the right", () => {
  const html = view(video("ready_for_editing"));
  assert.deepEqual(titles(html), ["Details", "Media"]);
  assert.ok(footer(html).startsWith('<div class="modal__footer modal__footer--end"><button class="btn btn-primary" type="button">Start editing</button>'));
});

test("Editing and Revision: Final video and CapCut project side by side, each a dropzone with a link field under it; Send for final check in the footer, off until ready", () => {
  for (const status of ["editing", "revision"] as const) {
    const html = view(video(status)), deliverables = section(html, "Deliverables");
    assert.deepEqual(titles(html), ["Details", "Media", "Deliverables"], status);
    assert.ok(deliverables.includes('<div class="ds-column-grid ds-column-grid--2" role="group" aria-label="Deliverables">'), status);
    assert.ok(deliverables.indexOf("<legend>Final video</legend>") < deliverables.indexOf("<legend>CapCut project</legend>"), `${status}: Final video on the left`);
    assert.equal(deliverables.split("upload-component").length - 1, 2, `${status}: two dropzones`);
    assert.ok(deliverables.indexOf("Upload the final video") < deliverables.indexOf('placeholder="Paste final video link..."'), `${status}: the link field under the dropzone`);
    assert.ok(deliverables.includes('placeholder="Paste CapCut link..."'));
    assert.ok(footer(html).includes('disabled="" type="submit" form="editor-task-form">Send for final check</button>'), `${status}: off until both items are there`);
    assert.ok(!html.includes("Start editing"));
  }
});

test("Final check: the status card and the CapCut replacement; no primary submit and no footer", () => {
  const html = view(video("final_review", { finalUrl: "https://example.test/f.mp4", capcutUrl: "https://example.test/cc" }));
  const deliverables = section(html, "Deliverables");
  assert.match(deliverables, /<div class="ds-task-status" role="status"><div class="ds-task-status__text"><p class="ds-task-status__title">Submitted for final check<\/p><p class="ds-task-status__description">Waiting for staff approver review.<\/p><\/div><div class="ds-task-status__badge"><span class="fxp-status fxp-status--success">Final check<\/span>/);
  assert.ok(deliverables.includes("Save CapCut") && deliverables.includes("Already added: a new one replaces it"));
  assert.equal(footer(html), "");
  assert.ok(!html.includes("Send for final check") && !html.includes("Start editing"));
});

test("the modal: 2xl panel with Editor's Task Board / status, the player as title, the clip note as description, the step's action in the footer; Phosphor only", () => {
  const source = readFileSync("src/components/video-card-modal.tsx", "utf8");
  assert.match(source, /<Modal open size="2xl" title=\{video\.playerName\} layout="panel" onClose=\{onClose\} description=\{video\.clipNote \|\| undefined\} footer=\{editorTaskFooter\(video, task, formId\)\} footerAlign="end"/);
  assert.ok(!source.includes("<svg") && !source.includes('className="ph'), "icons through Icon only");
});
