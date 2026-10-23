import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { KanbanBoard, moveCard } from "@fxp/design-system";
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
      <p className="story-note" role="status">{log}</p>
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
    await expect(canvas.getByRole("status")).toHaveTextContent("Moved");
  },
};

export const Empty: Story = {
  name: "KanbanBoard (empty column)",
  render: () => <KanbanBoard label="Empty board" columns={[{ id: "a", title: "Backlog", tone: "muted", cards: [] }, { id: "b", title: "Ready", tone: 2, cards: kanbanColumns[0].cards }]} />,
};
