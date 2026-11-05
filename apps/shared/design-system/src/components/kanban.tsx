"use client";
import type { DragEvent, ReactNode } from "react";
import { useState } from "react";
import { Icon } from "./icons";
import { IconButton } from "./button";
import { AvatarGroup } from "./people";
import type { Person } from "./people";
import type { ChartTone } from "./charts";
import { cx } from "./utils";

export type TaskCardData = {
  id: string; title: string; tag?: string; tagTone?: ChartTone; description?: string; people?: readonly Person[];
  comments?: number; attachments?: number;
  /** Makes the title a link. */
  href?: string;
  /** Anything the card's owner wants under the card: links, forms, buttons. Works with or without `onMove`. */
  actions?: ReactNode;
};
export type KanbanColumnData = { id: string; title: string; tone: ChartTone; cards: readonly TaskCardData[] };

/**
 * Task card. Cards move between columns in three ways: drag and drop (native, so it also works with assistive
 * technology that drags), the move buttons (the keyboard route), and Escape cancels a drag in progress.
 */
export function TaskCard({ card, column, columns, onMove, dragging = false, onDragStart, onDragEnd }: {
  card: TaskCardData; column: string; columns: readonly KanbanColumnData[]; onMove?: (cardId: string, columnId: string) => void;
  /** True while this card is being dragged. */
  dragging?: boolean;
  onDragStart?: (cardId: string) => void; onDragEnd?: () => void;
}) {
  const index = columns.findIndex(item => item.id === column);
  const left = columns[index - 1], right = columns[index + 1];
  return (
    <article className={cx("ds-task", dragging && "is-dragging")} aria-labelledby={`task-${card.id}`} data-card-id={card.id}
      draggable={!!onMove || undefined}
      onDragStart={onMove ? (event: DragEvent<HTMLElement>) => { event.dataTransfer.setData("text/plain", card.id); event.dataTransfer.effectAllowed = "move"; onDragStart?.(card.id); } : undefined}
      onDragEnd={onMove ? () => onDragEnd?.() : undefined}>
      {card.tag && <span className="ds-task__tag" data-tone={card.tagTone ?? 1}>{card.tag}</span>}
      <h3 id={`task-${card.id}`}>{card.href ? <a href={card.href}>{card.title}</a> : card.title}</h3>
      {card.description && <p>{card.description}</p>}
      <footer>
        {card.people && card.people.length > 0 ? <AvatarGroup people={card.people} max={3} /> : <span className="ds-meta">Unassigned</span>}
        <span className="ds-task__counts">
          {card.comments !== undefined && <span><Icon name="messages" size={14} />{card.comments}<span className="sr-only"> comments</span></span>}
          {card.attachments !== undefined && <span><Icon name="paperclip" size={14} />{card.attachments}<span className="sr-only"> attachments</span></span>}
        </span>
      </footer>
      {card.actions && <div className="ds-task__actions">{card.actions}</div>}
      {onMove && (left || right) && (
        <div className="ds-task__moves">
          {left && <IconButton className="ds-task__move" aria-label={`Move ${card.title} to ${left.title}`} onClick={() => onMove(card.id, left.id)}><Icon name="left" size={14} /></IconButton>}
          {right && <IconButton className="ds-task__move" aria-label={`Move ${card.title} to ${right.title}`} onClick={() => onMove(card.id, right.id)}><Icon name="right" size={14} /></IconButton>}
        </div>
      )}
    </article>
  );
}

