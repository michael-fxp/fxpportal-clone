"use client";
import { useEffect, useState } from "react";
import { Alert, Button, FormField, Icon, Input, KanbanBoard, Modal, StatusBadge, TextareaField } from "@fxp/design-system";
import type { StatusTone } from "@fxp/design-system";
import { CLIPS_MAX, LABEL_MAX, MAX_REVISIONS, NOTE_MAX, PHOTOS_MAX, PLAYER_CARD_ID, PLAYER_CARD_TITLE, PLAYER_COLUMNS, PLAYER_EDITABLE, PLAYER_VIDEO_LABEL, playerBoardColumns, playerBoardStatus } from "@/lib/video";
import type { PlayerVideo, PlayerVideoCardData, VideoStatus } from "@/lib/video";
import { BoardState, Notice, OpenLink, useBoard, useVideoAction } from "./video-boards";

/**
 * The player's Video Highlights tab (plan 0091, after plan 0076 PR B's card): a read-only board of the player's one video, in the player's own words.
 * The card cannot be dragged; it opens a modal with what the video's step needs (the submit form, approve, a revision), the same forms and requests as before.
 * Without a video, a "Send your footage" button above the board opens the submit form. Every rule is on the server; this only shows what `GET /api/player/video` answered.
 * Notices sit under the button that triggered them, and typed answers stay in the form when a submission is refused. `PlayerVideoBoardView` and `PlayerVideoDetail` fetch nothing, so the markup tests render them directly.
 */
const SUBMIT_PATH = "/api/player/video", DECISION_PATH = "/api/player/video/decision";
const STATUS_TEXT: Partial<Record<VideoStatus, string>> = {
  admin_review: "An admin is checking your footage.",
  ready_for_editing: "Your footage has been accepted and an editor is on it.",
  editing: "Your footage has been accepted and an editor is on it.",
  final_review: "Your footage has been accepted and an editor is on it.",
  revision: "The editor is working on your changes.",
  done: "You approved this video.",
};
const statusTone = (status: VideoStatus): StatusTone => (status === "done" ? "success" : status === "files_missing" || status === "player_review" ? "warning" : "info");

/** The rows of a list of links: never fewer than `least`, with what was typed so far. */
const rowsOf = (urls: readonly string[], least: number) => [...urls, ...Array.from({ length: Math.max(0, least - urls.length) }, () => "")];

function SubmissionForm({ video, onDone }: { video?: PlayerVideo; onDone: () => void }) {
  const [photos, setPhotos] = useState(() => rowsOf(video?.photos ?? [], PHOTOS_MAX)), [clips, setClips] = useState(() => rowsOf(video?.clips ?? [], 1));
  const [onScreenLabel, setLabel] = useState(video?.onScreenLabel ?? ""), [clipNote, setClipNote] = useState(video?.clipNote ?? "");
  const action = useVideoAction(SUBMIT_PATH, onDone), filled = (rows: readonly string[]) => rows.map(row => row.trim()).filter(Boolean);
  const change = (rows: string[], set: (next: string[]) => void, index: number, value: string) => set(rows.map((row, at) => (at === index ? value : row)));
  return (
    <form className="video-card__form" noValidate onSubmit={event => { event.preventDefault(); void action.run({ photos: filled(photos), clips: filled(clips), onScreenLabel, clipNote }); }}>
      {photos.map((photo, index) => <FormField key={index} label={`Photo link ${index + 1}`} markOptional={index >= 2}><Input type="url" value={photo} onChange={event => change(photos, setPhotos, index, event.target.value)} /></FormField>)}
      {clips.map((clip, index) => <FormField key={index} label={`Clip link ${index + 1}`} markOptional={index >= 1}><Input type="url" value={clip} onChange={event => change(clips, setClips, index, event.target.value)} /></FormField>)}
      {clips.length < CLIPS_MAX && <Button type="button" size="small" variant="secondary" onClick={() => setClips([...clips, ""])}>Add another clip</Button>}
      <FormField label="Clip note" markOptional help="Your jersey color and number, or timestamps with titles."><TextareaField value={clipNote} maxLength={NOTE_MAX} rows={3} onChange={event => setClipNote(event.target.value)} /></FormField>
      <FormField label="On-screen label" markOptional help={`Text for the video, such as "Header goal".`}><Input value={onScreenLabel} maxLength={LABEL_MAX} onChange={event => setLabel(event.target.value)} /></FormField>
      <Button type="submit" size="small" disabled={action.busy}>Send for review</Button>
      <Notice text={action.problem} />
    </form>
  );
}

