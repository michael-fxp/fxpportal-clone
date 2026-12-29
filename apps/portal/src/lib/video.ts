import { can } from "./permissions";
import { z } from "zod";
import type { KanbanColumnData } from "@fxp/design-system";
import { CV_OWN_FILE } from "./cv";
import { CV_RECORD_APPROVAL } from "./cv-player-approval";
import { ONE_MINUTE, editKindsOfId, footageIdOf, kindOfId } from "./video-files";
import { DELIVERABLE_ITEMS, DELIVERABLE_SPECS, deliverableLabel } from "./video-deliverables";
import type { Deliverable, DeliverableItem, PlayerDeliverableItem } from "./video-deliverables";
import type { PlayerCv } from "./cv";
import { eventDate } from "./player-detail";
import { safeUrl } from "./players";
import { normalizePositions } from "./field-lists";
import type { Player } from "./players";
import { YOUTUBE_CLIP_ERROR, isYoutubeClipLink, youtubeVideoId } from "./filming-guide";
import type { FilmingGuideGate, FilmingGuideStatus } from "./filming-guide";
import type { ShortlistCardData } from "./shortlist-form";

/**
 * The Video Highlights rules (plan 0076), pure so every move can be tested. `nextStatus` holds every move and the limit of 3, including the player's moves.
 * Step numbers are the Confluence page's. Nothing here reaches GHL or sends mail.
 */
export const VIDEO_STATUSES = ["uploaded", "admin_review", "files_missing", "ready_for_editing", "editing", "final_review", "player_review", "revision", "done"] as const;
export type VideoStatus = typeof VIDEO_STATUSES[number];
export const VIDEO_STATUS_LABEL: Record<VideoStatus, string> = {
  uploaded: "Uploaded", admin_review: "In review", files_missing: "Files missing", ready_for_editing: "Ready for editing", editing: "Editing",
  final_review: "Final check", player_review: "Player review", revision: "Revision", done: "Done",
};
export const MAX_REVISIONS = 3;
export const NOTE_MAX = 1000;

export type VideoAction = "submit" | "correct" | "mark_missing" | "assign" | "reassign" | "start" | "submit_final" | "pass_check" | "return_check" | "approve" | "request_revision";
export type VideoActorKind = "admin" | "editor" | "player";
/**
 * `id` is the account the work belongs to (for a player: the player's own account, which the footage, the rate limits and the mails use). `by` (issue #605) is the guardian's own
 * `parent` account when a guardian acts for the player: the event log records it as the actor (`videoActorId`).
 */
export type VideoActor = { kind: VideoActorKind; id: string; by?: string };
/** The account the event log records as the one who did it. */
export const videoActorId = (actor: VideoActor) => actor.by ?? actor.id;
export type VideoState = { status: VideoStatus; revisionCount: number; assignedEditorId: string | null };
export type VideoRefusal = "not_allowed" | "not_assigned" | "wrong_status" | "own_check" | "revision_limit";
export type VideoMove = { ok: true; status: VideoStatus; revisionCount: number } | { ok: false; reason: VideoRefusal };

export const REASSIGN_STATUSES = ["ready_for_editing", "editing", "revision"] as const;
export const NO_EDITORS = "No eligible editors. Add Highlight Editors access to an active staff member in Users.";

const MOVES: Record<VideoAction, { from: readonly VideoStatus[]; to: VideoStatus; who: readonly VideoActorKind[] }> = {
  submit: { from: ["uploaded"], to: "admin_review", who: ["player"] }, // 1 to 2
  correct: { from: ["files_missing"], to: "uploaded", who: ["player"] }, // 2b, back to 1
  mark_missing: { from: ["admin_review"], to: "files_missing", who: ["admin"] }, // 2a to 2b
  assign: { from: ["admin_review"], to: "ready_for_editing", who: ["admin"] }, // 2a to 3: assigning is what passes the review
  reassign: { from: REASSIGN_STATUSES, to: "ready_for_editing", who: ["admin"] },
  start: { from: ["ready_for_editing"], to: "editing", who: ["editor", "admin"] }, // 4 to 5
  submit_final: { from: ["editing", "revision"], to: "final_review", who: ["editor", "admin"] }, // 5 or 8 to 5a
  pass_check: { from: ["final_review"], to: "player_review", who: ["admin"] }, // 5a to 6
  return_check: { from: ["final_review"], to: "editing", who: ["admin"] }, // 5a back to the editor; a revised video goes back to `revision`
  approve: { from: ["player_review"], to: "done", who: ["player"] }, // 6 to 9
  request_revision: { from: ["player_review"], to: "revision", who: ["player"] }, // 6 to 7
};