/** Column of a board: a coloured top rule, the title, the count and the cards. `data-column-id` is how a drop finds its target. */
export function KanbanColumn({ column, columns, onMove, emptyText = "No tasks here. Move a task in to start.", draggingId, dropTarget, onDragStart, onDragEnd, onDropCard, onDragOver, onDragLeave }: {
  column: KanbanColumnData; columns: readonly KanbanColumnData[]; onMove?: (cardId: string, columnId: string) => void;
  /** What an empty column says. */
  emptyText?: string;
  draggingId?: string | null;
  /** True while a dragged card is over this column. */
  dropTarget?: boolean;
  onDragStart?: (cardId: string) => void; onDragEnd?: () => void;
  onDropCard?: (cardId: string, columnId: string) => void; onDragOver?: (columnId: string) => void; onDragLeave?: (columnId: string) => void;
}) {
  const headingId = `kanban-${column.id}`;
  const dragEnabled = !!onMove;
  return (
    <section className={cx("ds-kanban__column", dropTarget && "is-drop-target")} data-tone={column.tone} data-column-id={column.id} aria-labelledby={headingId}
      onDragOver={dragEnabled && draggingId ? event => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; onDragOver?.(column.id); } : undefined}
      onDragLeave={dragEnabled ? event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onDragLeave?.(column.id); } : undefined}
      onDrop={dragEnabled ? event => { event.preventDefault(); const cardId = event.dataTransfer.getData("text/plain") || draggingId; if (cardId) onDropCard?.(cardId, column.id); } : undefined}>
      <header>
        <h2 id={headingId}>{column.title}</h2>
        <span className="ds-kanban__count" aria-label={`${column.cards.length} tasks`}>{column.cards.length}</span>
      </header>
      {column.cards.length === 0
        ? <p className="ds-kanban__empty">{dropTarget ? "Release to move the task here." : emptyText}</p>
        : <ul>{column.cards.map(card => (
          <li key={card.id}>
            <TaskCard card={card} column={column.id} columns={columns} onMove={onMove} dragging={draggingId === card.id}
              onDragStart={onDragStart} onDragEnd={onDragEnd} />
          </li>
        ))}</ul>}
    </section>
  );
}

type DragState = { cardId: string; over: string | null };

/**
 * Board of columns. Drag a card to another column; the move buttons do the same from the keyboard.
 * Moves are announced in a live region. Columns scroll sideways on narrow screens rather than squeezing the cards.
 * Leave out `onMove` for a board whose moves need a form or a server check: no dragging and no move buttons; a card's `actions` carry the controls instead.
 */
export function KanbanBoard({ columns, onMove, label, toolbar, emptyText }: {
  columns: readonly KanbanColumnData[]; onMove?: (cardId: string, columnId: string) => void; label: string; toolbar?: ReactNode;
  /** What an empty column says. Without it, the text invites moving a task in. */
  emptyText?: string;
}) {
  const [drag, setDrag] = useState<DragState | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const columnOf = (cardId: string) => columns.find(column => column.cards.some(card => card.id === cardId));
  const move = (cardId: string, columnId: string) => {
    const from = columnOf(cardId);
    const card = columns.flatMap(column => column.cards).find(item => item.id === cardId);
    const target = columns.find(column => column.id === columnId);
    if (!card || !target || from?.id === columnId) return;
    onMove?.(cardId, columnId);
    setAnnouncement(`Moved ${card.title} to ${target.title}.`);
  };
  return (
    <div className="ds-kanban">
      {toolbar}
      <div className="ds-kanban__board" role="region" aria-label={label} tabIndex={0}
        onKeyDown={event => { if (event.key === "Escape") setDrag(null); }}>
        {columns.map(column => (
          <KanbanColumn key={column.id} column={column} columns={columns} onMove={onMove ? move : undefined} emptyText={emptyText}
            draggingId={drag?.cardId ?? null}
            dropTarget={!!drag && drag.over === column.id && columnOf(drag.cardId)?.id !== column.id}
            onDragStart={cardId => setDrag({ cardId, over: null })}
            onDragEnd={() => setDrag(null)}
            onDragOver={columnId => setDrag(current => current && current.over !== columnId ? { ...current, over: columnId } : current)}
            onDragLeave={columnId => setDrag(current => current && current.over === columnId ? { ...current, over: null } : current)}
            onDropCard={(cardId, columnId) => { setDrag(null); move(cardId, columnId); }} />
        ))}
      </div>
      <p className="sr-only" role="status" aria-live="polite">{announcement}</p>
    </div>
  );
}

/** Moves a card to another column; returns a new array so React state updates. */
export function moveCard(columns: readonly KanbanColumnData[], cardId: string, toColumn: string): KanbanColumnData[] {
  const card = columns.flatMap(column => column.cards).find(item => item.id === cardId);
  if (!card) return [...columns];
  return columns.map(column => ({
    ...column,
    cards: column.id === toColumn ? [...column.cards.filter(item => item.id !== cardId), card] : column.cards.filter(item => item.id !== cardId),
  }));
}
