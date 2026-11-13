"use client";
import { useCallback, useEffect, useState } from "react";
import { ActivityTable, Alert, Button, Dropdown, FormField, Icon, Input, MediaStrip, MediaThumbnail, Modal, ModalSection, StatusBadge, TextareaField } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { manilaTime } from "@/lib/player-sync";
import { CAPCUT_STATUSES, NOTE_MAX, NO_EDITORS, REASSIGN_STATUSES, NO_CV, VIDEO_STATUS_LABEL, assignmentTimeline, revisionLabel } from "@/lib/video";
import type { AdminVideo, EditorVideo, VideoActivity, VideoClip, VideoEditor } from "@/lib/video";
import { footageIdOf } from "@/lib/video-files";

/**
 * The back of a video card (plan 0089), after Trello's: a two-pane modal with the video's details, links and actions on the left and its activity history on the right.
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

/** A clip as a thumbnail, with its title under the tile, its length on it and its timestamps under the title (issue #88). */
export function ClipItem({ clip, number }: { clip: VideoClip; number: number }) {
  return (
    <MediaThumbnail kind={footageKind(clip.url, false)} url={clip.url} label={`Clip ${number}`} title={clip.title || undefined} durationSeconds={clip.durationSeconds}>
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

function AssignForm({ video, editors, onDone }: { video: AdminVideo; editors: readonly VideoEditor[]; onDone: () => void }) {
  const action = useVideoAction(`/api/videos/${encodeURIComponent(video.id)}/assign`, onDone, onDone);
  return (
    <div className="video-card__form">
      <p className="muted">Next assigns an eligible editor. 24-48 hours from assignment.</p>
      <Button type="button" size="small" disabled={action.busy || !editors.length} onClick={() => void action.run({})}>Next</Button>
      <Notice text={action.problem} />
      {!editors.length && <Alert tone="info">{NO_EDITORS}</Alert>}
    </div>
  );
}

function ChangeEditorForm({ video, editors, onDone }: { video: AdminVideo; editors: readonly VideoEditor[]; onDone: () => void }) {
  const [editorId, setEditorId] = useState(""), action = useVideoAction(`/api/videos/${encodeURIComponent(video.id)}/assign`, onDone, onDone);
  const options = editors.filter(editor => editor.id !== video.assignedEditorId);
  return (
    <form className="video-card__form" onSubmit={event => { event.preventDefault(); void action.run({ action: "reassign", editorId, expectedEditorId: video.assignedEditorId, expectedStatus: video.status }); }}>
      <FormField label="Change editor" help="The current stage and original deadline stay the same.">
        <Dropdown options={options.map(editor => ({ value: editor.id, label: editor.name }))} value={editorId} onChange={setEditorId} placeholder="Choose an editor" disabled={action.busy || !options.length} />
      </FormField>
      <Button type="submit" size="small" variant="secondary" disabled={action.busy || !options.some(editor => editor.id === editorId)}>Change editor</Button>
      <Notice text={action.problem} />
      {!options.length && <Alert tone="info">No other eligible editors. Add Highlight Editors access to an active staff member in Users.</Alert>}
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

function StartButton({ video, onDone }: { video: EditorVideo; onDone: () => void }) {
  const action = useVideoAction(`/api/videos/${encodeURIComponent(video.id)}/start`, onDone);
  return <div className="video-card__form"><Button type="button" size="small" disabled={action.busy} onClick={() => void action.run()}>Start editing</Button><Notice text={action.problem} /></div>;
}

function FinalForm({ video, onDone }: { video: EditorVideo; onDone: () => void }) {
  const [finalUrl, setFinalUrl] = useState(""), [capcutUrl, setCapcutUrl] = useState(""), action = useVideoAction(`/api/videos/${encodeURIComponent(video.id)}/final`, onDone);
  return (
    <form className="video-card__form" noValidate onSubmit={event => { event.preventDefault(); void action.run({ finalUrl, ...(capcutUrl ? { capcutUrl } : {}) }); }}>
      <FormField label="Final video link"><Input type="url" value={finalUrl} onChange={event => setFinalUrl(event.target.value)} /></FormField>
      <FormField label="CapCut link" markOptional><Input type="url" value={capcutUrl} onChange={event => setCapcutUrl(event.target.value)} /></FormField>
      <Button type="submit" size="small" disabled={action.busy}>Send for final check</Button>
      <Notice text={action.problem} />
    </form>
  );
}

function CapcutForm({ video, onDone }: { video: EditorVideo; onDone: () => void }) {
  // The video stays at its step after a save, so this form stays too: a save that worked empties its own field.
  const [capcutUrl, setCapcutUrl] = useState(""), action = useVideoAction(`/api/videos/${encodeURIComponent(video.id)}/final`, () => { setCapcutUrl(""); onDone(); });
  return (
    <form className="video-card__form" noValidate onSubmit={event => { event.preventDefault(); void action.run({ capcutUrl }); }}>
      <FormField label="CapCut link"><Input type="url" value={capcutUrl} onChange={event => setCapcutUrl(event.target.value)} /></FormField>
      <Button type="submit" size="small" variant="secondary" disabled={action.busy}>Save CapCut link</Button>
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
    if (view.video.assignedEditorId && REASSIGN_STATUSES.some(status => status === video.status)) return <ChangeEditorForm key={view.video.assignedEditorId} video={view.video} editors={view.editors} onDone={onDone} />;
    if (video.status === "final_review") return <FinalCheckForm video={view.video} onDone={onDone} />;
    return null;
  }
  if (video.status === "ready_for_editing") return <StartButton video={video} onDone={onDone} />;
  if (video.status === "editing" || video.status === "revision") return <FinalForm video={video} onDone={onDone} />;
  if (CAPCUT_STATUSES.includes(video.status)) return <CapcutForm video={video} onDone={onDone} />;
  return null;
}
export const NOTHING_TO_DO = "Nothing to do at this step.";

/** The left pane: Details, Links, Actions, in that order. Pure: it takes the video as the board has it and fetches nothing. */
export function VideoDetail({ view, onDone }: { view: VideoCardView; onDone: () => void }) {
  const { video } = view, admin = view.kind === "admin" ? view.video : null;
  // A Missing Files video's note is the move's note too, so it shows once, as Missing.
  const missing = admin && admin.status === "files_missing" ? admin.missingFilesNote : null;
  const revisions = revisionLabel(video.revisionCount);
  const links = [...(video.finalUrl ? [<li key="final"><OpenLink href={video.finalUrl} label="Final video" /></li>] : []),
    ...(video.capcutUrl ? [<li key="capcut"><OpenLink href={video.capcutUrl} label="CapCut" /></li>] : [])];
  const footage = video.photos.length + video.clips.length > 0;
  const actions = videoActions(view, onDone);
  return (
    <>
      <ModalSection icon="requests" title="Details">
        {admin && <p><a className="player-link" href={`/players/${encodeURIComponent(admin.contactId)}`}>Open player <Icon name="arrow-right" size={14} /></a></p>}
        <dl className="video-detail__facts">
          <div><dt>On-screen label</dt><dd>{video.onScreenLabel || "None"}</dd></div>
          <div><dt>Clip note</dt><dd>{video.clipNote || "None"}</dd></div>
          <div><dt>Editor</dt><dd>{video.editorName ?? "Unassigned"}</dd></div>
          {video.assignedAt && <div><dt>Timeline</dt><dd>{assignmentTimeline(video.assignedAt)}</dd></div>}
          {revisions && <div><dt>Revisions</dt><dd>{video.revisionCount} of 3</dd></div>}
          {admin && <div><dt>CV</dt><dd>{admin.cvUrl ? <OpenLink href={admin.cvUrl} label="Open CV" /> : NO_CV}</dd></div>}
          {missing && <div className="video-detail__note"><dt>Missing</dt><dd>{missing}</dd></div>}
          {!missing && video.latestNote && <div className="video-detail__note"><dt>Note</dt><dd>{video.latestNote}</dd></div>}
        </dl>
      </ModalSection>
      <ModalSection icon="paperclip" title="Links">
        {footage || links.length ? <div className="video-card__form"><FootageStrip photos={video.photos} clips={video.clips} />{links.length > 0 && <ul className="video-detail__links">{links}</ul>}</div> : <p className="muted">No links yet.</p>}
      </ModalSection>
      <ModalSection icon="bolt" title="Actions">
        {actions ?? <p className="muted">{NOTHING_TO_DO}</p>}
      </ModalSection>
    </>
  );
}

export type VideoActivityState = { status: "loading" } | { status: "failed" } | { status: "ready"; rows: readonly VideoActivity[] };

/** The right pane: the history as the server answered it for this viewer, in two columns. The retry's notice sits under its button. */
export function VideoActivityPane({ state, onRetry }: { state: VideoActivityState; onRetry: () => void }) {
  return (
    <ModalSection icon="clock" title="Activity">
      {state.status === "loading" && <p className="muted" role="status">Loading activity…</p>}
      {state.status === "failed" && <div className="video-card__form"><Button type="button" variant="secondary" size="small" onClick={onRetry}>Try again</Button><Alert tone="error">The activity could not be loaded.</Alert></div>}
      {state.status === "ready" && <ActivityTable label="Video activity" emptyText="No activity yet."
        rows={state.rows.map(row => ({ id: row.id, time: manilaTime(row.at), dateTime: row.at, activity: `${row.actor}: ${row.text}`, detail: row.note ?? undefined }))} />}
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
export function VideoCardModal({ view, columnTitle, onChanged, onClose }: { view: VideoCardView; columnTitle: string; onChanged: () => unknown; onClose: () => void }) {
  const activity = useVideoActivity(view.video.id), { load } = activity;
  const done = useCallback(() => { void (async () => { await onChanged(); await load(); })(); }, [onChanged, load]);
  return (
    <Modal open size="2xl" title={view.video.playerName} onClose={onClose}
      eyebrow={<><span className="video-modal__list"><Icon name="board" size={14} />{columnTitle}</span><StatusBadge>{VIDEO_STATUS_LABEL[view.video.status]}</StatusBadge></>}
      aside={<VideoActivityPane state={activity.state} onRetry={() => void load()} />}>
      <VideoDetail view={view} onDone={done} />
    </Modal>
  );
}
