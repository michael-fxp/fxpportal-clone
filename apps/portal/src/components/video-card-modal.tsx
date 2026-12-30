"use client";
import { GUIDE_STAFF_LABEL, filmingGuideText } from "@/lib/filming-guide";
import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { ActivityFeed, Alert, Button, DetailGrid, Dropdown, FormField, Icon, MediaCarousel, MediaStrip, MediaThumbnail, Modal, ModalActions, ModalFooter, ModalSection, PropertyList, PropertyRow, StatusBadge, TaskStatusCard, TextareaField, useBusyAction } from "@fxp/design-system";
import type { DetailGridItem, StatusTone } from "@fxp/design-system";
import { EDITOR_BOARD_LABEL } from "@/lib/nav";
import { failureMessage } from "@/lib/http";
import { downloadMedia, missingFilesText } from "@/lib/media-download";
import type { DownloadResult } from "@/lib/media-download";
import { SECOND_PAY_HREF } from "@/lib/payment-target";
import { SHORTLIST_FORM_HREF } from "@/lib/shortlist-form";
import { manilaTime } from "@/lib/player-sync";
import { CV_NOT_APPROVED, CV_TEAM_APPROVED, LABEL_STATE_TEXT, LINK_KIND_LABEL, NOTE_MAX, NO_EDITORS, REASSIGN_STATUSES, NO_CV, VIDEO_STATUS_LABEL, assignmentTimeline, revisionLabel } from "@/lib/video";
import type { AdminVideo, EditorVideo, VideoActivity, VideoClip, VideoEditor } from "@/lib/video";
import { footageIdOf } from "@/lib/video-files";
import { NavLink } from "./nav-link";
import { DeliverablesSection, useDeliverables } from "./editor-deliverables";
import type { DeliverablesMode } from "./editor-deliverables";

/**
 * The back of a video card (plan 0089), after Trello's: one column (plan 0098), as an issue panel (plan 0106): a breadcrumb with the status above the title, the clip note under it, then Details, Media, Actions and Activity.
 * Every fact, link, form and button that used to sit on the board's cards lives here; the forms are the ones plan 0076 built, with the same fields, words and requests, and each notice sits under its button.
 * `VideoDetail` and `VideoActivityPane` fetch nothing, so the markup tests render them directly; `VideoCardModal` adds the dialog and the history's loading.
 */

/**
 * Posts one action and keeps its own notice. The typed answers stay in the form when it fails; the board reloads when it works.
 * Issue #898: `busy` stays on until `onDone` has reloaded, or until the next page shows.
 */
export function useVideoAction(path: string, onDone: () => unknown, onRefused?: () => unknown) {
  const action = useBusyAction(), [problem, setProblem] = useState("");
  const run = (body?: unknown) => action.run(async () => {
    setProblem("");
    try {
      const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
      if (!response.ok) { setProblem(await failureMessage(response, "The video could not be updated. Try again.")); await onRefused?.(); return; }
      // Issue #769: an approval with `shortlist_v1` on answers `form`. Issue #758: with it off, one with a second payment to make answers `payment`.
      const next = (await response.json().catch(() => null)) as { form?: boolean; payment?: boolean } | null;
      if (next?.form || next?.payment) { window.location.assign(next.form ? SHORTLIST_FORM_HREF : SECOND_PAY_HREF); return "leaving"; }
      await onDone();
    } catch { setProblem("The video could not be updated. Try again."); }
  });
  return { busy: action.busy, problem, run };
}
export const Notice = ({ text }: { text: string }) => (text ? <Alert tone="error">{text}</Alert> : null);

export function OpenLink({ href, label }: { href: string; label: string }) {
  return <a className="player-link" href={href} target="_blank" rel="noopener noreferrer">{label} <Icon name="external-link" size={14} /></a>;
}

/** The tile kind of a photo or clip URL: a portal upload shows its own image or frame; any other URL is a link tile, so nothing external is fetched (issue #88). */
export const footageKind = (url: string, photo: boolean) => (footageIdOf(url) ? (photo ? "photo" : "clip") : "link");

