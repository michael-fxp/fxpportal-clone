import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { ActivityTable, Button, KanbanBoard, Modal, ModalSection, moveCard, orderColumns } from "@fxp/design-system";
import type { KanbanColumnData } from "@fxp/design-system";
import { kanbanColumns } from "./fixtures";

const meta = {
  title: "Boards",
  tags: ["autodocs"],
  parameters: { layout: "padded" },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

function BoardDemo() {
  const [columns, setColumns] = useState<KanbanColumnData[]>(kanbanColumns);
  const [log, setLog] = useState("No moves yet.");
  return (
    <div className="story-stack">
      <KanbanBoard
        label="Onboarding tasks"
        columns={columns}
        onMove={(cardId, columnId, index) => {
          const column = columns.find(item => item.id === columnId);
          const card = columns.flatMap(item => item.cards).find(item => item.id === cardId);
          setColumns(current => moveCard(current, cardId, columnId, index));
          setLog(`Moved "${card?.title}" to ${column?.title}, position ${index + 1}.`);
        }}
        onColumnsReorder={ids => { setColumns(current => orderColumns(current, ids)); setLog(`Columns: ${ids.join(", ")}.`); }}
      />
      <p className="story-note" role="status" aria-label="Move log">{log}</p>
    </div>
  );
}

export const Kanban: Story = {
  name: "KanbanBoard",
  render: () => <BoardDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Keyboard route: pick up the first card by its handle, move it one column right, drop it.
    const handle = canvas.getByRole("button", { name: "Move Refresh component tokens" });
    handle.focus();
    await userEvent.keyboard(" ");
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.keyboard(" ");
    // The board has a live region of its own with the same role, so name the story's note.
    await expect(canvas.getByRole("status", { name: "Move log" })).toHaveTextContent("Moved");
  },
};

export const Empty: Story = {
  name: "KanbanBoard (empty column)",
  render: () => <KanbanBoard label="Empty board" columns={[{ id: "a", title: "Backlog", tone: "muted", cards: [] }, { id: "b", title: "Ready", tone: 2, cards: kanbanColumns[0].cards }]} />,
};

/** Only Building to QA Review is allowed; other columns refuse the card while it is over them. */
function LimitedDemo() {
  const [columns, setColumns] = useState<KanbanColumnData[]>(kanbanColumns);
  return <KanbanBoard label="Limited board" columns={columns} canMove={(_card, from, to) => from === "building" && to === "review"}
    onMove={(cardId, columnId, index) => setColumns(current => moveCard(current, cardId, columnId, index))} />;
}

export const Limited: Story = {
  name: "KanbanBoard (limited moves)",
  render: () => <LimitedDemo />,
};

export const Slots: Story = {
  name: "KanbanBoard (link, actions, own empty text, no dragging)",
  render: () => (
    <KanbanBoard
      label="Review board"
      emptyText="Nothing here."
      columns={[
        { id: "review", title: "Review", tone: 1, cards: [{ id: "s1", title: "Open the player", tag: "Review", tagTone: 2, href: "#player", description: "The title is a link.", actions: <Button type="button" size="small">Pass</Button> }] },
        { id: "done", title: "Done", tone: 3, cards: [] },
      ]}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("link", { name: "Open the player" })).toHaveAttribute("href", "#player");
    await expect(canvas.getByRole("button", { name: "Pass" })).toBeInTheDocument();
    await expect(canvas.queryByRole("button", { name: /^Move / })).toBeNull();
    await expect(canvas.getByText("Nothing here.")).toBeInTheDocument();
  },
};

