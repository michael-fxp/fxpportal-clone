import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PlayerVideoCardView } from "../src/components/player-video-card";
import { VideoAdminBoardView, VideoEditorBoardView } from "../src/components/video-boards";
import { VideoDetail } from "../src/components/video-card-modal";
import type { AdminVideo, EditorVideo, PlayerVideo, PlayerVideoCardData } from "../src/lib/video";

// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

const video = (status: PlayerVideo["status"], extra: Partial<PlayerVideo> = {}): PlayerVideo => ({
  status, onScreenLabel: "Header goal", clipNote: "Jersey 9", missingFilesNote: null, revisionsLeft: 3, photos: ["https://example.com/p1.jpg", "https://example.com/p2.jpg"], clips: ["https://example.com/c1.mp4"], finalUrl: "", ...extra,
});
const html = (card: PlayerVideoCardData) => renderToStaticMarkup(createElement(PlayerVideoCardView, { card, onChanged: () => undefined }));
const on = (status: PlayerVideo["status"], extra: Partial<PlayerVideo> = {}, support?: string) => html({ state: "video", cvUrl: "", video: video(status, extra), support });

test("the form: photo and clip fields, the clip note and label, and no CV gate; a CV link shows when there is one", () => {
  const empty = html({ state: "form", cvUrl: "" });
  for (const label of ["Photo link 1", "Photo link 2", "Photo link 3", "Clip link 1", "Clip note", "On-screen label", "Send for review", "Add another clip"]) assert.ok(empty.includes(label), label);
  assert.ok(empty.includes("No CV on file yet"));
  assert.ok(!empty.includes("disabled"), "nothing is held back without a CV");
  const withCv = html({ state: "form", cvUrl: "https://example.com/cv.pdf" });
  assert.ok(withCv.includes("https://example.com/cv.pdf") && !withCv.includes("No CV on file"));
});

test("a GHL video link shows as complete, with no form (decision 5)", () => {
  const complete = html({ state: "complete", cvUrl: "", videoUrl: "https://example.com/old.mp4" });
  assert.ok(complete.includes("Your highlight video is complete") && complete.includes("https://example.com/old.mp4"));
  assert.ok(!complete.includes("Send for review"));
});

test("files missing: the admin's note, and the form filled with the links sent", () => {
  const card = on("files_missing", { missingFilesNote: "Second photo is blurred" });
  assert.ok(card.includes("Second photo is blurred") && card.includes("Files missing"));
  assert.ok(card.includes('value="https://example.com/p2.jpg"') && card.includes("Send for review"));
});

test("every status past the form reads in the player's words and offers nothing to do until Player Review", () => {
  for (const [status, label] of [["admin_review", "In review"], ["ready_for_editing", "Editing"], ["editing", "Editing"], ["final_review", "Editing"], ["revision", "Editing your changes"]] as const) {
    const card = on(status);
    assert.ok(card.includes(label), label);
    assert.ok(!card.includes("<button") && !card.includes("<input"), `${status} has no action`);
    assert.ok(!card.includes("Final check") && !card.includes("Ready for editing"), "no staff step names");
  }
});

test("Player Review: approve and revise with how many are left, the note field under its label", () => {
  const card = on("player_review", { finalUrl: "https://example.com/final.mp4", revisionsLeft: 2 });
  for (const text of ["Approve video", "Request a revision", "2 of 3 revision requests left", "https://example.com/final.mp4", "1 of 3 used", "approve it or ask for changes"]) assert.ok(card.includes(text), text);
});

test("after the third request: approve or contact an admin, and no revision form (decision 7)", () => {
  const withSupport = on("player_review", { finalUrl: "https://example.com/final.mp4", revisionsLeft: 0 }, "help@example.test");
  assert.ok(withSupport.includes("Approve video"));
  assert.ok(!withSupport.includes("Request a revision") && !withSupport.includes("<textarea"));
  assert.ok(withSupport.includes("contact an admin at help@example.test"));
  assert.ok(withSupport.includes("Watch your video, then approve it.") && !withSupport.includes("ask for changes"), "the lead line offers no changes");
  assert.ok(on("player_review", { revisionsLeft: 0 }).includes("using the details in your Welcome guide"), "without a support contact");
});

test("done: the final link, and no actions", () => {
  const card = on("done", { finalUrl: "https://example.com/final.mp4" });
  assert.ok(card.includes("Done") && card.includes("https://example.com/final.mp4"));
  assert.ok(!card.includes("<button") && !card.includes("Approve video"));
});

const adminVideo: AdminVideo = {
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