/**
 * A clip as a thumbnail, with its title under the tile, its length on it and its timestamps under the title (issue #88). `playable`: the play overlay on a link tile too (the carousel).
 * `fileName` (issue #697): the clip's original file name, which then takes the caption and the player's title moves under it. A clip with no title shows its number (issue #820).
 * A link says what it is, single clip or full video (issue #823); one sent before that says nothing.
 */
export function ClipItem({ clip, number, playable, fileName }: { clip: VideoClip; number: number; playable?: boolean; fileName?: string }) {
  const label = `Clip ${number}`, name = clip.title || label;
  return (
    <MediaThumbnail kind={footageKind(clip.url, false)} url={clip.url} label={label} title={fileName || name} durationSeconds={clip.durationSeconds} playable={playable}>
      {fileName && fileName !== name && <p className="video-clip__timestamps">{name}</p>}
      {clip.linkKind && <p className="video-clip__kind">{LINK_KIND_LABEL[clip.linkKind]}</p>}
      {clip.timestamps && <p className="video-clip__timestamps">{clip.timestamps}</p>}
    </MediaThumbnail>
  );
}

/** The photos, then the clips, as a strip of thumbnails; null when there are none. */
export function FootageStrip({ photos, clips }: { photos: readonly string[]; clips: readonly VideoClip[] }) {
  if (!photos.length && !clips.length) return null;
  return (
    <MediaStrip label="Photos and clips">
      {photos.map((url, index) => <MediaThumbnail key={url + index} kind={footageKind(url, true)} url={url} label={`Photo ${index + 1}`} />)}
      {clips.map((clip, index) => <ClipItem key={clip.url + index} clip={clip} number={index + 1} />)}
    </MediaStrip>
  );
}

function MissingFilesForm({ video, onDone }: { video: AdminVideo; onDone: () => unknown }) {
  const [note, setNote] = useState(""), action = useVideoAction(`/api/videos/${encodeURIComponent(video.id)}/review`, onDone);
  return (
    <form className="video-card__form" onSubmit={event => { event.preventDefault(); void action.run({ decision: "missing", note }); }}>
      <FormField label="What is missing"><TextareaField value={note} maxLength={NOTE_MAX} rows={2} onChange={event => setNote(event.target.value)} /></FormField>
      <Button type="submit" size="small" variant="secondary" busy={action.busy}>Mark files missing</Button>
      <Notice text={action.problem} />
    </form>
  );
}

function AssignForm({ video, editors, onDone }: { video: AdminVideo; editors: readonly VideoEditor[]; onDone: () => unknown }) {
  const action = useVideoAction(`/api/videos/${encodeURIComponent(video.id)}/assign`, onDone, onDone);
  return (
    <div className="video-card__form">
      <p className="muted">{video.cvNotApproved ? video.cvNotApproved === "team" ? CV_TEAM_APPROVED : CV_NOT_APPROVED : "Next assigns an eligible editor. 24-48 hours from assignment."}</p>
      {/* Issue #819: until the player approved the CV the button waits (the server refuses the assignment too), and CV Review is one click away; Mark files missing stays open. */}
      {video.cvNotApproved
        ? <>
          <NavLink className="player-link" href={`/cv-review/${encodeURIComponent(video.contactId)}`}>Open CV Review <Icon name="arrow-right" size={16} /></NavLink>
          <Button type="button" size="small" icon="clock" disabled>Waiting for the CV</Button>
        </>
        : <Button type="button" size="small" busy={action.busy} disabled={!editors.length} onClick={() => void action.run({})}>Next</Button>}
      <Notice text={action.problem} />
      {!editors.length && <Alert tone="info">{NO_EDITORS}</Alert>}
    </div>
  );
}

