"use client";
import { useEffect, useState } from "react";
import { Alert, Button, FormField, Icon, Input, KanbanBoard, MediaThumbnail, Modal, Progress, StatusBadge, TextareaField, UploadDropzone } from "@fxp/design-system";
import type { StatusTone } from "@fxp/design-system";
import { CLIPS_MAX, CLIP_TITLE_MAX, LABEL_MAX, MAX_REVISIONS, NOTE_MAX, PHOTOS_MAX, PHOTOS_MIN, PLAYER_CARD_ID, PLAYER_CARD_TITLE, PLAYER_EDITABLE, PLAYER_VIDEO_LABEL, TIMESTAMPS_MAX, playerBoardColumns, playerBoardStatus } from "@/lib/video";
import { CLIP_ACCEPT, CLIP_TYPE_LABEL, ONE_MINUTE, PHOTO_ACCEPT, PHOTO_TYPE_LABEL, clipLength, footageIdOf, maxBytesOf } from "@/lib/video-files";
import type { FootageKind, FootageUpload } from "@/lib/video-files";
import type { PlayerVideo, PlayerVideoCardData, VideoClip, VideoStatus } from "@/lib/video";
import { BoardState, Notice, OpenLink, useBoard, useVideoAction } from "./video-boards";
import { FootageStrip, footageKind } from "./video-card-modal";

/**
 * The player's Video Highlights tab (plan 0091, after plan 0076 PR B's card): a read-only board of the player's one video, in the player's own words.
 * The card cannot be dragged; it opens a modal with what the video's step needs (the submit form, approve, a revision), the same forms and requests as before.
 * Without a video, a "Send your footage" button above the board opens the submit form. Every rule is on the server; this only shows what `GET /api/player/video` answered.
 * Notices sit under the button that triggered them, and typed answers stay in the form when a submission is refused. `PlayerVideoBoardView` and `PlayerVideoDetail` fetch nothing, so the markup tests render them directly.
 */
const SUBMIT_PATH = "/api/player/video", UPLOAD_PATH = "/api/player/video/upload", DECISION_PATH = "/api/player/video/decision";
const STATUS_TEXT: Partial<Record<VideoStatus, string>> = {
  admin_review: "An admin is checking your footage.",
  ready_for_editing: "Your footage has been accepted and an editor is on it.",
  editing: "Your footage has been accepted and an editor is on it.",
  final_review: "Your footage has been accepted and an editor is on it.",
  revision: "The editor is working on your changes.",
  done: "You approved this video.",
};
const statusTone = (status: VideoStatus): StatusTone => (status === "done" ? "success" : status === "files_missing" || status === "player_review" ? "warning" : "info");

type Upload = { name: string; progress: number; problem: string };
/** A photo or clip row of the form: an uploaded file's portal link (empty while it uploads), or a link the player types. A clip also has its title, timestamps and the length read from its file. */
type Row = { key: string; source: "upload" | "link"; url: string; upload?: Upload; title: string; timestamps: string; durationSeconds: number | null };
let rowKeys = 0;
const newRow = (source: Row["source"], extra: Partial<Row> = {}): Row => ({ key: `row-${++rowKeys}`, source, url: "", title: "", timestamps: "", durationSeconds: null, ...extra });
const rowOf = (url: string, clip?: VideoClip): Row => newRow(footageIdOf(url) ? "upload" : "link", { url, title: clip?.title ?? "", timestamps: clip?.timestamps ?? "", durationSeconds: clip?.durationSeconds ?? null });
const UPLOAD_FAILED = "The file could not be uploaded. Try again.";
export const CLIP_RULE = "A clip under 1 minute needs a title. A clip of 1 minute or longer needs timestamps, such as \"0:05 - 0:10 Good one-on-one dribbling, 0:15 - 0:20 Strong finish\". A linked clip needs a title.";