/** Where this actor's action takes this video, or why it may not. An editor must be the assigned one, and nobody passes a check on a video assigned to them. */
export function nextStatus(video: VideoState, action: VideoAction, actor: VideoActor): VideoMove {
  const move = MOVES[action], refuse = (reason: VideoRefusal): VideoMove => ({ ok: false, reason });
  if (!move.who.includes(actor.kind)) return refuse("not_allowed");
  if (actor.kind === "editor" && video.assignedEditorId !== actor.id) return refuse("not_assigned");
  if ((action === "pass_check" || action === "return_check") && video.assignedEditorId === actor.id) return refuse("own_check");
  if (!move.from.includes(video.status)) return refuse("wrong_status");
  if (action === "reassign") return video.assignedEditorId ? { ok: true, status: video.status, revisionCount: video.revisionCount } : refuse("not_assigned");
  if (action === "request_revision") {
    if (video.revisionCount >= MAX_REVISIONS) return refuse("revision_limit");
    return { ok: true, status: move.to, revisionCount: video.revisionCount + 1 };
  }
  if (action === "return_check") return { ok: true, status: video.revisionCount > 0 ? "revision" : "editing", revisionCount: video.revisionCount };
  return { ok: true, status: move.to, revisionCount: video.revisionCount };
}

/** Issue #699: the steps where the editor's items can be added, replaced and removed: the editor is working on the video. In later steps the items are read only. */
export const ITEM_STATUSES: readonly VideoStatus[] = ["editing", "revision"];
/** A CapCut link can be saved without moving the video from the moment editing starts until the player approves (the 3-day rule of PR C asks for it during Player Review). */
export const CAPCUT_STATUSES: readonly VideoStatus[] = ["editing", "revision", "final_review", "player_review"];

type VideoViewer = { role: string; status?: string; mustChangePassword?: boolean | null; hubs?: readonly string[] | null };
const usable = (user: VideoViewer) => user.status === "active" && !user.mustChangePassword;
/** The admin board and its moves. */
export const canManageVideos = (user: VideoViewer) => usable(user) && can(user, "videos.manage");
/** The editor board: admins, or staff holding the Highlight Editors hub. Holding the hub alone shows nothing: every query also filters by assignment (`server/videos.ts`). */
export const canUseEditingBoard = (user: VideoViewer) => usable(user) && can(user, "videos.edit");

/** Issue #823: what the player says a clip link is: one clip, or a longer video whose timestamps say which parts to use. */
export const LINK_KINDS = ["single", "full"] as const;
export type LinkKind = typeof LINK_KINDS[number];
export const LINK_KIND_LABEL: Record<LinkKind, string> = { single: "Single clip", full: "Full video" };
/**
 * One clip of a submission (issue #88): a link or an uploaded file's portal link, its title and timestamps, and the length in seconds the browser read: from the uploaded file (whole seconds),
 * or (issue #877) from YouTube's embed player for a link (with its part seconds; stored in whole seconds). Null when it is not known: always for a link in a revision request or extra clips, and for a link sent before issue #877.
 * `linkKind` is null for a file, and for a link sent before issue #823.
 */
export type VideoClip = { url: string; title: string; timestamps: string; durationSeconds: number | null; linkKind: LinkKind | null };

/** A card as the admin board sees it. */
export type AdminVideo = {
  id: string; assignedEditorId: string | null; contactId: string; playerName: string; status: VideoStatus; editorName: string | null; assignedAt: string | null; cvUrl: string;
  onScreenLabel: string; clipNote: string; missingFilesNote: string | null; revisionCount: number; latestNote: string | null;
  /** Issue #367: the player's suggested label and its decision. Admin only. */
  labelSuggestion?: LabelSuggestion | null;
  photos: string[]; clips: VideoClip[]; finalUrl: string; capcutUrl: string;
  /** Issue #697: the original file name of each uploaded photo and clip (same order as `photos` and `clips`), "" for a link or a file sent before names were kept. */
  photoNames: string[]; clipNames: string[];
  /** Issue #699: the editor's attached items, newest of each, in the order of `DELIVERABLE_ITEMS`. */
  deliverables: Deliverable[];
  /** Issue #490: new footage from a live player (`player_videos.is_update`): the card's "Update" badge. */
  update?: true;
  /** Issue #819: the player has not approved their CV (and none is on file from before the portal): Next waits and the server refuses it. `team`: only the team approved it. */
  cvNotApproved?: "player" | "team";
  /** Issue #696: "Owner not set in GHL: no GHL user for <editor email>", while no GHL user has the assigned editor's email. Admin only: it names the editor's email. */
  ownerWarning?: string;
  /** Issue #228: when the player watched the filming guide, or that they did not, or that the gate is off. Admin only. */
  filmingGuide?: FilmingGuideStatus;
};
/** A card as the editor board sees it: the player's name and assets, and no contact, email, phone or payment data. A CV carries contact details, so its link stays out too. */
export type EditorVideo = Omit<AdminVideo, "contactId" | "assignedEditorId" | "missingFilesNote" | "cvUrl" | "cvNotApproved" | "labelSuggestion" | "filmingGuide" | "ownerWarning">;
export type VideoEditor = { id: string; name: string };
/** The Assets tab's read-only line for staff. */
/** Issue #490: `doneBefore` when an older video is done or the newest is new footage from a live player (the video step stays done; `videoPhase`). */
export type VideoSummary = { status: VideoStatus; finalUrl: string; doneBefore?: true };

