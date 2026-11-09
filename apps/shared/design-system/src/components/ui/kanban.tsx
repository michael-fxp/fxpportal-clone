"use client";
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, MouseEvent, ReactNode } from "react";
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
 * - Pointer: drag a card (anywhere on it except its links, fields and buttons) or a column by its handle. Touch starts after a short press, so a swipe still scrolls the board.
 * - Keyboard: on a handle, Space or Enter picks up; arrows move (up and down within a column, left and right across columns); Space or Enter drops; Escape puts it back.
 * - While a card is held, a column it may not go to is marked blocked and does not take it.
 */

export type KanbanLayout = readonly { readonly id: string; readonly items: readonly string[] }[];
type Layout = { id: string; items: string[] }[];
export type KanbanDragKind = "item" | "column";
export type KanbanActive = { kind: KanbanDragKind; id: string };
type Data = { kind: KanbanDragKind; id: string; columnId: string };

/** A drag never starts from something the user meant to type in or press. Handles opt back in with `data-kanban-handle`. */
const NO_DRAG = "input,textarea,select,option,label,a[href],button:not([data-kanban-handle]),[contenteditable=''],[contenteditable='true'],[role='combobox'],[role='listbox'],[role='option'],[data-kanban-no-drag]";
export const canStartDrag = (target: EventTarget | null) => !(target instanceof Element) || !target.closest(NO_DRAG);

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

type Context = {
  layout: Layout; active: KanbanActive | null; keyboard: boolean; blocked: string | null; itemsMovable: boolean; columnsMovable: boolean; instructions: string;
  onHandleKeyDown: (kind: KanbanDragKind, id: string, event: KeyboardEvent<HTMLElement>) => void;
  /** A click with no pointer (a screen reader's activation) picks up too, or drops what this handle holds. */
  onHandleClick: (kind: KanbanDragKind, id: string, event: MouseEvent<HTMLElement>) => void;
};
const KanbanContext = createContext<Context | null>(null);
function useKanban() {
  const context = useContext(KanbanContext);
  if (!context) throw new Error("Kanban parts must be inside <Kanban>.");
  return context;
}

export type KanbanProps = {
  layout: KanbanLayout;
  /** A card was dropped: its column and its index there. Without it, cards do not move. */
  onItemMove?: (itemId: string, toColumnId: string, toIndex: number) => void;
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
  const lastOver = useRef<UniqueIdentifier | null>(null);
  const justMoved = useRef(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => { justMoved.current = false; }, [preview]);

  const sensors = useSensors(
    useSensor(KanbanMouseSensor, { activationConstraint: { distance: 6 } }),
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
    origin.current = clone(layout);
    setPreview(clone(layout)); setActive(next); setKeyboard(viaKeyboard); setBlocked(null);
    const name = next.kind === "item" ? itemLabel(next.id) : `${columnLabel(next.id)} column`;
    announce(viaKeyboard
      ? `Picked up ${name}. ${next.kind === "item" ? "Arrow keys move it within and across columns" : "Left and right arrows move it"}; Space drops it, Escape cancels.`
      : `Picked up ${name}.`);
  };
  const reset = () => { setPreview(null); setActive(null); setKeyboard(false); setBlocked(null); lastOver.current = null; };
  const cancel = () => {
    const was = activeRef.current;
    reset();
    if (was) announce(was.kind === "item" ? `Cancelled. ${itemLabel(was.id)} is back in ${position(origin.current, was.id)}.` : `Cancelled. ${columnLabel(was.id)} column is back in place.`);
  };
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
    if (from.columnId !== to.columnId || from.index !== to.index) { onItemMove?.(was.id, to.columnId, to.index); announce(`Moved ${itemLabel(was.id)} to ${position(final, was.id)}.`); }
    else announce(`Dropped ${itemLabel(was.id)}. It did not move.`);
  };

  /** Keyboard moves on a handle. */
  const onHandleKeyDown = (kind: KanbanDragKind, targetId: string, event: KeyboardEvent<HTMLElement>) => {
    const pick = event.key === " " || event.key === "Enter";
    if (!active) {
      if (!pick) return;
      event.preventDefault(); begin({ kind, id: targetId }, true); return;
    }
    if (!keyboard || active.id !== targetId || active.kind !== kind) return;
    if (pick) { event.preventDefault(); commit(current); return; }
    if (event.key === "Escape") { event.preventDefault(); cancel(); return; }
    if (event.key === "Tab") { cancel(); return; }
    const result = stepLayout(current, kind, targetId, event.key, (itemId, columnId) => allowed(itemId, columnId));
    if (!result) return;
    event.preventDefault();
    if (result.layout) setPreview(result.layout);
    const name = kind === "item" ? itemLabel(targetId) : `${columnLabel(targetId)} column`;
    const layoutNow = result.layout ?? current;
    if (result.outcome === "refused") { announce(`${name} cannot go to ${result.refused.map(columnLabel).join(" or ")}.`); return; }
    announce(kind === "item" ? `${name}, ${position(layoutNow, targetId)}.` : `${name}, position ${layoutNow.findIndex(column => column.id === targetId) + 1} of ${layoutNow.length}.`);
  };

  const onHandleClick = (kind: KanbanDragKind, targetId: string, event: MouseEvent<HTMLElement>) => {
    if (event.detail !== 0) return;
    if (!active) begin({ kind, id: targetId }, true);
    else if (keyboard && active.id === targetId && active.kind === kind) commit(current);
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
    const at = find(next, data.id);
    if (at && target.kind === "item" && target.id !== data.id && next[at.column].items.includes(target.id)) {
      // Before or after the card it was dropped on, by which half the dragged card's middle is in.
      const items = next[at.column].items.filter(item => item !== data.id);
      const translated = dragged.rect.current.translated;
      const below = !!over && !!translated && translated.top + translated.height / 2 > over.rect.top + over.rect.height / 2;
      items.splice(items.indexOf(target.id) + (below ? 1 : 0), 0, data.id);
      next[at.column].items = items;
    }
    commit(next);
  };

  const value = useMemo<Context>(() => ({
    layout: current, active, keyboard, blocked, itemsMovable: !!onItemMove, columnsMovable: !!onColumnMove, instructions, onHandleKeyDown, onHandleClick,
  }), [current, active, keyboard, blocked, onItemMove, onColumnMove, instructions]); // eslint-disable-line react-hooks/exhaustive-deps -- onHandleKeyDown reads the same state

  const overlay = active && !keyboard && renderOverlay ? renderOverlay(active) : null;
  return (
    <KanbanContext.Provider value={value}>
      <DndContext id={id} sensors={sensors} collisionDetection={collision} measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
        onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={cancel}
        accessibility={{ announcements: { onDragStart: () => undefined, onDragOver: () => undefined, onDragMove: () => undefined, onDragEnd: () => undefined, onDragCancel: () => undefined }, screenReaderInstructions: { draggable: "" } }}>
        {children}
        <p id={instructions} hidden>Press Space or Enter to pick up. Use the arrow keys to move, Space or Enter to drop, Escape to cancel.</p>
        {mounted && createPortal(<DragOverlay dropAnimation={{ duration: 180, easing: "ease" }}>{overlay}</DragOverlay>, document.body)}
      </DndContext>
    </KanbanContext.Provider>
  );
}

