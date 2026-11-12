"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent, PointerEvent, ReactNode } from "react";
import { Icon } from "./icons";
import { AvatarGroup } from "./people";
import type { Person } from "./people";
import type { ChartTone } from "./charts";
import { StatusBadge } from "./status-badge";
import type { StatusTone } from "./status-badge";
import { cx } from "./utils";
import { Kanban, KanbanBoard as KanbanStrip, KanbanColumnContent, dropCard, endsDrag, liftCard, NOT_DRAGGED, opensCard, useKanbanColumn, useKanbanItem, useKanbanLayout, useKanbanPan } from "./ui/kanban";
import type { CardDrag, KanbanActive } from "./ui/kanban";

export type TaskPriority = "low" | "medium" | "high";
export type TaskCardData = {
  id: string; title: string;
  /** Short reference above the title, such as "DS-31". */
  code?: string;
  /** Effort next to the code, such as "8 pts". */
  estimate?: string;
  priority?: TaskPriority;
  /** One coloured chip, such as a status. */
  tag?: string; tagTone?: ChartTone;
  /** Plain chips under the description. */
  labels?: readonly string[];
  description?: string; people?: readonly Person[];
  /** A card that is about no one (a player's own record): no person and no "Unassigned" line. */
  noPeople?: boolean;
  /** Due date as shown, such as "Aug 25". */
  due?: string;
  comments?: number; attachments?: number;
  /** Makes the title a link. With `onOpen` the title is the open button instead: put the link in the view that opens. */
  href?: string;
  /**
   * Opens the card's own view (a modal with the details, Trello style). The title becomes a button, and a click anywhere on the card that is not another control opens too.
   * A press that travels 6px or more is a drag, not a click, so dragging never opens. Enter or Space on the title opens from the keyboard; the handle still moves the card.
   */
  onOpen?: () => void;
  /**
   * Anything the card's owner wants under the card: links, forms, buttons. Pressing or typing in them never starts a drag.
   * A card shown in another column during a drag is a new node, so a form's unsent input there starts empty again; keep such state outside the card if it must survive a drag.
   */
  actions?: ReactNode;
};
export type KanbanColumnData = {
  id: string; title: string; tone: ChartTone;
  /** Small line above the title, such as "In flight". */
  eyebrow?: string;
  cards: readonly TaskCardData[];
};

const PRIORITY_TONE: Record<TaskPriority, StatusTone> = { high: "danger", medium: "warning", low: "info" };
const PRIORITY_LABEL: Record<TaskPriority, string> = { high: "High", medium: "Medium", low: "Low" };

/** The card's face. Used in the column and, while dragging, in the overlay that follows the pointer. */
export function TaskCardFace({ card, handle, headingId, interactive = false }: {
  card: TaskCardData; handle?: ReactNode; headingId?: string;
  /** False for the copy that follows the pointer: it shows the same face with nothing to focus or press. */
  interactive?: boolean;
}) {
  const [first, ...others] = card.people ?? [];
  const title = card.onOpen
    ? interactive ? <button type="button" className="ds-task__open" data-kanban-open="" aria-haspopup="dialog">{card.title}</button> : <span className="ds-task__open">{card.title}</span>
    : card.href ? <a href={card.href}>{card.title}</a> : card.title;
  return (
    <>
      <div className="ds-task__head">
        <div className="ds-task__heading">
          {(card.code || card.estimate) && (
            <p className="ds-task__eyebrow">{card.code && <span>{card.code}</span>}{card.code && card.estimate && <span className="ds-task__dot" aria-hidden="true" />}{card.estimate && <span>{card.estimate}</span>}</p>
          )}
          <h3 id={headingId}>{title}</h3>
        </div>
        {card.priority && <StatusBadge tone={PRIORITY_TONE[card.priority]}><span className="sr-only">Priority: </span>{PRIORITY_LABEL[card.priority]}</StatusBadge>}
        {handle}
      </div>
      {card.description && <p className="ds-task__description">{card.description}</p>}
      {(card.tag || (card.labels && card.labels.length > 0)) && (
        <ul className="ds-task__labels" aria-label="Labels">
          {card.tag && <li className="ds-task__tag" data-tone={card.tagTone ?? 1}>{card.tag}</li>}
          {card.labels?.map(label => <li key={label} className="ds-task__label">{label}</li>)}
        </ul>
      )}
      <footer>
        {card.noPeople ? null : first
          ? others.length ? <AvatarGroup people={card.people ?? []} max={3} /> : <span className="ds-task__person"><AvatarGroup people={[first]} /><span aria-hidden="true">{first.name}</span></span>
          : <span className="ds-meta">Unassigned</span>}
        <span className="ds-task__counts">
          {card.comments !== undefined && <span><Icon name="messages" size={14} />{card.comments}<span className="sr-only"> comments</span></span>}
          {card.attachments !== undefined && <span><Icon name="paperclip" size={14} />{card.attachments}<span className="sr-only"> attachments</span></span>}
          {card.due && <span><Icon name="calendar" size={14} /><span className="sr-only">Due </span>{card.due}</span>}
        </span>
      </footer>
    </>
  );
}