export type BoardColumn = { id: string; title: string; tone: 1 | 2 | 3 | 4; statuses: readonly VideoStatus[] };
/**
 * Admin board: the Confluence columns (Missing Files, Review, Records) plus Final Check. Decision for owner review (plan's As built): the statuses with no Confluence column sit in
 * read-only columns of their own name, and `uploaded` shares Review. The Reminders column waits for PR C, which has its data.
 */
export const ADMIN_COLUMNS: readonly BoardColumn[] = [
  { id: "missing", title: "Missing Files", tone: 4, statuses: ["files_missing"] },
  { id: "review", title: "Review", tone: 1, statuses: ["uploaded", "admin_review"] },
  { id: "ready", title: "Ready for Editing", tone: 2, statuses: ["ready_for_editing"] },
  { id: "editing", title: "Editing", tone: 2, statuses: ["editing"] },
  { id: "revision", title: "Revision", tone: 2, statuses: ["revision"] },
  { id: "final", title: "Final Check", tone: 1, statuses: ["final_review"] },
  { id: "player", title: "Player Review", tone: 2, statuses: ["player_review"] },
  { id: "records", title: "Records", tone: 3, statuses: ["done"] },
];
export const EDITOR_COLUMNS: readonly BoardColumn[] = [
  { id: "ready", title: "To Start", tone: 1, statuses: ["ready_for_editing"] },
  { id: "editing", title: "Editing", tone: 1, statuses: ["editing"] },
  { id: "revision", title: "Revision", tone: 4, statuses: ["revision"] },
  { id: "final", title: "Final Check", tone: 2, statuses: ["final_review"] },
  { id: "player", title: "Player Review", tone: 2, statuses: ["player_review"] },
  { id: "done", title: "Done", tone: 3, statuses: ["done"] },
];
export const EMPTY_COLUMN = "No videos here.";

/** The CV link a player sees on their video card (decision 6: shown when there is one, never required). An approved CV in `player_cvs` (plan 0075) wins; until then GHL's link stays, as on the CV card. */
export const playerCvLink = (player: Pick<Player, "cvUrl">, cv?: Pick<PlayerCv, "status"> | null) => (cv?.status === "approved" ? CV_OWN_FILE : player.cvUrl);
export const NO_CV = "No CV";
/** Issue #819: why a video cannot go to an editor yet, on the card and as the server's refusal. */
export const CV_NOT_APPROVED = "The player has not approved their CV yet. Open CV Review to see its next step. An editor can be assigned once the player approves it.";
export const CV_TEAM_APPROVED = `The team approved this CV, but the player has not. When the player agrees with it, open CV Review and click "${CV_RECORD_APPROVAL}". Then an editor can be assigned.`;

/** What a player reads. The admin's check and the hand-over to an editor are not the player's steps, so they all read Editing (step 3 of the plan's table). */
export const PLAYER_VIDEO_LABEL: Record<VideoStatus, string> = {
  uploaded: "Uploaded", admin_review: "In review", files_missing: "Files missing", ready_for_editing: "Editing", editing: "Editing", final_review: "Editing",
  player_review: "Ready for your review", revision: "Editing your changes", done: "Done",
};
/** A player sees the final link only from Player Review on: an earlier one has not passed the admin's check (decision 2). */
export const finalLinkVisible = (status: VideoStatus) => status === "player_review" || status === "done";
/** A player may send their links again only in these statuses. `uploaded` never rests in a real run, because a submission goes straight on to Review; a seeded one can. */
export const PLAYER_EDITABLE: readonly VideoStatus[] = ["uploaded", "files_missing"];

/** A video as its own player sees it: no ID, contact, editor, CapCut link or staff note, on the server. Nothing in here can name another video. */
/**
 * One of the player's own revision requests (issue #138): its number from 1, oldest first, the date it was sent, the player's own note and the clips added with it.
 * `state`: "approved" (the newest request, and the video is done), "returned" (a later move back into player_review), else "with_editor". Nothing from staff is in here.
 */
export type PlayerRevisionState = "with_editor" | "returned" | "approved";
export type PlayerRevision = { number: number; requestedAt: string; note: string; clips: { title: string; url: string }[]; state: PlayerRevisionState };
export const PLAYER_REVISION_STATE_LABEL: Record<PlayerRevisionState, string> = { approved: "Approved", returned: "Sent back to you", with_editor: "With the editor" };
export type PlayerDeliverable = Pick<Deliverable, "url" | "fileName"> & { item: PlayerDeliverableItem };
export type PlayerVideo = { status: VideoStatus; onScreenLabel: string; /** Issue #367: the player's own suggestion and where it stands; no staff name. */ labelSuggestion?: LabelSuggestion | null; clipNote: string; missingFilesNote: string | null; revisionsLeft: number; photos: string[]; clips: VideoClip[]; finalUrl: string; /** Issue #699: the editor's items (final video, IG Reel, IG Thumbnail, YouTube Cover; never CapCut, issue #760), only from Player Review on. */ deliverables?: PlayerDeliverable[]; revisions: PlayerRevision[]; /** Issue #163: only while the player may still withdraw it; the video's ID is not sent otherwise. */ id?: string; canWithdraw?: boolean };
/** The player's card: the submit form, a video in the workflow, a video link already in GHL (decision 5), or no usable contact yet. `support` is only there when the player has to contact an admin. */
export type PlayerVideoCardData =
  | { state: "not_ready" }
  /** Issue #367: `label` is the on-screen label the CV gives now, shown read only in the footage form. */
  /** Issue #334 (decision 6): `applicationVideo`, the Application's video link when it passes the clip link rule, clip 1 of a new footage form. */
  /** Issue #228: `guide` while the filming guide setting has a value: the guide video and when this player finished it (null: the form stays locked). Absent: the gate is off. */
  /** Issue #822: `tooFewClipsAt`, when the player said they have too few clips; `shortlist` is then the Shortlist form's card, while the form is open to them. */
  | { state: "form"; cvUrl: string; label?: string; applicationVideo?: string; guide?: FilmingGuideGate; tooFewClipsAt?: string; shortlist?: ShortlistCardData }
  /** Issues #769 and #875: `shortlist` is the Shortlist form's card on the player's video, a GHL link too, while the form is open to them. */
  | { state: "complete"; cvUrl: string; videoUrl: string; shortlist?: ShortlistCardData }
  | { state: "video"; cvUrl: string; video: PlayerVideo; support?: string; shortlist?: ShortlistCardData; label?: string };

