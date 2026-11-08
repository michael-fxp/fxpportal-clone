import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { Button, KanbanBoard, moveCard } from "@fxp/design-system";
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
        onMove={(cardId, columnId) => {
          const column = columns.find(item => item.id === columnId);
          const card = columns.flatMap(item => item.cards).find(item => item.id === cardId);
          setColumns(current => moveCard(current, cardId, columnId));
          setLog(`Moved "${card?.title}" to ${column?.title}.`);
        }}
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
    const moveButtons = canvas.getAllByRole("button", { name: /Move .* to / });
    await userEvent.click(moveButtons[0]);
    // The board has a live region of its own with the same role, so name the story's note.
    await expect(canvas.getByRole("status", { name: "Move log" })).toHaveTextContent("Moved");
  },
};

export const Empty: Story = {
  name: "KanbanBoard (empty column)",
  render: () => <KanbanBoard label="Empty board" columns={[{ id: "a", title: "Backlog", tone: "muted", cards: [] }, { id: "b", title: "Ready", tone: 2, cards: kanbanColumns[0].cards }]} />,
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
    await expect(canvas.queryByRole("button", { name: /Move .* to / })).toBeNull();
    await expect(canvas.getByText("Nothing here.")).toBeInTheDocument();
  },
};