/**
 * A card on the board. The whole card drags with a pointer; its handle is the keyboard route.
 * With `onOpen` the card also opens: one click handler on the card takes the title button (pointer and keyboard) and the empty areas, and `opensCard` with `endsDrag` keeps a drag from opening.
 */
export function TaskCard({ card, columnId }: { card: TaskCardData; columnId: string }) {
  const item = useKanbanItem(card.id, columnId);
  /** Where the press started, and whether the card was lifted since (and when it was put down: the mark ends with the drag, not with a click, which the drag engine may swallow). */
  const press = useRef<{ x: number; y: number } | null>(null), drag = useRef<CardDrag>(NOT_DRAGGED);
  if (item.lifted) drag.current = liftCard();
  useEffect(() => { if (!item.lifted) drag.current = dropCard(drag.current, performance.now()); }, [item.lifted]);
  const handle = item.handle && (
    <button type="button" className="ds-kanban__handle ds-task__handle" aria-label={`Move ${card.title}`} {...item.handle}>
      <Icon name="drag" size={16} />
    </button>
  );
  const open = card.onOpen && {
    onPointerDown: (event: PointerEvent<HTMLElement>) => { press.current = { x: event.clientX, y: event.clientY }; drag.current = NOT_DRAGGED; },
    onClick: (event: MouseEvent<HTMLElement>) => {
      // `detail` 0 is a click with no pointer (Enter, Space, a screen reader), which has no travel.
      const from = event.detail === 0 ? null : press.current;
      const travel = from ? Math.hypot(event.clientX - from.x, event.clientY - from.y) : 0;
      const wasDragged = endsDrag(drag.current, event.detail, event.timeStamp);
      press.current = null; drag.current = NOT_DRAGGED;
      if (!opensCard(event.target, travel, wasDragged)) return;
      // Focus goes to the title first, so the view that opens can hand it back there when it closes.
      event.currentTarget.querySelector<HTMLElement>("[data-kanban-open]")?.focus({ preventScroll: true });
      card.onOpen?.();
    },
  };
  return (
    <li ref={item.setNodeRef} style={item.style} className="ds-kanban__item">
      <article className={cx("ds-task", item.lifted && "is-lifted", item.keyboardLifted && "is-held")} aria-labelledby={`task-${card.id}`} data-card-id={card.id}
        data-movable={item.movable || undefined} data-opens={card.onOpen ? "" : undefined} {...item.listeners} {...open}>
        <TaskCardFace card={card} handle={handle} headingId={`task-${card.id}`} interactive />
        {card.actions && <div className="ds-task__actions" data-kanban-no-drag="">{card.actions}</div>}
      </article>
    </li>
  );
}