/** The Editor row's picker (plan 0106): a ghost dropdown that reads as the current editor, and Change editor once another editor is chosen. Same request as before. */
function ChangeEditorForm({ video, editors, onDone }: { video: AdminVideo; editors: readonly VideoEditor[]; onDone: () => unknown }) {
  const current = video.assignedEditorId ?? "";
  const [editorId, setEditorId] = useState(current), action = useVideoAction(`/api/videos/${encodeURIComponent(video.id)}/assign`, onDone, onDone);
  const options = editors.filter(editor => editor.id !== video.assignedEditorId);
  // The current editor is the selected value (ink, not a muted placeholder), listed first even when no longer eligible.
  const choices = [{ value: current, label: video.editorName ?? "Unassigned" }, ...options.map(editor => ({ value: editor.id, label: editor.name }))];
  return (
    <form className="video-card__form video-card__form--inline" onSubmit={event => { event.preventDefault(); void action.run({ action: "reassign", editorId, expectedEditorId: video.assignedEditorId, expectedStatus: video.status }); }}>
      <div className="video-card__picker">
        <Dropdown variant="ghost" aria-label="Change editor" options={choices} value={editorId} onChange={setEditorId} disabled={action.busy || !options.length} />
        {editorId !== current && options.some(editor => editor.id === editorId) && <Button type="submit" size="small" variant="secondary" busy={action.busy}>Change editor</Button>}
      </div>
      <Notice text={action.problem} />
      <p className="video-card__help">{options.length ? "The current stage and original deadline stay the same." : "No other eligible editors. Add Highlight Editors access to an active staff member in Users."}</p>
    </form>
  );
}

function FinalCheckForm({ video, onDone }: { video: AdminVideo; onDone: () => unknown }) {
  const [note, setNote] = useState(""), path = `/api/videos/${encodeURIComponent(video.id)}/check`;
  const pass = useVideoAction(path, onDone), back = useVideoAction(path, onDone);
  return (
    <div className="video-card__form">
      <Button type="button" size="small" busy={pass.busy} disabled={back.busy} onClick={() => void pass.run({ decision: "pass" })}>Pass to player</Button>
      <Notice text={pass.problem} />
      <form className="video-card__form" onSubmit={event => { event.preventDefault(); void back.run({ decision: "return", note }); }}>
        <FormField label="What the editor should change"><TextareaField value={note} maxLength={NOTE_MAX} rows={2} onChange={event => setNote(event.target.value)} /></FormField>
        <Button type="submit" size="small" variant="secondary" busy={back.busy} disabled={pass.busy}>Return to editor</Button>
        <Notice text={back.problem} />
      </form>
    </div>
  );
}

/**
 * Issue #367 (decision Q3, assumed): the player's suggested on-screen label, for the admin doing the footage check. While it waits: Approve label (the label becomes the suggestion)
 * and Decline (the label goes back to the CV's). Once decided: who and when, from the activity log's columns. Each button's notice sits under it.
 */
export function LabelSuggestionRow({ video, onDone }: { video: AdminVideo; onDone: () => unknown }) {
  const path = `/api/videos/${encodeURIComponent(video.id)}/label`, approve = useVideoAction(path, onDone, onDone), decline = useVideoAction(path, onDone, onDone);
  const suggestion = video.labelSuggestion;
  if (!suggestion) return null;
  const tone = suggestion.state === "approved" ? "success" : suggestion.state === "declined" ? "warning" : "info";
  return (
    <div className="video-card__form video-label-suggestion">
      <p><span>{suggestion.text}</span> <StatusBadge tone={tone}>{LABEL_STATE_TEXT[suggestion.state]}</StatusBadge></p>
      {suggestion.state === "suggested" && video.status !== "done"
        ? <>
          <div className="video-label-suggestion__actions">
            <Button type="button" size="small" icon="check" busy={approve.busy} disabled={decline.busy} onClick={() => void approve.run({ decision: "approve" })}>Approve label</Button>
            <Button type="button" size="small" variant="secondary" icon="close" busy={decline.busy} disabled={approve.busy} onClick={() => void decline.run({ decision: "decline" })}>Decline</Button>
          </div>
          <Notice text={approve.problem || decline.problem} />
          <p className="video-card__help">Approve uses this text on the video. Decline keeps the label from the CV.</p>
        </>
        : suggestion.decidedAt && <p className="video-card__help">{LABEL_STATE_TEXT[suggestion.state]} by {suggestion.decidedBy || "an admin"}, {manilaTime(suggestion.decidedAt)}</p>}
    </div>
  );
}