/** Sends one file to the upload route, with progress. XHR, because `fetch` reports no upload progress. */
function sendFile(file: File, onProgress: (percent: number) => void): Promise<FootageUpload> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", UPLOAD_PATH);
    xhr.setRequestHeader("content-type", file.type);
    xhr.upload.onprogress = event => { if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100)); };
    xhr.onload = () => {
      let body: { error?: string } & Partial<FootageUpload> = {};
      try { body = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
      if (xhr.status >= 200 && xhr.status < 300 && body.url) resolve(body as FootageUpload);
      else reject(new Error(body.error || UPLOAD_FAILED));
    };
    xhr.onerror = () => reject(new Error(UPLOAD_FAILED));
    xhr.send(file);
  });
}

/** The clip's length in whole seconds from its metadata, read in the browser; undefined when the browser cannot read it. */
function readDuration(file: File): Promise<number | null> {
  return new Promise(resolve => {
    const video = document.createElement("video"), url = URL.createObjectURL(file);
    let settled = false;
    const done = (seconds: number | null) => { if (settled) return; settled = true; URL.revokeObjectURL(url); resolve(seconds); };
    video.preload = "metadata";
    video.onloadedmetadata = () => done(Number.isFinite(video.duration) ? Math.floor(video.duration) : null);
    video.onerror = () => done(null);
    setTimeout(() => done(null), 15_000);
    video.src = url;
  });
}

/** Whether a row shows a thumbnail: an upload always does (a placeholder while it uploads), a typed link once it is a full http(s) URL. */
function rowThumb(row: Row) {
  if (row.source === "upload") return true;
  try { return /^https?:$/.test(new URL(row.url.trim()).protocol); } catch { return false; }
}

