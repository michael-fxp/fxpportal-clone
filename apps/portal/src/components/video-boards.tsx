"use client";
import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Alert, Button, Dropdown, FormField, Icon, Input, KanbanBoard, moveCard, TextareaField, useBoardArrangement } from "@fxp/design-system";
import type { KanbanColumnData, TaskCardData } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { ADMIN_COLUMNS, CAPCUT_STATUSES, EDITOR_COLUMNS, EMPTY_COLUMN, NOTE_MAX, NO_CV, VIDEO_STATUS_LABEL, assignmentTimeline } from "@/lib/video";
import type { AdminVideo, BoardColumn, EditorVideo, VideoEditor } from "@/lib/video";

/**
 * The Video Highlights boards (plan 0076) on `KanbanBoard`. Every notice sits under the button that triggered it.
 * Dragging: each viewer may reorder columns and cards within a column for themselves (kept in this browser, nothing on the server).
 * A card may change column by drag only where its card has a one-press button for that move (`ADMIN_DROPS`, `EDITOR_DROPS`): the drop sends the same request.
 * Every other move needs a form or a server check, so the board refuses it while the card is over that column.
 * The `...View` parts have no fetching, so the markup tests render them directly.
 */

/** Posts one action and keeps its own notice. The typed answers stay in the form when it fails; the board reloads when it works. */
export function useVideoAction(path: string, onDone: () => void) {
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState("");
  async function run(body?: unknown) {
    setBusy(true); setProblem("");
    try {
      const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
      if (!response.ok) { setProblem(await failureMessage(response, "The video could not be updated. Try again.")); return; }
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

/** What a card always shows: label, clip note, timeline, the last note and every link. */
function VideoFacts({ video, children }: { video: EditorVideo; children?: ReactNode }) {
  const numbered = (urls: readonly string[], name: string) => urls.map((url, index) => <li key={url + index}><OpenLink href={url} label={`${name} ${index + 1}`} /></li>);
  return (
    <div className="video-card">
      {children}
      {video.onScreenLabel && <p><strong>On-screen label:</strong> {video.onScreenLabel}</p>}
      {video.clipNote && <p><strong>Clip note:</strong> {video.clipNote}</p>}
      {video.assignedAt && <p><strong>Timeline:</strong> {assignmentTimeline(video.assignedAt)}</p>}
      {video.revisionCount > 0 && <p><strong>Revisions:</strong> {video.revisionCount} of 3</p>}
      {video.latestNote && <p><strong>Note:</strong> {video.latestNote}</p>}
      <ul className="video-card__links">
        {numbered(video.photos, "Photo")}
        {numbered(video.clips, "Clip")}
        {video.finalUrl && <li><OpenLink href={video.finalUrl} label="Final video" /></li>}
        {video.capcutUrl && <li><OpenLink href={video.capcutUrl} label="CapCut" /></li>}
      </ul>
    </div>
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
  const [editorId, setEditorId] = useState(""), action = useVideoAction(`/api/videos/${encodeURIComponent(video.id)}/assign`, onDone);
  return (
    <form className="video-card__form" onSubmit={event => { event.preventDefault(); void action.run({ editorId }); }}>
      <FormField label="Editor" help={editors.length ? "24-48 hours from assignment." : "Nobody has Highlight Editors access yet. Add it in Users."}>
        <Dropdown options={editors.map(editor => ({ value: editor.id, label: editor.name }))} value={editorId} onChange={setEditorId} placeholder="Choose an editor" disabled={!editors.length} />
      </FormField>
      <Button type="submit" size="small" disabled={action.busy || !editors.length}>Assign editor</Button>
      <Notice text={action.problem} />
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
  const [capcutUrl, setCapcutUrl] = useState(""), action = useVideoAction(`/api/videos/${encodeURIComponent(video.id)}/final`, onDone);
  return (
    <form className="video-card__form" noValidate onSubmit={event => { event.preventDefault(); void action.run({ capcutUrl }); }}>
      <FormField label="CapCut link"><Input type="url" value={capcutUrl} onChange={event => setCapcutUrl(event.target.value)} /></FormField>
      <Button type="submit" size="small" variant="secondary" disabled={action.busy}>Save CapCut link</Button>
      <Notice text={action.problem} />
    </form>
  );
}

/** A column change a drop may make: from, to, and the request the card's own button sends for it. */
export type BoardDrop = { from: string; to: string; path: (videoId: string) => string; body: unknown; failure: string };
export const ADMIN_DROPS: readonly BoardDrop[] = [
  { from: "final", to: "player", path: id => `/api/videos/${encodeURIComponent(id)}/check`, body: { decision: "pass" }, failure: "The video could not be passed to the player. Try again." },
];
export const EDITOR_DROPS: readonly BoardDrop[] = [
  { from: "ready", to: "editing", path: id => `/api/videos/${encodeURIComponent(id)}/start`, body: {}, failure: "Editing could not be started. Try again." },
];
export const dropFor = (drops: readonly BoardDrop[], from: string, to: string) => drops.find(drop => drop.from === from && drop.to === to);

/**
 * A board the viewer can arrange, with the drops above. While a drop's request runs, the card shows in its new column; if it fails, it goes back and the notice says why.
 * The notice sits under the board's toolbar, the nearest place to a drag, which has no button.
 */
function VideoBoard({ storageKey, label, columns, videos, drops, onChanged }: {
  storageKey: string; label: string; columns: KanbanColumnData[];
  /** The fetched list the columns come from; a new one means the server has answered. */
  videos: readonly EditorVideo[];
  drops: readonly BoardDrop[]; onChanged: () => void;
}) {
  const arrangement = useBoardArrangement(storageKey);
  const [pending, setPending] = useState<{ cardId: string; columnId: string; index: number } | null>(null);
  const [problem, setProblem] = useState("");
  // New data from the server settles the move: the card is in its new column now, or the server kept it where it was.
  useEffect(() => setPending(null), [videos]);
  const arranged = arrangement.arrange(columns);
  const shown = pending ? moveCard(arranged, pending.cardId, pending.columnId, pending.index) : arranged;
  const columnOf = (cardId: string) => shown.find(column => column.cards.some(card => card.id === cardId))?.id;
  async function send(drop: BoardDrop, cardId: string, columnId: string, index: number) {
    setPending({ cardId, columnId, index }); setProblem("");
    try {
      const response = await fetch(drop.path(cardId), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(drop.body) });
      if (!response.ok) { setPending(null); setProblem(await failureMessage(response, drop.failure)); return; }
      onChanged();
    } catch { setPending(null); setProblem(drop.failure); }
  }
  return (
    <KanbanBoard label={label} columns={shown} emptyText={EMPTY_COLUMN}
      canMove={(_cardId, from, to) => !pending && !!dropFor(drops, from, to)}
      onMove={(cardId, columnId, index) => {
        const from = columnOf(cardId);
        arrangement.placeCard(shown, cardId, columnId, index);
        const drop = from && from !== columnId ? dropFor(drops, from, columnId) : undefined;
        if (drop) void send(drop, cardId, columnId, index);
      }}
      onColumnsReorder={arrangement.placeColumns}
      toolbar={(arrangement.arranged || problem) ? (
        <div className="video-card__form">
          {arrangement.arranged && <Button type="button" size="small" variant="secondary" onClick={arrangement.reset}>Reset order</Button>}
          <Notice text={problem} />
        </div>
      ) : undefined} />
  );
}

function toColumns<V extends EditorVideo>(columns: readonly BoardColumn[], videos: readonly V[], card: (video: V) => TaskCardData): KanbanColumnData[] {
  return columns.map(({ id, title, tone, statuses }) => ({ id, title, tone, cards: videos.filter(video => statuses.includes(video.status)).map(card) }));
}

/** The "Missing:" line of a card. It says what the move's note says, so the card shows that note once, here. */
const missingNoteOf = (video: AdminVideo) => (video.status === "files_missing" ? video.missingFilesNote : null);

/** Admin board. Actions only where the admin has one: Review (a video the player has sent) and Final Check. Every other column is read only. */
export function VideoAdminBoardView({ videos, editors, onChanged }: { videos: readonly AdminVideo[]; editors: readonly VideoEditor[]; onChanged: () => void }) {
  const columns = toColumns(ADMIN_COLUMNS, videos, video => ({
    id: video.id, title: video.playerName, href: `/players/${encodeURIComponent(video.contactId)}`, tag: VIDEO_STATUS_LABEL[video.status], tagTone: "muted",
    people: video.editorName ? [{ name: video.editorName }] : undefined,
    actions: (
      <>
        {/* Decision 6: no CV does not stop a submission, so the admin sees it here and can mark files missing. */}
        <VideoFacts video={missingNoteOf(video) ? { ...video, latestNote: null } : video}>
          {video.editorName && <p><strong>Editor:</strong> {video.editorName}</p>}
          <p><strong>CV:</strong> {video.cvUrl ? <OpenLink href={video.cvUrl} label="Open CV" /> : NO_CV}</p>
        </VideoFacts>
        {missingNoteOf(video) && <p className="video-card__note"><strong>Missing:</strong> {video.missingFilesNote}</p>}
        {video.status === "admin_review" && <><AssignForm video={video} editors={editors} onDone={onChanged} /><MissingFilesForm video={video} onDone={onChanged} /></>}
        {video.status === "final_review" && <FinalCheckForm video={video} onDone={onChanged} />}
      </>
    ),
  }));
  return <VideoBoard storageKey="fxp.board.videos" label="Videos" columns={columns} videos={videos} drops={ADMIN_DROPS} onChanged={onChanged} />;
}

/** Editor board: start, final link, CapCut link. An editor never gets another editor's video from the server. */
export function VideoEditorBoardView({ videos, onChanged }: { videos: readonly EditorVideo[]; onChanged: () => void }) {
  const columns = toColumns(EDITOR_COLUMNS, videos, video => ({
    id: video.id, title: video.playerName, tag: VIDEO_STATUS_LABEL[video.status], tagTone: "muted",
    people: video.editorName ? [{ name: video.editorName }] : undefined,
    actions: (
      <>
        <VideoFacts video={video} />
        {video.status === "ready_for_editing" && <StartButton video={video} onDone={onChanged} />}
        {(video.status === "editing" || video.status === "revision") && <FinalForm video={video} onDone={onChanged} />}
        {CAPCUT_STATUSES.includes(video.status) && video.status !== "editing" && video.status !== "revision" && <CapcutForm video={video} onDone={onChanged} />}
      </>
    ),
  }));
  return <VideoBoard storageKey="fxp.board.editing" label="Editing" columns={columns} videos={videos} drops={EDITOR_DROPS} onChanged={onChanged} />;
}

export function useBoard<T>(path: string, failure = "The board could not be loaded.") {
  const [data, setData] = useState<T>(), [problem, setProblem] = useState("");
  const load = useCallback(async () => {
    try {
      const response = await fetch(path, { cache: "no-store" });
      if (!response.ok) { setProblem(await failureMessage(response, failure)); return; }
      setData(await response.json() as T); setProblem("");
    } catch { setProblem(failure); }
  }, [path, failure]);
  useEffect(() => { void load(); }, [load]);
  return { data, problem, load };
}

export function BoardState({ problem, onRetry }: { problem: string; onRetry: () => void }) {
  return problem
    ? <div className="video-card__form"><Button type="button" variant="secondary" size="small" onClick={onRetry}>Try again</Button><Alert tone="error">{problem}</Alert></div>
    : <p className="muted" role="status">Loading videos…</p>;
}

export function VideoAdminBoard() {
  const { data, problem, load } = useBoard<{ videos: AdminVideo[]; editors: VideoEditor[] }>("/api/videos");
  if (!data) return <BoardState problem={problem} onRetry={() => void load()} />;
  return <VideoAdminBoardView videos={data.videos} editors={data.editors} onChanged={() => void load()} />;
}

export function VideoEditorBoard() {
  const { data, problem, load } = useBoard<{ videos: EditorVideo[] }>("/api/videos/editing");
  if (!data) return <BoardState problem={problem} onRetry={() => void load()} />;
  return <VideoEditorBoardView videos={data.videos} onChanged={() => void load()} />;
}
