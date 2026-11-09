import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PlayerDetailView } from "../src/components/player-detail";
import { ADMIN_DROPS, EDITOR_DROPS, VideoAdminBoardView, VideoEditorBoardView, dropFor } from "../src/components/video-boards";
import { buildNav, breadcrumbsFor } from "../src/lib/nav";
import type { AdminVideo } from "../src/lib/video";

// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

const video = (status: AdminVideo["status"], extra: Partial<AdminVideo> = {}): AdminVideo => ({
  id: `v-${status}`, contactId: `c-${status}`, playerName: `Pia ${status}`, status, editorName: null, assignedAt: null, cvUrl: "", onScreenLabel: "Header goal", clipNote: "Jersey 9", missingFilesNote: null, revisionCount: 0, latestNote: null,
  photos: ["https://example.com/p.jpg"], clips: ["https://example.com/c.mp4"], finalUrl: "", capcutUrl: "", ...extra,
});
const admin = (videos: AdminVideo[], editors = [{ id: "e", name: "Carla" }]) => renderToStaticMarkup(createElement(VideoAdminBoardView, { videos, editors, onChanged: () => undefined }));
const editor = (videos: AdminVideo[]) => renderToStaticMarkup(createElement(VideoEditorBoardView, { videos, onChanged: () => undefined }));
const card = (html: string, status: string) => html.slice(html.indexOf(`data-card-id="v-${status}"`), html.indexOf("</article>", html.indexOf(`data-card-id="v-${status}"`)));