/** The admin's view has the contact's links and the missing-files note; the editor's view never receives them from the server (`EditorVideo`). */
export type VideoCardView = { kind: "admin"; video: AdminVideo; editors: readonly VideoEditor[] } | { kind: "editor"; video: EditorVideo };

/** The forms of the video's step for this viewer, or null when there is nothing to do. The admin board has the admin's steps, the editor board the editor's, as before plan 0089. */
function videoActions(view: VideoCardView, onDone: () => unknown) {
  const { video } = view;
  if (view.kind === "admin") {
    if (video.status === "admin_review") return <><AssignForm video={view.video} editors={view.editors} onDone={onDone} /><MissingFilesForm video={view.video} onDone={onDone} /></>;
    if (video.status === "final_review") return <FinalCheckForm video={view.video} onDone={onDone} />;
    return null;
  }
  // The editor's steps are the Editor Task Modal's (`EditorTaskBody`, `editorTaskFooter`).
  return null;
}
/** True when the admin can hand an assigned video to another editor: its Editor row is then the picker. */
const reassignable = (view: VideoCardView): view is Extract<VideoCardView, { kind: "admin" }> => view.kind === "admin" && !!view.video.assignedEditorId && REASSIGN_STATUSES.some(status => status === view.video.status);
/** The steps where the editor's five items exist or are being made: the admin card lists them (read only). Before the editor has the video there is nothing to list. */
const DELIVERABLE_STATUSES: readonly EditorVideo["status"][] = ["editing", "revision", "final_review", "player_review", "done"];
export const NO_MEDIA = "No photos or clips yet.";
export const NOTHING_TO_DO = "Nothing to do at this step.";

/**
 * Issues #697 and #759: one ZIP of every photo and clip the player uploaded, saved by the browser under the name the server gives it (`lib/media-download.ts`). A link in the media list goes into
 * the ZIP's links.txt. The button sits in the heading row and its notice under that row, so they come as two parts.
 */
export function useDownloadAll(videoId: string): { button: ReactNode; notice: ReactNode } {
  const [download, setDownload] = useState<{ state: "idle" } | { state: "preparing" } | DownloadResult>({ state: "idle" });
  const preparing = download.state === "preparing";
  async function start() {
    setDownload({ state: "preparing" });
    setDownload(await downloadMedia(videoId));
  }
  return {
    button: <Button type="button" variant="secondary" size="small" icon="download" disabled={preparing} aria-busy={preparing || undefined} onClick={() => void start()}>{preparing ? "Preparing…" : download.state === "failed" ? "Try again" : "Download all"}</Button>,
    notice: <DownloadNotice download={download} />,
  };
}

export function DownloadNotice({ download }: { download: { state: "idle" | "preparing" } | DownloadResult }) {
  if (download.state === "failed") return <Alert tone="error" title={download.message}>{download.signIn && <OpenLink href="/login" label="Sign in" />}</Alert>;
  if (download.state === "started" && download.missing.length > 0) return <Alert tone="warning" title={missingFilesText(download.missing)} />;
  return null;
}

/** The admin's Media section: the photos, then the clips, as a strip of tiles, with Download all in the heading row. The editor's is `EditorMedia`. */
export function VideoMedia({ video }: { video: EditorVideo }) {
  const media = video.photos.length + video.clips.length > 0, download = useDownloadAll(video.id);
  return (
    <ModalSection variant="plain" title="Media" aside={media ? download.button : undefined}>
      {media ? <>{download.notice}<FootageStrip photos={video.photos} clips={video.clips} /></> : <p className="muted">{NO_MEDIA}</p>}
    </ModalSection>
  );
}

