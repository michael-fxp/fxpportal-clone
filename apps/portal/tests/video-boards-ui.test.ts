import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ConfirmProvider } from "@fxp/design-system";
import { EagerPlayerDetailView as PlayerDetailView } from "./player-detail-eager-parts";
import { ADMIN_DROPS, EDITOR_DROPS, VideoAdminBoardView, VideoEditorBoardView, dropFor } from "../src/components/video-boards";
import { EditorTaskView, VideoActivityPane, VideoDetail } from "../src/components/video-card-modal";
import type { VideoActivityState } from "../src/components/video-card-modal";
import { buildNav, breadcrumbsFor } from "../src/lib/nav";
import { videoDue } from "../src/lib/video";
import type { AdminVideo, EditorVideo } from "../src/lib/video";

// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

const video = (status: AdminVideo["status"], extra: Partial<AdminVideo> = {}): AdminVideo => ({
  id: `v-${status}`, assignedEditorId: null, contactId: `c-${status}`, playerName: `Pia ${status}`, status, editorName: null, assignedAt: null, cvUrl: "", onScreenLabel: "Header goal", clipNote: "Jersey 9", missingFilesNote: null, revisionCount: 0, latestNote: null,
  photos: ["https://example.com/p.jpg"], clips: [{ url: "https://example.com/c.mp4", title: "Header goal clip", timestamps: "0:15 - 0:20 Strong finish", durationSeconds: 75 }], finalUrl: "", capcutUrl: "", photoNames: [""], clipNames: [""], deliverables: [], ...extra,
});
const admin = (videos: AdminVideo[], editors = [{ id: "e", name: "Carla" }]) => renderToStaticMarkup(createElement(VideoAdminBoardView, { videos, editors, onChanged: () => undefined }));
const editor = (videos: AdminVideo[]) => renderToStaticMarkup(createElement(VideoEditorBoardView, { videos, onChanged: () => undefined }));
const card = (html: string, status: string) => html.slice(html.indexOf(`data-card-id="v-${status}"`), html.indexOf("</article>", html.indexOf(`data-card-id="v-${status}"`)));
const ALL: AdminVideo["status"][] = ["uploaded", "admin_review", "files_missing", "ready_for_editing", "editing", "final_review", "player_review", "revision", "done"];
// The modal's left pane, as the admin board and the editor board give it. An editor's video never has the contact, the CV or the missing-files note: the server leaves them out (`listEditingVideos`).
const adminDetail = (item: AdminVideo, editors = [{ id: "e", name: "Carla" }]) => renderToStaticMarkup(createElement(VideoDetail, { view: { kind: "admin", video: item, editors }, onDone: () => undefined }));
const asEditor = (item: AdminVideo): EditorVideo => ({ id: item.id, playerName: item.playerName, status: item.status, editorName: item.editorName, assignedAt: item.assignedAt, onScreenLabel: item.onScreenLabel, clipNote: item.clipNote, revisionCount: item.revisionCount, latestNote: item.latestNote, photos: item.photos, clips: item.clips, finalUrl: item.finalUrl, capcutUrl: item.capcutUrl, photoNames: item.photoNames, clipNames: item.clipNames, deliverables: item.deliverables });
// The Editor Task Modal's body and footer (portal 0.147.1), without the dialog.
const editorDetail = (item: AdminVideo) => renderToStaticMarkup(createElement(ConfirmProvider, null, createElement(EditorTaskView, { video: asEditor(item), onDone: () => undefined })));
const footerOf = (html: string) => { const from = html.indexOf('<div class="modal__footer modal__footer--end">'); return from < 0 ? "" : html.slice(from); };
const section = (html: string, title: string) => { const from = html.indexOf(`<h3 class="modal-section__title">${title}</h3>`); return html.slice(from, html.indexOf("</section>", from)); };