/** The columns' strip: sortable sideways when columns can move. */
export function KanbanBoard({ children }: { children: ReactNode }) {
  const { layout } = useKanban();
  return <SortableContext items={layout.map(column => columnKey(column.id))} strategy={horizontalListSortingStrategy}>{children}</SortableContext>;
}

/** What a column needs: its drop target, its sortable position, its handle and its state. */
export function useKanbanColumn(columnId: string) {
  const { layout, active, keyboard, blocked, columnsMovable, instructions, onHandleKeyDown, onHandleClick } = useKanban();
  const sortable = useSortable({ id: columnKey(columnId), data: { kind: "column", id: columnId, columnId } satisfies Data, disabled: { draggable: !columnsMovable, droppable: false } });
  const items = layout.find(column => column.id === columnId)?.items ?? [];
  const lifted = active?.kind === "column" && active.id === columnId;
  const holdsActiveItem = active?.kind === "item" && items.includes(active.id);
  return {
    items, lifted, keyboardLifted: lifted && keyboard,
    /** True while a held card hovers this column and may not land here. */
    blocked: active?.kind === "item" && blocked === columnId,
    /** True while a held card is in this column after moving here. */
    receiving: holdsActiveItem,
    setNodeRef: sortable.setNodeRef,
    style: { transform: CSS.Translate.toString(sortable.transform), transition: sortable.transition } satisfies CSSProperties,
    handle: columnsMovable ? {
      ref: sortable.setActivatorNodeRef, ...sortable.listeners, "data-kanban-handle": "", "aria-describedby": instructions, "aria-pressed": lifted && keyboard,
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => onHandleKeyDown("column", columnId, event),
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
  const { active, keyboard, itemsMovable, instructions, onHandleKeyDown, onHandleClick } = useKanban();
  const sortable = useSortable({ id: itemKey(itemId), data: { kind: "item", id: itemId, columnId } satisfies Data, disabled: !itemsMovable });
  const lifted = active?.kind === "item" && active.id === itemId;
  const focusWhileHeld = useCallback((node: HTMLElement | null) => { if (node && lifted && keyboard && document.activeElement !== node) node.focus({ preventScroll: false }); }, [lifted, keyboard]);
  return {
    lifted, keyboardLifted: lifted && keyboard, movable: itemsMovable,
    setNodeRef: sortable.setNodeRef,
    listeners: itemsMovable ? sortable.listeners : undefined,
    style: { transform: CSS.Translate.toString(sortable.transform), transition: sortable.transition } satisfies CSSProperties,
    handle: itemsMovable ? {
      ref: (node: HTMLElement | null) => { sortable.setActivatorNodeRef(node); focusWhileHeld(node); },
      "data-kanban-handle": "", "aria-describedby": instructions, "aria-pressed": lifted && keyboard,
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => onHandleKeyDown("item", itemId, event),
      onClick: (event: MouseEvent<HTMLElement>) => onHandleClick("item", itemId, event),
    } : null,
  };
}

/** The live layout: the drag's preview while one is in progress. */
export function useKanbanLayout() { return useKanban().layout; }
