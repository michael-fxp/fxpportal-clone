"use client";
import { GUIDE_STAFF_LABEL, filmingGuideText } from "@/lib/filming-guide";
import { useCallback, useEffect, useId, useState } from "react";
import type { ReactNode } from "react";
import { ActivityFeed, Alert, Button, ColumnGrid, DetailGrid, Dropdown, FormField, Icon, Input, MediaStrip, MediaThumbnail, Modal, ModalFooter, ModalSection, Progress, PropertyList, PropertyRow, StatusBadge, TaskStatusCard, TextareaField, UploadDropzone, UploadedFileCard } from "@fxp/design-system";
import type { DetailGridItem, StatusTone } from "@fxp/design-system";
import { EDITOR_BOARD_LABEL } from "@/lib/nav";
import { UPLOAD_FAILED, uploadInParts } from "@/lib/chunked-upload";
import { failureMessage } from "@/lib/http";
import { WAITING_FOR_FUNDS } from "@/lib/invoice";
import { manilaTime } from "@/lib/player-sync";
import { CAPCUT_STATUSES, LABEL_STATE_TEXT, NOTE_MAX, NO_EDITORS, REASSIGN_STATUSES, NO_CV, VIDEO_STATUS_LABEL, assignmentTimeline, revisionLabel } from "@/lib/video";
import type { AdminVideo, EditorVideo, VideoActivity, VideoClip, VideoEditor } from "@/lib/video";
import { CAPCUT_ACCEPT, CAPCUT_TYPE_LABEL, FINAL_ACCEPT, FINAL_TYPE_LABEL, MAX_CAPCUT_BYTES, MAX_FINAL_BYTES, footageIdOf } from "@/lib/video-files";
import type { EditKind } from "@/lib/video-files";

/**
 * The back of a video card (plan 0089), after Trello's: one column (plan 0098), as an issue panel (plan 0106): a breadcrumb with the status above the title, the clip note under it, then Details, Media, Actions and Activity.
 * Every fact, link, form and button that used to sit on the board's cards lives here; the forms are the ones plan 0076 built, with the same fields, words and requests, and each notice sits under its button.
 * `VideoDetail` and `VideoActivityPane` fetch nothing, so the markup tests render them directly; `VideoCardModal` adds the dialog and the history's loading.
 */

/** Posts one action and keeps its own notice. The typed answers stay in the form when it fails; the board reloads when it works. */
export function useVideoAction(path: string, onDone: () => void, onRefused?: () => unknown) {
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState("");
  async function run(body?: unknown) {
    setBusy(true); setProblem("");
    try {
      const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
      if (!response.ok) { setProblem(await failureMessage(response, "The video could not be updated. Try again.")); await onRefused?.(); return; }
      onDone();
    } catch { setProblem("The video could not be updated. Try again."); }
    finally { setBusy(false); }
  }
  return { busy, problem, run };
}
export const Notice = ({ text }: { text: string }) => (text ? <Alert tone="error">{text}</Alert> : null);

export function OpenLink({ href, label }: { href: string; label: string }) {
  return <a className="player-link" href={href} target="_blank" rel="noopener noreferrer">{label} <Icon name="external-link" size={14} /></a>;
}

/** The tile kind of a photo or clip URL: a portal upload shows its own image or frame; any other URL is a link tile, so nothing external is fetched (issue #88). */
export const footageKind = (url: string, photo: boolean) => (footageIdOf(url) ? (photo ? "photo" : "clip") : "link");

