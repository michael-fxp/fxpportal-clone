import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CLIP_TIMESTAMPS_HINT, CLIP_TITLE_HINT, LINK_TIMES_NEEDED, CV_PHOTO_NAME, FILMING_GUIDE, FOOTAGE_PARTS, FOOTAGE_PREP, PART_STEPS, PlayerVideoBoardView, PlayerVideoDetail, PlayerVideoStepView, RevisionHistory, clipSummary, draftRows, emptyToFlag, fileHint, footageDraft, footagePartsReady, footageReadiness, forUpload, leftOutMessage, reachablePart, withCvPhoto } from "../src/components/player-video-board";
import type { Row } from "../src/components/player-video-board";
import { VideoAdminBoardView, VideoEditorBoardView } from "../src/components/video-boards";
import { ConfirmProvider } from "@fxp/design-system";
import { EditorTaskView, VideoDetail } from "../src/components/video-card-modal";
import { FOOTAGE_LINK_MAX, footageLinkProblem, submissionSchema } from "../src/lib/video";
import type { AdminVideo, EditorVideo, PlayerRevision, PlayerVideo, PlayerVideoCardData } from "../src/lib/video";

// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

/*
 * Plan 0091: the player's Video Highlights tab as markup. The board (`PlayerVideoBoardView`) and the card's modal body (`PlayerVideoDetail`) are rendered on their own:
 * the modal itself is a dialog, opened in the browser (`/fxp-qa`). The forms and their words are plan 0076 PR B's.
 */
