import assert from "node:assert/strict";
import test from "node:test";
import { activityText, assignSchema, revisionLabel, ADMIN_COLUMNS, EDITOR_COLUMNS, PLAYER_COLUMNS, PLAYER_VIDEO_LABEL, playerBoardColumns, MAX_REVISIONS, VIDEO_STATUSES, VIDEO_STATUS_LABEL, assignmentTimeline, canManageVideos, canUseEditingBoard, checkSchema, finalSchema, nextStatus, reviewSchema } from "../src/lib/video";
import type { VideoAction, VideoActorKind, VideoStatus } from "../src/lib/video";

/* The rules of plan 0076: every allowed move, and every other combination of status, action and actor refused. */
const ACTIONS: VideoAction[] = ["submit", "correct", "mark_missing", "assign", "reassign", "start", "submit_final", "pass_check", "return_check", "approve", "request_revision"];
const ACTORS: Record<VideoActorKind, { kind: VideoActorKind; id: string }> = { admin: { kind: "admin", id: "boss" }, editor: { kind: "editor", id: "carla" }, player: { kind: "player", id: "pia" } };
const state = (status: VideoStatus, revisionCount = 0) => ({ status, revisionCount, assignedEditorId: "carla" });

const ALLOWED: [VideoStatus, VideoAction, VideoActorKind, VideoStatus][] = [
  ["uploaded", "submit", "player", "admin_review"],
  ["files_missing", "correct", "player", "uploaded"],
  ["admin_review", "mark_missing", "admin", "files_missing"],
  ["admin_review", "assign", "admin", "ready_for_editing"],
  ["ready_for_editing", "reassign", "admin", "ready_for_editing"],
  ["editing", "reassign", "admin", "editing"],
  ["revision", "reassign", "admin", "revision"],
  ["ready_for_editing", "start", "editor", "editing"],
  ["ready_for_editing", "start", "admin", "editing"],
  ["editing", "submit_final", "editor", "final_review"],
  ["editing", "submit_final", "admin", "final_review"],
  ["revision", "submit_final", "editor", "final_review"],
  ["revision", "submit_final", "admin", "final_review"],
  ["final_review", "pass_check", "admin", "player_review"],
  ["final_review", "return_check", "admin", "editing"],
  ["player_review", "approve", "player", "done"],
  ["player_review", "request_revision", "player", "revision"],
];

test("every move in the table is allowed and lands where the plan says", () => {
  for (const [from, action, actor, to] of ALLOWED) {
    const move = nextStatus(state(from), action, ACTORS[actor]);
    assert.ok(move.ok, `${actor}: ${action} from ${from}`);
    assert.equal(move.status, to, `${actor}: ${action} from ${from}`);
  }
});

test("every other status, action and actor is refused", () => {
  const allowed = new Set(ALLOWED.map(([from, action, actor]) => `${from}/${action}/${actor}`));
  let refused = 0;
  for (const status of VIDEO_STATUSES) for (const action of ACTIONS) for (const actor of Object.keys(ACTORS) as VideoActorKind[]) {
    if (allowed.has(`${status}/${action}/${actor}`)) continue;
    assert.equal(nextStatus(state(status), action, ACTORS[actor]).ok, false, `${actor}: ${action} from ${status}`);
    refused++;
  }
  assert.equal(refused, VIDEO_STATUSES.length * ACTIONS.length * 3 - ALLOWED.length);
});

test("neither a first nor a revised video reaches the player without the check (decision 2)", () => {
  for (const status of ["editing", "revision"] as const) for (const actor of Object.values(ACTORS)) {
    assert.equal(nextStatus(state(status), "pass_check", actor).ok, false);
    assert.equal(nextStatus(state(status), "approve", actor).ok, false);
  }
  const first = nextStatus(state("editing"), "submit_final", ACTORS.editor), revised = nextStatus(state("revision", 1), "submit_final", ACTORS.editor);
  assert.deepEqual([first.ok && first.status, revised.ok && revised.status], ["final_review", "final_review"]);
});

test("a returned video goes back to where the editor was: first to editing, revised to revision", () => {
  const first = nextStatus(state("final_review"), "return_check", ACTORS.admin), revised = nextStatus(state("final_review", 2), "return_check", ACTORS.admin);
  assert.deepEqual([first.ok && first.status, revised.ok && revised.status], ["editing", "revision"]);
  assert.ok(revised.ok && revised.revisionCount === 2, "a return uses up no revision");
});

