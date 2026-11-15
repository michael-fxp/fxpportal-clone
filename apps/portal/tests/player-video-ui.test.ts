import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PlayerVideoBoardView, PlayerVideoDetail } from "../src/components/player-video-board";
import { VideoAdminBoardView, VideoEditorBoardView } from "../src/components/video-boards";
import { VideoDetail } from "../src/components/video-card-modal";
import type { AdminVideo, EditorVideo, PlayerVideo, PlayerVideoCardData } from "../src/lib/video";

// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

/*
 * Plan 0091: the player's Video Highlights tab as markup. The board (`PlayerVideoBoardView`) and the card's modal body (`PlayerVideoDetail`) are rendered on their own:
 * the modal itself is a dialog, opened in the browser (`/fxp-qa`). The forms and their words are plan 0076 PR B's.
 */
const video = (status: PlayerVideo["status"], extra: Partial<PlayerVideo> = {}): PlayerVideo => ({
  status, onScreenLabel: "Header goal", clipNote: "Jersey 9", missingFilesNote: null, revisionsLeft: 3, photos: ["https://example.com/p1.jpg", "https://example.com/p2.jpg"], clips: [{ url: "https://example.com/c1.mp4", title: "Solo run", timestamps: "0:05 - 0:10 Good one-on-one dribbling", durationSeconds: null }], finalUrl: "", ...extra,
});
const board = (card: PlayerVideoCardData) => renderToStaticMarkup(createElement(PlayerVideoBoardView, { card, onChanged: () => undefined }));
const detail = (card: PlayerVideoCardData) => renderToStaticMarkup(createElement(PlayerVideoDetail, { card, onDone: () => undefined }));
const videoCard = (status: PlayerVideo["status"], extra: Partial<PlayerVideo> = {}, support?: string): PlayerVideoCardData => ({ state: "video", cvUrl: "", video: video(status, extra), support });
/** The markup without the thumbnails' preview buttons (issue #88), which open a preview and change nothing. */
const actionsOf = (markup: string) => markup.replace(/<button type="button" class="ds-media__tile"/g, "<span");
const on = (status: PlayerVideo["status"], extra: Partial<PlayerVideo> = {}, support?: string) => detail(videoCard(status, extra, support));
const COLUMNS = ["In review", "Files missing", "Editing", "Ready for your review", "Editing your changes", "Done"];
const columnTitles = (markup: string) => [...markup.matchAll(/<h2 id="kanban-[^"]+">([^<]+)<\/h2>/g)].map(match => match[1]);
/** The column ID the one card sits in, or null. */
const cardColumn = (markup: string) => {
  const at = markup.indexOf('data-card-id="own-video"');
  if (at < 0) return null;
  return [...markup.slice(0, at).matchAll(/data-column-id="([^"]+)"/g)].pop()?.[1] ?? null;
};

test("no video: six empty columns in flow order, a Send your footage button above them, no form on the page and no CV gate", () => {
  const empty = board({ state: "form", cvUrl: "" });
  assert.deepEqual(columnTitles(empty), COLUMNS);
  assert.equal(empty.split("Nothing here.").length - 1, 6);
  assert.match(empty, /<button[^>]*>.*Send your footage<\/button>/);
  assert.ok(empty.indexOf("Send your footage") < empty.indexOf('class="ds-kanban'), "the button sits above the board");
  assert.ok(!empty.includes("<input") && !empty.includes("Send for review"), "the form is in the modal");
  assert.ok(empty.includes("No CV on file yet") && !empty.includes("disabled"), "nothing is held back without a CV");
  assert.equal(cardColumn(empty), null);
  const withCv = board({ state: "form", cvUrl: "https://example.com/cv.pdf" });
  assert.ok(withCv.includes("https://example.com/cv.pdf") && !withCv.includes("No CV on file"));
});

test("not ready: the being-set-up text, empty columns and no button", () => {
  const markup = board({ state: "not_ready" });
  assert.ok(markup.includes("Your profile is being set up"));
  assert.ok(!markup.includes("Send your footage"));
  assert.equal(cardColumn(markup), null);
  assert.deepEqual(columnTitles(markup), COLUMNS);
});

test("each status puts the one card in its column; the card reads in the player's words and cannot be dragged", () => {
  const expected = { uploaded: "review", admin_review: "review", files_missing: "missing", ready_for_editing: "editing", editing: "editing", final_review: "editing", player_review: "player", revision: "revision", done: "done" } as const;
  for (const [status, column] of Object.entries(expected) as [PlayerVideo["status"], string][]) {
    const markup = board(videoCard(status));
    assert.equal(cardColumn(markup), column, status);
    assert.equal(markup.split('data-card-id="').length - 1, 1, `${status}: one card`);
    assert.match(markup, /<button type="button" class="ds-task__open" data-kanban-open="" aria-haspopup="dialog">Your highlight video<\/button>/, status);
    assert.ok(!markup.includes("ds-task__handle") && !markup.includes("data-movable") && !markup.includes("Move Your highlight video"), `${status}: no handle, no move`);
    assert.ok(!markup.includes("Final check") && !markup.includes("Ready for editing") && !markup.includes("Player review"), `${status}: no staff step names`);
    assert.ok(!markup.includes("Send your footage"), `${status}: no submit button once footage is in`);
  }
});

test("the card face: title, the player's status, the revision count; no editor, Unassigned, due date or video ID", () => {
  const markup = board(videoCard("revision", { revisionsLeft: 2 }));
  assert.match(markup, /<li class="ds-task__tag" data-tone="muted">Editing your changes<\/li>/);
  assert.match(markup, /<li class="ds-task__label">Revision 1 of 3<\/li>/);
  assert.ok(!markup.includes("Unassigned") && !markup.includes("ds-task__person") && !markup.includes("Due "));
  assert.ok(!board(videoCard("editing")).includes("Revision "), "no revision label before the first");
});

test("a GHL video link and no portal video: one card in Done, and its modal opens the video (decision 5)", () => {
  const card: PlayerVideoCardData = { state: "complete", cvUrl: "", videoUrl: "https://example.com/old.mp4" };
  assert.equal(cardColumn(board(card)), "done");
  assert.ok(!board(card).includes("Send your footage"));
  const body = detail(card);
  assert.ok(body.includes("Your highlight video is complete") && body.includes('href="https://example.com/old.mp4"') && body.includes("Open video"));
  assert.ok(!body.includes("Send for review"));
});

test("modal, files missing: the admin's note as a warning, and the form filled with the links sent", () => {
  const body = on("files_missing", { missingFilesNote: "Second photo is blurred" });
  assert.ok(body.includes("Second photo is blurred") && body.includes("What is missing"));
  assert.ok(body.includes('value="https://example.com/p2.jpg"') && body.includes("Send for review"));  assert.ok(body.includes("Drag your photos here, or choose files") && body.includes("Drag your clips here, or choose files"), "each picker names what it takes (QA of PR #100)");
});

test("modal, every status past the form: the player's words, the label, clip note and links, and nothing to do until Ready for your review", () => {
  for (const status of ["admin_review", "ready_for_editing", "editing", "final_review", "revision"] as const) {
    const body = on(status);
    assert.ok(!actionsOf(body).includes("<button") && !body.includes("<input"), `${status} has no action`);
    for (const text of ["Header goal", "Jersey 9", "https://example.com/p1.jpg", "https://example.com/c1.mp4", "Solo run", "0:05 - 0:10 Good one-on-one dribbling"]) assert.ok(body.includes(text), `${status}: ${text}`);
    assert.ok(!body.includes("Open final video"), `${status}: no final link before Ready for your review`);
  }
  assert.ok(on("admin_review").includes("An admin is checking your footage."));
  assert.ok(on("revision").includes("The editor is working on your changes."));
});

test("modal, Ready for your review: the final link, approve and revise with how many are left", () => {
  const body = on("player_review", { finalUrl: "https://example.com/final.mp4", revisionsLeft: 2 });
  for (const text of ["Approve video", "Request a revision", "2 of 3 revision requests left", "https://example.com/final.mp4", "Open final video", "1 of 3 used", "approve it or ask for changes"]) assert.ok(body.includes(text), text);
});

test("modal, after the third request: approve or contact an admin, and no revision form (decision 7)", () => {
  const withSupport = on("player_review", { finalUrl: "https://example.com/final.mp4", revisionsLeft: 0 }, "help@example.test");
  assert.ok(withSupport.includes("Approve video"));
  assert.ok(!withSupport.includes("Request a revision") && !withSupport.includes("<textarea"));
  assert.ok(withSupport.includes("contact an admin at help@example.test"));
  assert.ok(withSupport.includes("Watch your video, then approve it.") && !withSupport.includes("ask for changes"), "the lead line offers no changes");
  assert.ok(on("player_review", { revisionsLeft: 0 }).includes("using the details in your Welcome guide"), "without a support contact");
});

test("modal, done: the final link, and no actions", () => {
  const body = on("done", { finalUrl: "https://example.com/final.mp4" });
  assert.ok(body.includes("You approved this video.") && body.includes("https://example.com/final.mp4"));
  assert.ok(!actionsOf(body).includes("<button") && !body.includes("Approve video"));
});

test("modal: photos then clips as thumbnails; uploads show their own image or frame, other URLs a link tile that fetches nothing (issue #88)", () => {
  const upload = "/api/player/video/files/" + "a".repeat(32);
  const body = on("admin_review", { photos: [`${upload}.jpg`, "https://drive.google.com/file/d/x"], clips: [{ url: `${upload}.mp4`, title: "Solo run", timestamps: "0:05 - 0:10 Dribble", durationSeconds: 20 }, { url: "https://youtu.be/abc", title: "Goal", timestamps: "", durationSeconds: null }] });
  const kinds = [...body.matchAll(/data-media-kind="(\w+)"/g)].map(match => match[1]);
  assert.ok(body.includes('class="ds-media-strip"') && body.includes('aria-label="Photos and clips"'));
  assert.ok(body.includes('aria-label="Photo 1"') && body.indexOf('aria-label="Photo 1"') < body.indexOf('aria-label="Clip 1: Solo run"'), "photos come first");
  assert.ok(body.includes('aria-label="Clip 2: Goal"') && body.includes("0:20") && body.includes("0:05 - 0:10 Dribble"));
  assert.ok(!body.includes("youtube.com/vi") && !body.includes("img.youtube") && !body.includes("<iframe"), "no external thumbnail or embed");
  assert.deepEqual(kinds, ["photo", "link", "clip", "link"]);
  assert.ok(body.includes(`src="${upload}.jpg"`) && body.includes(`src="${upload}.mp4#t=0.5"`) && body.includes("drive.google.com") && body.includes("youtu.be"));
});

test("the board and modal never carry staff data: no editor, CapCut link, staff note or video ID", () => {
  // A server bug that leaked extra fields would still not show: the views read only the fields of `PlayerVideo`.
  const leaky = { ...video("player_review", { finalUrl: "https://example.com/final.mp4" }), id: "vid-123", editorName: "Carla", capcutUrl: "https://capcut.example/x", latestNote: "staff only" } as PlayerVideo;
  const card: PlayerVideoCardData = { state: "video", cvUrl: "", video: leaky };
  for (const markup of [board(card), detail(card)]) for (const secret of ["vid-123", "Carla", "capcut", "staff only"]) assert.ok(!markup.includes(secret), secret);
});

const adminVideo: AdminVideo = {
  assignedEditorId: "carla",
  id: "v", contactId: "c", playerName: "Pia", status: "admin_review", editorName: null, assignedAt: null, cvUrl: "", onScreenLabel: "", clipNote: "", missingFilesNote: null, revisionCount: 0, latestNote: null, photos: [], clips: [], finalUrl: "", capcutUrl: "",
};

test("the admin's card modal says No CV, or links the CV; the editor's shows neither, and no card on a board carries it (acceptance 23; in the modal since plan 0089)", () => {
  const detail = (cvUrl: string) => renderToStaticMarkup(createElement(VideoDetail, { view: { kind: "admin", video: { ...adminVideo, cvUrl }, editors: [] }, onDone: () => undefined }));
  assert.ok(detail("").includes("No CV"));
  const linked = detail("https://example.com/cv.pdf");
  assert.ok(linked.includes("https://example.com/cv.pdf") && !linked.includes("No CV"));
  const item = { ...adminVideo, status: "editing" as const };
  const editorVideo: EditorVideo = ({ id: item.id, playerName: item.playerName, status: item.status, editorName: item.editorName, assignedAt: item.assignedAt, onScreenLabel: item.onScreenLabel, clipNote: item.clipNote, revisionCount: item.revisionCount, latestNote: item.latestNote, photos: item.photos, clips: item.clips, finalUrl: item.finalUrl, capcutUrl: item.capcutUrl });
  const editor = renderToStaticMarkup(createElement(VideoDetail, { view: { kind: "editor", video: editorVideo }, onDone: () => undefined }));
  assert.ok(!editor.includes("CV<") && !editor.includes("No CV"));
  const board = renderToStaticMarkup(createElement(VideoAdminBoardView, { videos: [{ ...adminVideo, cvUrl: "https://example.com/cv.pdf" }], editors: [], onChanged: () => undefined }));
  const editing = renderToStaticMarkup(createElement(VideoEditorBoardView, { videos: [{ ...adminVideo, status: "editing" }], onChanged: () => undefined }));
  for (const html of [board, editing]) assert.ok(!html.includes("cv.pdf") && !html.includes("CV"));
});

test("an uploaded final plays in its tile; a final link stays a link (plan 0094, acceptance 7 and 11)", () => {
  const uploaded = on("player_review", { finalUrl: `/api/player/video/files/${"b".repeat(32)}.mp4` });
  assert.ok(uploaded.includes('data-media-kind="clip"') && uploaded.includes("Play your final video"), "a clip tile that opens the player");
  assert.ok(!uploaded.includes("Open final video"));
  assert.ok(on("done", { finalUrl: "https://example.com/final.mp4" }).includes("Open final video"), "an old link keeps its link");
});

test("staff modal: an uploaded final plays, an uploaded CapCut zip downloads, links stay links (plan 0094, acceptance 6 and 11)", () => {
  const id = "c".repeat(32);
  const render = (finalUrl: string, capcutUrl: string) => renderToStaticMarkup(createElement(VideoDetail, { view: { kind: "admin", video: { ...adminVideo, status: "final_review", finalUrl, capcutUrl }, editors: [] }, onDone: () => undefined }));
  const uploads = render(`/api/player/video/files/${id}.mp4`, `/api/player/video/files/${id}.zip`);
  assert.ok(uploads.includes('aria-label="Final video: Final video"') && uploads.includes("Download CapCut project") && uploads.includes(" download=\"\""));
  const links = render("https://example.com/f.mp4", "https://www.capcut.com/s/x");
  assert.ok(links.includes('aria-label="Final video: Final video" title="https://example.com/f.mp4" data-media-kind="link"') && links.includes('aria-label="CapCut: CapCut" title="https://www.capcut.com/s/x" data-media-kind="link"') && !links.includes("Download CapCut project"), "links are link tiles (plan 0098)");
});

test("plan 0098: the player modal header is the status badge only, no column name", () => {
  const source = readFileSync("src/components/player-video-board.tsx", "utf8");
  assert.ok(source.includes("eyebrow={<StatusBadge tone={statusTone(status)}>{PLAYER_VIDEO_LABEL[status]}</StatusBadge>}>"));
  assert.ok(!source.includes("showsStatusBadge") && !source.includes("video-modal__list"));
});

test("plan 0096: the revision form adds clips (several at once, or a link), capped at 10 on the whole video", () => {
  const body = on("player_review", { finalUrl: "https://example.com/final.mp4" });
  for (const text of ["Add clips (optional)", "Forgot a clip? Add it here.", "Add a clip link", "Request a revision"]) assert.ok(body.includes(text), text);
  const form = body.slice(body.indexOf("Add clips (optional)"));
  assert.match(form, /<input[^>]*type="file"[^>]*multiple/, "several files at once");
  const clips = Array.from({ length: 10 }, (_, index) => ({ url: `https://example.com/c${index}.mp4`, title: `Clip ${index}`, timestamps: "", durationSeconds: null }));
  const full = on("player_review", { clips }), fullForm = full.slice(full.indexOf("Add clips (optional)"));
  assert.match(fullForm, /<button[^>]*disabled=""[^>]*>[^]*?Add a clip link/, "no room for another clip");
});