test("admin board: the columns in order, a drag handle on every card and column, the board's own empty text, and the player's name is the button that opens the card", () => {
  const html = admin([video("admin_review")]);
  assert.deepEqual([...html.matchAll(/<h2 id="kanban-[^"]*">([^<]*)</g)].map(match => match[1]), ["Missing Files", "Review", "Ready for Editing", "Editing", "Revision", "Final Check", "Player Review", "Records"]);
  assert.ok(html.includes('aria-label="Move Pia admin_review"'), "the card's keyboard handle");
  assert.ok(html.includes('aria-label="Move Final Check column"'), "columns can be reordered");
  assert.ok(!html.includes("Drop a card here"));
  assert.ok(html.includes("No videos here."));
  assert.ok(html.includes('<button type="button" class="ds-task__open" data-kanban-open="" aria-haspopup="dialog">Pia admin_review</button>'));
  assert.ok(!html.includes("/players/"), "the player link is in the modal, not on the card");
  assert.ok(!html.includes("Reset order"), "nothing arranged yet");
  assert.ok(!html.includes('role="dialog"'), "no card is open to start with");
});

test("both boards have a fixed height with columns that scroll on their own, and can be dragged sideways (plan 0089 follow-up)", () => {
  for (const [name, html, columns] of [["admin", admin([video("admin_review")]), 8], ["editor", editor([video("ready_for_editing")]), 0]] as const) {
    assert.ok(html.startsWith('<div class="ds-kanban ds-kanban--fill ds-kanban--pannable"><div class="video-board__toolbar">') && html.includes('<div class="ds-kanban__board" role="region"'), name);
    const lists = html.split('<ul class="ds-kanban__cards" data-kanban-scroll="">').length - 1;
    assert.equal(lists, html.split('<section ').length - 1, `${name}: every column's card list scrolls`);
    if (columns) assert.equal(lists, columns);
  }
});

test("a drop may change column only where the modal has a one-press button for that move, and sends that button's request", () => {
  assert.deepEqual(ADMIN_DROPS.map(drop => `${drop.from}>${drop.to}`), ["final>player"]);
  assert.deepEqual(EDITOR_DROPS.map(drop => `${drop.from}>${drop.to}`), ["ready>editing"]);
  assert.equal(dropFor(ADMIN_DROPS, "final", "player")?.path("v 1"), "/api/videos/v%201/check");
  assert.deepEqual(dropFor(ADMIN_DROPS, "final", "player")?.body, { decision: "pass" });
  assert.equal(dropFor(EDITOR_DROPS, "ready", "editing")?.path("v1"), "/api/videos/v1/start");
  for (const [from, to] of [["review", "ready"], ["review", "missing"], ["final", "revision"], ["player", "final"], ["ready", "review"]]) assert.equal(dropFor(ADMIN_DROPS, from, to), undefined, `${from}>${to} needs a form`);
  for (const [from, to] of [["editing", "final"], ["revision", "final"], ["editing", "ready"]]) assert.equal(dropFor(EDITOR_DROPS, from, to), undefined, `${from}>${to} needs a form`);
  const source = readFileSync("src/components/video-card-modal.tsx", "utf8");
  assert.match(source, /<Button type="button" size="small" busy=\{pass\.busy\} disabled=\{back\.busy\} onClick=\{\(\) => void pass\.run\(\{ decision: "pass" \}\)\}>Pass to player<\/Button>/, "the button sends the same body");
});

test("both boards: every card has only its drag handle and its name button; no form, field, link or other button, in any status (plan 0089, acceptance 1 and 2)", () => {
  const videos = ALL.map(status => video(status, { editorName: "Carla", assignedAt: "2026-11-06T02:00:00.000Z", cvUrl: "https://example.com/cv.pdf", missingFilesNote: "Blurred photo", latestNote: "Trim the intro", finalUrl: "https://example.com/f.mp4", capcutUrl: "https://example.com/cc" }));
  for (const [name, html, statuses] of [["admin", admin(videos), ALL], ["editor", editor(videos), ALL.filter(status => !["uploaded", "admin_review", "files_missing"].includes(status))]] as const) {
    for (const status of statuses) {
      const markup = card(html, status);
      assert.equal(markup.split("<button").length - 1, 2, `${name} ${status}: the handle and the name`);
      assert.ok(markup.includes(`aria-label="Move Pia ${status}"`) && markup.includes("data-kanban-open"), `${name} ${status}`);
      for (const gone of ["<form", "<input", "<textarea", "<select", "<a ", "ds-task__actions", "https://", "Header goal", "Jersey 9", "Blurred photo", "Trim the intro", "CV", "Editor:"]) assert.ok(!markup.includes(gone), `${name} ${status}: no ${gone}`);
    }
    for (const label of ["Assign editor", "Mark files missing", "Pass to player", "Return to editor", "Start editing", "Send for final check", "Save CapCut link"]) assert.ok(!html.includes(label), `${name}: ${label} is in the modal`);
  }
});

test("a card shows the player, the status, the editor or Unassigned, the due date only on the editing clock, and the revision count once there is one", () => {
  const html = admin([
    video("admin_review"), video("ready_for_editing", { editorName: "Carla", assignedAt: "2026-11-06T02:00:00.000Z" }), video("revision", { editorName: "Carla", assignedAt: "2026-11-06T02:00:00.000Z", revisionCount: 2 }),
    video("final_review", { editorName: "Carla", assignedAt: "2026-11-06T02:00:00.000Z", revisionCount: 1 }),
  ]);
  const review = card(html, "admin_review");
  assert.ok(review.includes('<li class="ds-task__tag" data-tone="muted">In review</li>'));
  assert.ok(review.includes("Unassigned") && !review.includes("Due") && !review.includes("Revision "));
  const ready = card(html, "ready_for_editing");
  assert.ok(ready.includes('aria-label="Assigned to Carla"') && ready.includes(">Carla</span>"), "avatar and name");
  assert.ok(ready.includes('<span class="sr-only">Due </span>8 Nov'), "the end of the 48 hours, in Manila time");
  assert.ok(!ready.includes("Revision "));
  assert.ok(card(html, "revision").includes('<li class="ds-task__label">Revision 2 of 3</li>') && card(html, "revision").includes("8 Nov"));
  const check = card(html, "final_review");
  assert.ok(check.includes("Revision 1 of 3") && !check.includes("Due"), "the clock is not running at the check");
  assert.equal(videoDue({ status: "editing", assignedAt: null }), "");
  assert.equal(videoDue({ status: "editing", assignedAt: "2026-11-06T17:00:00.000Z" }), "9 Nov", "1 AM on the 7th in Manila, plus 48 hours");
});

test("admin modal: Review has assign and missing files, Final Check has pass and return, every other step says there is nothing to do (acceptance 6)", () => {
  const review = section(adminDetail(video("admin_review")), "Actions");
  for (const label of ["Next", "What is missing", "Mark files missing"]) assert.ok(review.includes(label), label);
  assert.ok(!review.includes("Choose an editor") && !review.includes("Assign editor"));
  const check = section(adminDetail(video("final_review")), "Actions");
  for (const label of ["Pass to player", "What the editor should change", "Return to editor"]) assert.ok(check.includes(label), label);
  for (const status of ["uploaded", "files_missing", "ready_for_editing", "editing", "player_review", "revision", "done"] as const) {
    const actions = section(adminDetail(video(status)), "Actions");
    assert.ok(actions.includes("Nothing to do at this step."), status);
    assert.ok(!actions.includes("<button") && !actions.includes("<form"), `${status} is read only for an admin`);
  }
  assert.ok(section(adminDetail(video("admin_review"), []), "Actions").includes("No eligible editors. Add Highlight Editors access"));
});

test("admin modal: the sections in order, every fact and link, CV or No CV, and Open player first (acceptance 10)", () => {
  const html = adminDetail(video("revision", { editorName: "Carla", assignedAt: "2026-11-06T02:00:00.000Z", revisionCount: 2, latestNote: "Trim the intro", cvUrl: "https://example.com/cv.pdf", finalUrl: "https://example.com/f.mp4", capcutUrl: "https://example.com/cc",
    photos: ["https://example.com/p1.jpg", "https://example.com/p2.jpg"], photoNames: ["", ""],
    deliverables: [{ item: "final", url: "https://example.com/f.mp4", fileName: "" }, { item: "capcut", url: "https://example.com/cc", fileName: "" }] }));
  assert.deepEqual([...html.matchAll(/<h3 class="modal-section__title">([^<]*)<\/h3>/g)].map(match => match[1]), ["Details", "Media", "Deliverables (2/5 required)", "Actions"]);
  const details = section(html, "Details");
  assert.ok(details.indexOf('href="/players/c-revision"') > 0 && details.indexOf('href="/players/c-revision"') < details.indexOf("<dl"), "Open player comes first");
  assert.ok(details.includes("Open player"));
  for (const [term, value] of [["Status", "Revision"], ["On-screen label", "Header goal"], ["Editor", "Carla"], ["Timeline", "24-48 hours, due Nov 07, 2026 to Nov 08, 2026"], ["Revisions", "2 of 3"], ["Note", "Trim the intro"]]) {
    assert.ok(details.includes(`<dt>${term}</dt><dd>${value}</dd>`), term);
  }
  assert.ok(!details.includes("Clip note"), "the clip note is the modal's description (plan 0106)");
  assert.match(details, /<dl class="ds-properties" style="--property-label-width:120px" aria-label="Video details">/, "Details are DS property rows (plan 0106)");
  assert.match(details, /<dt>CV<\/dt><dd><a class="player-link" href="https:\/\/example\.com\/cv\.pdf" target="_blank" rel="noopener noreferrer">Open CV/);
  const links = section(html, "Media");
  for (const [href, label] of [["https://example.com/p1.jpg", "Photo 1"], ["https://example.com/p2.jpg", "Photo 2"], ["https://example.com/c.mp4", "Clip 1: Header goal clip"]]) {
    assert.ok(links.includes(`aria-label="${label}" title="${href}" data-media-kind="link"`), `${label} is a link thumbnail that opens a preview (issue #88)`);
  }
  assert.ok(links.indexOf("Photo 1") < links.indexOf("Clip 1"), "photos, then clips, in one strip");
  assert.equal(links.split('class="ds-media-strip"').length - 1, 1, "one strip");
  assert.ok(!links.includes("Final video") && !links.includes("CapCut"), "the editor's items are in Deliverables (issue #699)");
  assert.ok(links.includes("Download all") && !links.includes("media.zip"), "Download all in the Media heading (issue #697), a button and not a link to the ZIP (issue #759)");
  const items = section(html, "Deliverables (2/5 required)");
  assert.ok(items.includes('href="https://example.com/f.mp4" target="_blank" rel="noopener noreferrer" aria-label="Open Final video"') && items.includes('aria-label="Open CapCut"'), "a link opens in a new tab");
  assert.ok(!items.includes('type="file"') && !items.includes("Remove") && !items.includes("Replace"), "the admin's list is read only");
  assert.deepEqual([...items.matchAll(/ds-deliverable__name">([^<]*)</g)].map(match => match[1]), ["Final video", "CapCut", "IG Reel", "IG Thumbnail", "YouTube Cover"], "all five, the missing ones Pending");
  assert.ok(links.includes('class="ds-media__title" title="Header goal clip">Header goal clip</span>') && links.includes('class="ds-media__duration">1:15</span>') && links.includes("0:15 - 0:20 Strong finish"), "a clip shows its title, length and timestamps with its thumbnail (issue #88)");
  const bare = section(adminDetail(video("admin_review")), "Details");
  assert.ok(bare.includes("<dt>CV</dt><dd>No CV</dd>") && bare.includes("<dt>Editor</dt><dd>Unassigned</dd>"));
  assert.ok(!bare.includes("<dt>Timeline</dt>") && !bare.includes("<dt>Revisions</dt>") && !bare.includes("<dt>Note</dt>") && !bare.includes("<dt>Missing</dt>"));
  for (const status of ["uploaded", "admin_review", "files_missing", "ready_for_editing"] as const) assert.ok(!adminDetail(video(status)).includes("Deliverables"), `${status}: nothing to list before the editor has the video`);
  for (const status of ["editing", "final_review", "player_review", "done"] as const) assert.ok(adminDetail(video(status)).includes("Deliverables (0/5 required)"), `${status}: the five rows`);
});

test("admin modal: a Missing Files video shows its note once, as Missing, with or without an event note; other statuses keep the last note", () => {
  const count = (markup: string, text: string) => markup.split(text).length - 1;
  const withEvent = adminDetail(video("files_missing", { missingFilesNote: "Blurred photo", latestNote: "Blurred photo" }));
  assert.equal(count(withEvent, "Blurred photo"), 1);
  assert.ok(withEvent.includes("<dt>Missing</dt><dd>Blurred photo</dd>") && !withEvent.includes("<dt>Note</dt>"));
  const seeded = adminDetail(video("files_missing", { missingFilesNote: "Blurred photo", latestNote: null }));
  assert.equal(count(seeded, "Blurred photo"), 1);
  assert.ok(adminDetail(video("files_missing", { latestNote: "Only an event note" })).includes("<dt>Note</dt><dd>Only an event note</dd>"), "with nothing under Missing, the note still shows");
  assert.ok(!adminDetail(video("admin_review", { missingFilesNote: "Old note" })).includes("Old note"), "a note from an earlier round is not shown once the video is back in Review");
});

test("editor modal (issue #700): Start editing in the footer, Send for final check in the footer with the five rows above it, Close at the steps after; the label, clip note and links; no CV, no Missing note, no player link (acceptance 7 and 12)", () => {
  const ready = editorDetail(video("ready_for_editing"));
  assert.ok(footerOf(ready).includes(">Start editing</button>") && !footerOf(ready).includes("Send for final check"), "To Start: Start editing in the footer");
  assert.ok(section(ready, "Deliverables (0/5 required)").includes("Pending") && !section(ready, "Deliverables (0/5 required)").includes('type="file"'), "five pending rows, nothing to press");
  for (const status of ["editing", "revision"] as const) {
    const html = editorDetail(video(status)), deliverables = section(html, "Deliverables (0/5 required)"), footer = footerOf(html);
    for (const label of ["Choose file for Final video", "Link for Final video", "Choose file for CapCut", "Choose file for IG Reel", "Choose file for IG Thumbnail", "Choose file for YouTube Cover"]) assert.ok(deliverables.includes(`aria-label="${label}"`), `${status}: ${label}`);
    assert.ok(!deliverables.includes("Send for final check") && footer.includes("Send for final check"), `${status}: Send for final check is in the footer`);
    assert.ok(footer.includes('<button class="btn btn-primary" disabled="" type="button">Send for final check</button>'), `${status}: Send (primary) stays off until all 5 are attached`);
    assert.ok(!html.includes("Save CapCut") && !html.includes('id="editor-task-form"'), `${status}: no separate form, each item saves itself`);
  }
  for (const status of ["final_review", "player_review", "done"] as const) {
    const html = editorDetail(video(status, { finalUrl: "https://example.com/f.mp4" }));
    assert.ok(!html.includes("Pass to player") && !html.includes("Return to editor") && !html.includes("Send for final check") && !html.includes("Start editing") && !html.includes("Replace") && !html.includes('type="file"'), `${status}: nothing to change`);
    assert.ok(footerOf(html).includes(">Close</button>") && !footerOf(html).includes("btn-primary"), `${status}: Close only`);
  }
  assert.ok(editorDetail(video("final_review")).includes("Submitted for final check"));
  assert.ok(!editorDetail(video("player_review")).includes("Submitted for final check"));
  const html = editorDetail(video("revision", { latestNote: "Trim the intro", revisionCount: 1, cvUrl: "https://example.com/cv.pdf", missingFilesNote: "Blurred photo" }));
  assert.ok(html.includes("Header goal") && html.includes("https://example.com/p.jpg") && html.includes("<dt>Note</dt><dd>Trim the intro</dd>"));
  for (const gone of ["/players/", "Open player", "<dt>CV</dt>", "cv.pdf", "No CV", "<dt>Missing</dt>", "Blurred photo", "c-revision"]) assert.ok(!html.includes(gone), `no ${gone}`);
  assert.ok(!editorDetail(video("editing")).includes("Assign editor"), "the admin's forms are not the editor's");
});

test("the activity pane: a feed (plan 0106) with Manila time, actor and text, the note under its row; loading and failure states, with the notice under Try again (acceptance 11)", () => {
  const pane = (state: VideoActivityState) => renderToStaticMarkup(createElement(VideoActivityPane, { state, onRetry: () => undefined }));
  const ready = pane({ status: "ready", rows: [
    { id: "2", at: "2026-11-09T18:30:00.000Z", actor: "Grace", text: "Returned to editor", note: "Trim the intro" },
    { id: "1", at: "2026-11-08T01:00:00.000Z", actor: "Grace", text: "Editor assigned", note: null },
  ] });
  assert.ok(ready.includes('<section class="modal-section modal-section--plain">') && ready.includes('<h3 class="modal-section__title">Activity</h3>'));
  assert.ok(!ready.includes("<table") && !ready.includes("modal-section__icon"), "a feed, no icon tile");
  assert.match(ready, /<p class="ds-feed__text"><span class="ds-feed__actor">Grace<\/span> Returned to editor<span class="ds-feed__sep" aria-hidden="true"> · <\/span><time class="ds-feed__time" dateTime="2026-11-09T18:30:00.000Z">10 Nov 2026, 2:30 AM PHT<\/time><\/p><blockquote class="ds-feed__detail">Trim the intro<\/blockquote>/i);
  assert.ok(ready.indexOf("Returned to editor") < ready.indexOf("Editor assigned"), "the order the server gave: newest first");
  assert.match(ready, /<ol class="ds-feed" aria-label="Video activity">/i, "no height cap: the modal has one scrollbar");
  assert.doesNotMatch(ready, /ds-feed-scroll|max-height/i, "the feed does not scroll inside itself");
  assert.equal(ready.split("<blockquote").length - 1, 1);
  assert.ok(pane({ status: "ready", rows: [] }).includes("No activity yet."));
  assert.ok(pane({ status: "loading" }).includes("Loading activity…"));
  const failed = pane({ status: "failed" });
  assert.ok(failed.indexOf("Try again") > 0 && failed.indexOf("Try again") < failed.indexOf("The activity could not be loaded."));
});

test("each notice sits under the button that triggers it, in the source order of every form, which moved to the modal unchanged", () => {
  const source = readFileSync("src/components/video-card-modal.tsx", "utf8");
  const buttons = [...source.matchAll(/<Button [^\n]*>(Mark files missing|Next|Change editor|Pass to player|Return to editor|Start editing|Send for final check)<\/Button>(.*)/g)];
  assert.equal(buttons.length, 7);
  for (const match of buttons) {
    const after = match[2] + source.slice((match.index ?? 0) + match[0].length, (match.index ?? 0) + match[0].length + 60);
    assert.match(after, /<Notice text=/, `${match[1]} is followed by its notice`);
  }
  for (const request of ['/review`, onDone', '/assign`, onDone', "/check`", '/start`, onDone', "/final`", '{ decision: "missing", note }', 'action: "reassign", editorId, expectedEditorId: video.assignedEditorId', '{ decision: "return", note }', "send.run({})"]) assert.ok(source.includes(request), `the request is unchanged: ${request}`);
  const boards = readFileSync("src/components/video-boards.tsx", "utf8");
  assert.ok(!source.includes("<svg") && !boards.includes("<svg"), "Phosphor icons through Icon only");
  assert.ok(!boards.includes("actions:") && !boards.includes("href:"), "a card carries no actions and no link");
  assert.match(source, /<Modal open size="2xl" title=\{view\.video\.playerName\}/, "titled with the player's name");
  assert.ok(![...source.matchAll(/<Modal [^>]*>/g)].some(match => match[0].includes("aside=")), "one column, no right-hand pane on the modal (plan 0098); Download all sits in the Media heading");
  assert.match(source, /layout="panel"[^\n]*description=\{view\.video\.clipNote \|\| undefined\}/, "the panel layout, with the clip note as the description (plan 0106)");
  assert.match(source, /eyebrow=\{<><span>Videos<\/span><span aria-hidden="true">\/<\/span><StatusBadge>\{VIDEO_STATUS_LABEL\[view\.video\.status\]\}<\/StatusBadge><\/>\}>\s*<VideoDetail view=\{view\} onDone=\{done\} \/>\s*<VideoActivityPane /, "admin: breadcrumb and status badge above the title; Activity after the details (plan 0106)");
  assert.match(source, /eyebrow=\{<><span>\{EDITOR_BOARD_LABEL\}<\/span><span aria-hidden="true">\/<\/span>\{editorStatusBadge\(video\.status\)\}<\/>\}>\s*<EditorTaskBody [^\n]*\/>\s*<VideoActivityPane /, "editor: Editor's Task Board / status above the title; Activity last (portal 0.147.1)");
  assert.ok(!source.includes("video-modal") && !readFileSync("src/app/globals.css", "utf8").includes(".video-modal"), "no .video-modal rules left (plan 0106)");
  assert.ok(!source.includes("columnTitle") && !boards.includes("columnTitle"), "no column name in the header");
  assert.match(boards, /<VideoCardModal key=\{id\} /, "keyed by video, not by status, so the modal stays open through an action");
});

test("the Assets tab shows staff the status and the final link, read only; without a video it is as before", () => {
  const detail = {
    player: { name: "Pia", positions: [], age: null, passportCountry: [], passportRegion: "", window: "Single", list: "active", programStatus: "", cvUrl: "", videoUrl: "", tmUrl: "", partners: [], dateOfBirth: null, preferredCountries: [] },
    submission: null, closer: null, payment: null, pause: null, guardian: null, activity: [], nextAction: { kind: "none", title: "", description: "" },
  } as unknown as Parameters<typeof PlayerDetailView>[0]["detail"];
  const html = (extra: object) => renderToStaticMarkup(createElement(PlayerDetailView, { detail: { ...detail, ...extra }, now: 0, tab: "assets", onTabChange: () => undefined }));
  const withVideo = html({ video: { status: "final_review", finalUrl: "https://example.com/f.mp4" } });
  assert.ok(withVideo.includes("Final check"));
  assert.ok(withVideo.includes('href="https://example.com/f.mp4"'));
  assert.ok(!withVideo.includes("<form"), "read only");
  assert.ok(!html({ video: null }).includes("Video workflow"));
});

test("sidebar: Videos for admins only, Editing for admins and staff with the hub, neither for a closer or a player; breadcrumbs name them", () => {
  const items = (role: string, hubs: string[] = []) => buildNav({ role, hubs }).flatMap(group => group.items.map(item => item.label));
  assert.ok(items("admin").includes("Videos") && items("admin").includes("Editing"));
  assert.ok(items("staff", ["highlight_editors"]).includes("Editor's Task Board"), "editor-only staff: the Editor Portal's name (portal 0.147.1)");
  assert.ok(items("staff", ["highlight_editors", "creatives"]).includes("Editing"));
  assert.ok(!items("staff", ["highlight_editors"]).includes("Videos"));
  assert.ok(!items("staff", ["creatives"]).includes("Editing"));
  for (const role of ["closer", "player"]) { assert.ok(!items(role, ["highlight_editors"]).includes("Editing"), role); assert.ok(!items(role).includes("Videos"), role); }
  assert.deepEqual(breadcrumbsFor("/video/editing", "staff").at(-1), { label: "Editor's Task Board" });
  assert.deepEqual(breadcrumbsFor("/video", "admin").at(-1), { label: "Videos" });
});


test("active assigned admin cards offer handover in the Editor row's ghost picker (plan 0106); editor views never do, including an inactive current editor absent from options", () => {
  for (const status of ["ready_for_editing", "editing", "revision"] as const) {
    const item = video(status, { assignedEditorId: "old", editorName: "Old editor" });
    const details = section(adminDetail(item, [{ id: "new", name: "Replacement" }]), "Details");
    const editorRow = details.slice(details.indexOf("<dt>Editor</dt>"), details.indexOf("</dd>", details.indexOf('class="video-card__help"')));
    assert.ok(editorRow.includes('class="fxp-dropdown fxp-dropdown--ghost"') && editorRow.includes('aria-label="Change editor"') && editorRow.includes("Old editor") && editorRow.includes("original deadline stay the same"), status);
    assert.ok(!section(adminDetail(item, [{ id: "new", name: "Replacement" }]), "Actions").includes("fxp-dropdown"), `${status}: the picker is not in Actions`);
    assert.ok(!editorDetail(item).includes("fxp-dropdown--ghost"));
    assert.ok(!editorRow.includes("is-placeholder") && editorRow.includes('<option value="old" selected="">Old editor</option>'), `${status}: current editor is the selected value (retro 0106 #1)`);
    assert.ok(!editorRow.includes(">Change editor</button>"), `${status}: no Change editor until another editor is chosen`);
  }
  const none = section(adminDetail(video("editing", { assignedEditorId: "e" })), "Details");
  assert.ok(none.includes("No other eligible editors"));
});

test("plan 0098: Media empty text, no Download all without media, and an uploaded CapCut zip is a Download button in its Deliverables row", () => {
  const empty = section(adminDetail(video("admin_review", { photos: [], clips: [], photoNames: [], clipNames: [] })), "Media");
  assert.ok(empty.includes("No photos or clips yet.") && !empty.includes("Download all"));
  const id = "d".repeat(32), zip = section(adminDetail(video("done", { photos: [], clips: [], photoNames: [], clipNames: [], deliverables: [{ item: "capcut", url: `/api/player/video/files/${id}.zip`, fileName: "Pia done_CapCut_Rev1.zip" }] })), "Deliverables (1/5 required)");
  assert.ok(zip.includes(`href="/api/player/video/files/${id}.zip?download=1" download="" aria-label="Download CapCut"`) && !zip.includes('aria-label="Open CapCut"'), "a zip has nothing to open: it downloads");
  assert.ok(zip.includes("Pia done_CapCut_Rev1.zip"), "under its stored name");
});

test("both boards have a Refresh board button at the top right of the toolbar that shows 5:00; Reset order is not there until the board is arranged (plan 0100)", () => {
  for (const [name, html] of [["admin", admin([video("admin_review")])], ["editor", editor([video("ready_for_editing")])]] as const) {
    const toolbar = html.slice(html.indexOf('<div class="video-board__toolbar">'), html.indexOf('<div class="ds-kanban__board"'));
    assert.ok(toolbar.length > 0 && html.indexOf("video-board__toolbar") < html.indexOf("ds-kanban__board"), `${name}: the toolbar sits above the board`);
    assert.match(toolbar, /<div class="video-board__refresh"><button[^>]*aria-label="Refresh board"/, name);
    assert.ok(toolbar.includes('aria-hidden="true">5:00</span>'), `${name}: shows 5:00`);
    assert.ok(!toolbar.includes("Reset order"), `${name}: nothing arranged yet`);
    assert.ok(!toolbar.includes("disabled"), `${name}: not loading`);
    assert.ok(!toolbar.includes('role="alert"') && !toolbar.includes("could not refresh"), `${name}: no notice yet`);
  }
  const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.video-board__refresh\{margin-inline-start:auto\}/, "the button keeps to the right even without Reset order");
  assert.match(css, /\.video-board__toolbar\{display:grid/, "notices go under the button row");
});

test("the player's own video board has no refresh button (plan 0100)", () => {
  const source = readFileSync(new URL("../src/components/player-video-board.tsx", import.meta.url), "utf8");
  assert.ok(!source.includes("RefreshCountdown"));
});

test("issue #228: the admin's card modal names when the player watched the filming guide; the editor's never does", () => {
  const property = (markup: string) => markup.match(/Filming guide<\/[^>]+>\s*<[^>]+>([^<]*)</)?.[1] ?? "";
  assert.equal(property(adminDetail(video("admin_review", { filmingGuide: { state: "watched", at: "2026-12-05T06:30:00.000Z" } }))), "Watched on 05/12/2026 14:30");
  assert.equal(property(adminDetail(video("admin_review", { filmingGuide: { state: "not_watched" } }))), "Not watched");
  assert.equal(property(adminDetail(video("admin_review", { filmingGuide: { state: "off" } }))), "Gate off (no guide video set)");
  assert.ok(!editorDetail(video("editing", { filmingGuide: { state: "not_watched" } })).includes("Filming guide"), "the editor's view has no such line");
});