/** The column's head: dot, eyebrow, title, count and, when columns move, a handle. */
function ColumnHead({ column, count, handle, headingId }: { column: KanbanColumnData; count: number; handle?: ReactNode; headingId?: string }) {
  return (
    <header className="ds-kanban__head">
      <div>
        {column.eyebrow && <p className="ds-kanban__eyebrow"><span className="ds-kanban__dot" aria-hidden="true" />{column.eyebrow}</p>}
        <div className="ds-kanban__title">
          {!column.eyebrow && <span className="ds-kanban__dot" aria-hidden="true" />}
          <h2 id={headingId}>{column.title}</h2>
          <span className="ds-kanban__count" aria-label={`${count} ${count === 1 ? "item" : "items"}`}>{count}</span>
        </div>
      </div>
      {handle}
    </header>
  );
}

/** A column of the board. `data-column-id` names it for tests and styles. */
export function KanbanColumn({ column, cards, emptyText, scrolls = false }: {
  column: KanbanColumnData; cards: ReadonlyMap<string, TaskCardData>; emptyText: string;
  /** The card list scrolls inside the column (the board's `fill`): it is marked so a press on its scrollbar never pans the board. */
  scrolls?: boolean;
}) {
  const state = useKanbanColumn(column.id);
  const handle = state.handle && (
    <button type="button" className="ds-kanban__handle" aria-label={`Move ${column.title} column`} {...state.handle}>
      <Icon name="drag" size={16} />
    </button>
  );
  const items = state.items.map(id => cards.get(id)).filter((card): card is TaskCardData => !!card);
  return (
    <section ref={state.setNodeRef} style={state.style} className={cx("ds-kanban__column", state.lifted && "is-lifted", state.keyboardLifted && "is-held", state.blocked && "is-blocked", state.receiving && "is-receiving")}
      data-tone={column.tone} data-column-id={column.id} aria-labelledby={`kanban-${column.id}`}>
      <ColumnHead column={column} count={items.length} handle={handle} headingId={`kanban-${column.id}`} />
      {state.blocked && <p className="ds-kanban__blocked" aria-hidden="true"><Icon name="lock" size={14} />Cannot move here</p>}
      <KanbanColumnContent columnId={column.id}>
        <ul className="ds-kanban__cards" data-kanban-scroll={scrolls ? "" : undefined}>
          {items.map(card => <TaskCard key={card.id} card={card} columnId={column.id} />)}
          {items.length === 0 && <li className="ds-kanban__empty">{emptyText}</li>}
        </ul>
      </KanbanColumnContent>
    </section>
  );
}

/** The columns in the live order, so a column moved from the keyboard shows in its new place before the drop. */
function Columns({ byId, cards, emptyText, scrolls }: { byId: ReadonlyMap<string, KanbanColumnData>; cards: ReadonlyMap<string, TaskCardData>; emptyText: string; scrolls: boolean }) {
  return useKanbanLayout().map(({ id }) => byId.get(id)).filter((column): column is KanbanColumnData => !!column)
    .map(column => <KanbanColumn key={column.id} column={column} cards={cards} emptyText={emptyText} scrolls={scrolls} />);
}

/** A column as it follows the pointer. */
function ColumnOverlay({ column }: { column: KanbanColumnData }) {
  return (
    <section className="ds-kanban__column is-overlay" data-tone={column.tone} aria-hidden="true">
      <ColumnHead column={column} count={column.cards.length} handle={<span className="ds-kanban__handle"><Icon name="drag" size={16} /></span>} />
      <ul className="ds-kanban__cards">{column.cards.map(card => <li key={card.id}><article className="ds-task"><TaskCardFace card={card} /></article></li>)}</ul>
    </section>
  );
}

/**
 * Board of columns, after the shadcn registry Kanban.
 * - `onMove` lets cards move: drag one within its column or to another; the handle on each card does the same from the keyboard.
 * - `canMove` limits which columns a card may go to; a column it may not go to says so while the card is over it.
 * - `onColumnsReorder` lets columns move by the handle in their head.
 * Every pick up, move and drop is announced in a live region. Columns scroll sideways on narrow screens rather than squeezing the cards.
 * Leave out `onMove` for a board whose moves all need a form or a server check: cards then stay put and their `actions` carry the controls.
 * A card with `onOpen` opens its own view on a click or from its title button, and keeps its controls there (Trello style) rather than in `actions`.
 * - `fill` gives the board a fixed height: it takes its parent's height (inside `AppShell`, the space left under the top bar), every column is that tall, and a column's cards scroll inside it under a head that stays put.
 * - `pannable` lets a mouse or pen drag the board sideways by its empty space. Both are off by default, so other boards do not change.
 */
