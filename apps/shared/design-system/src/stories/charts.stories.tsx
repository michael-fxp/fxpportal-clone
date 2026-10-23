import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { BarChart, DonutChart, LineChart, WorldMap } from "@fxp/design-system";
import { months, mapMarkers, revenueSeries } from "./fixtures";

const meta = {
  title: "Charts",
  tags: ["autodocs"],
  parameters: { layout: "padded" },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const Line: Story = {
  name: "LineChart",
  render: () => <LineChart title="Revenue" description="Monthly revenue against target, in thousands." categories={months} series={revenueSeries} valueFormat={value => `$${value}k`} tooltipValue={value => `$${value}k`} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: /Show as table/ })).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: /Show as table/ }));
    await expect(canvas.getByRole("table")).toBeInTheDocument();
  },
};

export const Bars: Story = {
  name: "BarChart (grouped)",
  render: () => <BarChart title="Enquiries by week" categories={months} series={[{ label: "Website", values: [30, 42, 38, 51, 47, 60], tone: 1 }, { label: "Referrals", values: [12, 18, 15, 20, 26, 22], tone: 2 }]} highlight={5} />,
};

export const StackedBars: Story = {
  name: "BarChart (stacked)",
  render: () => <BarChart title="Applications by stage" categories={months} stacked series={[{ label: "Submitted", values: [20, 24, 26, 30, 33, 35], tone: 1 }, { label: "Reviewed", values: [14, 16, 19, 22, 25, 28], tone: 3 }, { label: "Approved", values: [8, 10, 12, 15, 17, 21], tone: 4 }]} />,
};

export const Donut: Story = {
  name: "DonutChart",
  render: () => (
    <DonutChart title="Traffic by device" description="Share of sessions in the last 30 days." centerLabel="Sessions" centerValue="48.2k" segments={[{ label: "Mobile", value: 24800, tone: 1 }, { label: "Desktop", value: 19400, tone: 2 }, { label: "Tablet", value: 4000, tone: 3 }]} />
  ),
};

export const ChartStates: Story = {
  name: "Loading, empty and error states",
  render: () => (
    <div className="story-grid">
      <LineChart title="Loading" categories={months} series={revenueSeries} state={{ kind: "loading" }} />
      <BarChart title="Empty" categories={months} series={[]} state={{ kind: "empty", message: "No enquiries in this period." }} />
      <DonutChart title="Error" segments={[]} state={{ kind: "error", message: "Traffic could not be loaded.", onRetry: () => undefined }} />
    </div>
  ),
};

export const Map: Story = {
  name: "WorldMap",
  render: () => <WorldMap title="Players by country" description="Bubbles show player counts. Select one to see its figure." markers={mapMarkers} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: /United Kingdom/ }));
    await expect(canvas.getAllByText(/860/).length).toBeGreaterThan(0);
  },
};