/** A clip as a thumbnail, with its title under the tile, its length on it and its timestamps under the title (issue #88). `playable`: the play overlay on a link tile too (the Editor Task Modal's grid). */
export function ClipItem({ clip, number, playable }: { clip: VideoClip; number: number; playable?: boolean }) {
  return (
    <MediaThumbnail kind={footageKind(clip.url, false)} url={clip.url} label={`Clip ${number}`} title={clip.title || undefined} durationSeconds={clip.durationSeconds} playable={playable}>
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

function MissingFilesForm({ video, onDone }: { video: AdminVideo; onDone: () => void }) {
  const [note, setNote] = useState(""), action = useVideoAction(`/api/videos/${encodeURIComponent(video.id)}/review`, onDone);
  return (
    <form className="video-card__form" onSubmit={event => { event.preventDefault(); void action.run({ decision: "missing", note }); }}>
      <FormField label="What is missing"><TextareaField value={note} maxLength={NOTE_MAX} rows={2} onChange={event => setNote(event.target.value)} /></FormField>
      <Button type="submit" size="small" variant="secondary" disabled={action.busy}>Mark files missing</Button>
      <Notice text={action.problem} />
    </form>
  );
}

/** Issue #366: why Send to editor reads "Waiting for funds". */
export const VIDEO_ASSIGN_WAITING_HINT = "The footage goes to an editor once the player's payment is confirmed.";

function AssignForm({ video, editors, onDone }: { video: AdminVideo; editors: readonly VideoEditor[]; onDone: () => void }) {
  const action = useVideoAction(`/api/videos/${encodeURIComponent(video.id)}/assign`, onDone, onDone);
  return (
    <div className="video-card__form">
      <p className="muted">{video.waitingForFunds ? VIDEO_ASSIGN_WAITING_HINT : "Next assigns an eligible editor. 24-48 hours from assignment."}</p>
      {/* Issue #366: before the funds are confirmed the button waits (the server refuses the assignment too); Mark files missing stays open. */}
      {video.waitingForFunds
        ? <Button type="button" size="small" icon="clock" disabled>{WAITING_FOR_FUNDS}</Button>
        : <Button type="button" size="small" disabled={action.busy || !editors.length} onClick={() => void action.run({})}>Next</Button>}
      <Notice text={action.problem} />
      {!editors.length && <Alert tone="info">{NO_EDITORS}</Alert>}
    </div>
  );
}

/** The Editor row's picker (plan 0106): a ghost dropdown that reads as the current editor, and Change editor once another editor is chosen. Same request as before. */
function ChangeEditorForm({ video, editors, onDone }: { video: AdminVideo; editors: readonly VideoEditor[]; onDone: () => void }) {
  const current = video.assignedEditorId ?? "";
  const [editorId, setEditorId] = useState(current), action = useVideoAction(`/api/videos/${encodeURIComponent(video.id)}/assign`, onDone, onDone);
  const options = editors.filter(editor => editor.id !== video.assignedEditorId);
  // The current editor is the selected value (ink, not a muted placeholder), listed first even when no longer eligible.
  const choices = [{ value: current, label: video.editorName ?? "Unassigned" }, ...options.map(editor => ({ value: editor.id, label: editor.name }))];
  return (
    <form className="video-card__form video-card__form--inline" onSubmit={event => { event.preventDefault(); void action.run({ action: "reassign", editorId, expectedEditorId: video.assignedEditorId, expectedStatus: video.status }); }}>
      <div className="video-card__picker">
        <Dropdown variant="ghost" aria-label="Change editor" options={choices} value={editorId} onChange={setEditorId} disabled={action.busy || !options.length} />
        {editorId !== current && options.some(editor => editor.id === editorId) && <Button type="submit" size="small" variant="secondary" disabled={action.busy}>Change editor</Button>}
      </div>
      <Notice text={action.problem} />
      <p className="video-card__help">{options.length ? "The current stage and original deadline stay the same." : "No other eligible editors. Add Highlight Editors access to an active staff member in Users."}</p>
    </form>
  );
}

function FinalCheckForm({ video, onDone }: { video: AdminVideo; onDone: () => void }) {
  const [note, setNote] = useState(""), path = `/api/videos/${encodeURIComponent(video.id)}/check`;
  const pass = useVideoAction(path, onDone), back = useVideoAction(path, onDone);
  return (
    <div className="video-card__form">
      <Button type="button" size="small" disabled={pass.busy || back.busy} onClick={() => void pass.run({ decision: "pass" })}>Pass to player</Button>
      <Notice text={pass.problem} />
      <form className="video-card__form" onSubmit={event => { event.preventDefault(); void back.run({ decision: "return", note }); }}>
        <FormField label="What the editor should change"><TextareaField value={note} maxLength={NOTE_MAX} rows={2} onChange={event => setNote(event.target.value)} /></FormField>
        <Button type="submit" size="small" variant="secondary" disabled={pass.busy || back.busy}>Return to editor</Button>
        <Notice text={back.problem} />
      </form>
    </div>
  );
}

/**
 * Issue #367 (decision Q3, assumed): the player's suggested on-screen label, for the admin doing the footage check. While it waits: Approve label (the label becomes the suggestion)
 * and Decline (the label goes back to the CV's). Once decided: who and when, from the activity log's columns. Each button's notice sits under it.
 */
export function LabelSuggestionRow({ video, onDone }: { video: AdminVideo; onDone: () => void }) {
  const path = `/api/videos/${encodeURIComponent(video.id)}/label`, approve = useVideoAction(path, onDone, onDone), decline = useVideoAction(path, onDone, onDone);
  const suggestion = video.labelSuggestion;
  if (!suggestion) return null;
  const busy = approve.busy || decline.busy, tone = suggestion.state === "approved" ? "success" : suggestion.state === "declined" ? "warning" : "info";
  return (
    <div className="video-card__form video-label-suggestion">
      <p><span>{suggestion.text}</span> <StatusBadge tone={tone}>{LABEL_STATE_TEXT[suggestion.state]}</StatusBadge></p>
      {suggestion.state === "suggested" && video.status !== "done"
        ? <>
          <div className="video-label-suggestion__actions">
            <Button type="button" size="small" icon="check" disabled={busy} onClick={() => void approve.run({ decision: "approve" })}>Approve label</Button>
            <Button type="button" size="small" variant="secondary" icon="close" disabled={busy} onClick={() => void decline.run({ decision: "decline" })}>Decline</Button>
          </div>
          <Notice text={approve.problem || decline.problem} />
          <p className="video-card__help">Approve uses this text on the video. Decline keeps the label from the CV.</p>
        </>
        : suggestion.decidedAt && <p className="video-card__help">{LABEL_STATE_TEXT[suggestion.state]} by {suggestion.decidedBy || "an admin"}, {manilaTime(suggestion.decidedAt)}</p>}
    </div>
  );
}

/** One editor item (plan 0094): an uploaded file's portal link once its parts are in, or a typed link. `upload` is there while a file is on its way or after it failed. */
export type EditItem = { link: string; uploadedUrl: string; upload?: { name: string; progress: number; problem: string } };
const NO_ITEM: EditItem = { link: "", uploadedUrl: "" };
/** What the form sends for an item: the upload wins over a typed link. */
export const itemValue = (item: EditItem) => item.uploadedUrl || item.link.trim();
const itemBusy = (item: EditItem) => !!item.upload && !item.uploadedUrl && !item.upload.problem;

/**
 * A file-or-link field (plan 0094): a file goes up in 50 MB parts with one progress bar and a Cancel button, and each part is retried; or the editor pastes a link.
 * A refused choice or a failed upload shows under the field. Nothing resumes after a reload, which the help says.
 */
export function EditItemField({ videoId, kind, label, optional, item, setItem }: { videoId: string; kind: EditKind; label: string; optional?: string; item: EditItem; setItem: (update: (item: EditItem) => EditItem) => void }) {
  const [refused, setRefused] = useState(""), [cancel, setCancel] = useState<AbortController | null>(null), final = kind === "final";
  function upload(files: File[]) {
    const file = files[0];
    if (!file) return;
    setRefused("");
    const controller = new AbortController();
    setCancel(controller);
    setItem(current => ({ ...current, uploadedUrl: "", upload: { name: file.name, progress: 0, problem: "" } }));
    void (async () => {
      try {
        const done = await uploadInParts(videoId, kind, file, { signal: controller.signal, onProgress: progress => setItem(current => (current.upload ? { ...current, upload: { ...current.upload, progress } } : current)) });
        setItem(current => ({ ...current, uploadedUrl: done.url, upload: { name: file.name, progress: 100, problem: "" } }));
      } catch (error) {
        setItem(current => ({ ...current, uploadedUrl: "", upload: { name: file.name, progress: 0, problem: error instanceof Error ? error.message : UPLOAD_FAILED } }));
      } finally { setCancel(null); }
    })();
  }
  const busy = itemBusy(item);
  return (
    <fieldset className="video-card__form video-deliverable">
      <legend>{label}{optional ? ` (${optional})` : ""}</legend>
      {/* Editor Task Modal (portal 0.147.1): an uploaded file is a compact card with its thumbnail and Remove. */}
      {item.uploadedUrl
        ? <UploadedFileCard name={item.upload?.name ?? "Uploaded file"} meta={final ? "Video · Ready to submit" : "ZIP · Ready to submit"}
          media={final ? <MediaThumbnail size="sm" kind="clip" url={item.uploadedUrl} label="Final video" /> : <Icon name="file-archive" size={28} />}
          onRemove={() => setItem(current => ({ ...current, uploadedUrl: "", upload: undefined }))} />
        : <UploadDropzone className="video-deliverable__dropzone" label={final ? "Upload the final video" : "Upload the CapCut project as a ZIP"} accept={final ? FINAL_ACCEPT : CAPCUT_ACCEPT} typeLabel={final ? FINAL_TYPE_LABEL : CAPCUT_TYPE_LABEL}
          maxBytes={final ? MAX_FINAL_BYTES : MAX_CAPCUT_BYTES} maxFiles={1} singleFileName value={[]} onChange={upload} onReject={setRefused} disabled={busy}
          help={final ? "MP4, MOV or WebM, up to 2 GB. The upload starts when you choose the file; reloading the page starts it again." : "A ZIP of the CapCut project, up to 500 MB. Reloading the page starts the upload again."}
          prompt={final ? "Drag the final video here, or choose a file" : "Drag the CapCut ZIP here, or choose a file"} />}
      {busy && item.upload && <>
        <Progress value={item.upload.progress} label={`Uploading ${item.upload.name}`} />
        <Button type="button" size="small" variant="secondary" icon="close" onClick={() => cancel?.abort()}>Cancel upload</Button>
      </>}
      <Notice text={refused || item.upload?.problem || ""} />
      {!item.uploadedUrl && !busy && <div className="wizard-field">
        <Input type="url" aria-label={final ? "Paste final video link" : "Paste CapCut link"} placeholder={final ? "Paste final video link..." : "Paste CapCut link..."} value={item.link}
          onChange={event => { const link = event.target.value; setItem(current => ({ ...current, link })); }} />
      </div>}
    </fieldset>
  );
}

/**
 * The editor's task (Editor Task Modal, portal 0.147.1): Start editing, and the final form of plan 0094 (the final video and, unless the video already has one, the CapCut item).
 * Its state lives here so the body's fields and the footer's buttons share it. Send stays off until both items are there and no upload is running. Same requests as before.
 */
export function useEditorTask(video: EditorVideo, onDone: () => void) {
  const start = useVideoAction(`/api/videos/${encodeURIComponent(video.id)}/start`, onDone);
  const [final, setFinal] = useState<EditItem>(NO_ITEM), [capcut, setCapcut] = useState<EditItem>(NO_ITEM), send = useVideoAction(`/api/videos/${encodeURIComponent(video.id)}/final`, onDone);
  const hasCapcut = !!video.capcutUrl, finalUrl = itemValue(final), capcutUrl = itemValue(capcut), busy = itemBusy(final) || itemBusy(capcut);
  const ready = !!finalUrl && (hasCapcut || !!capcutUrl) && !busy;
  const submit = () => { if (ready) void send.run({ finalUrl, ...(capcutUrl ? { capcutUrl } : {}) }); };
  return { start, send, final, setFinal, capcut, setCapcut, hasCapcut, ready, submit };
}
export type EditorTask = ReturnType<typeof useEditorTask>;

function CapcutForm({ video, onDone }: { video: EditorVideo; onDone: () => void }) {
  // The video stays at its step after a save, so this form stays too: a save that worked empties its own field.
  const [capcut, setCapcut] = useState<EditItem>(NO_ITEM), action = useVideoAction(`/api/videos/${encodeURIComponent(video.id)}/final`, () => { setCapcut(NO_ITEM); onDone(); });
  const capcutUrl = itemValue(capcut), busy = itemBusy(capcut);
  return (
    <form className="video-card__form" noValidate onSubmit={event => { event.preventDefault(); if (capcutUrl && !busy) void action.run({ capcutUrl }); }}>
      <EditItemField videoId={video.id} kind="capcut" label="CapCut project" optional={video.capcutUrl ? "Already added: a new one replaces it" : undefined} item={capcut} setItem={setCapcut} />
      <Button type="submit" size="small" variant="secondary" disabled={action.busy || busy || !capcutUrl}>Save CapCut</Button>
      <Notice text={action.problem} />
    </form>
  );
}

/** The admin's view has the contact's links and the missing-files note; the editor's view never receives them from the server (`EditorVideo`). */
export type VideoCardView = { kind: "admin"; video: AdminVideo; editors: readonly VideoEditor[] } | { kind: "editor"; video: EditorVideo };

/** The forms of the video's step for this viewer, or null when there is nothing to do. The admin board has the admin's steps, the editor board the editor's, as before plan 0089. */
function videoActions(view: VideoCardView, onDone: () => void) {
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
// The caption goes in as children, not `title`: MediaThumbnail joins `label` and `title` for the name and preview title, so "Final video: Final video" (plan 0098 retro 1).
const Caption = ({ text }: { text: string }) => <span className="ds-media__title" title={text}>{text}</span>;
export const NO_MEDIA = "No photos, clips or video yet.";
export const NOTHING_TO_DO = "Nothing to do at this step.";

/**
 * The Media section (plan 0098): photos, clips, then the final video and CapCut as tiles. An uploaded final plays; an external final or CapCut is a link tile whose preview opens it in a new tab.
 * An uploaded CapCut zip has no preview, so it stays a download link. `grid` (the Editor Task Modal): a 4-column grid of 16:9 tiles, each clip with the play overlay.
 */
export function VideoMedia({ video, grid = false }: { video: EditorVideo; grid?: boolean }) {
  const uploadedFinal = !!video.finalUrl && !!footageIdOf(video.finalUrl), uploadedCapcut = !!video.capcutUrl && !!footageIdOf(video.capcutUrl);
  const tiles = [...(video.finalUrl ? [<MediaThumbnail key="final" kind={uploadedFinal ? "clip" : "link"} url={video.finalUrl} label="Final video" playable={grid}><Caption text="Final video" /></MediaThumbnail>] : []),
    ...(video.capcutUrl && !uploadedCapcut ? [<MediaThumbnail key="capcut" kind="link" url={video.capcutUrl} label="CapCut"><Caption text="CapCut" /></MediaThumbnail>] : [])];
  const media = video.photos.length + video.clips.length + tiles.length > 0;
  return (
    <ModalSection variant="plain" title="Media">
      {media || uploadedCapcut
        ? <div className="video-card__form">
          {media && <MediaStrip label="Photos, clips and video" columns={grid ? 4 : undefined}>
            {video.photos.map((url, index) => <MediaThumbnail key={url + index} kind={footageKind(url, true)} url={url} label={`Photo ${index + 1}`} />)}
            {video.clips.map((clip, index) => <ClipItem key={clip.url + index} clip={clip} number={index + 1} playable={grid} />)}
            {tiles}
          </MediaStrip>}
          {uploadedCapcut && <p><a className="player-link" href={video.capcutUrl!} download>Download CapCut project <Icon name="download" size={14} /></a></p>}
        </div>
        : <p className="muted">{NO_MEDIA}</p>}
    </ModalSection>
  );
}

/** The admin card's body: Details, Media, Actions, in that order (Activity follows, plan 0098). Pure: it takes the video as the board has it and fetches nothing. The editor's is `EditorTaskBody`. */
export function VideoDetail({ view, onDone }: { view: Extract<VideoCardView, { kind: "admin" }>; onDone: () => void }) {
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
 * The Editor Task Modal's body (portal 0.147.1, after the editor portal mockup): Details as a compact grid, Media as a 4-column grid, then the step's deliverables.
 * Editing and Revision: Final video and CapCut project side by side, in the form the footer's Send for final check submits (`formId`). Final check: a status card, and the CapCut
 * replacement as before. Player review: the CapCut replacement. To Start and Done: no deliverables. Activity follows (`VideoActivityPane`).
 */
export function EditorTaskBody({ video, task, formId, onDone }: { video: EditorVideo; task: EditorTask; formId: string; onDone: () => void }) {
  const capcutOnly = CAPCUT_STATUSES.includes(video.status) && !editing(video.status);
  return (
    <>
      <ModalSection variant="plain" title="Details"><DetailGrid aria-label="Video details" columns={3} items={editorDetails(video)} /></ModalSection>
      <VideoMedia video={video} grid />
      {editing(video.status) && <ModalSection variant="plain" title="Deliverables">
        <form id={formId} className="video-card__form" noValidate onSubmit={event => { event.preventDefault(); task.submit(); }}>
          <ColumnGrid columns={2} aria-label="Deliverables">
            <EditItemField videoId={video.id} kind="final" label="Final video" item={task.final} setItem={task.setFinal} />
            <EditItemField videoId={video.id} kind="capcut" label="CapCut project" optional={task.hasCapcut ? "Already added: a new one replaces it" : undefined} item={task.capcut} setItem={task.setCapcut} />
          </ColumnGrid>
        </form>
      </ModalSection>}
      {capcutOnly && <ModalSection variant="plain" title="Deliverables">
        {video.status === "final_review" && <TaskStatusCard title={FINAL_CHECK_TITLE} description={FINAL_CHECK_TEXT} badge={editorStatusBadge(video.status)} />}
        <CapcutForm video={video} onDone={onDone} />
      </ModalSection>}
    </>
  );
}

/** The footer's primary action for the step, on the right, with its notice under it: Start editing (To Start), Send for final check (Editing, Revision); null at any other step. */
export function editorTaskFooter(video: EditorVideo, task: EditorTask, formId: string): ReactNode {
  if (video.status === "ready_for_editing") return <><Button type="button" disabled={task.start.busy} onClick={() => void task.start.run()}>Start editing</Button><Notice text={task.start.problem} /></>;
  if (editing(video.status)) return <><Button type="submit" form={formId} disabled={task.send.busy || !task.ready}>Send for final check</Button><Notice text={task.send.problem} /></>;
  return null;
}

/** The body and the footer together without the dialog, for the markup tests (the dialog renders into a portal). */
export function EditorTaskView({ video, onDone }: { video: EditorVideo; onDone: () => void }) {
  const task = useEditorTask(video, onDone), formId = "editor-task-form", footer = editorTaskFooter(video, task, formId);
  return <><EditorTaskBody video={video} task={task} formId={formId} onDone={onDone} />{footer && <ModalFooter align="end">{footer}</ModalFooter>}</>;
}

/** The Editor Task Modal: the board's name and the status above the player's name, the clip note under it, the body, Activity, and the step's action in the footer. */
function EditorTaskModal({ video, activity, onDone, onRetry, onClose }: { video: EditorVideo; activity: VideoActivityState; onDone: () => void; onRetry: () => void; onClose: () => void }) {
  const task = useEditorTask(video, onDone), formId = `editor-task-${useId().replaceAll(":", "")}`;
  return (
    <Modal open size="2xl" title={video.playerName} layout="panel" onClose={onClose} description={video.clipNote || undefined} footer={editorTaskFooter(video, task, formId)} footerAlign="end"
      eyebrow={<><span>{EDITOR_BOARD_LABEL}</span><span aria-hidden="true">/</span>{editorStatusBadge(video.status)}</>}>
      <EditorTaskBody video={video} task={task} formId={formId} onDone={onDone} />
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
  const done = useCallback(() => { void (async () => { await onChanged(); await load(); })(); }, [onChanged, load]);
  if (view.kind === "editor") return <EditorTaskModal video={view.video} activity={activity.state} onDone={done} onRetry={() => void load()} onClose={onClose} />;
  return (
    <Modal open size="2xl" title={view.video.playerName} layout="panel" onClose={onClose} description={view.video.clipNote || undefined}
      eyebrow={<><span>Videos</span><span aria-hidden="true">/</span><StatusBadge>{VIDEO_STATUS_LABEL[view.video.status]}</StatusBadge></>}>
      <VideoDetail view={view} onDone={done} />
      <VideoActivityPane state={activity.state} onRetry={() => void load()} />
    </Modal>
  );
}
