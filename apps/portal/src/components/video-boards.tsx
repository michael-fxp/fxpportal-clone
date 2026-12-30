"use client";
import { UPDATE_BADGE } from "@/lib/live-self-service";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useRouter } from "@/lib/router";
import { Alert, Button, ConfirmModal, KanbanBoard, RefreshCountdown, useBoardArrangement, useBusyAction } from "@fxp/design-system";
import type { KanbanColumnData, TaskCardData } from "@fxp/design-system";
import type { ReactNode } from "react";
import { failureMessage } from "@/lib/http";
import { ADMIN_COLUMNS, EDITOR_COLUMNS, EMPTY_COLUMN, VIDEO_STATUS_LABEL, revisionLabel, videoDue } from "@/lib/video";
import type { AdminVideo, BoardColumn, EditorVideo, VideoEditor } from "@/lib/video";
import { VideoCardModal } from "./video-card-modal";

export { ClipItem, Notice, OpenLink, useVideoAction } from "./video-card-modal";

/**
 * The Video Highlights boards (plan 0076) on `KanbanBoard`, Trello style since plan 0089: a card shows only the facts needed to scan a column (player, status, editor, due date, revision count),
 * and a click on it opens `VideoCardModal`, which holds every other fact, link, form and button and the activity history. Nothing but the drag handle and the name can be pressed on a card.
 * Dragging: each viewer may reorder columns and cards within a column for themselves (kept in this browser, nothing on the server).
 * A card may change column by drag only where the modal has a one-press button for that move (`ADMIN_DROPS`, `EDITOR_DROPS`): the drop asks first, then sends the same request.
 * Every other move needs a form or a server check, so the board refuses it while the card is over that column.
 * Both boards have a fixed height (`fill`: the space under the top bar, each column scrolls its own cards) and can be dragged sideways by their empty space (`pannable`).
 * Top right of both boards, a refresh button counts down from 5:00 and reloads the board at 0:00 or on a click (plan 0100). It stops while a card modal or the drop confirm is open, so nothing reloads under a form.
 * The `...View` parts have no fetching, so the markup tests render them directly.
 */

/** A column change a drop may make: from, to, the request the card's own button sends for it, and how the confirm step words it. */
export type BoardDrop = { from: string; to: string; path: (videoId: string) => string; body: unknown; title: string; text: (player: string) => string; confirm: string; failure: string };
export const ADMIN_DROPS: readonly BoardDrop[] = [
  { from: "final", to: "player", path: id => `/api/videos/${encodeURIComponent(id)}/check`, body: { decision: "pass" }, title: "Pass to player",
    text: player => `${player}'s video goes to the player for review. This cannot be undone from the board.`, confirm: "Pass to player", failure: "The video could not be passed to the player. Try again." },
];
export const EDITOR_DROPS: readonly BoardDrop[] = [
  { from: "ready", to: "editing", path: id => `/api/videos/${encodeURIComponent(id)}/start`, body: {}, title: "Start editing",
    text: player => `You start editing ${player}'s video. The 24-48 hour timeline keeps running.`, confirm: "Start editing", failure: "Editing could not be started. Try again." },
];
export const dropFor = (drops: readonly BoardDrop[], from: string, to: string) => drops.find(drop => drop.from === from && drop.to === to);

/**
 * A board the viewer can arrange, with the drops above. A drop that changes column asks first, in the same words as the modal's button, then sends that button's request.
 * The card stays where it is until the server has answered and the board has reloaded; a failure shows in the dialog, under its button.
 */