test("the limit of 3: the third request is allowed, the fourth refused, and approving stays open", () => {
  for (const used of [0, 1, 2]) {
    const move = nextStatus(state("player_review", used), "request_revision", ACTORS.player);
    assert.ok(move.ok && move.revisionCount === used + 1);
  }
  assert.deepEqual(nextStatus(state("player_review", MAX_REVISIONS), "request_revision", ACTORS.player), { ok: false, reason: "revision_limit" });
  assert.ok(nextStatus(state("player_review", MAX_REVISIONS), "approve", ACTORS.player).ok);
});

test("an editor only moves a video assigned to them, and cannot pass their own check", () => {
  const other = { kind: "editor" as const, id: "someone-else" };
  assert.deepEqual(nextStatus(state("ready_for_editing"), "start", other), { ok: false, reason: "not_assigned" });
  assert.deepEqual(nextStatus(state("editing"), "submit_final", other), { ok: false, reason: "not_assigned" });
  assert.deepEqual(nextStatus({ ...state("ready_for_editing"), assignedEditorId: null }, "start", ACTORS.editor), { ok: false, reason: "not_assigned" });
  assert.deepEqual(nextStatus(state("final_review"), "pass_check", ACTORS.editor), { ok: false, reason: "not_allowed" });
  assert.deepEqual(nextStatus(state("final_review"), "return_check", ACTORS.editor), { ok: false, reason: "not_allowed" });
  const promoted = { kind: "admin" as const, id: "carla" };
  assert.deepEqual(nextStatus(state("final_review"), "pass_check", promoted), { ok: false, reason: "own_check" }, "an editor later made an admin still cannot check their own video");
});

test("every status sits in exactly one column of the admin board, and the plan's column names are there", () => {
  for (const status of VIDEO_STATUSES) {
    assert.equal(ADMIN_COLUMNS.filter(column => column.statuses.includes(status)).length, 1, status);
    assert.ok(VIDEO_STATUS_LABEL[status]);
  }
  const titles = ADMIN_COLUMNS.map(column => column.title);
  for (const name of ["Missing Files", "Review", "Final Check", "Records", "Ready for Editing", "Editing", "Revision", "Player Review"]) assert.ok(titles.includes(name), name);
  assert.ok(!titles.includes("Reminders"), "Reminders waits for PR C");
  for (const status of VIDEO_STATUSES.filter(item => !["uploaded", "admin_review", "files_missing"].includes(item))) assert.equal(EDITOR_COLUMNS.filter(column => column.statuses.includes(status)).length, 1, status);
});

test("the editing board is for admins and staff with the hub; the admin board for admins; a closer, a player and a pending password change are refused", () => {
  const user = (role: string, hubs: string[] = [], extra = {}) => ({ role, status: "active", mustChangePassword: false, hubs, ...extra });
  const hub = ["highlight_editors"];
  assert.deepEqual(["admin", "staff", "closer", "player"].map(role => canManageVideos(user(role, hub))), [true, false, false, false]);
  assert.deepEqual(["admin", "staff", "closer", "player"].map(role => canUseEditingBoard(user(role, hub))), [true, true, false, false]);
  assert.equal(canUseEditingBoard(user("staff", ["creatives"])), false);
  assert.equal(canUseEditingBoard(user("staff", hub, { mustChangePassword: true })), false);
  assert.equal(canManageVideos(user("admin", hub, { mustChangePassword: true })), false);
  assert.equal(canUseEditingBoard(user("staff", hub, { status: "disabled" })), false);
});

test("forms: a link must be http or https, a missing-files note and a return note are required, nothing else is accepted", () => {
  for (const finalUrl of ["not a link", "javascript:alert(1)", "ftp://example.com/a", "//example.com", ""]) assert.equal(finalSchema.safeParse({ finalUrl }).success, false, finalUrl);
  assert.ok(finalSchema.safeParse({}).success, "an empty body sends the items already attached (issue #699)");
  assert.equal(finalSchema.parse({ finalUrl: " https://example.com/a " }).finalUrl, "https://example.com/a");
  assert.equal(finalSchema.safeParse({ finalUrl: "https://example.com/a", capcutUrl: "nope" }).success, false);
  assert.ok(finalSchema.safeParse({ capcutUrl: "http://example.com/c" }).success, "a CapCut link alone");
  assert.equal(finalSchema.safeParse({ finalUrl: "https://example.com/a", status: "done" }).success, false, "no other field");
  assert.equal(reviewSchema.safeParse({ decision: "missing", note: "   " }).success, false);
  assert.equal(checkSchema.safeParse({ decision: "return", note: "" }).success, false);
  assert.ok(checkSchema.safeParse({ decision: "pass" }).success);
  assert.equal(checkSchema.safeParse({ decision: "pass", note: "x" }).success, false);
});

