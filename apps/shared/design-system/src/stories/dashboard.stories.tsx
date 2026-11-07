import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { BarList, CardGrid, DashboardHeader, KpiCard, KpiRow, Metric, MetricGroup, Panel, PriorityDot, PromoArtwork, PromoCard, ProjectCard, StatCard, StatGrid, StatusChip, Button } from "@fxp/design-system";
import { people } from "./fixtures";

const meta = {
  title: "Dashboard/Cards and metrics",
  tags: ["autodocs"],
  parameters: { layout: "padded" },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const Header: Story = {
  name: "DashboardHeader",
  render: () => <DashboardHeader eyebrow="Overview" title="Good morning, Jordan" subtitle="Here is what changed this week." aside={<Button variant="secondary" size="small">Export</Button>} />,
};

export const Kpis: Story = {
  name: "KpiCard and KpiRow",
  render: () => (
    <KpiRow>
      <KpiCard label="Active players" value="1,284" icon="players" delta={{ value: "12%", direction: "up" }} tone="accent" />
      <KpiCard label="Open requests" value="36" icon="requests" delta={{ value: "4%", direction: "down" }} />
      <KpiCard label="Revenue" value="$82.4k" icon="chart-line" href="#revenue" />
    </KpiRow>
  ),
};

export const StatCards: Story = {
  name: "StatGrid, StatCard and Metric",
  render: () => (
    <StatGrid>
      <StatCard title="Players" value={1284} icon="players" rows={[{ value: 36, label: "New this month" }, { value: 9, label: "Pending" }]} />
      <StatCard title="Assets" value={412} icon="assets" comingSoon />
      <StatCard title="Partners" value={18} icon="partners" href="#partners" />
    </StatGrid>
  ),
};

export const StatCardsWithCaption: Story = {
  name: "StatCard with caption, four across",
  render: () => (
    <StatGrid columns={4}>
      <StatCard title="Registrations" value={24} caption="Submitted players" icon="players" href="#all" />
      <StatCard title="Pending Approval" value={5} caption="Awaiting admin" icon="clock" href="#pending" />
      <StatCard title="Approved" value={17} caption="Approved registrations" icon="check-circle" href="#approved" />
      <StatCard title="Needs Changes" value={2} caption="Require corrections" icon="warning" />
    </StatGrid>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Awaiting admin")).toBeInTheDocument();
    await expect(canvas.getByText("Require corrections")).toBeInTheDocument();
  },
};

export const PanelAndLists: Story = {
  name: "Panel, BarList, Metric and chips",
  render: () => (
    <CardGrid min={300}>
      <Panel title="Sources" action={<Button variant="clear" size="small">View all</Button>}>
        <BarList label="Sources by enquiries" items={[{ label: "Website", value: 120, tone: "gold" }, { label: "Referrals", value: 64 }, { label: "Social", value: 28 }]} />
      </Panel>
      <Panel title="Summary">
        <MetricGroup>
          <Metric value="72%" label="Profiles complete" change={{ value: "5 pts", direction: "up" }} />
          <Metric value="14" label="Awaiting review" change={{ value: "2", direction: "down" }} />
        </MetricGroup>
        <p className="story-row">
          <PriorityDot tone="red" label="High" /> <StatusChip tone="green">Verified</StatusChip> <StatusChip tone="amber">Waiting</StatusChip> <StatusChip>Archived</StatusChip>
        </p>
      </Panel>
      <Panel title="Coming soon" comingSoon>
        <p>This panel is a placeholder for a feature that is not built yet.</p>
      </Panel>
    </CardGrid>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("img", { name: "High priority" })).toBeInTheDocument();
  },
};

export const Projects: Story = {
  name: "ProjectCard",
  render: () => (
    <CardGrid min={280}>
      <ProjectCard title="Spring trials" icon="calendar" dueDate="Due 14 Mar" team={people.slice(0, 3)} progress={62} completed={5} total={8} status={{ label: "On track", tone: "green" }} />
      <ProjectCard title="Kit order" icon="assets" dueDate="Due 2 Apr" team={people.slice(1)} progress={20} completed={1} total={5} status={{ label: "At risk", tone: "red" }} />
    </CardGrid>
  ),
};

export const Promo: Story = {
  name: "PromoCard and artwork",
  render: () => (
    <div className="story-grid">
      <PromoCard title="Invite your squad" text="Send an invitation to add teammates to this project." illustration={<PromoArtwork />} actions={<Button size="small">Send invite</Button>} />
      <PromoCard title="Text only" text="A promo card without artwork keeps its layout." actions={<Button variant="secondary" size="small">Learn more</Button>} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Send invite" }));
  },
};