export function KanbanBoard({ columns, onMove, canMove, onColumnsReorder, label, toolbar, emptyText, fill = false, pannable = false }: {
  columns: readonly KanbanColumnData[];
  /** A card was dropped: the column and its index there. Return `false` when the move waits on something (a confirm step), so the board does not announce it as done. */
  onMove?: (cardId: string, columnId: string, index: number) => void | false;
  canMove?: (cardId: string, fromColumnId: string, toColumnId: string) => boolean;
  /** A column was dropped: the new order of every column id. */
  onColumnsReorder?: (columnIds: string[]) => void;
  label: string; toolbar?: ReactNode;
  /** What an empty column says. Without it, the text invites a drop when cards can move. */
  emptyText?: string;
  /**
   * Fixed height: the board fills its parent instead of growing with its tallest column, and each column's card list scrolls on its own.
   * The parent needs a height of its own. `AppShell` gives one when the board's wrapper is a direct child of the page area; elsewhere, set a height on the parent.
   */
  fill?: boolean;
  /** A mouse or pen press on empty board space (not a card, handle, button, link or field) drags the board sideways. Touch keeps the browser's own scroll. */
  pannable?: boolean;
}) {
  const pan = useKanbanPan(pannable);
  const [announcement, setAnnouncement] = useState("");
  const cards = useMemo(() => new Map(columns.flatMap(column => column.cards.map(card => [card.id, card] as const))), [columns]);
  const layout = useMemo(() => columns.map(column => ({ id: column.id, items: column.cards.map(card => card.id) })), [columns]);
  const byId = useMemo(() => new Map(columns.map(column => [column.id, column])), [columns]);
  const overlay = useCallback((active: KanbanActive) => {
    if (active.kind === "column") { const column = byId.get(active.id); return column ? <ColumnOverlay column={column} /> : null; }
    const card = cards.get(active.id);
    // The whole card, actions included but inert, so the copy matches the size of the card it lifts.
    return card ? <article className="ds-task is-overlay" aria-hidden="true"><TaskCardFace card={card} />{card.actions && <div className="ds-task__actions" inert>{card.actions}</div>}</article> : null;
  }, [byId, cards]);
  const empty = emptyText ?? (onMove ? "No tasks yet. Drop a card here." : "No tasks here.");
  return (
    <div className={cx("ds-kanban", fill && "ds-kanban--fill", pannable && "ds-kanban--pannable")}>
      {toolbar}
      <div className="ds-kanban__board" role="region" aria-label={label} tabIndex={0} {...pan}>
        <Kanban layout={layout} announce={setAnnouncement} renderOverlay={overlay} canMove={canMove}
          itemLabel={id => cards.get(id)?.title ?? "card"} columnLabel={id => byId.get(id)?.title ?? "column"}
          onItemMove={onMove}
          onColumnMove={onColumnsReorder ? (columnId, index) => {
            const ids = columns.map(column => column.id).filter(id => id !== columnId);
            ids.splice(index, 0, columnId);
            onColumnsReorder(ids);
          } : undefined}>
          <KanbanStrip>
            <Columns byId={byId} cards={cards} emptyText={empty} scrolls={fill} />
          </KanbanStrip>
        </Kanban>
      </div>
      <p className="sr-only" role="status" aria-live="polite">{announcement}</p>
    </div>
  );
}