/** The admin card's body: Details, Media, Actions, in that order (Activity follows, plan 0098). Pure: it takes the video as the board has it and fetches nothing. The editor's is `EditorTaskBody`. */
export function VideoDetail({ view, onDone }: { view: Extract<VideoCardView, { kind: "admin" }>; onDone: () => unknown }) {
  const { video } = view, admin = view.video;
  // A Missing Files video's note is the move's note too, so it shows once, as Missing.
  const missing = admin.status === "files_missing" ? admin.missingFilesNote : null;
  const revisions = revisionLabel(video.revisionCount);
  const actions = videoActions(view, onDone);
  return (
    <>
      <ModalSection variant="plain" title="Details">
        {admin && <p><a className="player-link" href={`/players/${encodeURIComponent(admin.contactId)}`}>Open player <Icon name="arrow-right" size={14} /></a></p>}
        <PropertyList aria-label="Video details" labelWidth={120}>
          <PropertyRow label="Status">{VIDEO_STATUS_LABEL[video.status]}</PropertyRow>
          <PropertyRow label="On-screen label">{video.onScreenLabel || "None"}</PropertyRow>
          {admin?.labelSuggestion && <PropertyRow label="Suggested label"><LabelSuggestionRow video={admin} onDone={onDone} /></PropertyRow>}
          <PropertyRow label="Editor">{reassignable(view) ? <ChangeEditorForm key={view.video.assignedEditorId} video={view.video} editors={view.editors} onDone={onDone} /> : video.editorName ?? "Unassigned"}</PropertyRow>
          {video.assignedAt && <PropertyRow label="Timeline">{assignmentTimeline(video.assignedAt)}</PropertyRow>}
          {revisions && <PropertyRow label="Revisions">{video.revisionCount} of 3</PropertyRow>}
          {admin && <PropertyRow label="CV">{admin.cvUrl ? <OpenLink href={admin.cvUrl} label="Open CV" /> : NO_CV}</PropertyRow>}
          {admin?.filmingGuide && <PropertyRow label={GUIDE_STAFF_LABEL}>{filmingGuideText(admin.filmingGuide)}</PropertyRow>}
          {missing && <PropertyRow label="Missing" tone="note">{missing}</PropertyRow>}
          {!missing && video.latestNote && <PropertyRow label="Note" tone="note">{video.latestNote}</PropertyRow>}
        </PropertyList>
        {admin?.ownerWarning && <Alert tone="warning" title={admin.ownerWarning} />}
      </ModalSection>
      <VideoMedia video={video} />
      {DELIVERABLE_STATUSES.includes(video.status) && <DeliverablesSection video={video} mode="view" />}
      <ModalSection variant="plain" title="Actions">
        {actions ?? <p className="muted">{NOTHING_TO_DO}</p>}
      </ModalSection>
    </>
  );
}

/** Editor Task Modal (portal 0.147.1): the status pill's tone for the editor's steps. */
const EDITOR_TONE: Partial<Record<EditorVideo["status"], StatusTone>> = { ready_for_editing: "info", editing: "warning", revision: "danger", final_review: "success", player_review: "success", done: "success" };
export const FINAL_CHECK_TITLE = "Submitted for final check", FINAL_CHECK_TEXT = "Waiting for staff approver review.";
export const editorStatusBadge = (status: EditorVideo["status"]) => <StatusBadge tone={EDITOR_TONE[status] ?? "neutral"}>{VIDEO_STATUS_LABEL[status]}</StatusBadge>;
const editing = (status: EditorVideo["status"]) => status === "editing" || status === "revision";

/** The editor's facts as a compact 3-column grid: On-screen label, Editor and Timeline always; Revisions and Note when there are any. */
export function editorDetails(video: EditorVideo): DetailGridItem[] {
  return [
    { label: "On-screen label", value: video.onScreenLabel || "None" },
    { label: "Editor", value: video.editorName ?? "Unassigned" },
    { label: "Timeline", value: video.assignedAt ? assignmentTimeline(video.assignedAt) : "Not assigned yet" },
    ...(revisionLabel(video.revisionCount) ? [{ label: "Revisions", value: `${video.revisionCount} of 3` }] : []),
    ...(video.latestNote ? [{ label: "Note", value: video.latestNote, tone: "note" as const }] : []),
  ];
}

/**
 * The editor's task (Editor Task Modal): Start editing, the five deliverables and Send for final check. The state lives here so the body's rows and the footer's buttons share it.
 * Send stays off until all 5 items are attached for this round and no upload is running; the server checks the same list.
 */
