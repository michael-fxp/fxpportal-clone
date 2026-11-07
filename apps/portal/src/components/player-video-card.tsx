"use client";
import { useState } from "react";
import { Alert, Button, FormField, Input, StatusBadge, TextareaField } from "@fxp/design-system";
import { CLIPS_MAX, LABEL_MAX, MAX_REVISIONS, NOTE_MAX, PHOTOS_MAX, PLAYER_EDITABLE, PLAYER_VIDEO_LABEL } from "@/lib/video";
import type { PlayerVideo, PlayerVideoCardData } from "@/lib/video";
import { BoardState, Notice, OpenLink, useBoard, useVideoAction } from "./video-boards";

/**
 * The player's video card on the Assets tab (plan 0076 PR B). Every rule is on the server; this only shows what the route answered. `PlayerVideoCardView` has no fetching, so the markup tests render it directly.
 * The notice sits under the button that triggered it, and typed answers stay in the form when a submission is refused.
 */
const SUBMIT_PATH = "/api/player/video", DECISION_PATH = "/api/player/video/decision";
const STATUS_TEXT: Partial<Record<PlayerVideo["status"], string>> = {
  admin_review: "An admin is checking your footage.",
  ready_for_editing: "Your footage has been accepted and an editor is on it.",
  editing: "Your footage has been accepted and an editor is on it.",
  final_review: "Your footage has been accepted and an editor is on it.",
  revision: "The editor is working on your changes.",
  done: "You approved this video.",
};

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

function VideoStatusCard({ video, support, onDone }: { video: PlayerVideo; support?: string; onDone: () => void }) {
  const text = STATUS_TEXT[video.status], editable = PLAYER_EDITABLE.includes(video.status), used = MAX_REVISIONS - video.revisionsLeft;
  return (
    <>
      <dl className="player-info">
        <div><dt>Status</dt><dd><StatusBadge tone={video.status === "done" ? "success" : video.status === "files_missing" ? "warning" : "info"}>{PLAYER_VIDEO_LABEL[video.status]}</StatusBadge></dd></div>
        {video.finalUrl && <div><dt>Final video</dt><dd><OpenLink href={video.finalUrl} label="Open final video" /></dd></div>}
        {video.status !== "done" && used > 0 && <div><dt>Revision requests</dt><dd>{used} of {MAX_REVISIONS} used</dd></div>}
      </dl>
      {text && <p>{text}</p>}
      {video.missingFilesNote && <Alert tone="info"><strong>What is missing:</strong> {video.missingFilesNote}</Alert>}
      {editable ? <SubmissionForm video={video} onDone={onDone} /> : <div className="video-card">{video.onScreenLabel && <p><strong>On-screen label:</strong> {video.onScreenLabel}</p>}{video.clipNote && <p><strong>Clip note:</strong> {video.clipNote}</p>}<LinkList video={video} /></div>}
      {video.status === "player_review" && (
        <div className="video-card__form">
          <p>{video.revisionsLeft > 0 ? "Watch your video, then approve it or ask for changes." : "Watch your video, then approve it."}</p>
          <ApproveButton onDone={onDone} />
          {video.revisionsLeft > 0
            ? <RevisionForm left={video.revisionsLeft} onDone={onDone} />
            : <p>You have used all {MAX_REVISIONS} revision requests. You can approve this video, or contact an admin {support ? `at ${support}` : "using the details in your Welcome guide"}.</p>}
        </div>
      )}
    </>
  );
}

export function PlayerVideoCardView({ card, onChanged }: { card: PlayerVideoCardData; onChanged: () => void }) {
  return (
    <section className="video-player-card" aria-labelledby="player-video-title">
      <h3 id="player-video-title" className="section-title">Video Highlights</h3>
      {card.state === "not_ready" && <p className="muted">Your profile is being set up. You can send your footage here once it is ready.</p>}
      {card.state === "complete" && <><p>Your highlight video is complete.</p><OpenLink href={card.videoUrl} label="Open video" /></>}
      {card.state !== "not_ready" && card.state !== "complete" && (card.cvUrl
        ? <p>Your CV goes with your footage: <OpenLink href={card.cvUrl} label="Open CV" /></p>
        : card.state === "form" && <p className="muted">No CV on file yet. You can still send your footage.</p>)}
      {card.state === "form" && <><p>Send links to 2 or 3 photos and to your video clips. An admin checks them before an editor starts.</p><SubmissionForm onDone={onChanged} /></>}
      {card.state === "video" && <VideoStatusCard key={card.video.status} video={card.video} support={card.support} onDone={onChanged} />}
    </section>
  );
}

export function PlayerVideoCard() {
  const { data, problem, load } = useBoard<PlayerVideoCardData>("/api/player/video", "Your video could not be loaded.");
  if (!data) return <BoardState problem={problem} onRetry={() => void load()} />;
  return <PlayerVideoCardView card={data} onChanged={() => void load()} />;
}