/** Moves a card to a column, at `index` (the end without one); returns a new array so React state updates. */
export function moveCard(columns: readonly KanbanColumnData[], cardId: string, toColumn: string, index?: number): KanbanColumnData[] {
  const card = columns.flatMap(column => column.cards).find(item => item.id === cardId);
  if (!card || !columns.some(column => column.id === toColumn)) return [...columns];
  return columns.map(column => {
    const rest = column.cards.filter(item => item.id !== cardId);
    if (column.id !== toColumn) return rest.length === column.cards.length ? column : { ...column, cards: rest };
    const at = index === undefined ? rest.length : Math.max(0, Math.min(index, rest.length));
    return { ...column, cards: [...rest.slice(0, at), card, ...rest.slice(at)] };
  });
}

/** Puts columns in the given order of ids; columns not named keep their place after the named ones. */
export function orderColumns<T extends { id: string }>(columns: readonly T[], ids: readonly string[]): T[] {
  const rank = new Map(ids.map((id, index) => [id, index]));
  return [...columns].map((column, index) => ({ column, index })).sort((a, b) => (rank.get(a.column.id) ?? ids.length + a.index) - (rank.get(b.column.id) ?? ids.length + b.index)).map(item => item.column);
}

type SavedOrder = { columns: string[]; cards: Record<string, string[]> };
const ids = (value: unknown) => (Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : []);
/** Reads a stored arrangement; anything that is not lists of ids is dropped, so a bad value never breaks the board. */
export function parseSavedOrder(raw: string | null): SavedOrder {
  try {
    const parsed = JSON.parse(raw ?? "null") as { columns?: unknown; cards?: unknown } | null;
    const cards = parsed?.cards && typeof parsed.cards === "object" && !Array.isArray(parsed.cards)
      ? Object.fromEntries(Object.entries(parsed.cards).filter(([, value]) => Array.isArray(value)).map(([column, value]) => [column, ids(value)])) : {};
    return { columns: ids(parsed?.columns), cards };
  } catch { return { columns: [], cards: {} }; }
}
const readOrder = (key: string): SavedOrder => {
  try { return parseSavedOrder(window.localStorage.getItem(key)); } catch { return { columns: [], cards: {} }; }
};

/** Cards in a viewer's saved order, with cards the viewer has not arranged yet (new work) first, in the data's order. */
export function arrangeCards<T extends { id: string }>(cards: readonly T[], saved: readonly string[]): T[] {
  const known = new Set(saved);
  return [...cards.filter(card => !known.has(card.id)), ...orderColumns(cards.filter(card => known.has(card.id)), saved)];
}

/**
 * Keeps one viewer's own arrangement of a board whose data comes from elsewhere: column order and card order within columns, in this browser only.
 * Columns it has not seen go after the arranged ones; cards it has not seen go first, so new work never sinks. Nothing is shared and nothing changes on the server.
 */
export function useBoardArrangement(storageKey: string) {
  const [order, setOrder] = useState<SavedOrder>({ columns: [], cards: {} });
  useEffect(() => setOrder(readOrder(storageKey)), [storageKey]);
  const save = useCallback((next: SavedOrder) => {
    setOrder(next);
    try { window.localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Private windows can refuse storage; the arrangement then lasts until reload. */ }
  }, [storageKey]);
  const arrange = useCallback((columns: readonly KanbanColumnData[]) => orderColumns(columns, order.columns).map(column => {
    const saved = order.cards[column.id];
    return saved?.length ? { ...column, cards: arrangeCards(column.cards, saved) } : column;
  }), [order]);
  /** Records a card's new place within its column, from the board as shown. Moves to another column belong to the data, not to the arrangement. */
  const placeCard = useCallback((shown: readonly KanbanColumnData[], cardId: string, columnId: string, index: number) => {
    const column = moveCard(shown, cardId, columnId, index).find(item => item.id === columnId);
    if (column) save({ columns: order.columns, cards: { ...order.cards, [columnId]: column.cards.map(card => card.id) } });
  }, [order, save]);
  const placeColumns = useCallback((columnIds: string[]) => save({ ...order, columns: columnIds }), [order, save]);
  const reset = useCallback(() => save({ columns: [], cards: {} }), [save]);
  return { arrange, placeCard, placeColumns, reset, arranged: order.columns.length > 0 || Object.keys(order.cards).length > 0 };
}
