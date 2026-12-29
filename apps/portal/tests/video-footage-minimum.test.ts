import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FOOTAGE_MIN_SECONDS, clipSeconds, cvLabel, footageSeconds, footageTotalText, minutesSeconds, submissionSchema, timestampSeconds } from "../src/lib/video";
import type { AdminVideo, PlayerVideo } from "../src/lib/video";
import { FootageTotal, LINK_TIMES_NEEDED, LabelField, PlayerVideoDetail, PlayerVideoStepView, footageTotal, linkTimesHelp } from "../src/components/player-video-board";
import type { Row } from "../src/components/player-video-board";
import { VideoDetail } from "../src/components/video-card-modal";
import { videoLabel } from "../src/server/videos";

// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

/** Issue #367 (R2 §7): the 2-minute footage minimum and the on-screen label from the CV, as pure rules and as markup. */

test("timestampSeconds: ranges in any text are added up; overlaps count once; text with no range is 0:00", () => {
  assert.equal(timestampSeconds("0:10-0:40, 1:05-1:30"), 55, "the spec's example is 0:55");
  assert.equal(timestampSeconds("0:05 - 0:10 Good dribbling, 0:15 - 0:20 Strong finish"), 10);
  assert.equal(timestampSeconds("0:10 – 0:20\n0:30 to 0:45"), 25, "an en dash and 'to' are read too");
  assert.equal(timestampSeconds("1:00:00 - 1:02:00"), 120, "h:mm:ss");
  assert.equal(timestampSeconds("0:10-0:40, 0:30-0:50"), 40, "overlaps count once");
  assert.equal(timestampSeconds("0:40-0:10"), 0, "a range that ends first counts 0");
  assert.equal(timestampSeconds("0:75-1:00"), 0, "not a time");
  for (const none of ["", "goal at 0:15", "the whole first half", "15-20"]) assert.equal(timestampSeconds(none), 0, none);
});

test("clipSeconds and footageSeconds: an upload counts its full length, a full video (or an upload of unknown length) its ranges", () => {
  assert.equal(clipSeconds({ url: "", durationSeconds: 75.9, timestamps: "0:05 - 0:10", linkKind: null }), 75, "an upload's own length, whole seconds");
  assert.equal(clipSeconds({ url: "", durationSeconds: null, timestamps: "0:00 - 0:45", linkKind: null }), 45);
  assert.equal(clipSeconds({ url: "https://youtu.be/abc", durationSeconds: 60, timestamps: "0:00 - 0:45", linkKind: "full" }), 45);
  const linked = (id: string, durationSeconds: number) => ({ url: `https://youtu.be/${id}`, durationSeconds, timestamps: "", linkKind: "single" as const });
  assert.equal(footageSeconds([linked("a", 59.7), linked("b", 60.4)]), 120.1, "part seconds of links add up (#877)");
  assert.equal(footageSeconds([linked("a", 119.9996)]), 119.9996, "never rounded up to the minimum");
  assert.equal(footageSeconds([linked("a", 39.9), linked("b", 40.05), linked("c", 40.05)]), 120, "exactly 2:00, whatever binary fractions make of it");
  assert.equal(footageSeconds([{ url: "", durationSeconds: 90, timestamps: "", linkKind: null }, { url: "https://youtu.be/abc", durationSeconds: 60, timestamps: "0:00 - 0:29", linkKind: "full" }]), 119);
  assert.equal(FOOTAGE_MIN_SECONDS, 120);
  assert.deepEqual([minutesSeconds(84), minutesSeconds(120), minutesSeconds(5), footageTotalText(84)], ["1:24", "2:00", "0:05", "1:24 of 2:00 minimum"]);
});

test("submissionSchema: 1:59 is refused and 2:00 accepted, for uploads, for links and for a mix", () => {
  const photos = ["https://example.com/p1.jpg", "https://example.com/p2.jpg"], file = (n: string) => `/api/player/video/files/${n.repeat(32)}.mp4`;
  const upload = (n: string, durationSeconds: number) => ({ url: file(n), title: "Match", timestamps: "0:05 - 0:10", durationSeconds });
  const link = (timestamps: string) => ({ url: "https://youtu.be/abc", title: "Match", timestamps, linkKind: "full", durationSeconds: 5400 });
  const cases: [string, unknown[], boolean][] = [
    ["uploads 1:59", [upload("a", 60), upload("b", 59)], false], ["uploads 2:00", [upload("a", 60), upload("b", 60)], true],
    ["links 1:59", [link("0:00 - 1:59")], false], ["links 2:00", [link("0:00 - 1:00, 1:30 - 2:30")], true],
    ["mix 1:59", [upload("a", 90), link("0:00 - 0:29")], false], ["mix 2:00", [upload("a", 90), link("0:00 - 0:30")], true],
    ["a full video with no time range it can read is 0:00", [upload("a", 119), link("the first half")], false],
  ];
  for (const [name, clips, ok] of cases) {
    const parsed = submissionSchema.safeParse({ photos, clips });
    assert.equal(parsed.success, ok, name);
    if (!ok && !parsed.success) assert.match(parsed.error.issues[0].message, /^Your clips add up to 1:59\. Send at least 2:00/, name);
  }
});

