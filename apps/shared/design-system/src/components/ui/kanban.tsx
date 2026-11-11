"use client";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, MouseEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  closestCenter, DndContext, DragOverlay, getFirstCollision, MeasuringStrategy, MouseSensor, pointerWithin, rectIntersection, TouchSensor, useSensor, useSensors,
} from "@dnd-kit/core";
import type { CollisionDetection, DragEndEvent, DragOverEvent, DragStartEvent, UniqueIdentifier } from "@dnd-kit/core";
import { arrayMove, horizontalListSortingStrategy, SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

/**
 * shadcn-style Kanban primitives (the pattern of the shadcn registry Kanban: root, board, column, column handle, item, item handle, overlay) on dnd-kit.
 * They hold no look: `components/kanban.tsx` composes them into the design system's board.
 *
 * - Pointer: drag a card (anywhere on it except its links, fields and buttons; its open button drags too) or a column by its handle. Touch starts after a short press, so a swipe still scrolls the board.
 * - Keyboard: on a handle, Space or Enter picks up; arrows move (up and down within a column, left and right across columns); Space or Enter drops; Escape puts it back.
 * - While a card is held, a column it may not go to is marked blocked and does not take it.
 * - Pan (opt-in, `useKanbanPan`): a mouse or pen press on empty board space drags the board sideways. `startsPan` decides what may start one.
 */

export type KanbanLayout = readonly { readonly id: string; readonly items: readonly string[] }[];
type Layout = { id: string; items: string[] }[];
export type KanbanDragKind = "item" | "column";
export type KanbanActive = { kind: KanbanDragKind; id: string };
type Data = { kind: KanbanDragKind; id: string; columnId: string };

/** A drag never starts from something the user meant to type in or press. Handles opt back in with `data-kanban-handle`, and a card's open button with `data-kanban-open`. */
const NO_DRAG = "input,textarea,select,option,label,a[href],button:not([data-kanban-handle]):not([data-kanban-open]),[contenteditable=''],[contenteditable='true'],[role='combobox'],[role='listbox'],[role='option'],[data-kanban-no-drag]";
export const canStartDrag = (target: EventTarget | null) => !(target instanceof Element) || !target.closest(NO_DRAG);

/** The mouse travel that turns a press into a drag; a press that moves less is a click. */
export const DRAG_DISTANCE = 6;
/** A click on these never opens the card: they have a job of their own. The open button itself is not in the list. */
const NO_OPEN = "input,textarea,select,option,label,a[href],button:not([data-kanban-open]),[contenteditable=''],[contenteditable='true'],[role='combobox'],[role='listbox'],[role='option'],[data-kanban-no-drag]";
/**
 * Does this click open the card? Not when it landed on another control (the handle, a link, a field), not when the press travelled as far as a drag does,
 * and not when it is the click that ends a drag (`endsDrag`). A click from the keyboard or a screen reader has no travel.
 */
export function opensCard(target: EventTarget | null, travel: number, dragged: boolean) {
  if (dragged || travel >= DRAG_DISTANCE) return false;
  return !(target instanceof Element) || !target.closest(NO_OPEN);
}

/** Whether a card was lifted since its last press, and when that drag ended (`null` while it is held, or when there was none). */
export type CardDrag = { readonly lifted: boolean; readonly dropped: number | null };
/** The mark a press starts with. */
export const NOT_DRAGGED: CardDrag = { lifted: false, dropped: null };
export const liftCard = (): CardDrag => ({ lifted: true, dropped: null });
export const dropCard = (mark: CardDrag, at: number): CardDrag => (mark.lifted && mark.dropped === null ? { lifted: true, dropped: at } : mark);
/** How long after a drop a pointer click can still be the drag's own. The drag engine stops that click itself for 50ms; this covers one that gets through. */
export const DRAG_CLICK_WINDOW = 300;
/**
 * Is this click the one a drag ends with? Only a pointer click (`detail` above 0) can be, and only while the card is held or just after it was dropped.
 * The engine usually stops that click before the card sees it, so the mark must not wait for a click to end: a click with no pointer (Enter, Space, a screen reader)
 * is never a drag's, and a late pointer click is a new one. `at` and `dropped` are on the same clock (`event.timeStamp`, `performance.now()`).
 */
export function endsDrag(mark: CardDrag, detail: number, at: number) {
  if (detail === 0 || !mark.lifted) return false;
  return mark.dropped === null || at - mark.dropped < DRAG_CLICK_WINDOW;
}

/** A pan never starts from a card (`data-card-id`), a handle or anything else the user can press or type in. */
const NO_PAN = "input,textarea,select,option,label,summary,a[href],button,[contenteditable=''],[contenteditable='true'],[role='button'],[role='combobox'],[role='listbox'],[role='option'],[data-kanban-no-drag],[data-kanban-handle],[data-card-id]";
export type PanPress = {
  /** `PointerEvent.pointerType`. */
  pointerType: string;
  /** `PointerEvent.button`. */
  button: number; target: EventTarget | null;
  /** The press is on a scrollbar of the board or of a column (`pressOnScrollbar`). */
  onScrollbar?: boolean;
};
/**
 * May this press start a pan of the board? Only the main button of a mouse or a pen: touch keeps the browser's own sideways scroll.
 * Only on empty space: the board, the gaps, a column's background and head text. Never on a card, a handle, a button, a link or a form control, which keep their own job, and never on a scrollbar.
 */
export function startsPan({ pointerType, button, target, onScrollbar = false }: PanPress) {
  if ((pointerType !== "mouse" && pointerType !== "pen") || button !== 0 || onScrollbar) return false;
  const element = target as { closest?: (selector: string) => unknown } | null;
  return typeof element?.closest !== "function" || !element.closest(NO_PAN);
}
/** Is the point outside the scroller's client box (its content and padding, in viewport coordinates)? What is left of the element there is its border and its scrollbars. */
export function pressOnScrollbar(point: { x: number; y: number }, box: { left: number; top: number; width: number; height: number }) {
  return point.x < box.left || point.y < box.top || point.x >= box.left + box.width || point.y >= box.top + box.height;
}
/** Where the board's scroll is while panning: it follows the pointer one to one, with no momentum. The browser clamps it to the ends. */
export const panScroll = (startScroll: number, startX: number, x: number) => startScroll - (x - startX);

/**
 * Pan the board by dragging its empty space (Trello style). Spread the result on the element that scrolls sideways.
 * Nothing moves until the press has travelled `DRAG_DISTANCE` sideways, so a plain click stays a click; from then on the board holds the pointer, is marked `data-panning`
 * (the styles turn scroll snap and text selection off and show the grabbing cursor), and the click that the release sends is stopped.
 * Cards and handles never start a pan (`startsPan`), so it cannot meet a card or column drag. Wheel, trackpad, touch and keyboard scrolling are untouched.
 */
export function useKanbanPan(enabled: boolean) {
  const pan = useRef<{ id: number; x: number; left: number; moving: boolean } | null>(null);
  /** True from the release of a pan until the click it sends (or the next task, when it sends none). */
  const released = useRef(false);
  if (!enabled) return {};
  const end = (board: HTMLElement) => {
    const state = pan.current;
    pan.current = null;
    if (!state?.moving) return;
    delete board.dataset.panning;
    try { if (board.hasPointerCapture(state.id)) board.releasePointerCapture(state.id); } catch { /* The pointer is already gone. */ }
    released.current = true;
    setTimeout(() => { released.current = false; }, 0);
  };
  return {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      const board = event.currentTarget, target = event.target;
      // Events from a portal inside the board (the drag overlay) bubble here in React; they are not presses on the board.
      if (!(target instanceof Element) || !board.contains(target) || board.scrollWidth <= board.clientWidth) return;
      const scrolls = target === board || target.hasAttribute("data-kanban-scroll"), rect = target.getBoundingClientRect();
      const onScrollbar = scrolls && pressOnScrollbar({ x: event.clientX, y: event.clientY }, { left: rect.left + target.clientLeft, top: rect.top + target.clientTop, width: target.clientWidth, height: target.clientHeight });
      if (startsPan({ pointerType: event.pointerType, button: event.button, target, onScrollbar })) pan.current = { id: event.pointerId, x: event.clientX, left: board.scrollLeft, moving: false };
    },
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
      const board = event.currentTarget, state = pan.current;
      if (!state || state.id !== event.pointerId) return;
      // The button came up somewhere we did not see.
      if (!(event.buttons & 1)) { end(board); return; }
      if (!state.moving) {
        if (Math.abs(event.clientX - state.x) < DRAG_DISTANCE) return;
        state.moving = true;
        board.dataset.panning = "";
        try { board.setPointerCapture(state.id); } catch { /* Without capture the pan still works while the pointer is over the board. */ }
        window.getSelection()?.removeAllRanges();
      }
      board.scrollLeft = panScroll(state.left, state.x, event.clientX);
    },
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => { if (pan.current?.id === event.pointerId) end(event.currentTarget); },
    onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => { if (pan.current?.id === event.pointerId) end(event.currentTarget); },
    onClickCapture: (event: MouseEvent<HTMLElement>) => {
      if (!released.current) return;
      released.current = false;
      event.preventDefault(); event.stopPropagation();
    },
  };
}

