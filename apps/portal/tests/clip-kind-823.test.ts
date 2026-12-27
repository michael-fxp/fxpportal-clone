import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ConfirmProvider } from "@fxp/design-system";
import { clipNeeds, clipProblem, decisionSchema, footageClipSchema, submissionSchema } from "../src/lib/video";
import type { AdminVideo, PlayerVideo, VideoClip } from "../src/lib/video";
import { FootageTotal, LINK_KIND_QUESTION, PlayerVideoDetail, draftRows, footageDraft, footageReadiness, footageTotal } from "../src/components/player-video-board";
import type { Row } from "../src/components/player-video-board";
import { EditorTaskView, VideoDetail } from "../src/components/video-card-modal";
import { extraClipsSchema } from "../src/server/market";

// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

/* Issue #823: the player says what each clip link is. A single clip needs nothing more and counts 10 seconds; a full video needs timestamps. Files keep their own rule. */
const FILE = `/api/player/video/files/${"a".repeat(32)}.mp4`, LINK = "https://youtu.be/abc", PHOTOS = ["https://example.com/p1.jpg", "https://example.com/p2.jpg"];
const clip = (extra: Partial<VideoClip> = {}): VideoClip => ({ url: LINK, title: "", timestamps: "", durationSeconds: null, linkKind: null, ...extra });
const row = (extra: Partial<Row> = {}): Row => ({ key: "k" + Math.random(), source: "link", url: LINK, title: "", timestamps: "", durationSeconds: null, linkKind: null, ...extra });

test("clipNeeds: a link needs its kind, a full video its timestamps and title, a single clip nothing; a file keeps its own rule", () => {
  assert.deepEqual(clipNeeds(clip({ title: "Goal", timestamps: "0:00 - 2:00" })), ["kind"]);
  assert.deepEqual(clipNeeds(clip({ linkKind: "single" })), []);
  assert.deepEqual(clipNeeds(clip({ linkKind: "full" })), ["timestamps", "title"]);
  assert.deepEqual(clipNeeds(clip({ linkKind: "full", title: "Match", timestamps: "0:05 - 0:10" })), []);
  for (const [seconds, needs] of [[59, []], [60, ["timestamps"]], [null, ["title"]]] as const) assert.deepEqual(clipNeeds(clip({ url: FILE, durationSeconds: seconds })), needs, `a file of ${seconds} s`);
  assert.match(clipProblem(clip({ linkKind: "full", title: "Match" }), 2), /^Clip 2 is a full video: add timestamps, such as/);
  assert.match(clipProblem(clip({ url: FILE, durationSeconds: 60 }), 1), /^Clip 1 is 1 minute or longer: add timestamps/);
});

test("the schema: a single clip never keeps timestamps, and a file never takes a kind", () => {
  assert.deepEqual(footageClipSchema.parse({ url: LINK, linkKind: "single", timestamps: "0:00 - 5:00" }), clip({ linkKind: "single" }));
  assert.deepEqual(footageClipSchema.parse({ url: FILE, linkKind: "single", timestamps: "0:05 - 0:10", durationSeconds: 90 }), clip({ url: FILE, timestamps: "0:05 - 0:10", durationSeconds: 90 }));
});

test("the same rule for a send, a revision request and extra clips; twelve single clips make 2:00 and eleven do not", () => {
  const schemas = {
    send: (clips: unknown[]) => submissionSchema.safeParse({ photos: PHOTOS, clips }), revision: (clips: unknown[]) => decisionSchema.safeParse({ decision: "revise", note: "More", clips }),
    extra: (clips: unknown[]) => extraClipsSchema.safeParse({ clips }),
  };
  for (const [name, parse] of Object.entries(schemas)) {
    const problem = (item: unknown) => { const parsed = parse([item]); return parsed.success ? "" : parsed.error.issues[0].message; };
    assert.match(problem({ url: LINK, title: "Goal" }), /^Clip 1: say if this link is a single clip or a full video/, name);
    assert.match(problem({ url: LINK, title: "Match", linkKind: "full" }), /^Clip 1 is a full video: add timestamps/, name);
    assert.doesNotMatch(problem({ url: LINK, linkKind: "single" }), /^Clip 1/, name);
  }
  const singles = (count: number) => Array.from({ length: count }, () => ({ url: LINK, linkKind: "single" }));
  assert.equal(schemas.send(singles(12)).success, true);
  const short = schemas.send(singles(11));
  assert.match(short.success ? "" : short.error.issues[0].message, /^Your clips add up to about 1:50\. Send at least 2:00/);
});