const video = (status: PlayerVideo["status"], extra: Partial<PlayerVideo> = {}): PlayerVideo => ({
  status, onScreenLabel: "Header goal", clipNote: "Jersey 9", missingFilesNote: null, revisionsLeft: 3, photos: ["https://example.com/p1.jpg", "https://example.com/p2.jpg"], clips: [{ url: "https://example.com/c1.mp4", title: "Solo run", timestamps: "0:05 - 0:10 Good one-on-one dribbling", durationSeconds: null }], finalUrl: "", revisions: [], ...extra,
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

/** An uploaded clip's portal link: the clip rule tells a file from a link by it (issue #823). */
const PORTAL_CLIP = `/api/player/video/files/${"c".repeat(32)}.mp4`;
/** Issue #228: a clip link is YouTube only; footage sent with one opens on the review. */
const YOUTUBE_CLIP = { url: "https://youtu.be/solo-run", title: "Solo run", timestamps: "0:05 - 0:10 Good one-on-one dribbling", durationSeconds: null, linkKind: "full" };
test("modal, files missing: the admin's note as a warning, and the form filled with the links sent", () => {
  const body = on("files_missing", { missingFilesNote: "Second photo is blurred", clips: [YOUTUBE_CLIP] });
  assert.ok(body.includes("Second photo is blurred") && body.includes("What is missing"));
  assert.ok(body.includes('value="https://example.com/p2.jpg"') && body.includes("Checking lengths…"), "footage sent before opens on the review, every part filled in, and waits for the link's length (issue #877)");
  assert.ok(body.includes('aria-label="Edit photos"') && body.includes('aria-label="Edit clip 1"'), "each card offers Edit");
  assert.ok(!body.includes("progress-step"), "issue #368: no parts stepper; the journey tracker names the part");
  assert.ok(body.includes("Upload a file instead"), "a sent link stays editable in its slot, with the way back to a file");
});

test("issue #228: footage sent before with a clip link on another site still shows it, but the form opens on Clips and asks for a YouTube link (or a file) in its place", () => {
  const body = on("files_missing", { missingFilesNote: "Clip 1 is private" });
  assert.ok(body.includes('value="https://example.com/c1.mp4"'), "the stored link is still shown in its slot");
  const parts = [...body.matchAll(/<section class="footage-wizard__part"( hidden="")?/g)].map(match => !match[1]);
  assert.deepEqual(parts, [false, true, false, false], "Clips is the part on screen, not the review");
  const items = footageReadiness([], [{ key: "c", source: "link", url: "https://example.com/c1.mp4", title: "Solo run", timestamps: "0:00 - 2:00", durationSeconds: null } as Row], 0);
  assert.deepEqual(items.filter(item => !item.done).map(item => item.label), ["At least 1 clip needed", "0:00 of 2:00 minimum: add 2:00 more", "Clip 1 needs a YouTube link"]);
});

test("modal, every status past the form: the player's words, the label, clip note and links, and nothing to do until Ready for your review", () => {
  for (const status of ["admin_review", "ready_for_editing", "editing", "final_review", "revision"] as const) {
    const body = on(status);
    assert.ok(!actionsOf(body).includes("<button") && !body.includes("<input"), `${status} has no action`);
    for (const text of ["Header goal", "Jersey 9", "https://example.com/p1.jpg", "https://example.com/c1.mp4", "Solo run", "0:05 - 0:10 Good one-on-one dribbling"]) assert.ok(body.includes(text), `${status}: ${text}`);
    assert.ok(!body.includes("Open final video"), `${status}: no final link before Ready for your review`);
  }
  assert.ok(on("admin_review").includes("We have your footage."));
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
  const body = on("admin_review", { photos: [`${upload}.jpg`, "https://drive.google.com/file/d/x"], clips: [{ url: `${upload}.mp4`, title: "Solo run", timestamps: "0:05 - 0:10 Dribble", durationSeconds: 20 }, { url: "https://youtu.be/abc", title: "Goal", timestamps: "", durationSeconds: null, linkKind: "single" }] });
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
  id: "v", contactId: "c", playerName: "Pia", status: "admin_review", editorName: null, assignedAt: null, cvUrl: "", onScreenLabel: "", clipNote: "", missingFilesNote: null, revisionCount: 0, latestNote: null, photos: [], photoNames: [], clips: [], clipNames: [], deliverables: [], finalUrl: "", capcutUrl: "",
};

test("the admin's card modal says No CV, or links the CV; the editor's shows neither, and no card on a board carries it (acceptance 23; in the modal since plan 0089)", () => {
  const detail = (cvUrl: string) => renderToStaticMarkup(createElement(VideoDetail, { view: { kind: "admin", video: { ...adminVideo, cvUrl }, editors: [] }, onDone: () => undefined }));
  assert.ok(detail("").includes("No CV"));
  const linked = detail("https://example.com/cv.pdf");
  assert.ok(linked.includes("https://example.com/cv.pdf") && !linked.includes("No CV"));
  const item = { ...adminVideo, status: "editing" as const };
  const editorVideo: EditorVideo = ({ id: item.id, playerName: item.playerName, status: item.status, editorName: item.editorName, assignedAt: item.assignedAt, onScreenLabel: item.onScreenLabel, clipNote: item.clipNote, revisionCount: item.revisionCount, latestNote: item.latestNote, photos: item.photos, photoNames: item.photoNames, clips: item.clips, clipNames: item.clipNames, deliverables: item.deliverables, finalUrl: item.finalUrl, capcutUrl: item.capcutUrl });
  const editor = renderToStaticMarkup(createElement(ConfirmProvider, null, createElement(EditorTaskView, { video: editorVideo, onDone: () => undefined })));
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

test("staff modal (issue #699): an uploaded final and an uploaded CapCut zip are Deliverables rows with Open and Download, links only Open", () => {
  const id = "c".repeat(32);
  const render = (finalUrl: string, capcutUrl: string) => renderToStaticMarkup(createElement(VideoDetail, { view: { kind: "admin", video: { ...adminVideo, status: "final_review", finalUrl, capcutUrl, deliverables: [{ item: "final", url: finalUrl, fileName: "" }, { item: "capcut", url: capcutUrl, fileName: "" }] }, editors: [] }, onDone: () => undefined }));
  const uploads = render(`/api/player/video/files/${id}.mp4`, `/api/player/video/files/${id}.zip`);
  assert.ok(uploads.includes('aria-label="Open Final video"') && uploads.includes('aria-label="Download Final video"') && uploads.includes('aria-label="Download CapCut"') && !uploads.includes('aria-label="Open CapCut"') && uploads.includes(' download=""'), "a video opens and downloads; a zip only downloads");
  const links = render("https://example.com/f.mp4", "https://www.capcut.com/s/x");
  assert.ok(links.includes('href="https://example.com/f.mp4" target="_blank" rel="noopener noreferrer" aria-label="Open Final video"') && links.includes('aria-label="Open CapCut"') && !links.includes('aria-label="Download Final video"') && !links.includes('aria-label="Download CapCut"'), "links stay links: Open only");
});

test("issue #699: the player's card lists the delivered files from Player Review on, under their stored names, and no other step does", () => {
  const id = "e".repeat(32), name = "Pia_IG-Reel_Rev1.mov";
  const files = [{ item: "final" as const, url: "https://example.com/final.mp4", fileName: "" }, { item: "ig_reel" as const, url: `/api/player/video/files/${"f".repeat(32)}.mov`, fileName: name }, { item: "yt_cover" as const, url: `/api/player/video/files/${id}.png`, fileName: "Pia_YouTube-Cover_Rev1.png" }];
  const html = on("player_review", { deliverables: files, finalUrl: files[0].url });
  const section = html.slice(html.indexOf('aria-label="Your files"'));
  assert.ok(html.includes(">Your files</h3>"), "titled Your files");
  assert.ok(section.includes(name) && section.includes("Pia_YouTube-Cover_Rev1.png"), "an uploaded file under its stored name");
  assert.ok(section.includes(`href="${files[1].url}?download=1"`) && section.includes(`href="${files[2].url}?download=1"`), "an uploaded file downloads as its stored name");
  assert.ok(section.includes(`href="${files[0].url}"`) && !section.includes(`${files[0].url}?download=1`), "a link only opens");
  assert.ok(!on("editing", { deliverables: undefined }).includes("Your files") && !on("player_review", { deliverables: [] }).includes("Your files"), "nothing to list: no section");
});

test("plan 0098: the player modal header is the status badge only, no column name", () => {
  const source = readFileSync("src/components/player-video-board.tsx", "utf8");
  assert.ok(source.includes("eyebrow={<StatusBadge tone={statusTone(status)}>{PLAYER_VIDEO_LABEL[status]}</StatusBadge>}>"));
  assert.ok(!source.includes("showsStatusBadge") && !source.includes("video-modal__list"));
});

test("plan 0096: the revision form adds clips one row at a time (a file or a link), capped at 80 on the whole video", () => {
  const body = on("player_review", { finalUrl: "https://example.com/final.mp4" });
  for (const text of ["Add clips (optional)", "Forgot a clip? Add it here.", "Add a clip</button>", "Request a revision"]) assert.ok(body.includes(text), text);
  assert.ok(!body.slice(body.indexOf("Add clips (optional)")).includes("ds-footage-row"), "no clip row until the player adds one");
  const clips = Array.from({ length: 80 }, (_, index) => ({ url: `https://example.com/c${index}.mp4`, title: `Clip ${index}`, timestamps: "", durationSeconds: null }));
  const full = on("player_review", { clips }), fullForm = full.slice(full.indexOf("Add clips (optional)"));
  assert.ok(!fullForm.includes("Add a clip</button>"), "no room for another clip");
  assert.ok(fullForm.includes("Your video already has 80 clips, the most it can have.") && !fullForm.includes("Forgot a clip?"), "the intro says why there is no add button");
  assert.match(body, /Say what should change<span class="sr-only">, still needed<\/span>[^]*role="status">1 thing left</, "the note the server needs is on the checklist");
});

test("the footage form: numbered rows (2 photos and 1 clip to start), one file slot each, clip hints by field, and the checklist above Send", () => {
  const body = renderToStaticMarkup(createElement(PlayerVideoStepView, { card: { state: "form", cvUrl: "" }, onChanged: () => undefined }));
  const titles = [...body.matchAll(/<h4 id="[^"]+" class="ds-footage-row__title" tabindex="-1">([^<]+)/g)].map(match => match[1]);
  assert.deepEqual(titles, ["Photo 1", "Photo 2", "Clip 1"]);
  assert.equal(body.match(/class="ds-file-slot"/g)?.length, 3, "one empty slot per row");
  assert.equal(body.match(/>or paste a link</g)?.length, 3);
  assert.ok(body.includes("JPG, PNG or WebP, up to 10 MB") && body.includes("MP4, MOV or WebM, up to 100 MB"), "each file slot names what it takes (QA of PR #100)");
  assert.ok(body.includes("Add another photo") && body.includes("Add another clip"));
  assert.ok(body.includes(CLIP_TITLE_HINT) && body.includes(CLIP_TIMESTAMPS_HINT), "the clip rule sits next to its fields");
  assert.ok(!body.includes("A clip under 1 minute needs a title. A clip of 1 minute"), "no rule paragraph above the form");
  assert.match(body, /<div class="ds-readiness">[^]*2 more photos needed[^]*At least 1 clip needed[^]*0:00 of 2:00 minimum: add 2:00 more[^]*role="status">3 things left<\/p>/, "the checklist is on the review part, with the footage total (issue #367)");
});

test("the footage wizard: 4 parts with no stepper of its own (issue #368: the journey tracker names the part), Before you start on Photos, one part shown, Next without Back on the first", () => {
  const body = renderToStaticMarkup(createElement(PlayerVideoStepView, { card: { state: "form", cvUrl: "" }, onChanged: () => undefined }));
  assert.ok(!/Footage steps|footage-wizard__steps|progress-step/.test(body), "no parts stepper");
  assert.deepEqual(PART_STEPS.map(part => part.title), ["Photos", "Clips", "Details", "Review & send"]);
  const parts = [...body.matchAll(/<section class="footage-wizard__part"( hidden="")?>/g)].map(match => Boolean(match[1]));
  assert.deepEqual(parts, [false, true, true, true], "only Photos is shown; the rest stay mounted but hidden");
  assert.ok(body.indexOf("Before you start") < body.indexOf("Photo 1"), "Before you start sits above the photos");
  assert.ok(body.indexOf("Before you start") < body.indexOf('class="footage-wizard__part" hidden'), "on the first part only");
  assert.ok(!body.includes("ds-prep__toggle"), "issue #821: no Hide button before the first read");
  assert.match(body, />Next: Clips<\/button>/);
  assert.match(body, /<button[^>]*hidden=""[^>]*>Back<\/button>/, "no Back on the first part");
  assert.ok(!body.includes("Upload or link 2 or 3 photos"), "the old line above the form is now Before you start");
});

test("Before you start uses the fields' own rules and hints, not new words", () => {
  const text = renderToStaticMarkup(createElement(PlayerVideoStepView, { card: { state: "form", cvUrl: "" }, onChanged: () => undefined }));
  const panel = text.slice(text.indexOf('class="ds-prep"'), text.indexOf("</section>", text.indexOf('class="ds-prep"')));
  assert.ok(panel.includes(fileHint("photo")) && panel.includes(fileHint("clip")));
  assert.ok(panel.includes(`Title: ${CLIP_TITLE_HINT}`) && panel.includes(`Timestamps: ${CLIP_TIMESTAMPS_HINT}`));
  assert.ok(panel.includes("2 or 3 photos") && panel.includes("1 to 80 clips") && panel.includes("at least 2:00 in total"));
});

test("issue #821: a new form's instructions, all above Photo 1, cover what to include, photo quality, how to film and how to add clips; the Clips part does not repeat them", () => {
  const text = renderToStaticMarkup(createElement(PlayerVideoStepView, { card: { state: "form", cvUrl: "" }, onChanged: () => undefined }));
  assert.deepEqual(FOOTAGE_PREP.map(item => item.title), ["What to include", "Photo quality", "What clips work", "How to film", "How to add clips", "Mark yourself", "Titles and timestamps"]);
  for (const { title } of FOOTAGE_PREP) assert.ok(text.includes(`<strong>${title}</strong>`) && text.indexOf(`<strong>${title}</strong>`) < text.indexOf("Photo 1"), title);
  assert.equal(text.match(/<section class="ds-prep"/g)?.length, 1);
  assert.ok(text.includes("Your shirt colour and number."), "Clip note help uses the same words and spelling as Mark yourself");
});

test("How to film your clips: footage sent before keeps it on Clips, above Clip 1, and may hide both guides at once", () => {
  const text = on("files_missing"), start = text.indexOf("How to film your clips");
  assert.ok(start > text.indexOf("Photo 1") && start < text.indexOf("Clip 1"));
  assert.match(text, /aria-expanded="true"[^>]*>Hide<span class="sr-only"> before you start<\/span>/);
  assert.match(text, /aria-expanded="true"[^>]*>Hide<span class="sr-only"> how to film your clips<\/span>/);
  assert.deepEqual(FILMING_GUIDE.map(item => item.title), ["What clips work", "How to film", "How to add clips", "Mark yourself"]);
  assert.ok(text.slice(start, text.indexOf("</section>", start)).includes(fileHint("clip")), "the file line comes from the clip field's own hint");
});

test("footagePartsReady and reachablePart: a later part opens only when every part before it is ready", () => {
  const row = (extra: Partial<Row> = {}): Row => ({ key: Math.random().toString(36), source: "upload", url: "/api/files/footage/p", title: "", timestamps: "", durationSeconds: null, ...extra });
  const empty = (): Row => row({ source: "empty", url: "" });
  const photos = [row(), row()], clip = row({ url: PORTAL_CLIP, durationSeconds: 120, timestamps: "0:05 - 0:10 Goal", title: "Goal" });
  assert.deepEqual(footagePartsReady([empty(), empty()], [empty()]), { photos: false, clips: false, details: true, review: false });
  assert.deepEqual(footagePartsReady(photos, [clip]), { photos: true, clips: true, details: true, review: true });
  assert.equal(footagePartsReady(photos, [row({ url: PORTAL_CLIP, durationSeconds: 20 })]).clips, true, "a short clip needs no title (issue #820)");
  // Issue #367: Send waits for 2:00 of footage in total; the Clips part itself does not.
  const short = footagePartsReady(photos, [row({ url: PORTAL_CLIP, durationSeconds: 119, timestamps: "0:05 - 0:10 Goal" })]);
  assert.deepEqual([short.clips, short.review], [true, false], "1:59 of footage: Clips is done, Send is not");
  const going = row({ url: "", upload: { id: 1, name: "p.jpg", progress: 40, problem: "" } });
  assert.equal(footagePartsReady([row(), going], [clip]).photos, true, "a photo still uploading may finish on a later part");
  assert.equal(footagePartsReady([row(), going], [clip]).review, false, "but Send waits for it");
  assert.equal(footagePartsReady([row(), row({ url: "", upload: { id: 2, name: "p.jpg", progress: 0, problem: "Too large." } })], [clip]).photos, false, "a failed upload holds the part");
  assert.equal(footagePartsReady([row(), row({ source: "link", url: "example.com/p.jpg" })], [clip]).photos, false, "a link that is not full holds the part");
  const none = footagePartsReady([empty(), empty()], [empty()]), all = footagePartsReady(photos, [clip]);
  assert.equal(reachablePart("review", none), "photos");
  assert.equal(reachablePart("review", all), "review");
  assert.equal(reachablePart("details", { ...all, clips: false }), "clips");
  assert.equal(reachablePart("bogus", all), "photos");
  assert.equal(reachablePart(null, all), "photos");
  assert.deepEqual([...FOOTAGE_PARTS], ["photos", "clips", "details", "review"]);
});

test("forUpload: a late answer for an upload the player removed or replaced changes nothing", () => {
  const rows = [{ key: "a", source: "upload", url: "", upload: { id: 2, name: "new.mp4", progress: 10, problem: "" }, title: "", timestamps: "", durationSeconds: null }] as Row[];
  assert.equal(forUpload(rows, "a", 1, () => ({ url: "/api/files/footage/old" }))[0].url, "", "the replaced upload's answer is dropped");
  assert.equal(forUpload(rows, "a", 2, () => ({ url: "/api/files/footage/new" }))[0].url, "/api/files/footage/new");
  const cleared = [{ ...rows[0], source: "empty", upload: undefined }] as Row[];
  assert.equal(forUpload(cleared, "a", 2, () => ({ url: "/api/files/footage/new" }))[0].url, "", "a removed file never comes back");
});

test("emptyToFlag: after Send, only empty boxes the list still needs are asked for; a file still uploading or a failed one is not", () => {
  const row = (key: string, extra: Record<string, unknown> = {}) => ({ key, source: "empty", url: "", title: "", timestamps: "", durationSeconds: null, ...extra }) as Row;
  const uploading = row("a", { source: "upload", upload: { id: 1, name: "p.jpg", progress: 30, problem: "" } });
  assert.deepEqual([...emptyToFlag([uploading, row("b")], 2, "photo")], ["b"], "the uploading photo counts towards the two, so only the empty box is flagged");
  assert.deepEqual([...emptyToFlag([row("a", { source: "upload", upload: { id: 2, name: "p.jpg", progress: 0, problem: "Too large." } }), row("b")], 2, "photo")], ["b"], "a failed upload keeps its own message");
  assert.deepEqual([...emptyToFlag([row("a"), row("b", { source: "upload", url: "/api/files/footage/p" }), row("c", { source: "upload", url: "/api/files/footage/q" })], 2, "photo")], [], "enough photos elsewhere: an empty Photo 1 is not an error");
});

test("the form checks links by the server's own rule: a portal file link of the right kind passes, an over-long link is caught before Send", () => {
  const link = (url: string) => ({ key: url.slice(0, 20), source: "link", url, title: "t", timestamps: "", durationSeconds: null, linkKind: "full" }) as Row;
  const portalPhoto = "/api/player/video/files/" + "a".repeat(32) + ".jpg";
  assert.equal(footageLinkProblem(portalPhoto, "photo"), "");
  const long = "https://example.com/" + "x".repeat(2000);
  assert.equal(footageLinkProblem(long, "photo"), "long");
  const items = footageReadiness([link(portalPhoto), link(long)], [link("https://youtu.be/clip")]);
  assert.deepEqual(items.filter(item => !item.done).map(item => item.label), ["1 more photo needed", "0:00 of 2:00 minimum: add 2:00 more", "Photo 2 has a link that is too long", "Clip 1 needs timestamps"]);
  const padded = "  https://example.com/" + "y".repeat(FOOTAGE_LINK_MAX - 20) + "  ";
  assert.equal(footageLinkProblem(padded, "photo"), "", "spaces around a link do not count towards its length");
  const tooLong = submissionSchema.safeParse({ photos: [long, "https://example.com/p2.jpg"], clips: [{ url: "https://youtu.be/clip", title: "t", timestamps: "0:00 - 2:00", linkKind: "full", durationSeconds: 5400 }] });
  assert.deepEqual(tooLong.success ? [] : tooLong.error.issues.map(issue => issue.message), ["Each photo link is too long."], "one message for a link that is too long");
  for (const [value, ok] of [[portalPhoto, true], [long, false], ["example.com/p.jpg", false], [padded, true]] as const) assert.equal(submissionSchema.safeParse({ photos: [value, "https://example.com/p2.jpg"], clips: [{ url: "https://youtu.be/clip", title: "t", timestamps: "0:00 - 2:00", linkKind: "full", durationSeconds: 5400 }] }).success, ok, value.slice(0, 40));
});

test("clip hints with a file in: a link and an upload whose length could not be read are told different things", () => {
  const clip = (extra: Partial<PlayerVideo["clips"][number]>) => ({ url: "https://example.com/c.mp4", title: "", timestamps: "", durationSeconds: null, ...extra });
  const linked = on("files_missing", { clips: [clip({ linkKind: "full" })] });
  assert.ok(linked.includes("Say what the video is, such as the match and date.") && linked.includes(LINK_TIMES_NEEDED), "a link, asked for its start and end times (issue #367)");
  const uploaded = on("files_missing", { clips: [clip({ url: "/api/player/video/files/" + "b".repeat(32) + ".mp4" })] });
  assert.ok(uploaded.includes("We could not read this clip&#x27;s length, so add a title.") && uploaded.includes(LINK_TIMES_NEEDED), "an upload with no length counts its times, as a link does");
  assert.ok(!uploaded.includes("What is this link?"), "an upload is never called a link");
});

test("footageReadiness: counts, each clip that needs a title or timestamps, links that are not full, uploads", () => {
  const row = (extra: Record<string, unknown>) => ({ key: String(Math.random()), source: "upload", url: "", title: "", timestamps: "", durationSeconds: null, ...extra }) as never;
  const photos = [row({ url: "/api/files/footage/p1" }), row({ source: "link", url: "example.com/p2.jpg" })];
  const clips = [row({ url: PORTAL_CLIP, durationSeconds: 20 }), row({ url: PORTAL_CLIP, durationSeconds: 90 }), row({ upload: { name: "c3.mp4", progress: 40, problem: "", measured: true } })];
  assert.deepEqual(footageReadiness(photos, clips).map(item => [item.label, item.done]), [
    ["1 more photo needed", false], ["2 clips added", true], ["1:50 of 2:00 minimum: add 0:10 more", false], ["Photo 2 needs a full link", false], ["Clip 2 needs timestamps", false], ["Clip 3 needs a title", false], ["1 upload still going", false],
  ]);
});

test("a clip still uploading is checked from the length read off the file: Next cannot leave Clips without its timestamps (council round 5)", () => {
  const photo = (): Row => ({ key: "p" + Math.random(), source: "upload", url: "/api/files/footage/p", title: "", timestamps: "", durationSeconds: null });
  const going = (extra: Partial<Row>): Row => ({ key: "c" + Math.random(), source: "upload", url: "", title: "", timestamps: "", durationSeconds: null, upload: { id: 1, name: "c.mp4", progress: 30, problem: "", measured: true } as never, ...extra });
  const photos = [photo(), photo()];
  assert.equal(footagePartsReady(photos, [going({ durationSeconds: 20 })]).clips, true, "a short clip may finish uploading on a later part");
  assert.equal(footagePartsReady(photos, [going({ durationSeconds: 90 })]).clips, false, "a long one needs timestamps");
  assert.equal(footagePartsReady(photos, [going({ durationSeconds: 90, timestamps: "0:05 - 0:10 Goal" })]).clips, true);
  assert.equal(footagePartsReady(photos, [going({ upload: { id: 2, name: "c.mp4", progress: 0, problem: "Too large." } as never, title: "Goal" })]).clips, false, "a failed upload still holds the part");
  const reading = going({ title: "Goal", upload: { id: 3, name: "c.mp4", progress: 5, problem: "" } as never });
  assert.equal(footagePartsReady(photos, [reading]).clips, false, "while its length is read, a clip holds the part even with a title");
  assert.ok(!footageReadiness(photos, [reading]).some(item => /needs (a title|timestamps)/.test(item.label)), "but asks for nothing until its rule is known");
});

test("the kept draft: finished files, links, titles and details come back; a file still uploading or failed comes back as an empty box", () => {
  const row = (extra: Partial<Row>): Row => ({ key: "k" + Math.random(), source: "upload", url: "", title: "", timestamps: "", durationSeconds: null, ...extra });
  const draft = footageDraft(
    [row({ url: "/api/player/video/files/" + "a".repeat(32) + ".jpg", upload: { id: 3, name: "me.jpg", size: 2048, progress: 100, problem: "" } }), row({ upload: { id: 4, name: "late.jpg", progress: 30, problem: "" } })],
    [row({ source: "link", url: "https://youtu.be/abcdefghijk", title: "Hat-trick", linkKind: "single" }), row({ upload: { id: 5, name: "bad.mp4", progress: 0, problem: "Too large." }, title: "Kept title" })],
    "Alex, 9", "White shirt");
  const back = JSON.parse(JSON.stringify(draft));
  const photos = draftRows(back.photos), clips = draftRows(back.clips);
  assert.deepEqual(photos.map(item => [item.source, item.url !== "", item.upload?.name ?? null]), [["upload", true, "me.jpg"], ["empty", false, null]]);
  assert.deepEqual(clips.map(item => [item.source, item.url, item.title, item.linkKind]), [["link", "https://youtu.be/abcdefghijk", "Hat-trick", "single"], ["empty", "", "Kept title", null]]);
  assert.equal(back.labelSuggestion, "Alex, 9"); assert.equal(back.clipNote, "White shirt");
  assert.ok(!JSON.stringify(back).includes("late.jpg") && !JSON.stringify(back).includes("Too large"), "nothing of an unfinished upload is kept");
  assert.deepEqual(draftRows([{ source: "evil", url: "x" }, null, "x", { source: "link" }]), [], "anything that does not read as a row is ignored");
  assert.deepEqual(draftRows("nope"), []);
});

test("the footage draft is dropped on Sign out and when the sign-in form opens, so the next account never sees it", async () => {
  const { FOOTAGE_DRAFT_KEY, clearFootageDraft } = await import("../src/lib/footage-draft");
  const store = new Map([[FOOTAGE_DRAFT_KEY, "{}"], ["other", "x"]]);
  Object.assign(globalThis, { window: { sessionStorage: { removeItem: (key: string) => store.delete(key) } } });
  try { clearFootageDraft(); } finally { delete (globalThis as { window?: unknown }).window; }
  assert.deepEqual([...store.keys()], ["other"]);
  const source = (name: string) => readFileSync(new URL(`../src/components/${name}`, import.meta.url), "utf8");
  assert.match(source("portal-shell.tsx"), /async function signOut\(\) \{\s*clearFootageDraft\(\);/);
  assert.match(source("sign-out-card.tsx"), /async function signOut\(\) \{\s*setBusy\(true\);\s*clearFootageDraft\(\);/);
  assert.match(source("login-form.tsx"), /useEffect\(\(\) => clearFootageDraft\(\), \[\]\)/);
});

test("a kept footage draft is read only by the account that wrote it", async () => {
  const { readDraft } = await import("../src/components/player-video-board");
  const { FOOTAGE_DRAFT_KEY } = await import("../src/lib/footage-draft");
  const store = new Map([[FOOTAGE_DRAFT_KEY, JSON.stringify({ photos: [], clips: [], onScreenLabel: "A", clipNote: "", owner: "a@example.test" })]]);
  Object.assign(globalThis, { window: { sessionStorage: { getItem: (key: string) => store.get(key) ?? null } } });
  try {
    assert.equal(readDraft("a@example.test")?.onScreenLabel, "A");
    assert.equal(readDraft("b@example.test"), null, "another account never sees it");
    assert.equal(readDraft(""), null, "outside the shell nothing is read");
    store.set(FOOTAGE_DRAFT_KEY, JSON.stringify({ photos: [], clips: [], onScreenLabel: "old" }));
    assert.equal(readDraft("a@example.test"), null, "a draft with no owner is not read");
  } finally { delete (globalThis as { window?: unknown }).window; }
});

/* Issue #138: the "Revision requests" list in `PlayerVideoDetail` (Home step and board modal); long notes use Show more. The browser check is e2e/99-revision-requests.spec.ts. */
const REVISIONS: PlayerRevision[] = [
  { number: 1, requestedAt: "2026-11-17T23:30:00.000Z", note: "Trim the intro.\n<script>alert(1)</script> & <b>keep</b>", clips: [], state: "returned" },
  { number: 2, requestedAt: "2026-11-18T08:00:00.000Z", note: "Add my late goal", clips: [{ title: "", url: "https://example.com/r2-a.mp4" }, { title: "Header from the corner", url: "https://example.com/r2-b.mp4" }], state: "with_editor" },
];
const history = (revisions: PlayerRevision[]) => renderToStaticMarkup(createElement(RevisionHistory, { revisions }));
const triggers = (markup: string) => [...markup.matchAll(/<h4 class="video-revisions__title">([^<]+)<\/h4><time class="video-revisions__date"[^>]*>([^<]+)<\/time>/g)].map(match => [match[1], match[2]]);

test("issue #138: no request, no Revision requests section, on the Home step and in the modal body", () => {
  for (const status of ["player_review", "editing", "done"] as const) {
    const markup = on(status);
    assert.ok(!markup.includes("video-revisions"), status);
  }
  assert.ok(!renderToStaticMarkup(createElement(PlayerVideoStepView, { card: videoCard("player_review"), onChanged: () => undefined })).includes("video-revisions"));
});

test("issue #138: two requests are two list items, oldest first, Revision N of 3 with the UTC calendar date, every note shown (no accordion), above the What should change form", () => {
  const markup = on("player_review", { revisionsLeft: 1, revisions: REVISIONS });
  assert.deepEqual(triggers(markup), [["Revision 1 of 3", "17/11/2026"], ["Revision 2 of 3", "18/11/2026"]]);
  assert.ok(!markup.includes("ds-accordion") && !markup.includes("aria-expanded"), "a plain list, nothing to open");
  assert.ok(markup.includes("Trim the intro") && markup.includes("Open clip"), "every note and clip is shown");
  assert.equal(markup.match(/class="ds-show-more video-revisions__more"/g)?.length, 2, "each item's body (note, clips, status) is wrapped in Show more");
  assert.match(markup, /<h3[^>]*class="video-section__title">Revision requests<\/h3>/);
  assert.ok(markup.indexOf("video-revisions") < markup.indexOf("What should change"), "the section sits above the form");
  assert.ok(markup.includes("2 of 3 used") && markup.includes("1 of 3 revision requests left"), "the count line and the form stay");
  assert.equal(renderToStaticMarkup(createElement(PlayerVideoStepView, { card: videoCard("player_review", { revisions: REVISIONS }), onChanged: () => undefined })).match(/class="video-revisions__item"/g)?.length, 2, "the Home step shows it too");
});

test("issue #138: an item shows its note as escaped plain text with line breaks, its clips (title or Clip N, Open clip) and its status; no clip list without clips", () => {
  const one = history([REVISIONS[0]]), two = history([REVISIONS[1]]);
  assert.ok(one.includes('<p class="video-revisions__note">Trim the intro.\n&lt;script&gt;alert(1)&lt;/script&gt; &amp; &lt;b&gt;keep&lt;/b&gt;</p>'), "escaped, the line break kept for white-space: pre-wrap");
  assert.ok(!one.includes("<script>") && !one.includes("<b>keep"));
  assert.ok(!one.includes("video-revisions__clips") && !one.includes("Open clip"), "request 1 added no clips");
  assert.ok(one.includes("Sent back to you") && !one.includes("Add my late goal"));
  assert.ok(!two.includes("Trim the intro"), "the clips of request 2 are only under request 2");
  assert.deepEqual([...two.matchAll(/class="video-revisions__clip-title">([^<]+)<\/span><a class="player-link" href="([^"]+)" target="_blank" rel="noopener noreferrer" aria-label="Open clip: ([^"]+)">Open clip/g)].map(match => [match[1], match[2], match[3]]),
    [["Clip 1", "https://example.com/r2-a.mp4", "Clip 1"], ["Header from the corner", "https://example.com/r2-b.mp4", "Header from the corner"]]);
  assert.ok(two.includes("With the editor"));
  assert.ok(history([{ ...REVISIONS[1], state: "approved" }]).includes("Approved"));
});

test("issue #138: 3 used and back in Player review: all 3 listed, no form, Approve available; request 3 just sent: all 3, the last With the editor, no Approve", () => {
  const three: PlayerRevision[] = [...REVISIONS.map(revision => ({ ...revision, state: "returned" as const })), { number: 3, requestedAt: "2026-11-19T09:00:00.000Z", note: "Last one", clips: [], state: "returned" }];
  const review = on("player_review", { revisionsLeft: 0, revisions: three });
  assert.deepEqual(triggers(review).map(([title]) => title), ["Revision 1 of 3", "Revision 2 of 3", "Revision 3 of 3"]);
  assert.ok(!review.includes("What should change") && review.includes("Approve video"));
  const sent = on("revision", { revisionsLeft: 0, revisions: three.map(revision => (revision.number === 3 ? { ...revision, state: "with_editor" as const } : revision)) });
  assert.equal(triggers(sent).length, 3);
  assert.ok(!sent.includes("Approve video") && !sent.includes("What should change"));
  assert.ok(renderToStaticMarkup(createElement(RevisionHistory, { revisions: [{ ...three[2], state: "with_editor" }] })).includes("With the editor"));
});

test("issue #138: the section carries only what the player sent: no staff words, editor, CapCut or final link", () => {
  const markup = history(REVISIONS);
  for (const hidden of ["capcut", "final", "editor@", "Admin"]) assert.ok(!markup.toLowerCase().includes(hidden.toLowerCase()), hidden);
});

test("issue #365: a new footage form takes the CV photo as photo 1 only while every photo row is empty; it counts toward the 2-photo minimum", () => {
  const empty = draftRows([{ source: "empty", url: "" }, { source: "empty", url: "" }]);
  const url = "/api/player/video/files/0123456789abcdef0123456789abcdef.png";
  const seeded = withCvPhoto(empty, { url });
  assert.equal(seeded.length, 2);
  assert.deepEqual([seeded[0].source, seeded[0].url, seeded[0].upload?.name, seeded[1].source], ["upload", url, CV_PHOTO_NAME, "empty"]);
  assert.deepEqual(footageReadiness(seeded, []).find(item => item.id === "photos")?.label, "1 more photo needed", "it counts as one of the two");
  const picked = draftRows([{ source: "link", url: "https://example.com/p.jpg" }, { source: "empty", url: "" }]);
  assert.deepEqual(withCvPhoto(picked, { url }).map(row => row.url), ["https://example.com/p.jpg", ""], "a photo the player already picked is never replaced");
});

test("issue #820: over 10 clips each is one line with Edit, and the review is one card; up to 10 every row and card stays as it was", () => {
  const clips = (count: number, extra: Partial<PlayerVideo["clips"][number]> = {}) => Array.from({ length: count }, (_, index) => ({ url: `/api/player/video/files/${index.toString(16).padStart(32, "0")}.mp4`, title: index ? "" : "Header goal", timestamps: "", durationSeconds: 10, ...extra }));
  const form = (html: string) => { const [, , part = "", , review = ""] = html.split('<section class="footage-wizard__part"'); return { part, review }; };
  const long = form(on("files_missing", { clips: clips(80) }));
  assert.equal(long.part.match(/ds-footage-row--summary/g)?.length, 80);
  assert.equal(long.part.match(/type="file"/g), null, "no open box and no preview to load");
  assert.ok(long.part.includes("80 added · up to 80") && !long.part.includes("Add another clip"));
  assert.match(long.part, />Clip 1<\/h4><p class="ds-footage-row__name" title="Header goal">Header goal<\/p><p class="ds-footage-row__note">0:10 · Uploaded</);
  assert.ok(long.part.includes('aria-label="Edit clip 80"') && long.part.includes('aria-label="Remove clip 80"'));
  assert.ok(long.review.includes("<h3>80 clips</h3>") && long.review.includes("<dt>Clip 80</dt>") && !long.review.includes('aria-label="Edit clip 1"'));
  const short = form(on("files_missing", { clips: clips(10, { durationSeconds: 20 }) }));
  assert.equal(short.part.match(/type="file"/g)?.length, 10);
  assert.ok(!short.part.includes("ds-footage-row--summary") && short.review.includes('aria-label="Edit clip 10"'));
});

test("issue #820: a clip's line says what it is and how it stands; an empty box, an empty link and a failed upload have none, so they stay open", () => {
  const row = (extra: Partial<Row>): Row => ({ key: "k", source: "upload", url: "", title: "", timestamps: "", durationSeconds: null, ...extra });
  const going = (progress: number, problem = "") => ({ id: 1, name: "a.mp4", progress, problem, measured: true });
  assert.deepEqual(clipSummary(row({ durationSeconds: 9, upload: going(0) }), 0), { name: "a.mp4", note: "0:09 · Waiting to upload", state: "uploading" });
  assert.deepEqual(clipSummary(row({ durationSeconds: 9, upload: going(45), title: "Goal" }), 0), { name: "Goal", note: "0:09 · Uploading 45%", state: "uploading" });
  assert.deepEqual(clipSummary(row({ durationSeconds: 75, upload: going(45) }), 0), { name: "a.mp4", note: "1:15 · Add timestamps for this clip.", state: "needed" });
  assert.deepEqual(clipSummary(row({ source: "link", url: "https://youtu.be/abc", title: "Goal", linkKind: "full", timestamps: "0:05 - 0:10" }), 0), { name: "Goal", note: "Full video · Link added", state: "done" });
  for (const open of [row({ source: "empty" }), row({ source: "link" }), row({ upload: going(0, "Too many uploads.") })]) assert.equal(clipSummary(open, 0), null);
});

test("issue #820: what a pick of several files left out is said in words, with the limit", () => {
  assert.equal(leftOutMessage("clip", [], 0, 80), "");
  assert.equal(leftOutMessage("clip", [], 1, 80), "You can have at most 80 clips. 1 file was not added.");
  assert.equal(leftOutMessage("clip", ["a.txt", "b.avi", "c.txt", "d.txt", "e.txt"], 2, 80), "Not added: a.txt, b.avi, c.txt and 2 more. Each file must be MP4, MOV or WebM, up to 100 MB. You can have at most 80 clips. 2 files were not added.");
});

test("issue #820: staff and the editor see a clip with no title by its number", () => {
  const clips = [{ url: `/api/player/video/files/${"a".repeat(32)}.mp4`, title: "Goal", timestamps: "", durationSeconds: 10 }, { url: `/api/player/video/files/${"b".repeat(32)}.mp4`, title: "", timestamps: "", durationSeconds: 10 }];
  const admin = renderToStaticMarkup(createElement(VideoDetail, { view: { kind: "admin", video: { ...adminVideo, clips }, editors: [] }, onDone: () => undefined }));
  assert.ok(admin.includes('aria-label="Clip 1: Goal"') && admin.includes('aria-label="Clip 2"') && admin.includes('<span class="ds-media__title" title="Clip 2">Clip 2</span>'));
  const editor = (clipNames: string[]) => renderToStaticMarkup(createElement(ConfirmProvider, null, createElement(EditorTaskView, { video: { ...adminVideo, status: "editing", photoNames: [], clips, clipNames } as EditorVideo, onDone: () => undefined })));
  const named = editor(["IMG_1.mp4", "IMG_2.mp4"]);
  assert.ok(named.includes('title="IMG_2.mp4">IMG_2.mp4</span><p class="video-clip__timestamps">Clip 2</p>') && named.includes('title="IMG_1.mp4">IMG_1.mp4</span><p class="video-clip__timestamps">Goal</p>'));
  assert.ok(editor(["", ""]).includes('title="Clip 2">Clip 2</span></div>'), "no file name either: the number, once");
});