/**
 * The player's own board on their Home (plan 0091), read only: the player's steps in flow order, titled from `PLAYER_VIDEO_LABEL` so the board and the badge never disagree.
 * `uploaded` never rests in a real run (a submission goes straight on to the admin's check), so it shares In review. Every status sits in exactly one column (tested).
 */
export const PLAYER_COLUMNS: readonly BoardColumn[] = [
  { id: "review", title: PLAYER_VIDEO_LABEL.admin_review, tone: 1, statuses: ["uploaded", "admin_review"] },
  { id: "missing", title: PLAYER_VIDEO_LABEL.files_missing, tone: 4, statuses: ["files_missing"] },
  { id: "editing", title: PLAYER_VIDEO_LABEL.editing, tone: 2, statuses: ["ready_for_editing", "editing", "final_review"] },
  { id: "player", title: PLAYER_VIDEO_LABEL.player_review, tone: 4, statuses: ["player_review"] },
  { id: "revision", title: PLAYER_VIDEO_LABEL.revision, tone: 2, statuses: ["revision"] },
  { id: "done", title: PLAYER_VIDEO_LABEL.done, tone: 3, statuses: ["done"] },
];
/** The one card's client key. Never the video's D1 ID: the player never receives it. */
export const PLAYER_CARD_ID = "own-video";
export const PLAYER_CARD_TITLE = "Your highlight video";
/** Where the player's card sits: a portal video in its status's column, a GHL video link (no portal video) in Done, and nothing before footage is sent. */
export function playerBoardStatus(card: PlayerVideoCardData): VideoStatus | null {
  if (card.state === "video") return card.video.status;
  return card.state === "complete" ? "done" : null;
}
/** The player's board (plan 0091): every column, with the one card in its column when there is one. The card has no editor, due date or ID; `revision` is "Revision n of 3" once there is one. */
export function playerBoardColumns(card: PlayerVideoCardData): KanbanColumnData[] {
  const status = playerBoardStatus(card);
  const revision = card.state === "video" ? revisionLabel(MAX_REVISIONS - card.video.revisionsLeft) : "";
  return PLAYER_COLUMNS.map(({ id, title, tone, statuses }) => ({
    id, title, tone,
    cards: status && statuses.includes(status) ? [{ id: PLAYER_CARD_ID, title: PLAYER_CARD_TITLE, tag: PLAYER_VIDEO_LABEL[status], tagTone: "muted" as const, noPeople: true, ...(revision ? { labels: [revision] } : {}) }] : [],
  }));
}

export const EDITING_HOURS = "24-48 hours";
/** "24-48 hours, due Nov 07, 2026 to Nov 08, 2026", counted from the assignment, in the business time zone. */
export function assignmentTimeline(assignedAt: string): string {
  const after = (hours: number) => new Date(Date.parse(assignedAt) + hours * 3_600_000).toISOString();
  return `${EDITING_HOURS}, due ${eventDate(after(24))} to ${eventDate(after(48))}`;
}