function VideoBoard({ storageKey, label, columns, drops, onChanged, renderCard, linkedId = null, onLinkClosed }: {
  storageKey: string; label: string; columns: KanbanColumnData[]; drops: readonly BoardDrop[];
  /** Issue #139: the video named by `?video=` once it is on the board; its modal opens. Null closes a modal it opened (Back, or the card left the board). */
  linkedId?: string | null;
  /** The linked modal closed or its card left: remove `video` from the URL. */
  onLinkClosed?: () => void;
  /** Reloads the board; settles when the new data is in, with false if the reload failed. */
  onChanged: () => unknown;
  /** The modal of the open card, from the board's current data, so it follows the video to its new status after an action. */
  renderCard: (videoId: string, close: () => void) => ReactNode;
}) {
  const arrangement = useBoardArrangement(storageKey);
  const [openId, setOpenId] = useState<string | null>(null);
  const openColumn = openId ? columns.find(column => column.cards.some(card => card.id === openId)) : undefined;
  const linkedOpen = useRef(false);
  useEffect(() => {
    if (linkedId) { setOpenId(linkedId); linkedOpen.current = true; }
    else if (linkedOpen.current) { linkedOpen.current = false; setOpenId(null); onLinkClosed?.(); }
  }, [linkedId, onLinkClosed]);
  // The open video left the board (another admin's move, a reload without it): its modal has nothing to show.
  useEffect(() => { if (openId && !openColumn) setOpenId(null); }, [openId, openColumn]);
  const closeCard = () => {
    const closed = openId;
    setOpenId(null);
    if (linkedOpen.current) { linkedOpen.current = false; onLinkClosed?.(); }
    // The dialog hands focus back to the card's name. After an action the card is a new node in another column, so that hand-back finds nothing and focus falls to the page: put it on the name there.
    // The timer runs after the dialog's own hand-back, which is also on a timer.
    if (closed) setTimeout(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      document.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(closed)}"] [data-kanban-open]`)?.focus({ preventScroll: true });
    }, 60);
  };
  const [asking, setAsking] = useState<{ drop: BoardDrop; cardId: string; player: string } | null>(null);
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState(""), [notice, setNotice] = useState("");
  const shown = arrangement.arrange(columns).map(column => ({ ...column, cards: column.cards.map(card => ({ ...card, onOpen: () => setOpenId(card.id) })) }));
  // New data settles an old "could not reload" notice.
  const signature = columns.map(column => `${column.id}:${column.cards.map(card => card.id).join(",")}`).join("|");
  useEffect(() => setNotice(""), [signature]);
  // A failed refresh keeps the old cards and says so under the toolbar; the next good one clears it (the signature effect, or here when nothing changed).
  const refresh = async () => {
    const ok = await onChanged();
    setNotice(ok === false ? "The board could not refresh. It will try again in 5 minutes." : "");
  };
  const close = () => { if (!busy) { setAsking(null); setProblem(""); } };
  async function send() {
    if (!asking) return;
    setBusy(true); setProblem("");
    try {
      const response = await fetch(asking.drop.path(asking.cardId), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(asking.drop.body) });
      if (!response.ok) { setProblem(await failureMessage(response, asking.drop.failure)); return; }
      // The move is done either way; only a failed reload leaves the board out of date, and then it says so.
      const reloaded = await onChanged();
      const moved = asking.cardId;
      setAsking(null);
      // The card's handle was replaced in its new column, so focus would fall to the page: put it on the moved card.
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-kanban-for="item:${CSS.escape(moved)}"]`)?.focus({ preventScroll: true }));
      setNotice(reloaded === false ? `${asking.drop.title}: done, but the board could not reload. Refresh the page.` : "");
    } catch { setProblem(asking.drop.failure); }
    finally { setBusy(false); }
  }
  return (
    <>
      <KanbanBoard label={label} columns={shown} emptyText={EMPTY_COLUMN} fill pannable
        canMove={(_cardId, from, to) => !!dropFor(drops, from, to)}
        onMove={(cardId, columnId, index) => {
          const from = shown.find(column => column.cards.some(card => card.id === cardId));
          const drop = from && from.id !== columnId ? dropFor(drops, from.id, columnId) : undefined;
          if (drop) { setAsking({ drop, cardId, player: from?.cards.find(card => card.id === cardId)?.title ?? "This player" }); return false; }
          if (from?.id === columnId) arrangement.placeCard(shown, cardId, columnId, index);
        }}
        onColumnsReorder={arrangement.placeColumns}
        toolbar={(
          <div className="video-board__toolbar">
            <div className="video-board__toolbar-row">
              {arrangement.arranged && <Button type="button" size="small" variant="secondary" onClick={arrangement.reset}>Reset order</Button>}
              <div className="video-board__refresh"><RefreshCountdown onRefresh={refresh} paused={openId !== null || asking !== null || busy} /></div>
            </div>
            {notice && <Alert tone="info">{notice}</Alert>}
          </div>
        )} />
      {asking && <ConfirmModal open title={asking.drop.title} description={asking.drop.text(asking.player)} confirmLabel={asking.drop.confirm} busy={busy} error={problem}
        onConfirm={() => void send()} onClose={close} />}
      {openId && openColumn && renderCard(openId, closeCard)}
    </>
  );
}

function toColumns<V extends EditorVideo>(columns: readonly BoardColumn[], videos: readonly V[], card: (video: V) => TaskCardData): KanbanColumnData[] {
  return columns.map(({ id, title, tone, statuses }) => ({ id, title, tone, cards: videos.filter(video => statuses.includes(video.status)).map(card) }));
}

/** What a card shows, on both boards (plan 0089, decision 2): the player, the status, the editor (the board says "Unassigned" without one), the due date while the editing clock runs, and the revision count once there is one. */
function cardOf(video: EditorVideo): TaskCardData {
  const due = videoDue(video), revision = revisionLabel(video.revisionCount);
  // Issue #490: new footage from a live player carries "Update" first.
  const labels = [...(video.update ? [UPDATE_BADGE] : []), ...(revision ? [revision] : [])];
  return {
    id: video.id, title: video.playerName, tag: VIDEO_STATUS_LABEL[video.status], tagTone: "muted",
    people: video.editorName ? [{ name: video.editorName }] : undefined,
    ...(due ? { due } : {}), ...(labels.length ? { labels } : {}),
  };
}

/** Admin board. The modal has actions only where the admin has one: Review, active editing handovers and Final Check. */
export function VideoAdminBoardView({ videos, editors, onChanged, linkedId, onLinkClosed }: { videos: readonly AdminVideo[]; editors: readonly VideoEditor[]; onChanged: () => unknown } & BoardLink) {
  return <VideoBoard storageKey="fxp.board.videos" label="Videos" columns={toColumns(ADMIN_COLUMNS, videos, cardOf)} drops={ADMIN_DROPS} onChanged={onChanged} linkedId={linkedId} onLinkClosed={onLinkClosed}
    renderCard={(id, close) => {
      const video = videos.find(item => item.id === id);
      return video ? <VideoCardModal key={id} view={{ kind: "admin", video, editors }} onChanged={onChanged} onClose={close} /> : null;
    }} />;
}

/** Editor board: the modal has start, final link and CapCut link. An editor never gets another editor's video from the server. */
export function VideoEditorBoardView({ videos, onChanged, linkedId, onLinkClosed }: { videos: readonly EditorVideo[]; onChanged: () => unknown } & BoardLink) {
  return <VideoBoard storageKey="fxp.board.editing" label="Editing" columns={toColumns(EDITOR_COLUMNS, videos, cardOf)} drops={EDITOR_DROPS} onChanged={onChanged} linkedId={linkedId} onLinkClosed={onLinkClosed}
    renderCard={(id, close) => {
      const video = videos.find(item => item.id === id);
      return video ? <VideoCardModal key={id} view={{ kind: "editor", video }} onChanged={onChanged} onClose={close} /> : null;
    }} />;
}

/**
 * Loads a board. Issue #139: each request has a sequence number; an older response never overwrites newer data or a newer error.
 * `committed` is the request ID of the last committed outcome (data or failure); `latest()` the ID of the last request sent. `load()` still resolves true or false.
 */
export function useBoard<T>(path: string, failure = "The board could not be loaded.") {
  const [data, setData] = useState<T>(), [problem, setProblem] = useState(""), [committed, setCommitted] = useState(0);
  const issued = useRef(0), applied = useRef(0);
  /** Resolves true once new data is in, false when the reload failed (or a newer request superseded it). */
  const load = useCallback(async () => {
    const id = ++issued.current;
    const commit = (apply: () => void) => { if (id < applied.current) return false; applied.current = id; apply(); setCommitted(id); return true; };
    try {
      const response = await fetch(path, { cache: "no-store" });
      if (!response.ok) { const message = await failureMessage(response, failure); commit(() => setProblem(message)); return false; }
      const next = await response.json() as T;
      return commit(() => { setData(next); setProblem(""); });
    } catch { commit(() => setProblem(failure)); return false; }
  }, [path, failure]);
  const latest = useCallback(() => issued.current, []);
  useEffect(() => { void load(); }, [load]);
  return { data, problem, load, committed, latest };
}

export type BoardLink = { linkedId?: string | null; onLinkClosed?: () => void };

/**
 * Issue #139: `?video=<id>` opens that video's modal. Present on the board: open it. Absent: refresh the board once for this link attempt and look again in the outcome of
 * that refresh (or a newer one); still absent, remove `video` from the URL with no error, so a later click is a new attempt. Closing removes `video` with `router.replace`.
 * Back and Forward change the parameter, and the modal follows it.
 */
export function useVideoLink(ids: ReadonlySet<string> | null, board: { load: () => Promise<boolean>; committed: number; latest: () => number }): BoardLink {
  const params = useSearchParams(), router = useRouter(), pathname = usePathname();
  const wanted = params?.get("video") || null;
  const present = !!wanted && !!ids?.has(wanted);
  const attempt = useRef<{ id: string; request: number } | null>(null);
  const query = params?.toString() ?? "";
  const removeParam = useCallback(() => {
    const next = new URLSearchParams(query);
    if (!next.has("video")) return;
    next.delete("video");
    const rest = next.toString();
    router.replace(rest ? `${pathname}?${rest}` : pathname, { scroll: false });
  }, [query, pathname, router]);
  const { load, committed, latest } = board;
  useEffect(() => {
    if (!ids) return;
    if (!wanted || present) { attempt.current = null; return; }
    const current = attempt.current;
    if (!current || current.id !== wanted) { void load(); attempt.current = { id: wanted, request: latest() }; return; }
    if (committed >= current.request) { attempt.current = null; removeParam(); }
  }, [ids, wanted, present, committed, load, latest, removeParam]);
  return { linkedId: present ? wanted : null, onLinkClosed: removeParam };
}

export function BoardState({ problem, onRetry }: { problem: string; onRetry: () => unknown }) {
  const action = useBusyAction();
  return problem
    ? <div className="video-card__form"><Button type="button" variant="secondary" size="small" busy={action.busy} onClick={() => void action.run(async () => { await onRetry(); })}>Try again</Button><Alert tone="error">{problem}</Alert></div>
    : <p className="muted" role="status">Loading videos…</p>;
}

const videoIds = (videos?: readonly { id: string }[]) => (videos ? new Set(videos.map(video => video.id)) : null);

export function VideoAdminBoard() {
  const board = useBoard<{ videos: AdminVideo[]; editors: VideoEditor[] }>("/api/videos");
  const { data, problem, load } = board;
  const ids = useMemo(() => videoIds(data?.videos), [data]);
  const link = useVideoLink(ids, board);
  if (!data) return <BoardState problem={problem} onRetry={() => load()} />;
  return <VideoAdminBoardView videos={data.videos} editors={data.editors} onChanged={load} {...link} />;
}

export function VideoEditorBoard() {
  const board = useBoard<{ videos: EditorVideo[] }>("/api/videos/editing");
  const { data, problem, load } = board;
  const ids = useMemo(() => videoIds(data?.videos), [data]);
  const link = useVideoLink(ids, board);
  if (!data) return <BoardState problem={problem} onRetry={() => load()} />;
  return <VideoEditorBoardView videos={data.videos} onChanged={load} {...link} />;
}