class KanbanMouseSensor extends MouseSensor {
  static activators = [{ eventName: "onMouseDown" as const, handler: ({ nativeEvent }: { nativeEvent: MouseEvent }) => nativeEvent.button === 0 && canStartDrag(nativeEvent.target) }] as unknown as typeof MouseSensor.activators;
}
class KanbanTouchSensor extends TouchSensor {
  static activators = [{ eventName: "onTouchStart" as const, handler: ({ nativeEvent }: { nativeEvent: TouchEvent }) => canStartDrag(nativeEvent.target) }] as unknown as typeof TouchSensor.activators;
}

const itemKey = (id: string) => `i:${id}`, columnKey = (id: string) => `c:${id}`;
const clone = (layout: KanbanLayout): Layout => layout.map(column => ({ id: column.id, items: [...column.items] }));
const find = (layout: KanbanLayout, itemId: string) => {
  const column = layout.findIndex(item => item.items.includes(itemId));
  return column < 0 ? null : { column, columnId: layout[column].id, index: layout[column].items.indexOf(itemId) };
};

export type KanbanStep = { outcome: "moved" | "edge"; layout?: Layout } | { outcome: "refused"; refused: string[]; layout?: undefined };

/**
 * One arrow key on a held card or column, as a pure function so it can be tested without a browser.
 * Up and down move a card within its column; left and right move it to the nearest column that takes it, at the same index or the end; columns move left and right.
 * Returns null for a key that is not an arrow. `edge` means nothing moved because it is already at the end.
 */