test("cvLabel: name · primary position · year of birth from the CV; a missing part is left out, never blank dots", () => {
  assert.equal(cvLabel({ name: "Alex Cruz", position: "ST, RW", dob: "2007-04-12" }), "Alex Cruz · ST · 2007");
  assert.equal(cvLabel({ name: "Alex Cruz", position: "CM, ST", dob: "2007-04-12" }), "Alex Cruz · CM · 2007", "the label changes with the primary position");
  assert.equal(cvLabel({ name: "Alex Cruz", position: "striker", dob: "2007-04-12" }), "Alex Cruz · ST · 2007", "a position name reads as its code");
  assert.equal(cvLabel({ name: "Alex Cruz", position: "", dob: "" }), "Alex Cruz");
  assert.equal(cvLabel({ name: "", position: "GK", dob: "2005-01-01" }), "GK · 2005");
  assert.equal(cvLabel({}), "");
});

test("videoLabel: an approved suggestion wins; a #367 video follows the CV until done; an older video keeps its free text", () => {
  const base = { status: "admin_review" as const, player_name: "Alex", on_screen_label: "Alex Cruz · ST · 2007", label_from_cv: 1, label_suggestion: null, label_state: null, cv_name: "Alex Cruz", cv_position: "CB", cv_dob: "2007-04-12" };
  assert.equal(videoLabel(base), "Alex Cruz · CB · 2007");
  assert.equal(videoLabel({ ...base, label_suggestion: "Alex the Rock", label_state: "approved" }), "Alex the Rock");
  assert.equal(videoLabel({ ...base, label_suggestion: "Alex the Rock", label_state: "declined" }), "Alex Cruz · CB · 2007");
  assert.equal(videoLabel({ ...base, label_suggestion: "Alex the Rock", label_state: "suggested" }), "Alex Cruz · CB · 2007", "a suggestion waiting changes nothing");
  assert.equal(videoLabel({ ...base, status: "done" }), "Alex Cruz · ST · 2007", "a finished video keeps the label it was made with");
  assert.equal(videoLabel({ ...base, cv_name: null, cv_position: null, cv_dob: null }), "Alex", "no CV answers: the player's name");
  assert.equal(videoLabel({ ...base, player_name: "", cv_name: null, cv_position: null, cv_dob: null }), "Alex Cruz · ST · 2007", "nothing at all: the label stored at send");
  assert.equal(videoLabel({ ...base, label_from_cv: null, on_screen_label: "Header goal" }), "Header goal", "sent before #367: kept unchanged");
});

test("the form: the running total under the clips and on the review, Send off under 2:00, the CV label read only with Suggest a change", () => {
  const body = renderToStaticMarkup(createElement(PlayerVideoStepView, { card: { state: "form", cvUrl: "", label: "Alex Cruz · ST · 2007" }, onChanged: () => undefined }));
  assert.equal(body.match(/Footage total: <strong>0:00 of 2:00 minimum<\/strong>/g)?.length, 2, "under the clips and on the review");
  assert.match(body, /<input[^>]*readOnly=""[^>]*value="Alex Cruz · ST · 2007"|<input[^>]*value="Alex Cruz · ST · 2007"[^>]*readOnly=""/, "the label is read only");
  assert.ok(body.includes("Suggest a change") && !body.includes("Suggested label"), "the suggestion field opens on request");
  // Footage sent before (files missing) opens on the review: Send is off at 1:59 and on at 2:00.
  const sent = (seconds: number): PlayerVideo => ({ status: "files_missing", onScreenLabel: "", clipNote: "", missingFilesNote: "Add more", revisionsLeft: 3, photos: ["https://example.com/p1.jpg", "https://example.com/p2.jpg"], clips: [{ url: `/api/player/video/files/${"a".repeat(32)}.mp4`, title: "Match", timestamps: "0:05 - 0:10", durationSeconds: seconds, linkKind: null }], finalUrl: "", revisions: [] });
  const sendButton = (seconds: number) => /<button[^>]*>Send for review<\/button>/.exec(renderToStaticMarkup(createElement(PlayerVideoDetail, { card: { state: "video", cvUrl: "", video: sent(seconds), label: "Alex" }, onDone: () => undefined })))?.[0] ?? "";
  assert.match(sendButton(119), /disabled=""/, "1:59: Send is off");
  assert.ok(sendButton(120) && !sendButton(120).includes('disabled=""'), "2:00: Send is on");
  const total = renderToStaticMarkup(createElement(FootageTotal, { seconds: 84 }));
  assert.ok(total.includes("1:24 of 2:00 minimum") && total.includes("footage-total--short") && total.includes('aria-live="polite"'));
  assert.ok(!renderToStaticMarkup(createElement(FootageTotal, { seconds: 120 })).includes("footage-total--short"));
  const open = renderToStaticMarkup(createElement(LabelField, { label: "Alex Cruz · ST · 2007", suggestion: "Alex the Rock", suggesting: true, onSuggest: () => undefined, onChange: () => undefined, onCancel: () => undefined }));
  assert.ok(open.includes("Suggested label") && open.includes('maxLength="120"') && open.includes("Remove suggestion"));
});