/** The photo or clip list: a file picker (several at once) and "Add a link", then a row per item. A refused choice shows under the picker, a failed upload under its row. */
function FootageList({ kind, rows, setRows, max, legend, intro }: { kind: FootageKind; rows: Row[]; setRows: (update: (rows: Row[]) => Row[]) => void; max: number; legend?: string; intro?: string }) {
  const [refused, setRefused] = useState(""), photo = kind === "photo", name = photo ? "Photo" : "Clip", left = max - rows.length;
  const patch = (key: string, change: Partial<Row>) => setRows(current => current.map(row => (row.key === key ? { ...row, ...change } : row)));
  function upload(files: File[]) {
    setRefused("");
    const added = files.map(file => newRow("upload", { upload: { name: file.name, progress: 0, problem: "" } }));
    setRows(current => [...current, ...added]);
    added.forEach((row, index) => {
      const file = files[index];
      void (async () => {
        const durationSeconds = photo ? null : await readDuration(file);
        try {
          const answer = await sendFile(file, progress => setRows(current => current.map(item => (item.key === row.key && item.upload ? { ...item, upload: { ...item.upload, progress } } : item))));
          patch(row.key, { url: answer.url, durationSeconds, upload: { name: file.name, progress: 100, problem: "" } });
        } catch (error) {
          patch(row.key, { upload: { name: file.name, progress: 0, problem: error instanceof Error ? error.message : UPLOAD_FAILED } });
        }
      })();
    });
  }
  return (
    <fieldset className="video-card__form">
      <legend>{legend ?? (photo ? `Photos (${PHOTOS_MIN} or ${PHOTOS_MAX})` : `Clips (up to ${CLIPS_MAX})`)}</legend>
      {intro && <p>{intro}</p>}
      {!photo && <p className="fine">{CLIP_RULE}</p>}
      {rows.map((row, index) => (
        <div key={row.key} className="video-card__form">
          <div className="ds-media-row">
            {rowThumb(row)
              ? <MediaThumbnail size="sm" kind={row.url ? footageKind(row.url.trim(), photo) : photo ? "photo" : "clip"} url={row.url.trim()} label={`${name} ${index + 1}`} durationSeconds={photo ? null : row.durationSeconds} />
              : <span className="ds-media-row__empty" />}
            <div className="ds-media-row__fields">
              {row.source === "link"
                ? <FormField label={`${name} link ${index + 1}`}><Input type="url" value={row.url} onChange={event => patch(row.key, { url: event.target.value })} /></FormField>
                : <p><Icon name={photo ? "file-image" : "film"} size={14} /> {row.upload?.name ?? `Uploaded ${name.toLowerCase()} ${index + 1}`}
                  {row.url ? <> <OpenLink href={row.url} label="Open" /></> : null}
                  {row.durationSeconds !== null ? ` (${clipLength(row.durationSeconds)})` : ""}</p>}
              {row.upload && !row.url && !row.upload.problem && <Progress value={row.upload.progress} label={`Uploading ${row.upload.name}`} />}
              {!photo && <>
                <FormField label={`Clip ${index + 1} title`} markOptional={row.durationSeconds !== null && row.durationSeconds >= ONE_MINUTE}><Input value={row.title} maxLength={CLIP_TITLE_MAX} onChange={event => patch(row.key, { title: event.target.value })} /></FormField>
                <FormField label={`Clip ${index + 1} timestamps`} markOptional={row.durationSeconds === null || row.durationSeconds < ONE_MINUTE} help="For example: 0:05 - 0:10 Good one-on-one dribbling, 0:15 - 0:20 Strong finish">
                  <TextareaField value={row.timestamps} maxLength={TIMESTAMPS_MAX} rows={2} onChange={event => patch(row.key, { timestamps: event.target.value })} />
                </FormField>
              </>}
            </div>
          </div>
          <Button type="button" size="small" variant="secondary" icon="close" onClick={() => setRows(current => current.filter(item => item.key !== row.key))}>Remove {name.toLowerCase()} {index + 1}</Button>
          <Notice text={row.upload?.problem ?? ""} />
        </div>
      ))}
      <UploadDropzone label={photo ? "Upload photos" : "Upload clips"} accept={photo ? PHOTO_ACCEPT : CLIP_ACCEPT} typeLabel={photo ? PHOTO_TYPE_LABEL : CLIP_TYPE_LABEL} maxFiles={Math.max(1, left)} maxBytes={maxBytesOf(kind)}
        help={photo ? "JPG, PNG or WebP, up to 10 MB each. Uploads start when you choose them." : "MP4, MOV or WebM, up to 100 MB each. Uploads start when you choose them."}
        prompt={photo ? "Drag your photos here, or choose files" : "Drag your clips here, or choose files"} value={[]} onChange={upload} onReject={setRefused} disabled={left < 1} />
      <Notice text={refused} />
      <Button type="button" size="small" variant="secondary" icon="plus" disabled={left < 1} onClick={() => setRows(current => [...current, newRow("link")])}>Add a {name.toLowerCase()} link</Button>
    </fieldset>
  );
}

const filled = (rows: readonly Row[]) => rows.filter(row => row.url.trim());
const clipBody = (rows: readonly Row[]) => filled(rows).map(row => ({ url: row.url.trim(), title: row.title, timestamps: row.timestamps, ...(row.durationSeconds !== null ? { durationSeconds: row.durationSeconds } : {}) }));
/** Still uploading, or an upload failed (never dropped silently, sol-loop S1). */
const uploadState = (rows: readonly Row[]) => ({
  uploading: rows.some(row => row.source === "upload" && !row.url && !row.upload?.problem),
  failed: rows.some(row => row.source === "upload" && !row.url && Boolean(row.upload?.problem)),
});
const UPLOAD_FAILED_NOTICE = "An upload failed. Remove it or upload the file again before sending.";