export function stepLayout(layout: KanbanLayout, kind: KanbanDragKind, id: string, key: string, allowed: (itemId: string, columnId: string) => boolean = () => true): KanbanStep | null {
  const step = ({ ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<string, [number, number] | undefined>)[key];
  if (!step) return null;
  const next = clone(layout);
  if (kind === "column") {
    const from = next.findIndex(column => column.id === id), to = from + step[0];
    if (from < 0 || step[0] === 0 || to < 0 || to >= next.length) return { outcome: "edge" };
    return { outcome: "moved", layout: arrayMove(next, from, to) };
  }
  const at = find(next, id);
  if (!at) return { outcome: "edge" };
  if (step[1] !== 0) {
    const to = at.index + step[1];
    if (to < 0 || to >= next[at.column].items.length) return { outcome: "edge" };
    next[at.column].items = arrayMove(next[at.column].items, at.index, to);
    return { outcome: "moved", layout: next };
  }
  let column = at.column + step[0];
  const refused: string[] = [];
  while (column >= 0 && column < next.length && !allowed(id, next[column].id)) { refused.push(next[column].id); column += step[0]; }
  if (column < 0 || column >= next.length) return refused.length ? { outcome: "refused", refused } : { outcome: "edge" };
  next[at.column].items.splice(at.index, 1);
  next[column].items.splice(Math.min(at.index, next[column].items.length), 0, id);
  return { outcome: "moved", layout: next };
}

/**
 * Where a dropped card lands, from the preview: dropped on another card of its column, it takes that card's index, which is what the sortable preview showed.
 * A move to another column already happened in the preview while dragging.
 */
export function dropLayout(preview: KanbanLayout, itemId: string, overItemId: string | null): Layout {
  const next = clone(preview), at = find(next, itemId);
  if (!at || !overItemId || overItemId === itemId) return next;
  const overIndex = next[at.column].items.indexOf(overItemId);
  if (overIndex >= 0) next[at.column].items = arrayMove(next[at.column].items, at.index, overIndex);
  return next;
}

type Context = {
  layout: Layout; active: KanbanActive | null; keyboard: boolean; blocked: string | null;
  /** The column the held card started in. */
  originColumn: string | null; itemsMovable: boolean; columnsMovable: boolean; instructions: string;
  onHandleKeyDown: (kind: KanbanDragKind, id: string, event: KeyboardEvent<HTMLElement>) => void;
  /** A click with no pointer (a screen reader's activation) picks up too, or drops what this handle holds. */
  onHandleClick: (kind: KanbanDragKind, id: string, event: MouseEvent<HTMLElement>) => void;
  /** The handle to focus when it next renders. */
  restore: { current: string | null };
  /** Focus leaving the held handle for anything but its own new node ends the hold. */
  onHandleBlur: () => void;
};

/** Ties a handle to what it moves, so focus checks can find the held one. */
const handleFor = (kind: KanbanDragKind, id: string) => `${kind}:${id}`;
const KanbanContext = createContext<Context | null>(null);
function useKanban() {
  const context = useContext(KanbanContext);
  if (!context) throw new Error("Kanban parts must be inside <Kanban>.");
  return context;
}

export type KanbanProps = {
  layout: KanbanLayout;
  /** A card was dropped: its column and its index there. Without it, cards do not move. */
  onItemMove?: (itemId: string, toColumnId: string, toIndex: number) => void | false;
  /** A column was dropped at a new index. Without it, columns do not move. */
  onColumnMove?: (columnId: string, toIndex: number) => void;
  /** May this card leave its column for that one? Moves within a column are always allowed. */
  canMove?: (itemId: string, fromColumnId: string, toColumnId: string) => boolean;
  /** Names for the announcements. */
  itemLabel: (id: string) => string; columnLabel: (id: string) => string;
  /** Says each pick up, move and drop; the board puts it in a live region. */
  announce: (text: string) => void;
  /** What follows the pointer while dragging. */
  renderOverlay?: (active: KanbanActive) => ReactNode;
  children: ReactNode;
};

/** Root: the drag engine. While a drag is in progress the parts show its preview; the parent's `layout` only changes on drop. */
export function Kanban({ layout, onItemMove, onColumnMove, canMove, itemLabel, columnLabel, announce, renderOverlay, children }: KanbanProps) {
  const id = useId();
  const instructions = `${id}-instructions`;
  const [preview, setPreview] = useState<Layout | null>(null);
  const [active, setActive] = useState<KanbanActive | null>(null);
  const [keyboard, setKeyboard] = useState(false);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const origin = useRef<Layout>([]);
  const current = preview ?? clone(layout);
  const latest = useRef(current); latest.current = current;
  const activeRef = useRef(active); activeRef.current = active;
  const keyboardRef = useRef(keyboard); keyboardRef.current = keyboard;
  /** When we last handled Space; some browsers still send a click on its keyup, which must not pick up or drop again. */
  const spaceAt = useRef(0);
  /** The handle to focus once it renders again: a cancelled or dropped keyboard hold puts its card back as a new node. */
  const restore = useRef<string | null>(null);
  const blockedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastOver = useRef<UniqueIdentifier | null>(null);
  const justMoved = useRef(false);
  useEffect(() => { setMounted(true); return () => clearTimeout(blockedTimer.current); }, []);
  useEffect(() => { justMoved.current = false; }, [preview]);
  // New data from the parent while something is held: the preview is out of date, so put it back rather than hide the change.
  const latestLayout = useRef(layout); latestLayout.current = layout;
  const signature = layout.map(column => `${column.id}:${column.items.join(",")}`).join("|");
  const cancelRef = useRef<(focusBack?: boolean) => void>(() => undefined);
  useEffect(() => {
    if (!activeRef.current) return;
    if (keyboardRef.current) { cancelRef.current(); return; }
    // A pointer drag keeps going: start its preview again from the new data; the next move over a column places the card again.
    origin.current = clone(latestLayout.current); setPreview(clone(latestLayout.current)); setBlocked(null);
  }, [signature]);

  const sensors = useSensors(
    useSensor(KanbanMouseSensor, { activationConstraint: { distance: DRAG_DISTANCE } }),
    useSensor(KanbanTouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  );
  const allowed = useCallback((itemId: string, toColumnId: string) => {
    const from = find(origin.current, itemId)?.columnId;
    return !from || from === toColumnId || !canMove || canMove(itemId, from, toColumnId);
  }, [canMove]);
  const position = (layout: KanbanLayout, itemId: string) => {
    const at = find(layout, itemId);
    return at ? `${columnLabel(at.columnId)}, position ${at.index + 1} of ${layout[at.column].items.length}` : "";
  };

  const begin = (next: KanbanActive, viaKeyboard: boolean) => {
    origin.current = clone(layout); restore.current = null;
    setPreview(clone(layout)); setActive(next); setKeyboard(viaKeyboard); setBlocked(null);
    const name = next.kind === "item" ? itemLabel(next.id) : `${columnLabel(next.id)} column`;
    announce(viaKeyboard
      ? `Picked up ${name}. ${next.kind === "item" ? "Arrow keys move it within and across columns" : "Left and right arrows move it"}; Space drops it, Escape cancels.`
      : `Picked up ${name}.`);
  };
  /** Ends a hold. `focusBack`: a keyboard hold's handle takes focus again if focus fell to the page; not when the user moved focus away themselves. */
  const reset = (focusBack = true) => {
    const was = activeRef.current;
    restore.current = was && keyboardRef.current && focusBack ? handleFor(was.kind, was.id) : null;
    clearTimeout(blockedTimer.current);
    setPreview(null); setActive(null); setKeyboard(false); setBlocked(null); lastOver.current = null; };
  const cancel = (focusBack = true) => {
    const was = activeRef.current;
    reset(focusBack);
    if (was) announce(was.kind === "item" ? `Cancelled. ${itemLabel(was.id)} is back in ${position(origin.current, was.id)}.` : `Cancelled. ${columnLabel(was.id)} column is back in place.`);
  };
  cancelRef.current = cancel;
  const commit = (final: Layout) => {
    const was = activeRef.current;
    reset();
    if (!was) return;
    if (was.kind === "column") {
      const from = origin.current.findIndex(column => column.id === was.id), to = final.findIndex(column => column.id === was.id);
      if (from !== to && to >= 0) { onColumnMove?.(was.id, to); announce(`Moved ${columnLabel(was.id)} column to position ${to + 1} of ${final.length}.`); }
      else announce(`Dropped ${columnLabel(was.id)} column. It did not move.`);
      return;
    }
    const from = find(origin.current, was.id), to = find(final, was.id);
    if (!from || !to) return;
    if (from.columnId !== to.columnId || from.index !== to.index) {
      // `false`: the parent has not moved it yet (it asks first), so say where it would go rather than that it moved.
      const answer = onItemMove?.(was.id, to.columnId, to.index);
      announce(answer === false ? `${itemLabel(was.id)}: confirm the move to ${columnLabel(to.columnId)}.` : `Moved ${itemLabel(was.id)} to ${position(final, was.id)}.`);
    }
    else announce(`Dropped ${itemLabel(was.id)}. It did not move.`);
  };

  /** Keyboard moves on a handle. */
  const onHandleKeyDown = (kind: KanbanDragKind, targetId: string, event: KeyboardEvent<HTMLElement>) => {
    const pick = event.key === " " || event.key === "Enter";
    // A held Space repeats; each repeat moves the window, so the click some browsers send on its keyup is still ignored.
    if (pick && event.repeat) { event.preventDefault(); if (event.key === " ") spaceAt.current = Date.now(); return; }
    if (!active) {
      if (!pick) return;
      event.preventDefault(); if (event.key === " ") spaceAt.current = Date.now(); begin({ kind, id: targetId }, true); return;
    }
    if (!keyboard || active.id !== targetId || active.kind !== kind) return;
    if (pick) { event.preventDefault(); if (event.key === " ") spaceAt.current = Date.now(); commit(current); return; }
    if (event.key === "Escape") { event.preventDefault(); cancel(); return; }
    if (event.key === "Tab") { cancel(); return; }
    const result = stepLayout(current, kind, targetId, event.key, (itemId, columnId) => allowed(itemId, columnId));
    if (!result) return;
    event.preventDefault();
    if (result.layout) { setPreview(result.layout); setBlocked(null); }
    const name = kind === "item" ? itemLabel(targetId) : `${columnLabel(targetId)} column`;
    const layoutNow = result.layout ?? current;
    if (result.outcome === "refused") {
      announce(`${name} cannot move ${event.key === "ArrowLeft" ? "left" : "right"}: ${columnLabel(result.refused[0])}${result.refused.length > 1 ? " and the columns past it do" : " does"} not take it.`);
      clearTimeout(blockedTimer.current);
      setBlocked(result.refused[0]);
      blockedTimer.current = setTimeout(() => setBlocked(null), 1600);
      return;
    }
    announce(kind === "item" ? `${name}, ${position(layoutNow, targetId)}.` : `${name}, position ${layoutNow.findIndex(column => column.id === targetId) + 1} of ${layoutNow.length}.`);
  };

  const onHandleClick = (kind: KanbanDragKind, targetId: string, event: MouseEvent<HTMLElement>) => {
    if (event.detail !== 0) return;
    if (Date.now() - spaceAt.current < 500) return;
    if (!active) begin({ kind, id: targetId }, true);
    else if (keyboard && active.id === targetId && active.kind === kind) commit(current);
  };

  const onHandleBlur = () => {
    setTimeout(() => {
      const held = activeRef.current;
      if (!held || !keyboardRef.current) return;
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && focused.dataset.kanbanFor === handleFor(held.kind, held.id)) return;
      cancelRef.current(false);
    }, 0);
  };

  const collision: CollisionDetection = useCallback(args => {
    if (activeRef.current?.kind === "column") return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter(container => container.data.current?.kind === "column") });
    const pointer = pointerWithin(args);
    const hits = pointer.length > 0 ? pointer : rectIntersection(args);
    let overId = getFirstCollision(hits, "id");
    if (overId != null) {
      const data = args.droppableContainers.find(container => container.id === overId)?.data.current as Data | undefined;
      if (data?.kind === "column") {
        const items = latest.current.find(column => column.id === data.id)?.items ?? [];
        if (items.length) {
          const keys = new Set(items.map(itemKey));
          overId = closestCenter({ ...args, droppableContainers: args.droppableContainers.filter(container => keys.has(String(container.id))) })[0]?.id ?? overId;
        }
      }
      lastOver.current = overId;
      return [{ id: overId }];
    }
    if (justMoved.current) lastOver.current = args.active.id;
    return lastOver.current ? [{ id: lastOver.current }] : [];
  }, []);

  const onDragStart = ({ active: started }: DragStartEvent) => {
    const data = started.data.current as Data | undefined;
    if (data) begin({ kind: data.kind, id: data.id }, false);
  };
  const onDragOver = ({ active: dragged, over }: DragOverEvent) => {
    const data = dragged.data.current as Data | undefined, target = over?.data.current as Data | undefined;
    if (!data || data.kind !== "item" || !target || !preview) return;
    const toColumn = target.kind === "column" ? target.id : find(preview, target.id)?.columnId;
    const at = find(preview, data.id);
    if (!toColumn || !at) return;
    if (!allowed(data.id, toColumn)) { setBlocked(toColumn); return; }
    setBlocked(null);
    if (toColumn === at.columnId) return;
    const next = clone(preview), column = next.findIndex(item => item.id === toColumn);
    next[at.column].items.splice(at.index, 1);
    let index = next[column].items.length;
    if (target.kind === "item") {
      const overIndex = next[column].items.indexOf(target.id);
      const translated = dragged.rect.current.translated;
      const below = !!over && !!translated && translated.top + translated.height / 2 > over.rect.top + over.rect.height / 2;
      index = overIndex < 0 ? index : overIndex + (below ? 1 : 0);
    }
    next[column].items.splice(index, 0, data.id);
    justMoved.current = true;
    setPreview(next);
  };
  const onDragEnd = ({ active: dragged, over }: DragEndEvent) => {
    const data = dragged.data.current as Data | undefined, target = over?.data.current as Data | undefined;
    if (!data || !preview) { reset(); return; }
    const next = clone(preview);
    if (data.kind === "column") {
      const from = next.findIndex(column => column.id === data.id), to = target ? next.findIndex(column => column.id === (target.kind === "column" ? target.id : target.columnId)) : -1;
      commit(to >= 0 && from !== to ? arrayMove(next, from, to) : next);
      return;
    }
    if (!target || blocked) { cancel(); return; }
    commit(dropLayout(next, data.id, target.kind === "item" ? target.id : null));
  };

  const value: Context = {
    layout: current, active, keyboard, blocked, originColumn: active?.kind === "item" ? find(origin.current, active.id)?.columnId ?? null : null,
    itemsMovable: !!onItemMove, columnsMovable: !!onColumnMove, instructions, onHandleKeyDown, onHandleClick, onHandleBlur, restore,
  };

  const overlay = active && !keyboard && renderOverlay ? renderOverlay(active) : null;
  return (
    <KanbanContext.Provider value={value}>
      <DndContext id={id} sensors={sensors} collisionDetection={collision} measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
        onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => cancel()}
        accessibility={{ announcements: { onDragStart: () => undefined, onDragOver: () => undefined, onDragMove: () => undefined, onDragEnd: () => undefined, onDragCancel: () => undefined }, screenReaderInstructions: { draggable: "" } }}>
        {children}
        <p id={instructions} hidden>Press Space or Enter to pick up. Use the arrow keys to move, Space or Enter to drop, Escape to cancel.</p>
        {mounted && createPortal(<DragOverlay dropAnimation={reducedMotion() ? null : { duration: 180, easing: "ease" }}>{overlay}</DragOverlay>, document.body)}
      </DndContext>
    </KanbanContext.Provider>
  );
}