test("footageTotal: files in or measured while uploading, and good links by their times; a link with no times asks for them", () => {
  const row = (extra: Partial<Row>): Row => ({ key: "k" + Math.random(), source: "upload", url: "/api/player/video/files/" + "a".repeat(32) + ".mp4", title: "", timestamps: "", durationSeconds: null, linkKind: null, ...extra });
  assert.equal(footageTotal([row({ durationSeconds: 70 }), row({ source: "link", url: "https://youtu.be/abc", timestamps: "0:00 - 0:30", linkKind: "full", length: { state: "read", seconds: 60 } }), row({ source: "link", url: "not a link", timestamps: "0:00 - 5:00" })]), 100, "a bad link counts nothing");
  assert.equal(footageTotal([row({ url: "", durationSeconds: 50, upload: { id: 1, name: "c.mp4", progress: 20, problem: "", measured: true } })]), 50, "measured while it uploads");
  assert.equal(footageTotal([row({ url: "", durationSeconds: null, upload: { id: 2, name: "c.mp4", progress: 20, problem: "" } })]), 0, "still being measured");
  assert.equal(linkTimesHelp(""), LINK_TIMES_NEEDED);
  assert.equal(linkTimesHelp("0:10-0:40, 1:05-1:30"), "Counts 0:55 toward the 2:00 minimum.");
});

test("a sent video: the player sees the label and the suggestion's state; the admin sees Approve label and Decline while it waits, then who decided", () => {
  const video: PlayerVideo = { status: "admin_review", onScreenLabel: "Alex Cruz · ST · 2007", labelSuggestion: { text: "Alex the Rock", state: "suggested" }, clipNote: "", missingFilesNote: null, revisionsLeft: 3, photos: [], clips: [], finalUrl: "", revisions: [] };
  const player = renderToStaticMarkup(createElement(PlayerVideoDetail, { card: { state: "video", cvUrl: "", video }, onDone: () => undefined }));
  assert.ok(player.includes("Alex Cruz · ST · 2007") && player.includes("Alex the Rock") && player.includes("Waiting for approval"));
  const admin: AdminVideo = { id: "v1", assignedEditorId: null, contactId: "c1", playerName: "Alex", status: "admin_review", editorName: null, assignedAt: null, cvUrl: "", onScreenLabel: "Alex Cruz · ST · 2007", clipNote: "", missingFilesNote: null, revisionCount: 0, latestNote: null, photos: [], clips: [], finalUrl: "", capcutUrl: "", labelSuggestion: { text: "Alex the Rock", state: "suggested", decidedBy: null, decidedAt: null } };
  const waiting = renderToStaticMarkup(createElement(VideoDetail, { view: { kind: "admin", video: admin, editors: [] }, onDone: () => undefined }));
  assert.ok(waiting.includes("Suggested label") && waiting.includes("Approve label") && waiting.includes(">Decline<") && waiting.includes("Waiting for approval"));
  const decided = renderToStaticMarkup(createElement(VideoDetail, { view: { kind: "admin", video: { ...admin, onScreenLabel: "Alex the Rock", labelSuggestion: { text: "Alex the Rock", state: "approved", decidedBy: "Sam Admin", decidedAt: "2026-12-03T10:00:00.000Z" } }, editors: [] }, onDone: () => undefined }));
  assert.ok(decided.includes("Approved by Sam Admin") && !decided.includes("Approve label"));
  const none = renderToStaticMarkup(createElement(VideoDetail, { view: { kind: "admin", video: { ...admin, labelSuggestion: null }, editors: [] }, onDone: () => undefined }));
  assert.ok(!none.includes("Suggested label"), "no row without a suggestion");
});