function SubmissionForm({ video, onDone }: { video?: PlayerVideo; onDone: () => void }) {
  const [photos, setPhotos] = useState(() => (video?.photos ?? []).map(url => rowOf(url))), [clips, setClips] = useState(() => (video?.clips ?? []).map(clip => rowOf(clip.url, clip)));
  const [onScreenLabel, setLabel] = useState(video?.onScreenLabel ?? ""), [clipNote, setClipNote] = useState(video?.clipNote ?? "");
  const action = useVideoAction(SUBMIT_PATH, onDone);
  const { uploading, failed } = uploadState([...photos, ...clips]);
  const body = () => ({ photos: filled(photos).map(row => row.url.trim()), clips: clipBody(clips), onScreenLabel, clipNote });
  return (
    <form className="video-card__form" noValidate onSubmit={event => { event.preventDefault(); if (!uploading && !failed) void action.run(body()); }}>
      <FootageList kind="photo" rows={photos} setRows={setPhotos} max={PHOTOS_MAX} />
      <FootageList kind="clip" rows={clips} setRows={setClips} max={CLIPS_MAX} />
      <FormField label="Clip note" markOptional help="Your jersey color and number."><TextareaField value={clipNote} maxLength={NOTE_MAX} rows={3} onChange={event => setClipNote(event.target.value)} /></FormField>
      <FormField label="On-screen label" markOptional help={`Text for the video, such as "Header goal".`}><Input value={onScreenLabel} maxLength={LABEL_MAX} onChange={event => setLabel(event.target.value)} /></FormField>
      <Button type="submit" size="small" disabled={action.busy || uploading || failed}>{uploading ? "Uploading…" : "Send for review"}</Button>
      <Notice text={failed ? UPLOAD_FAILED_NOTICE : action.problem} />
    </form>
  );
}

function ApproveButton({ onDone }: { onDone: () => void }) {
  const action = useVideoAction(DECISION_PATH, onDone);
  return <div className="video-card__form"><Button type="button" size="small" disabled={action.busy} onClick={() => void action.run({ decision: "approve" })}>Approve video</Button><Notice text={action.problem} /></div>;
}

/** The revision request: the note, and optional clips the player forgot (plan 0096), up to `CLIPS_MAX` on the whole video. */
function RevisionForm({ left, existingClips, onDone }: { left: number; existingClips: number; onDone: () => void }) {
  const [note, setNote] = useState(""), [clips, setClips] = useState<Row[]>([]), action = useVideoAction(DECISION_PATH, onDone);
  const { uploading, failed } = uploadState(clips);
  return (
    <form className="video-card__form" onSubmit={event => { event.preventDefault(); if (!uploading && !failed) void action.run({ decision: "revise", note, clips: clipBody(clips) }); }}>
      <FormField label="What should change" help={`${left} of ${MAX_REVISIONS} revision requests left.`}><TextareaField value={note} maxLength={NOTE_MAX} rows={3} onChange={event => setNote(event.target.value)} /></FormField>
      <FootageList kind="clip" rows={clips} setRows={setClips} max={Math.max(0, CLIPS_MAX - existingClips)} legend="Add clips (optional)" intro="Forgot a clip? Add it here." />
      <Button type="submit" size="small" variant="secondary" disabled={action.busy || uploading || failed}>{uploading ? "Uploading…" : "Request a revision"}</Button>
      <Notice text={failed ? UPLOAD_FAILED_NOTICE : action.problem} />
    </form>
  );
}