export function useEditorTask(video: EditorVideo, onDone: () => Promise<unknown> | void) {
  const path = `/api/videos/${encodeURIComponent(video.id)}`;
  const start = useVideoAction(`${path}/start`, onDone), send = useVideoAction(`${path}/final`, onDone), deliverables = useDeliverables(video, onDone);
  return { start, send, deliverables };
}
export type EditorTask = ReturnType<typeof useEditorTask>;

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;
/** The Editor Task Modal's Media section (issue #700): "Media (5 images · 3 videos)", the thumbnails in one scrolling row with their file names, Download all and the arrows in the heading row. */
export function EditorMedia({ video }: { video: EditorVideo }) {
  const download = useDownloadAll(video.id);
  if (!video.photos.length && !video.clips.length) return <ModalSection variant="plain" title="Media"><p className="muted">{NO_MEDIA}</p></ModalSection>;
  return (
    <MediaCarousel title={`Media (${plural(video.photos.length, "image")} · ${plural(video.clips.length, "video")})`} label="Photos and clips" actions={download.button} notice={download.notice}>
      {video.photos.map((url, index) => <MediaThumbnail key={url + index} kind={footageKind(url, true)} url={url} label={`Photo ${index + 1}`} title={video.photoNames[index] || `Photo ${index + 1}`} />)}
      {video.clips.map((clip, index) => <ClipItem key={clip.url + index} clip={clip} number={index + 1} playable fileName={video.clipNames[index] || `Clip ${index + 1}`} />)}
    </MediaCarousel>
  );
}

/** Editing and Revision: every control. To Start: five pending rows. Every later step: the delivered items to open or download. */
const deliverablesMode = (status: EditorVideo["status"]): DeliverablesMode => (editing(status) ? "edit" : status === "ready_for_editing" ? "wait" : "view");

/**
 * The Editor Task Modal's body (issue #700, after mockup v2): Details as a compact grid, the Media carousel, then the Deliverables list for the step. Final Check puts the status card
 * above the delivered rows. Activity follows (`VideoActivityPane`).
 */
export function EditorTaskBody({ video, task }: { video: EditorVideo; task: EditorTask }) {
  const mode = deliverablesMode(video.status);
  return (
    <>
      <ModalSection variant="plain" title="Details"><DetailGrid aria-label="Video details" columns={3} items={editorDetails(video)} /></ModalSection>
      <EditorMedia video={video} />
      <DeliverablesSection video={video} mode={mode} controls={mode === "edit" ? task.deliverables : undefined}
        intro={video.status === "final_review" ? <TaskStatusCard title={FINAL_CHECK_TITLE} description={FINAL_CHECK_TEXT} badge={editorStatusBadge(video.status)} /> : undefined} />
    </>
  );
}

/**
 * The footer: Cancel (Close at a read-only step) and the step's primary action on the right, with its notice under them: Start editing (To Start), Send for final check (Editing, Revision).
 * `onClose` goes through the upload guard (`requestClose`), as the X, Escape and the backdrop do.
 */
export function editorTaskFooter(video: EditorVideo, task: EditorTask, onClose: () => void): ReactNode {
  const { start, send, deliverables } = task;
  const cancel = <Button type="button" variant="secondary" onClick={onClose}>{deliverablesMode(video.status) === "view" ? "Close" : "Cancel"}</Button>;
  if (video.status === "ready_for_editing") return <><ModalActions>{cancel}<Button type="button" busy={start.busy} onClick={() => void start.run()}>Start editing</Button></ModalActions><Notice text={start.problem} /></>;
  if (editing(video.status)) return <><ModalActions>{cancel}<Button type="button" busy={send.busy} disabled={deliverables.busy || !deliverables.ready} onClick={() => void send.run({})}>Send for final check</Button></ModalActions><Notice text={send.problem} /></>;
  return <ModalActions>{cancel}</ModalActions>;
}

/** The body and the footer together without the dialog, for the markup tests (the dialog renders into a portal). */
export function EditorTaskView({ video, onDone, onClose = () => undefined }: { video: EditorVideo; onDone: () => Promise<unknown> | void; onClose?: () => void }) {
  const task = useEditorTask(video, onDone);
  return <><EditorTaskBody video={video} task={task} /><ModalFooter align="end">{editorTaskFooter(video, task, () => void task.deliverables.requestClose(onClose))}</ModalFooter></>;
}