test("admin board: the columns in order, a drag handle on every card and column, the board's own empty text, and the player's name links to Player Detail", () => {
  const html = admin([video("admin_review")]);
  assert.deepEqual([...html.matchAll(/<h2 id="kanban-[^"]*">([^<]*)</g)].map(match => match[1]), ["Missing Files", "Review", "Ready for Editing", "Editing", "Revision", "Final Check", "Player Review", "Records"]);
  assert.ok(html.includes('aria-label="Move Pia admin_review"'), "the card's keyboard handle");
  assert.ok(html.includes('aria-label="Move Final Check column"'), "columns can be reordered");
  assert.ok(!html.includes("Drop a card here"));
  assert.ok(html.includes("No videos here."));
  assert.ok(html.includes('<a href="/players/c-admin_review">Pia admin_review</a>'));
  assert.ok(!html.includes("Reset order"), "nothing arranged yet");
});

test("a drop may change column only where the card has a one-press button for that move, and sends that button's request", () => {
  assert.deepEqual(ADMIN_DROPS.map(drop => `${drop.from}>${drop.to}`), ["final>player"]);
  assert.deepEqual(EDITOR_DROPS.map(drop => `${drop.from}>${drop.to}`), ["ready>editing"]);
  assert.equal(dropFor(ADMIN_DROPS, "final", "player")?.path("v 1"), "/api/videos/v%201/check");
  assert.deepEqual(dropFor(ADMIN_DROPS, "final", "player")?.body, { decision: "pass" });
  assert.equal(dropFor(EDITOR_DROPS, "ready", "editing")?.path("v1"), "/api/videos/v1/start");
  for (const [from, to] of [["review", "ready"], ["review", "missing"], ["final", "revision"], ["player", "final"], ["ready", "review"]]) assert.equal(dropFor(ADMIN_DROPS, from, to), undefined, `${from}>${to} needs a form`);
  for (const [from, to] of [["editing", "final"], ["revision", "final"], ["editing", "ready"]]) assert.equal(dropFor(EDITOR_DROPS, from, to), undefined, `${from}>${to} needs a form`);
  const source = readFileSync("src/components/video-boards.tsx", "utf8");
  assert.match(source, /<Button type="button" size="small" disabled=\{pass\.busy \|\| back\.busy\} onClick=\{\(\) => void pass\.run\(\{ decision: "pass" \}\)\}>Pass to player<\/Button>/, "the button sends the same body");
});

test("admin board: Review has assign and missing files, Final Check has pass and return, every other column is read only", () => {
  const all = admin(["uploaded", "admin_review", "files_missing", "ready_for_editing", "editing", "final_review", "player_review", "revision", "done"].map(status => video(status as AdminVideo["status"])));
  const review = card(all, "admin_review");
  for (const label of ["Assign editor", "Mark files missing"]) assert.ok(review.includes(label), label);
  const check = card(all, "final_review");
  for (const label of ["Pass to player", "Return to editor"]) assert.ok(check.includes(label), label);
  // The drag handle is the only button on a read-only card.
  for (const status of ["uploaded", "files_missing", "ready_for_editing", "editing", "player_review", "revision", "done"]) assert.equal(card(all, status).split("<button").length - 1, 1, `${status} has only its handle`);
});

test("admin board: a Missing Files card shows its note once, under Missing, with or without an event note", () => {
  const count = (markup: string, text: string) => markup.split(text).length - 1;
  const withEvent = admin([video("files_missing", { missingFilesNote: "Blurred photo", latestNote: "Blurred photo" })]);
  assert.equal(count(withEvent, "Blurred photo"), 1);
  assert.ok(withEvent.includes("<strong>Missing:</strong> Blurred photo") && !withEvent.includes("<strong>Note:</strong>"));
  const seeded = admin([video("files_missing", { missingFilesNote: "Blurred photo", latestNote: null })]);
  assert.equal(count(seeded, "Blurred photo"), 1, "a seeded card has no event note");
  assert.ok(seeded.includes("<strong>Missing:</strong> Blurred photo"));
  assert.ok(admin([video("files_missing", { latestNote: "Only an event note" })]).includes("<strong>Note:</strong> Only an event note"), "with nothing under Missing, the note still shows");
  assert.ok(admin([video("revision", { latestNote: "Trim the intro" })]).includes("<strong>Note:</strong> Trim the intro"), "other statuses keep the note");
});

test("admin board: the card shows the editor and the timeline, the missing-files note, and says so when nobody can be assigned", () => {
  const assigned = admin([video("ready_for_editing", { editorName: "Carla", assignedAt: "2026-11-06T02:00:00.000Z" })]);
  assert.ok(assigned.includes('aria-label="Assigned to Carla"'));
  assert.ok(assigned.includes("24-48 hours, due Nov 07, 2026 to Nov 08, 2026"));
  assert.ok(admin([video("files_missing", { missingFilesNote: "Blurred photo" })]).includes("Blurred photo"));
  assert.ok(assigned.includes("<strong>Editor:</strong> Carla"), "the name is on the card, not only in the avatar's label");
  assert.ok(!admin([video("admin_review")]).includes("<strong>Editor:</strong>"), "no line before an editor is assigned");
  const none = admin([video("admin_review")], []);
  assert.ok(none.includes("Nobody has Highlight Editors access yet"));
});

test("editor board: start, final and CapCut links, the label and clip note, and no contact link", () => {
  const all = editor([video("ready_for_editing"), video("editing"), video("revision", { latestNote: "Trim the intro", revisionCount: 1 }), video("final_review", { finalUrl: "https://example.com/f.mp4" }), video("player_review", { finalUrl: "https://example.com/f.mp4" })]);
  assert.ok(card(all, "ready_for_editing").includes("Start editing"));
  for (const status of ["editing", "revision"]) { assert.ok(card(all, status).includes("Final video link"), status); assert.ok(card(all, status).includes("Send for final check"), status); }
  for (const status of ["final_review", "player_review"]) { assert.ok(card(all, status).includes("Save CapCut link"), status); assert.ok(!card(all, status).includes("Pass to player"), status); }
  assert.ok(card(all, "revision").includes("Trim the intro"));
  assert.ok(all.includes("Header goal") && all.includes("Jersey 9") && all.includes("https://example.com/p.jpg"));
  assert.ok(!all.includes("/players/"), "no way to Player Detail");
});

test("each notice sits under the button that triggers it, in the source order of every form", () => {
  const source = readFileSync("src/components/video-boards.tsx", "utf8");
  const buttons = [...source.matchAll(/<Button [^\n]*>(Mark files missing|Assign editor|Pass to player|Return to editor|Start editing|Send for final check|Save CapCut link)<\/Button>(.*)/g)];
  assert.equal(buttons.length, 7);
  for (const match of buttons) {
    const after = match[2] + source.slice((match.index ?? 0) + match[0].length, (match.index ?? 0) + match[0].length + 60);
    assert.match(after, /<Notice text=/, `${match[1]} is followed by its notice`);
  }
  assert.ok(!source.includes("<svg"), "Phosphor icons through Icon only");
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
  assert.ok(items("staff", ["highlight_editors"]).includes("Editing"));
  assert.ok(!items("staff", ["highlight_editors"]).includes("Videos"));
  assert.ok(!items("staff", ["creatives"]).includes("Editing"));
  for (const role of ["closer", "player"]) { assert.ok(!items(role, ["highlight_editors"]).includes("Editing"), role); assert.ok(!items(role).includes("Videos"), role); }
  assert.deepEqual(breadcrumbsFor("/video/editing", "staff").at(-1), { label: "Editing" });
  assert.deepEqual(breadcrumbsFor("/video", "admin").at(-1), { label: "Videos" });
});