/** The modal's body for the card: a portal video at its status, or a GHL video link (`complete`). Only what the server sent: no ID, editor, CapCut link or staff note exists here. */
export function PlayerVideoDetail({ card, onDone }: { card: PlayerVideoCardData; onDone: () => void }) {
  if (card.state === "complete") return <div className="video-player-card"><p>Your highlight video is complete.</p><OpenLink href={card.videoUrl} label="Open video" /></div>;
  if (card.state !== "video") return null;
  const { video, support } = card, text = STATUS_TEXT[video.status], editable = PLAYER_EDITABLE.includes(video.status), used = MAX_REVISIONS - video.revisionsLeft;
  return (
    <div className="video-player-card">
      {text && <p>{text}</p>}
      {(video.finalUrl || (video.status !== "done" && used > 0)) && (
        <dl className="player-info">
          {video.finalUrl && <div><dt>Final video</dt><dd>{footageIdOf(video.finalUrl)
            ? <MediaThumbnail kind="clip" url={video.finalUrl} label="Your final video" title="Play your final video" />
            : <OpenLink href={video.finalUrl} label="Open final video" />}</dd></div>}
          {video.status !== "done" && used > 0 && <div><dt>Revision requests</dt><dd>{used} of {MAX_REVISIONS} used</dd></div>}
        </dl>
      )}
      {video.missingFilesNote && <Alert tone="warning" title="What is missing">{video.missingFilesNote}</Alert>}
      {editable
        ? <SubmissionForm video={video} onDone={onDone} />
        : <div className="video-card">{video.onScreenLabel && <p><strong>On-screen label:</strong> {video.onScreenLabel}</p>}{video.clipNote && <p><strong>Clip note:</strong> {video.clipNote}</p>}<FootageStrip photos={video.photos} clips={video.clips} /></div>}
      {video.status === "player_review" && (
        <div className="video-card__form">
          <p>{video.revisionsLeft > 0 ? "Watch your video, then approve it or ask for changes." : "Watch your video, then approve it."}</p>
          <ApproveButton onDone={onDone} />
          {video.revisionsLeft > 0
            ? <RevisionForm left={video.revisionsLeft} existingClips={video.clips.length} onDone={onDone} />
            : <p>You have used all {MAX_REVISIONS} revision requests. You can approve this video, or contact an admin {support ? `at ${support}` : "using the details in your Welcome guide"}.</p>}
        </div>
      )}
    </div>
  );
}

/** The card's modal: one pane, with only the player's status above the title (plan 0098). It stays open after an action and follows the card; the body is keyed by status, so a new step starts with fresh forms. */
function PlayerVideoModal({ card, status, onChanged, onClose }: { card: PlayerVideoCardData; status: VideoStatus; onChanged: () => unknown; onClose: () => void }) {
  return (
    <Modal open size="lg" title={PLAYER_CARD_TITLE} onClose={onClose}
      eyebrow={<StatusBadge tone={statusTone(status)}>{PLAYER_VIDEO_LABEL[status]}</StatusBadge>}>
      <PlayerVideoDetail key={status} card={card} onDone={() => void onChanged()} />
    </Modal>
  );
}

/** Puts focus on the card's title once the dialog's own hand-back has run (it is on a timer too) and found nothing: after an action the card is a new node, or the button that opened the dialog is gone. */
function focusCard() {
  setTimeout(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    document.querySelector<HTMLElement>(`[data-card-id="${PLAYER_CARD_ID}"] [data-kanban-open]`)?.focus({ preventScroll: true });
  }, 60);
}