test("the total: single clips count 10 seconds each, and only a total with one in it is called an estimate", () => {
  const twelve = Array.from({ length: 12 }, () => row({ linkKind: "single" }));
  assert.equal(footageTotal(twelve), 120);
  assert.equal(footageTotal([row({ linkKind: "single", timestamps: "0:00 - 5:00" })]), 10, "times typed before Single clip was chosen do not count");
  assert.deepEqual(footageReadiness([], twelve, 0).map(item => [item.label, item.done]), [["12 clips added", true], ["About 2:00 of footage", true]]);
  assert.ok(footageReadiness([], [row()], 0).some(item => item.label === "Clip 1: choose single clip or full video" && !item.done));
  const total = (estimated: boolean) => renderToStaticMarkup(createElement(FootageTotal, { seconds: 120, estimated }));
  assert.ok(total(true).includes("(estimate)") && total(true).includes("This total is an estimate: each single-clip link counts as 10 seconds."));
  assert.ok(!total(false).includes("estimate"));
});

test("the form asks each link what it is, and shows only the fields that kind has", () => {
  const form = (sent: VideoClip) => {
    const video: PlayerVideo = { status: "files_missing", onScreenLabel: "", clipNote: "", missingFilesNote: "Add more", revisionsLeft: 3, photos: PHOTOS, clips: [sent], finalUrl: "", revisions: [] };
    const html = renderToStaticMarkup(createElement(PlayerVideoDetail, { card: { state: "video", cvUrl: "", video }, onDone: () => undefined }));
    const parts = html.split('<section class="footage-wizard__part"').slice(1);
    return { clips: parts[1], onClips: !parts[1].startsWith(' hidden=""') };
  };
  const old = form(clip({ title: "Goal", timestamps: "0:00 - 2:00" }));
  assert.ok(old.onClips && old.clips.includes(LINK_KIND_QUESTION) && !old.clips.includes(">Timestamps"), "a link sent before opens on Clips and is asked");
  const single = form(clip({ linkKind: "single" })).clips;
  assert.ok(single.includes("Title (optional)") && !single.includes(">Timestamps"), "a single clip is never asked for timestamps");
  const full = form(clip({ linkKind: "full" })).clips;
  assert.ok(full.includes("Title *") && full.includes("Timestamps *"));
  const file = form(clip({ url: FILE, durationSeconds: 90 })).clips;
  assert.ok(!file.includes(LINK_KIND_QUESTION) && file.includes("Timestamps *"), "a long file is asked for timestamps, as before");
});

test("a kept draft keeps the kind; a draft from before has none", () => {
  const kept = JSON.parse(JSON.stringify(footageDraft([], [row({ linkKind: "full" })], "", ""))) as { clips: Record<string, unknown>[] };
  assert.equal(draftRows(kept.clips)[0].linkKind, "full");
  delete kept.clips[0].linkKind;
  assert.equal(draftRows(kept.clips)[0].linkKind, null);
});

test("the admin and the editor read what each link is; a file and a link sent before say nothing", () => {
  const clips = [clip({ linkKind: "single" }), clip({ linkKind: "full", title: "Match", timestamps: "0:05 - 0:10" }), clip({ title: "Old goal" }), clip({ url: FILE, title: "Upload", durationSeconds: 10 })];
  const video: AdminVideo = {
    id: "v", assignedEditorId: "carla", contactId: "c", playerName: "Pia", status: "editing", editorName: null, assignedAt: null, cvUrl: "", onScreenLabel: "", clipNote: "", missingFilesNote: null, revisionCount: 0, latestNote: null,
    photos: [], photoNames: [], clips, clipNames: ["", "", "", ""], deliverables: [], finalUrl: "", capcutUrl: "",
  };
  const admin = renderToStaticMarkup(createElement(VideoDetail, { view: { kind: "admin", video, editors: [] }, onDone: () => undefined }));
  const editor = renderToStaticMarkup(createElement(ConfirmProvider, null, createElement(EditorTaskView, { video, onDone: () => undefined })));
  for (const html of [admin, editor]) {
    assert.deepEqual([...html.matchAll(/class="video-clip__kind">([^<]+)</g)].map(match => match[1]), ["Single clip", "Full video"]);
    assert.ok(html.includes("Old goal") && html.includes("Upload"));
  }
});