/** The columns' strip: sortable sideways when columns can move. */
export function KanbanBoard({ children }: { children: ReactNode }) {
  const { layout } = useKanban();
  return <SortableContext items={layout.map(column => columnKey(column.id))} strategy={horizontalListSortingStrategy}>{children}</SortableContext>;
}

/** A held handle keeps focus when its card or column moves: React may give it a new node, or move the node, which drops focus. */
function focusWhileHeld(node: HTMLElement | null, held: boolean, restore: { current: string | null }, key: string) {
  if (!node) return;
  const back = restore.current === key;
  if (back) restore.current = null;
  // Back after a hold only when focus was lost with the old node; never take it from where the user put it.
  const lost = !document.activeElement || document.activeElement === document.body;
  if ((held || (back && lost)) && document.activeElement !== node) {
    // Scroll only as far as needed to keep it in view, so the page does not jump.
    node.focus({ preventScroll: true });
    node.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

/** Sorting and dropping slide unless the viewer asked for less motion; dnd-kit sets these inline, so CSS alone cannot stop them. */
const reducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
/** A Space keyup on a handle never clicks it: some browsers click on keyup even when the keydown was handled. */
const noSpaceClick = (event: KeyboardEvent<HTMLElement>) => { if (event.key === " ") event.preventDefault(); };

/** What a column needs: its drop target, its sortable position, its handle and its state. */
export function useKanbanColumn(columnId: string) {
  const { layout, active, keyboard, blocked, originColumn, columnsMovable, instructions, onHandleKeyDown, onHandleClick, onHandleBlur, restore } = useKanban();
  const sortable = useSortable({ id: columnKey(columnId), data: { kind: "column", id: columnId, columnId } satisfies Data, disabled: { draggable: !columnsMovable, droppable: false }, ...(reducedMotion() ? { transition: null } : {}) });
  const items = layout.find(column => column.id === columnId)?.items ?? [];
  const lifted = active?.kind === "column" && active.id === columnId;
  const holdsActiveItem = active?.kind === "item" && items.includes(active.id) && originColumn !== columnId;
  return {
    items, lifted, keyboardLifted: lifted && keyboard,
    /** True while a held card hovers this column and may not land here. */
    blocked: active?.kind === "item" && blocked === columnId,
    /** True while a held card has moved into this column from another. */
    receiving: holdsActiveItem,
    setNodeRef: sortable.setNodeRef,
    style: { transform: CSS.Translate.toString(sortable.transform), transition: sortable.transition } satisfies CSSProperties,
    handle: columnsMovable ? {
      ref: (node: HTMLElement | null) => { sortable.setActivatorNodeRef(node); focusWhileHeld(node, lifted && keyboard, restore, handleFor("column", columnId)); },
      ...sortable.listeners, "data-kanban-handle": "", "data-kanban-for": handleFor("column", columnId), "aria-describedby": instructions, "aria-pressed": lifted && keyboard,
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => onHandleKeyDown("column", columnId, event), onKeyUp: noSpaceClick, onBlur: onHandleBlur,
      onClick: (event: MouseEvent<HTMLElement>) => onHandleClick("column", columnId, event),
    } : null,
  };
}

/** A column's card list: sortable up and down. */
export function KanbanColumnContent({ columnId, children }: { columnId: string; children: ReactNode }) {
  const { layout } = useKanban();
  const items = layout.find(column => column.id === columnId)?.items ?? [];
  return <SortableContext items={items.map(itemKey)} strategy={verticalListSortingStrategy}>{children}</SortableContext>;
}

/** What a card needs: its sortable node, the pointer listeners for the whole card, its keyboard handle and its state. */
export function useKanbanItem(itemId: string, columnId: string) {
  const { active, keyboard, itemsMovable, instructions, onHandleKeyDown, onHandleClick, onHandleBlur, restore } = useKanban();
  const sortable = useSortable({ id: itemKey(itemId), data: { kind: "item", id: itemId, columnId } satisfies Data, disabled: !itemsMovable, ...(reducedMotion() ? { transition: null } : {}) });
  const lifted = active?.kind === "item" && active.id === itemId;
  return {
    lifted, keyboardLifted: lifted && keyboard, movable: itemsMovable,
    setNodeRef: sortable.setNodeRef,
    listeners: itemsMovable ? sortable.listeners : undefined,
    style: { transform: CSS.Translate.toString(sortable.transform), transition: sortable.transition } satisfies CSSProperties,
    handle: itemsMovable ? {
      ref: (node: HTMLElement | null) => { sortable.setActivatorNodeRef(node); focusWhileHeld(node, lifted && keyboard, restore, handleFor("item", itemId)); },
      "data-kanban-handle": "", "data-kanban-for": handleFor("item", itemId), "aria-describedby": instructions, "aria-pressed": lifted && keyboard,
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => onHandleKeyDown("item", itemId, event), onKeyUp: noSpaceClick, onBlur: onHandleBlur,
      onClick: (event: MouseEvent<HTMLElement>) => onHandleClick("item", itemId, event),
    } : null,
  };
}

/** The live layout: the drag's preview while one is in progress. */
export function useKanbanLayout() { return useKanban().layout; }