test("the timeline counts 24 to 48 hours from the assignment", () => {
  assert.equal(assignmentTimeline("2026-11-06T02:00:00.000Z"), "24-48 hours, due Nov 07, 2026 to Nov 08, 2026");
});

test("activityText says what each event of the log was, for every row of plan 0089's table", () => {
  const TABLE: [VideoStatus | null, VideoStatus, string][] = [
    [null, "uploaded", "Links submitted"],
    ["files_missing", "uploaded", "Links corrected"],
    ["uploaded", "admin_review", "Moved to In review"],
    ["admin_review", "files_missing", "Marked files missing"],
    ["admin_review", "ready_for_editing", "Editor assigned"],
    ["ready_for_editing", "editing", "Editing started"],
    ["editing", "final_review", "Final video sent for check"],
    ["revision", "final_review", "Final video sent for check"],
    ["final_review", "editing", "Returned to editor"],
    ["final_review", "revision", "Returned to editor"],
    ["final_review", "player_review", "Passed to player"],
    ["player_review", "revision", "Player asked for changes"],
    ["player_review", "done", "Player approved"],
  ];
  for (const [from, to, text] of TABLE) assert.equal(activityText(from, to), text, `${from} to ${to}`);
  for (const status of ["editing", "revision", "final_review", "player_review"] as const) assert.equal(activityText(status, status), "CapCut link saved", `a save in ${status} keeps the status`);
  for (const status of VIDEO_STATUSES) assert.ok(activityText(null, status), `an event with no from status still reads: ${status}`);
});

test("revisionLabel: nothing before the first revision, then the count of 3", () => {
  assert.deepEqual([revisionLabel(0), revisionLabel(1), revisionLabel(3)], ["", "Revision 1 of 3", "Revision 3 of 3"]);
});

test("the player's board (plan 0091): six columns in flow order, titled from the player's labels, every status in exactly one", () => {
  assert.deepEqual(PLAYER_COLUMNS.map(column => column.title), ["In review", "Files missing", "Editing", "Ready for your review", "Editing your changes", "Done"]);
  for (const status of VIDEO_STATUSES) {
    const homes = PLAYER_COLUMNS.filter(column => column.statuses.includes(status));
    assert.equal(homes.length, 1, status);
    if (status !== "uploaded") assert.equal(homes[0].title, PLAYER_VIDEO_LABEL[status], `${status}: the column says what the badge says`);
  }
  assert.deepEqual(PLAYER_COLUMNS.filter(column => column.tone === 4).map(column => column.id), ["missing", "player"], "the player's own steps stand out");
});

test("playerBoardColumns: a video's one card in its column with a fixed key, a GHL link in Done, nothing before footage", () => {
  const video = { status: "revision" as const, onScreenLabel: "", clipNote: "", missingFilesNote: null, revisionsLeft: 1, photos: [], clips: [], finalUrl: "" };
  const cards = (columns: ReturnType<typeof playerBoardColumns>) => columns.flatMap(column => column.cards.map(card => ({ column: column.id, ...card })));
  const revision = cards(playerBoardColumns({ state: "video", cvUrl: "", video }));
  assert.equal(revision.length, 1);
  assert.deepEqual([revision[0].column, revision[0].id, revision[0].title, revision[0].tag, revision[0].labels], ["revision", "own-video", "Your highlight video", "Editing your changes", ["Revision 2 of 3"]]);
  assert.equal(revision[0].people, undefined); assert.equal(revision[0].due, undefined); assert.equal(revision[0].noPeople, true);
  assert.deepEqual(cards(playerBoardColumns({ state: "complete", cvUrl: "", videoUrl: "https://example.com/v" })).map(card => [card.column, card.tag]), [["done", "Done"]]);
  for (const card of [{ state: "form", cvUrl: "" }, { state: "not_ready" }] as const) assert.equal(cards(playerBoardColumns(card)).length, 0, card.state);
  assert.equal(playerBoardColumns({ state: "not_ready" }).length, 6);
});


test("assignment schema refuses initial client selection and requires an explicit guarded handover", () => {
  assert.ok(assignSchema.safeParse({}).success);
  assert.equal(assignSchema.safeParse({ editorId: "carla" }).success, false);
  assert.ok(assignSchema.safeParse({ action: "reassign", editorId: "dan", expectedEditorId: "carla", expectedStatus: "editing" }).success);
  assert.equal(assignSchema.safeParse({ action: "reassign", editorId: "dan" }).success, false);
  assert.equal(nextStatus({ ...state("editing"), assignedEditorId: null }, "reassign", ACTORS.admin).ok, false);
});