export function PlayerVideoBoardView({ card, onChanged }: { card: PlayerVideoCardData; onChanged: () => unknown }) {
  const [open, setOpen] = useState(false), [sending, setSending] = useState(false);
  const status = playerBoardStatus(card);
  // The card left the board (it cannot in a real run, but a reload may say so): its modal has nothing to show. Likewise the form goes once footage is in.
  useEffect(() => { if (open && !status) setOpen(false); }, [open, status]);
  useEffect(() => { if (sending && card.state !== "form") setSending(false); }, [sending, card.state]);
  const columns = playerBoardColumns(card).map(column => ({ ...column, cards: column.cards.map(item => ({ ...item, onOpen: () => setOpen(true) })) }));
  const cvUrl = card.state === "not_ready" ? "" : card.cvUrl;
  return (
    <section className="video-player-card player-video-board" aria-labelledby="player-video-title">
      <h2 id="player-video-title" className="sr-only">Video Highlights</h2>
      {card.state === "not_ready" && <p className="muted">Your profile is being set up. You can send your footage here once it is ready.</p>}
      {card.state === "complete" && <p>Your highlight video is complete. Open the card in Done to watch it.</p>}
      {card.state === "video" && <p>Your video moves along the board as it goes through each step. Open the card to see where it stands.</p>}
      {(card.state === "form" || card.state === "video") && (cvUrl
        ? <p>Your CV goes with your footage: <OpenLink href={cvUrl} label="Open CV" /></p>
        : card.state === "form" && <p className="muted">No CV on file yet. You can still send your footage.</p>)}
      {card.state === "form" && (
        <div className="video-card__form">
          <p>Upload or link 2 or 3 photos and your video clips. An admin checks them before an editor starts.</p>
          <Button type="button" icon="upload" onClick={() => setSending(true)}>Send your footage</Button>
        </div>
      )}
      <KanbanBoard label="Your video" columns={columns} emptyText="Nothing here." pannable />
      {sending && card.state === "form" && (
        <Modal open size="lg" title="Send your footage" onClose={() => setSending(false)}>
          <SubmissionForm onDone={() => { setSending(false); void (async () => { await onChanged(); focusCard(); })(); }} />
        </Modal>
      )}
      {open && status && <PlayerVideoModal card={card} status={status} onChanged={onChanged} onClose={() => { setOpen(false); focusCard(); }} />}
    </section>
  );
}

/** The tab's loader: the player's own video from the session's contact, as `PlayerVideoCard` loaded it before. */
export function PlayerVideoBoard() {
  const { data, problem, load } = useBoard<PlayerVideoCardData>("/api/player/video", "Your video could not be loaded.");
  if (!data) return <BoardState problem={problem} onRetry={() => void load()} />;
  return <PlayerVideoBoardView card={data} onChanged={load} />;
}

/**
 * Issue #143: the wizard's Video highlights step. The same forms and requests as the board's modals, shown in the content area instead of in a modal:
 * the submit form before footage is sent, then the video's status with what its step needs (`PlayerVideoDetail`). Fetches nothing, for the markup tests.
 */
export function PlayerVideoStepView({ card, onChanged }: { card: PlayerVideoCardData; onChanged: () => unknown }) {
  const status = playerBoardStatus(card), cvUrl = card.state === "not_ready" ? "" : card.cvUrl;
  return (
    <section className="video-player-card player-video-step" aria-labelledby="player-video-step-title">
      <h2 id="player-video-step-title" className="sr-only">Your video</h2>
      {card.state === "not_ready" && <p className="muted">Your profile is being set up. You can send your footage here once it is ready.</p>}
      {status && <p><StatusBadge tone={statusTone(status)}>{PLAYER_VIDEO_LABEL[status]}</StatusBadge></p>}
      {(card.state === "form" || card.state === "video") && (cvUrl
        ? <p>Your CV goes with your footage: <OpenLink href={cvUrl} label="Open CV" /></p>
        : card.state === "form" && <p className="muted">No CV on file yet. You can still send your footage.</p>)}
      {card.state === "form" && <><p>Upload or link 2 or 3 photos and your video clips. An admin checks them before an editor starts.</p><SubmissionForm onDone={() => void onChanged()} /></>}
      {(card.state === "video" || card.state === "complete") && <PlayerVideoDetail key={status ?? "complete"} card={card} onDone={() => void onChanged()} />}
    </section>
  );
}

/** The step's loader: the player's own video, as the board loads it. `onChanged` runs after a reload, so the wizard can refresh its step states. */
export function PlayerVideoStep({ onChanged }: { onChanged?: () => void }) {
  const { data, problem, load } = useBoard<PlayerVideoCardData>("/api/player/video", "Your video could not be loaded.");
  if (!data) return <BoardState problem={problem} onRetry={() => void load()} />;
  return <PlayerVideoStepView card={data} onChanged={async () => { await load(); onChanged?.(); }} />;
}