/** The statuses with the editing clock running: a card shows its due date only in these. */
export const ON_EDITING_CLOCK: readonly VideoStatus[] = ["ready_for_editing", "editing", "revision"];
/** The end of the 24-48 hour window as a card shows it, "8 Nov", in the business time zone; "" when the video is not on the editing clock. */
export function videoDue(video: { status: VideoStatus; assignedAt: string | null }): string {
  const assigned = video.assignedAt ? Date.parse(video.assignedAt) : NaN;
  if (!ON_EDITING_CLOCK.includes(video.status) || Number.isNaN(assigned)) return "";
  return new Date(assigned + 48 * 3_600_000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Manila" });
}
/** "Revision 2 of 3" for a card and its modal; "" before the first revision. */
export const revisionLabel = (revisionCount: number) => (revisionCount > 0 ? `Revision ${revisionCount} of ${MAX_REVISIONS}` : "");

/**
 * One row of a video's activity history (plan 0089), as the route answers it. `actor` is a name or a role, already chosen for the viewer on the server
 * (`listVideoActivity`): there is no account ID in here. `note` is the note that came with the move, if the viewer may read it.
 */
export type VideoActivity = { id: string; at: string; actor: string; text: string; note: string | null };

/** Legacy event text from its statuses. New assignment/handover and CapCut kinds take precedence in server activity shaping. */
/** "1 clip", "2 clips". */
export const clipCount = (count: number) => `${count} clip${count === 1 ? "" : "s"}`;
/** `addedClips`: clips the player added with a revision request (plan 0096). */
export function activityText(from: VideoStatus | null, to: VideoStatus, addedClips = 0): string {
  if (from === to) return "CapCut link saved";
  switch (to) {
    case "uploaded": return from === "files_missing" ? "Links corrected" : "Links submitted";
    case "admin_review": return "Moved to In review";
    case "files_missing": return "Marked files missing";
    case "ready_for_editing": return "Editor assigned";
    case "editing": return from === "final_review" ? "Returned to editor" : "Editing started";
    case "final_review": return "Final video sent for check";
    case "player_review": return "Passed to player";
    case "revision": return from === "final_review" ? "Returned to editor" : `Player asked for changes${addedClips ? `, added ${clipCount(addedClips)}` : ""}`;
    case "done": return "Player approved";
  }
}

const LINK_PROBLEM = "must be a full link starting with http:// or https://";
const note = (name: string) => z.string().trim().min(1, `Write ${name}.`).max(NOTE_MAX, `The note can be at most ${NOTE_MAX} characters.`);
export const reviewSchema = z.strictObject({ decision: z.literal("missing"), note: note("what is missing") });
export const assignSchema = z.union([
  z.strictObject({}),
  z.strictObject({ action: z.literal("reassign"), editorId: z.string().min(1, "Choose an editor.").max(120), expectedEditorId: z.string().min(1).max(120), expectedStatus: z.enum(REASSIGN_STATUSES) }),
]);
export type VideoAssignment = z.infer<typeof assignSchema>;
export const checkSchema = z.discriminatedUnion("decision", [
  z.strictObject({ decision: z.literal("pass") }),
  z.strictObject({ decision: z.literal("return"), note: note("what the editor should change") }),
]);
/**
 * An editor's item (plan 0094, issue #699): the portal link of a file uploaded for this item (its extension must be one the item takes), or, where the item allows a link (the final video
 * and CapCut), a full http(s) link. Which video the file belongs to, its type and its size are checked on the server when it is stored.
 */
export const itemUrlSchema = (item: DeliverableItem) => z.string().max(2000, `The ${deliverableLabel(item)} link is too long.`).trim()
  .superRefine((value, context) => {
    const label = deliverableLabel(item), id = footageIdOf(value);
    if (id) { if (!editKindsOfId(id).includes(item)) context.addIssue({ code: "custom", message: `This file is not a valid ${label}.` }); return; }
    if (!DELIVERABLE_SPECS[item].link) { context.addIssue({ code: "custom", message: `The ${label} must be an uploaded file, not a link.` }); return; }
    if (!safeUrl(value)) context.addIssue({ code: "custom", message: `The ${label} link ${LINK_PROBLEM}.` });
  })
  .transform(value => (footageIdOf(value) ? value : safeUrl(value)));
/** The body of an item's save: `PUT /api/videos/<id>/items/<item>`. */
export const itemSchema = (item: DeliverableItem) => z.strictObject({ url: itemUrlSchema(item) });
/** The route's `<item>` segment, or undefined for any other text. */
export const deliverableItemOf = (value: string): DeliverableItem | undefined => DELIVERABLE_ITEMS.find(item => item === value);
/**
 * Send for final check (issue #699): `{}` sends the items already attached, and the server refuses it with 409 until all 5 are there. A body with a final video link (an upload or a link) and
 * a CapCut item saves them in the same move, as before the items were saved one by one; a CapCut item alone is saved without a move and replaces the one before.
 */
export const finalSchema = z.strictObject({ finalUrl: itemUrlSchema("final").optional(), capcutUrl: itemUrlSchema("capcut").optional() });
export const editFileSchema = z.strictObject({ size: z.number().int().positive("Choose a file that is not empty."), name: z.string().trim().min(1).max(300) });
export const completeSchema = z.strictObject({
  uploadId: z.string().min(1).max(2000), size: z.number().int().positive(),
  parts: z.array(z.strictObject({ partNumber: z.number().int().min(1).max(10000), etag: z.string().min(1).max(200) })).min(1).max(100),
});
export const PHOTOS_MIN = 2, PHOTOS_MAX = 3, CLIPS_MAX = 80, LABEL_MAX = 120, CLIP_TITLE_MAX = 120, TIMESTAMPS_MAX = 1000;
/** A link of the player's own: a full http(s) link, or the portal link of a file they uploaded (issue #88) of the right kind. Whose file it is, is checked on the server when it is stored. */
export const FOOTAGE_LINK_MAX = 2000;
/**
 * Whether the server takes a photo or clip value: the portal link of a file of that kind, or a full http(s) link, at most `FOOTAGE_LINK_MAX` characters.
 * Issue #228: a clip link must be a YouTube link (`youtube`: a full link on another site); a photo link keeps the old rule. Uploads are unchanged.
 * Shared by the schema below and the form, so the form's checklist never passes a link the server refuses, or blocks one it takes. "" when it is fine.
 */
export function footageLinkProblem(value: string, kind: "photo" | "clip"): "" | "long" | "link" | "youtube" {
  // Counted after trimming, as the request is: spaces around a link never make it too long.
  const trimmed = value.trim(), id = footageIdOf(trimmed);
  if (trimmed.length > FOOTAGE_LINK_MAX) return "long";
  if (id) return kindOfId(id) === kind ? "" : "link";
  if (!safeUrl(trimmed)) return "link";
  return kind === "clip" && !isYoutubeClipLink(trimmed) ? "youtube" : "";
}
const footage = (name: string, kind: "photo" | "clip") => z.string().trim().max(FOOTAGE_LINK_MAX, `${name} is too long.`)
  .refine(value => footageLinkProblem(value, kind) !== "link", `${name} ${LINK_PROBLEM}.`)
  .refine(value => footageLinkProblem(value, kind) !== "youtube", YOUTUBE_CLIP_ERROR)
  .transform(value => (footageIdOf(value) ? value : safeUrl(value)));
const clipObject = z.strictObject({
  url: footage("Each clip link", "clip"),
  title: z.string().trim().max(CLIP_TITLE_MAX, `A clip title can be at most ${CLIP_TITLE_MAX} characters.`).prefault(""),
  timestamps: z.string().trim().max(TIMESTAMPS_MAX, `Timestamps can be at most ${TIMESTAMPS_MAX} characters.`).prefault(""),
  durationSeconds: z.number().finite().min(0).max(24 * 3600).nullish(),
  linkKind: z.enum(LINK_KINDS, { message: "Choose single clip or full video for each link." }).nullish(),
});
/** A clip as a plain link (the form before issue #88) is still read, as a link with no title, so the rule below names what is missing. */
export const footageClipSchema = z.preprocess(value => (typeof value === "string" ? { url: value } : value), clipObject)
  .transform((value): VideoClip => {
    const file = Boolean(footageIdOf(value.url)), linkKind = file ? null : value.linkKind ?? null, length = value.durationSeconds ?? null;
    // A single clip has no title and no timestamps: any sent with it are dropped. A YouTube video is never 0 seconds long, so a 0 is a length that was not read.
    return { url: value.url, title: linkKind === "single" ? "" : value.title, timestamps: linkKind === "single" ? "" : value.timestamps, durationSeconds: file ? length && Math.floor(length) : length || null, linkKind };
  });

/** A clip that is a link to a video, not an uploaded file. A clip with no URL is a file still on its way up. */
const isLinkedClip = (clip: Pick<VideoClip, "url">) => Boolean(clip.url) && !footageIdOf(clip.url);
export type ClipNeed = "kind" | "timestamps" | "title";
/**
 * The clip rule, as what is still missing. A link (issue #823): its kind first; then a full video needs timestamps and a title, and a single clip needs nothing.
 * An uploaded file (issue #88): timestamps when it is 1 minute or longer, nothing when it is shorter (issue #820: without a title it is shown by its number), a title when the browser could not
 * read its length.
 */
export function clipNeeds(clip: VideoClip): ClipNeed[] {
  if (isLinkedClip(clip)) {
    if (!clip.linkKind) return ["kind"];
    return clip.linkKind === "single" ? [] : [...(clip.timestamps ? [] : ["timestamps" as const]), ...(clip.title ? [] : ["title" as const])];
  }
  if (clip.durationSeconds === null) return clip.title ? [] : ["title"];
  return clip.durationSeconds < ONE_MINUTE || clip.timestamps ? [] : ["timestamps"];
}
/** The first thing a clip still needs, in words, or "". */
export function clipProblem(clip: VideoClip, number: number): string {
  switch (clipNeeds(clip)[0]) {
    case "kind": return `Clip ${number}: say if this link is a single clip or a full video.`;
    case "timestamps": return `Clip ${number} is ${clip.linkKind === "full" ? "a full video" : "1 minute or longer"}: add timestamps, such as "0:05 - 0:10 Good dribbling".`;
    case "title": return `Clip ${number}: add a title.`;
    default: return "";
  }
}

/* ---------- Issue #367 (R2 §7): the 2-minute footage minimum ---------- */

/** The least raw footage a submission needs, across all its clips: 2:00. */
export const FOOTAGE_MIN_SECONDS = 120;
/** A length in whole seconds as m:ss ("1:24", "2:00", "0:05"). */
export const minutesSeconds = (seconds: number) => { const whole = Math.max(0, Math.floor(seconds)); return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`; };
/** A clip's length as the database keeps it. */
export const wholeSeconds = (seconds: number | null | undefined) => (seconds == null ? null : Math.floor(seconds));
/** "1:24 of 2:00 minimum": the running total under the clips. */
export const footageTotalText = (seconds: number) => `${minutesSeconds(seconds)} of ${minutesSeconds(FOOTAGE_MIN_SECONDS)} minimum`;
/** A time in a timestamp, "m:ss" or "h:mm:ss", in seconds; NaN when it is not one. */
const timeOf = (value: string) => {
  const parts = value.split(":").map(Number);
  if (parts.some(part => !Number.isInteger(part)) || parts.slice(1).some(part => part > 59)) return NaN;
  return parts.reduce((total, part) => total * 60 + part, 0);
};
/** A range such as "0:10-0:40", "0:10 - 0:40", "0:10–0:40" or "0:10 to 0:40", inside any text. */
const RANGE = /(\d{1,2}(?::\d{2})?:\d{2})\s*(?:-|–|—|to)\s*(\d{1,2}(?::\d{2})?:\d{2})/gi;
/** The ranges in a clip's timestamps, in seconds, first one first. A range that ends before it starts is left out. */
const timeRanges = (text: string) => [...text.matchAll(RANGE)].map(match => [timeOf(match[1]), timeOf(match[2])] as const).filter(([start, end]) => Number.isFinite(start) && Number.isFinite(end) && end > start).sort((a, b) => a[0] - b[0]);
/**
 * The seconds a clip's timestamp ranges cover: "0:10-0:40, 1:05-1:30 good run" is 55. Ranges that overlap count once, and a range that ends before it starts counts 0.
 * With the video's `length` a range that goes past its end counts 0 too. Text with no range it can read is 0. Pure: the form and the server use this one function, so the total on
 * screen is the total the server checks.
 */
export function timestampSeconds(text: string, length = Infinity): number {
  let total = 0, reached = -1;
  for (const [start, end] of timeRanges(text)) {
    if (end > length) continue;
    const from = Math.max(start, reached);
    if (end > from) { total += end - from; reached = end; }
  }
  return total;
}
type CountedClip = Pick<VideoClip, "url" | "timestamps" | "durationSeconds" | "linkKind">;
/**
 * What one clip adds to the total. An uploaded file: its full length, or its timestamp ranges when its length could not be read. A YouTube link (issue #877): nothing until its length is
 * known; then a full video its timestamp ranges, and any other link its full length.
 */
export function clipSeconds(clip: CountedClip): number {
  if (!isLinkedClip(clip)) return clip.durationSeconds != null ? Math.max(0, Math.floor(clip.durationSeconds)) : timestampSeconds(clip.timestamps);
  if (!clip.durationSeconds) return 0;
  return clip.linkKind === "full" ? timestampSeconds(clip.timestamps, clip.durationSeconds) : clip.durationSeconds;
}
/** Issue #877: a full video's timestamps go past the end of the video. */
export const pastEnd = (clip: CountedClip) => clip.linkKind === "full" && Boolean(clip.durationSeconds) && timeRanges(clip.timestamps).some(([, end]) => end > clip.durationSeconds!);
export const pastEndMessage = (seconds: number) => `This video is ${minutesSeconds(seconds)} long. Change the times that go past its end.`;
/** Issue #877: what is wrong with a YouTube clip's length, in words, or "". Only where the 2:00 minimum applies: a revision request and extra clips never need a length. */
export function clipLengthProblem(clip: VideoClip, number: number): string {
  if (!isLinkedClip(clip)) return "";
  if (!clip.durationSeconds) return `Clip ${number}: we do not have the length of this YouTube video. Reload the page and wait until the form shows it, then send again.`;
  return pastEnd(clip) ? `Clip ${number}: ${pastEndMessage(clip.durationSeconds)}` : "";
}
/**
 * Which clips add no time because their video counts already, in the clips' order: a link to a video (by its YouTube id) that an earlier link, or a full video anywhere in the list,
 * counts. A link the player has not marked yet is treated as a single clip. A full video always counts its own timestamps.
 */
export function repeatedClips(clips: readonly CountedClip[]): boolean[] {
  const video = (clip: Pick<VideoClip, "url">) => youtubeVideoId(clip.url) || clip.url;
  const counted = new Set(clips.filter(clip => clip.linkKind === "full" && clipSeconds(clip) > 0).map(video));
  return clips.map(clip => { if (clip.linkKind === "full" || !isLinkedClip(clip)) return false; const id = video(clip), repeated = counted.has(id); counted.add(id); return repeated; });
}
/**
 * The footage total of a submission's clips, in seconds, never rounded: the 2:00 minimum is checked on this, and `minutesSeconds` shows it rounded down. What each addition loses in binary is
 * added back at the end (Neumaier's sum): plain addition makes 39.9 + 40.05 + 40.05 a little less than 120.
 */
export function footageSeconds(clips: readonly CountedClip[]): number {
  const repeated = repeatedClips(clips);
  let total = 0, lost = 0;
  clips.forEach((clip, index) => {
    const seconds = repeated[index] ? 0 : clipSeconds(clip), sum = total + seconds;
    lost += total >= seconds ? total - sum + seconds : seconds - sum + total;
    total = sum;
  });
  return total + lost;
}
/** The server's refusal under 2:00, naming the total it counted. `repeated`: a single-clip link in it added no time. */
export const footageShortMessage = (seconds: number, repeated = false) => `Your clips add up to ${minutesSeconds(seconds)}. Send at least ${minutesSeconds(FOOTAGE_MIN_SECONDS)} of footage in total: add clips, or start and end times to your full videos.${repeated ? " A video linked more than once as a single clip counts once." : ""}`;

/* ---------- Issue #367 (R2 §7): the on-screen label from the CV ---------- */

/** What the label is built from: the CV's name, its positions ("ST, RW": the first is the primary) and its date of birth (YYYY-MM-DD). */
export type LabelSource = { name?: string | null; position?: string | null; dob?: string | null };
/** The year of a date of birth ("2007-04-12" is "2007"); "" when there is none. */
const birthYear = (dob: string | null | undefined) => /^(\d{4})-\d{2}-\d{2}$/.exec((dob ?? "").trim())?.[1] ?? "";
/**
 * "{name} · {primary position} · {year of birth}", from the CV. A part the CV does not have is left out, so the label is never a run of dots; "" only when there is nothing at all
 * (the caller then keeps the label stored at send time, so the editor never gets a blank one).
 */
export function cvLabel(source: LabelSource): string {
  const primary = normalizePositions(source.position ?? "").codes[0] ?? "";
  return [(source.name ?? "").trim(), primary, birthYear(source.dob)].filter(Boolean).join(" · ").slice(0, LABEL_MAX);
}
/** A label suggestion's state: waiting for the staff member doing the footage check, approved (the label is the suggestion), or declined (the label is the CV's). */
export const LABEL_STATES = ["suggested", "approved", "declined"] as const;
export type LabelState = typeof LABEL_STATES[number];
export const LABEL_STATE_TEXT: Record<LabelState, string> = { suggested: "Waiting for approval", approved: "Approved", declined: "Declined" };
/** A player's suggested label as the player and the admin see it. `decidedBy` (a name) and `decidedAt` reach the admin only. */
export type LabelSuggestion = { text: string; state: LabelState; decidedBy?: string | null; decidedAt?: string | null };
export const labelDecisionSchema = z.strictObject({ decision: z.enum(["approve", "decline"]) });
export type LabelDecision = z.infer<typeof labelDecisionSchema>["decision"];

/** Step 1: links or uploaded files (issue #88). Blank rows never reach the server, and a missing list counts as an empty one, so the refusal still names the field. The label and clip note are optional: the admin's review catches a gap. */
export const submissionSchema = z.strictObject({
  photos: z.array(footage("Each photo link", "photo")).min(PHOTOS_MIN, `Add at least ${PHOTOS_MIN} photos.`).max(PHOTOS_MAX, `Add at most ${PHOTOS_MAX} photos.`).prefault([]),
  clips: z.array(footageClipSchema).min(1, "Add at least one clip.").max(CLIPS_MAX, `Add at most ${CLIPS_MAX} clips.`).prefault([]),
  /** Issue #367: the label is built from the CV on the server; the player may only suggest another (`labelSuggestion`). A free-text label from a page loaded before is read and ignored. */
  onScreenLabel: z.string().max(LABEL_MAX * 4).optional(),
  labelSuggestion: z.string().trim().max(LABEL_MAX, `A suggested label can be at most ${LABEL_MAX} characters.`).prefault(""),
  clipNote: z.string().trim().max(NOTE_MAX, `The clip note can be at most ${NOTE_MAX} characters.`).prefault(""),
}).superRefine((value, context) => {
  // Issue #877: the length of each YouTube clip is the one the player's browser read, trusted as sent (owner decision). A clip with none is refused.
  const problem = value.clips.map((item, index) => clipProblem(item, index + 1)).find(Boolean) || value.clips.map((item, index) => clipLengthProblem(item, index + 1)).find(Boolean);
  if (problem) { context.addIssue({ code: "custom", message: problem, path: ["clips"] }); return; }
  // Issue #367: at least 2:00 of footage in total, counted as the form counts it.
  const seconds = footageSeconds(value.clips);
  if (value.clips.length && seconds < FOOTAGE_MIN_SECONDS) context.addIssue({ code: "custom", message: footageShortMessage(seconds, repeatedClips(value.clips).includes(true)), path: ["clips"] });
});
export type VideoSubmission = z.output<typeof submissionSchema>;
export const decisionSchema = z.discriminatedUnion("decision", [
  z.strictObject({ decision: z.literal("approve") }),
  z.strictObject({ decision: z.literal("revise"), note: note("what should change"), clips: z.array(footageClipSchema).max(CLIPS_MAX, `You can have at most ${CLIPS_MAX} clips.`).prefault([]) }).superRefine((value, context) => {
    // Clips added with a revision (plan 0096) follow the submit rule.
    const problem = value.clips.map((item, index) => clipProblem(item, index + 1)).find(Boolean);
    if (problem) context.addIssue({ code: "custom", message: problem, path: ["clips"] });
  }),
]);
export const CLIPS_CAP = `You can have at most ${CLIPS_MAX} clips.`;
export type VideoDecision = z.output<typeof decisionSchema>;
/** The first problem, in words for the notice under the button. */
export const videoProblem = (error: z.ZodError, fallback = "Check the form and try again.") => error.issues[0]?.code === "invalid_type" ? fallback : error.issues[0]?.message ?? fallback;