/** The Editor Task Modal: the board's name and the status above the player's name, the clip note under it, the body, Activity, and the step's actions in the footer. */
function EditorTaskModal({ video, activity, onDone, onRetry, onClose }: { video: EditorVideo; activity: VideoActivityState; onDone: () => Promise<unknown> | void; onRetry: () => void; onClose: () => void }) {
  const task = useEditorTask(video, onDone), close = () => void task.deliverables.requestClose(onClose);
  return (
    <Modal open size="2xl" title={video.playerName} layout="panel" onClose={close} description={video.clipNote || undefined} footer={editorTaskFooter(video, task, close)} footerAlign="end"
      eyebrow={<><span>{EDITOR_BOARD_LABEL}</span><span aria-hidden="true">/</span>{editorStatusBadge(video.status)}</>}>
      <EditorTaskBody video={video} task={task} />
      <VideoActivityPane state={activity} onRetry={onRetry} />
    </Modal>
  );
}

export type VideoActivityState = { status: "loading" } | { status: "failed" } | { status: "ready"; rows: readonly VideoActivity[] };

/** The last section: the history, newest first as the API sends it, capped at 320px and scrolling inside itself (plan 0098), as the server answered it for this viewer, as a feed (plan 0106). The retry's notice sits under its button. */
export function VideoActivityPane({ state, onRetry }: { state: VideoActivityState; onRetry: () => void }) {
  return (
    <ModalSection variant="plain" title="Activity">
      {state.status === "loading" && <p className="muted" role="status">Loading activity…</p>}
      {state.status === "failed" && <div className="video-card__form"><Button type="button" variant="secondary" size="small" onClick={onRetry}>Try again</Button><Alert tone="error">The activity could not be loaded.</Alert></div>}
      {state.status === "ready" && <ActivityFeed label="Video activity" emptyText="No activity yet."
        rows={state.rows.map(row => ({ id: row.id, time: manilaTime(row.at), dateTime: row.at, actor: row.actor, activity: row.text, detail: row.note ?? undefined }))} />}
    </ModalSection>
  );
}

/** Loads a video's history when its modal opens, and again on `load` (after each action). Rows already shown stay while a newer answer is on its way. */
export function useVideoActivity(videoId: string) {
  const [state, setState] = useState<VideoActivityState>({ status: "loading" });
  const load = useCallback(async () => {
    setState(current => (current.status === "ready" ? current : { status: "loading" }));
    try {
      const response = await fetch(`/api/videos/${encodeURIComponent(videoId)}/activity`, { cache: "no-store" });
      if (!response.ok) { setState({ status: "failed" }); return; }
      setState({ status: "ready", rows: (await response.json() as { activity: VideoActivity[] }).activity });
    } catch { setState({ status: "failed" }); }
  }, [videoId]);
  useEffect(() => { void load(); }, [load]);
  return { state, load };
}

/**
 * The modal of one card. The board renders it from its current data and keys it by video ID, so after an action it stays open on the same video and shows the new status and that step's forms;
 * what was typed in a form that is still there stays. After an action the board reloads first, then the history is read again.
 */
export function VideoCardModal({ view, onChanged, onClose }: { view: VideoCardView; onChanged: () => unknown; onClose: () => void }) {
  const activity = useVideoActivity(view.video.id), { load } = activity;
  // The editor's rows wait for this: they clear their own state only once the board has the new list.
  const done = useCallback(async () => { await onChanged(); await load(); }, [onChanged, load]);
  if (view.kind === "editor") return <EditorTaskModal video={view.video} activity={activity.state} onDone={done} onRetry={() => void load()} onClose={onClose} />;
  return (
    <Modal open size="2xl" title={view.video.playerName} layout="panel" onClose={onClose} description={view.video.clipNote || undefined}
      eyebrow={<><span>Videos</span><span aria-hidden="true">/</span><StatusBadge>{VIDEO_STATUS_LABEL[view.video.status]}</StatusBadge></>}>
      <VideoDetail view={view} onDone={done} />
      <VideoActivityPane state={activity.state} onRetry={() => void load()} />
    </Modal>
  );
}