/** Trello style: the card shows the key facts, and a click on it (or Enter on its title) opens a two-pane modal with the rest. Dragging a card does not open it. */
function OpenDemo() {
  const [columns, setColumns] = useState<KanbanColumnData[]>(kanbanColumns);
  const [openId, setOpenId] = useState<string | null>(null);
  const shown = columns.map(column => ({ ...column, cards: column.cards.map(card => ({ ...card, onOpen: () => setOpenId(card.id) })) }));
  const column = shown.find(item => item.cards.some(card => card.id === openId)), card = column?.cards.find(item => item.id === openId);
  return (
    <>
      <KanbanBoard label="Board with cards that open" columns={shown} onMove={(cardId, columnId, index) => setColumns(current => moveCard(current, cardId, columnId, index))} />
      {card && column && (
        <Modal open size="2xl" title={card.title} eyebrow={<span>{column.title}</span>} onClose={() => setOpenId(null)}
          aside={<ModalSection icon="clock" title="Activity"><ActivityTable rows={[{ id: "1", time: "10 Nov 2026, 2:30 AM PHT", dateTime: "2026-11-09T18:30:00.000Z", activity: "Ada: Moved to QA Review", detail: "Check the invite links first." }, { id: "2", time: "9 Nov 2026, 9:05 AM PHT", dateTime: "2026-11-09T01:05:00.000Z", activity: "Ada: Created" }]} /></ModalSection>}>
          <ModalSection icon="requests" title="Details"><p>{card.description ?? "No description."}</p></ModalSection>
          <ModalSection icon="bolt" title="Actions"><p>Nothing to do at this step.</p></ModalSection>
        </Modal>
      )}
    </>
  );
}

export const Opens: Story = {
  name: "KanbanBoard (cards open a modal)",
  render: () => <OpenDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement), title = canvas.getByRole("button", { name: "Refresh component tokens" });
    await userEvent.click(canvas.getByRole("button", { name: "Move Refresh component tokens" }));
    await expect(within(document.body).queryByRole("dialog", { name: "Refresh component tokens" })).toBeNull();
    await userEvent.keyboard("{Escape}");
    // Plan 0089 fix round 1: pick the card up with its handle, cancel, and the first Enter on its name still opens it.
    const handle = canvas.getByRole("button", { name: "Move Refresh component tokens" });
    handle.focus();
    await userEvent.keyboard("{Enter}");
    await expect(handle).toHaveAttribute("aria-pressed", "true");
    await userEvent.keyboard("{Escape}");
    await expect(handle).toHaveAttribute("aria-pressed", "false");
    await expect(within(document.body).queryByRole("dialog", { name: "Refresh component tokens" })).toBeNull();
    title.focus();
    await userEvent.keyboard("{Enter}");
    const dialog = within(document.body).getByRole("dialog", { name: "Refresh component tokens" });
    await expect(within(dialog).getAllByRole("columnheader").map(cell => cell.textContent)).toEqual(["Time", "Activity"]);
    await userEvent.keyboard("{Escape}");
    await expect(title).toHaveFocus();
  },
};

/** Plan 0089 follow-up. The parent has the height; the board fills it, the long column scrolls under its head, and empty space drags the board sideways. */
function FillDemo() {
  const long = Array.from({ length: 24 }, (_, index) => ({ id: `long-${index + 1}`, title: `Long column card ${index + 1}`, tag: "Queued", tagTone: "muted" as const }));
  const [columns, setColumns] = useState<KanbanColumnData[]>([{ id: "queue", title: "Queue", tone: "muted", cards: long }, ...kanbanColumns, { id: "later", title: "Later", tone: 4, cards: [] }, { id: "archive", title: "Archive", tone: "muted", cards: [] }]);
  return (
    <div style={{ height: 520 }}>
      <KanbanBoard label="Fixed height board" columns={columns} fill pannable
        onMove={(cardId, columnId, index) => setColumns(current => moveCard(current, cardId, columnId, index))}
        onColumnsReorder={ids => setColumns(current => orderColumns(current, ids))} />
    </div>
  );
}

export const Fill: Story = {
  name: "KanbanBoard (fixed height, columns scroll, board pans)",
  render: () => <FillDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement), board = canvas.getByRole("region", { name: "Fixed height board" });
    const queue = board.querySelector<HTMLElement>('[data-column-id="queue"]'), list = queue?.querySelector<HTMLElement>("[data-kanban-scroll]");
    // Every column is as tall as the board, and only the long column's list has more than fits.
    await expect(board.getBoundingClientRect().height).toBeLessThanOrEqual(520);
    await expect(queue && list && list.scrollHeight > list.clientHeight && queue.getBoundingClientRect().height <= board.clientHeight).toBe(true);
    // Keyboard focus on a card far down the list scrolls that list, not the page.
    canvas.getByRole("button", { name: "Move Long column card 24" }).focus();
    await expect(list?.scrollTop).toBeGreaterThan(0);
    await expect(queue?.querySelector("header")?.getBoundingClientRect().top).toBeGreaterThanOrEqual(board.getBoundingClientRect().top);
  },
};