function ApproveButton({ onDone }: { onDone: () => void }) {
  const action = useVideoAction(DECISION_PATH, onDone);
  return <div className="video-card__form"><Button type="button" size="small" disabled={action.busy} onClick={() => void action.run({ decision: "approve" })}>Approve video</Button><Notice text={action.problem} /></div>;
}

function RevisionForm({ left, onDone }: { left: number; onDone: () => void }) {
  const [note, setNote] = useState(""), action = useVideoAction(DECISION_PATH, onDone);
  return (
    <form className="video-card__form" onSubmit={event => { event.preventDefault(); void action.run({ decision: "revise", note }); }}>
      <FormField label="What should change" help={`${left} of ${MAX_REVISIONS} revision requests left.`}><TextareaField value={note} maxLength={NOTE_MAX} rows={3} onChange={event => setNote(event.target.value)} /></FormField>
      <Button type="submit" size="small" variant="secondary" disabled={action.busy}>Request a revision</Button>
      <Notice text={action.problem} />
    </form>
  );
}

function LinkList({ video }: { video: PlayerVideo }) {
  const numbered = (urls: readonly string[], name: string) => urls.map((url, index) => <li key={url + index}><OpenLink href={url} label={`${name} ${index + 1}`} /></li>);
  if (!video.photos.length && !video.clips.length) return null;
  return <ul className="video-card__links">{numbered(video.photos, "Photo")}{numbered(video.clips, "Clip")}</ul>;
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
          {video.finalUrl && <div><dt>Final video</dt><dd><OpenLink href={video.finalUrl} label="Open final video" /></dd></div>}
          {video.status !== "done" && used > 0 && <div><dt>Revision requests</dt><dd>{used} of {MAX_REVISIONS} used</dd></div>}
        </dl>
      )}
      {video.missingFilesNote && <Alert tone="warning" title="What is missing">{video.missingFilesNote}</Alert>}
      {editable
        ? <SubmissionForm video={video} onDone={onDone} />
        : <div className="video-card">{video.onScreenLabel && <p><strong>On-screen label:</strong> {video.onScreenLabel}</p>}{video.clipNote && <p><strong>Clip note:</strong> {video.clipNote}</p>}<LinkList video={video} /></div>}
      {video.status === "player_review" && (
        <div className="video-card__form">
          <p>{video.revisionsLeft > 0 ? "Watch your video, then approve it or ask for changes." : "Watch your video, then approve it."}</p>
          <ApproveButton onDone={onDone} />
          {video.revisionsLeft > 0
            ? <RevisionForm left={video.revisionsLeft} onDone={onDone} />
            : <p>You have used all {MAX_REVISIONS} revision requests. You can approve this video, or contact an admin {support ? `at ${support}` : "using the details in your Welcome guide"}.</p>}
        </div>
      )}
    </div>
  );
}

/** The card's modal: one pane, with the column and the player's status above the title. It stays open after an action and follows the card; the body is keyed by status, so a new step starts with fresh forms. */
function PlayerVideoModal({ card, status, onChanged, onClose }: { card: PlayerVideoCardData; status: VideoStatus; onChanged: () => unknown; onClose: () => void }) {
  const column = PLAYER_COLUMNS.find(item => item.statuses.includes(status))?.title ?? PLAYER_VIDEO_LABEL[status];
  return (
    <Modal open size="lg" title={PLAYER_CARD_TITLE} onClose={onClose}
      eyebrow={<><span className="video-modal__list"><Icon name="board" size={14} />{column}</span><StatusBadge tone={statusTone(status)}>{PLAYER_VIDEO_LABEL[status]}</StatusBadge></>}>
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
          <p>Send links to 2 or 3 photos and to your video clips. An admin checks them before an editor starts.</p>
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
